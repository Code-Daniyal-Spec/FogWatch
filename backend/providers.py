"""Live Railway API provider chain for FogWatch with strict automatic fallback.

Fallback order:
1. RailRadar (when RAILRADAR_API_KEY is set)
2. IndianRailAPI (when INDIANRAILAPI_KEY is set)
3. DynamoDB last-known-good cache (CACHED if <= 45m old, STALE if > 45m old)
4. Deterministic simulator fallback (SIMULATED)
"""

from __future__ import annotations

import json
import os
import socket
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

DATA_PATH = Path(__file__).resolve().parent / "data" / "corridors.json"
HTTP_TIMEOUT_SECONDS = 4
STALE_CACHE_THRESHOLD_MIN = 45

DEFAULT_RAILRADAR_BASE_URL = "https://api.railradar.in/v1"
DEFAULT_INDIANRAILAPI_BASE_URL = "https://indianrailapi.com/api/v2"


def _utc_now(now_epoch: int | None = None) -> datetime:
    if now_epoch is not None:
        return datetime.fromtimestamp(int(now_epoch), tz=timezone.utc)
    return datetime.now(tz=timezone.utc)


def _utc_iso(now_epoch: int | None = None) -> str:
    return _utc_now(now_epoch).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_iso_to_epoch(iso_str: str | None) -> int | None:
    if not iso_str or not isinstance(iso_str, str):
        return None
    normalized = iso_str.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp())


@lru_cache(maxsize=1)
def _load_corridors() -> list[dict[str, Any]]:
    with DATA_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh).get("corridors", [])


def _coerce_non_negative_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool) or value is None:
        return default
    if isinstance(value, int):
        return max(0, value)
    if isinstance(value, float):
        return max(0, int(round(value)))
    if isinstance(value, str):
        digits = "".join(ch for ch in value if ch.isdigit())
        if digits:
            return max(0, int(digits))
    return default


def _http_get_json(url: str, headers: dict[str, str], timeout: int = HTTP_TIMEOUT_SECONDS) -> dict[str, Any] | None:
    """Perform a GET request with stdlib urllib and return parsed JSON dict or None."""
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            if status != 200:
                return None
            raw_bytes = resp.read()
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, socket.timeout, OSError):
        return None

    try:
        parsed = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None

    return parsed if isinstance(parsed, dict) else None


def _extract_station_and_delay(payload: dict[str, Any]) -> tuple[str | None, int, str | None]:
    """Extract normalized station code, delay minutes, and timestamp from provider payloads."""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload

    current_location = data.get("currentLocation") if isinstance(data.get("currentLocation"), dict) else {}
    previous_halt = data.get("previousHalt") if isinstance(data.get("previousHalt"), dict) else {}

    station_code: Any = (
        current_location.get("stationCode")
        or previous_halt.get("stationCode")
        or data.get("current_station_code")
        or data.get("currentStationCode")
        or data.get("station_code")
    )
    if not station_code and isinstance(data.get("current_station"), dict):
        station_code = data["current_station"].get("code") or data["current_station"].get("station_code")
    if not station_code and isinstance(data.get("CurrentStation"), dict):
        station_code = (
            data["CurrentStation"].get("StationCode")
            or data["CurrentStation"].get("code")
        )

    if not isinstance(station_code, str) or not station_code.strip():
        return None, 0, None

    delay_raw: Any = (
        data.get("delayMinutes")
        if data.get("delayMinutes") is not None
        else current_location.get("delayMinutes")
        if current_location.get("delayMinutes") is not None
        else data.get("delay_minutes")
        if data.get("delay_minutes") is not None
        else data.get("delay")
    )
    if delay_raw is None and isinstance(data.get("CurrentStation"), dict):
        delay_raw = (
            data["CurrentStation"].get("DelayInArrival")
            or data["CurrentStation"].get("DelayInDeparture")
        )

    last_updated = (
        data.get("lastUpdatedAt")
        or data.get("last_updated_iso")
        or data.get("lastUpdatedIso")
        or data.get("last_updated")
        or data.get("updated_at")
    )
    last_updated_str: str | None = None
    if isinstance(last_updated, str) and last_updated.strip():
        raw_ts = last_updated.strip()
        epoch = _parse_iso_to_epoch(raw_ts)
        last_updated_str = _utc_iso(epoch) if epoch is not None else raw_ts

    return station_code.strip().upper(), _coerce_non_negative_int(delay_raw, 0), last_updated_str


def _fetch_from_railradar(train_number: str, date_str: str | None, now_epoch: int | None) -> dict[str, Any] | None:
    api_key = os.environ.get("RAILRADAR_API_KEY", "").strip()
    if not api_key:
        return None

    base_url = os.environ.get("RAILRADAR_API_BASE_URL", DEFAULT_RAILRADAR_BASE_URL).rstrip("/")
    query = f"?{urllib.parse.urlencode({'date': date_str})}" if date_str else ""
    url = f"{base_url}/trains/{urllib.parse.quote(train_number)}/live{query}"

    payload = _http_get_json(
        url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "X-API-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "FogWatch/1.0",
        },
        timeout=HTTP_TIMEOUT_SECONDS,
    )
    if not payload:
        return None

    station_code, delay_minutes, last_updated_iso = _extract_station_and_delay(payload)
    if not station_code:
        return None

    return {
        "train_number": str(train_number),
        "current_station_code": station_code,
        "delay_minutes": delay_minutes,
        "last_updated_iso": last_updated_iso or _utc_iso(now_epoch),
        "source": "LIVE_API",
        "provider": "railradar",
    }


def _fetch_from_indianrailapi(train_number: str, date_str: str | None, now_epoch: int | None) -> dict[str, Any] | None:
    api_key = os.environ.get("INDIANRAILAPI_KEY", "").strip()
    if not api_key:
        return None

    base_url = os.environ.get("INDIANRAILAPI_BASE_URL", DEFAULT_INDIANRAILAPI_BASE_URL).rstrip("/")
    query = f"?{urllib.parse.urlencode({'date': date_str})}" if date_str else ""
    url = f"{base_url}/livetrainstatus/trainnumber/{urllib.parse.quote(train_number)}{query}"

    payload = _http_get_json(
        url,
        headers={
            "X-API-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "FogWatch/1.0",
        },
        timeout=HTTP_TIMEOUT_SECONDS,
    )
    if not payload:
        return None

    station_code, delay_minutes, last_updated_iso = _extract_station_and_delay(payload)
    if not station_code:
        return None

    return {
        "train_number": str(train_number),
        "current_station_code": station_code,
        "delay_minutes": delay_minutes,
        "last_updated_iso": last_updated_iso or _utc_iso(now_epoch),
        "source": "LIVE_API",
        "provider": "indianrailapi",
    }


def _resolve_dynamodb_cache(
    train_number: str,
    cached_trip: dict[str, Any] | None,
    now_epoch: int | None,
) -> dict[str, Any] | None:
    """Resolve last-known-good telemetry stored on a DynamoDB trip item."""
    if not isinstance(cached_trip, dict):
        return None

    telemetry = cached_trip.get("cached_telemetry")
    if not isinstance(telemetry, dict):
        # Allow callers/tests to pass a direct cached telemetry dict containing last_updated_iso
        if "last_updated_iso" in cached_trip and (
            "current_station_code" in cached_trip or "current_stop_code" in cached_trip
        ):
            telemetry = cached_trip
        else:
            return None

    station_code = telemetry.get("current_station_code") or telemetry.get("current_stop_code")
    if not isinstance(station_code, str) or not station_code.strip():
        return None

    delay_raw = (
        telemetry.get("delay_minutes")
        if telemetry.get("delay_minutes") is not None
        else telemetry.get("delay_min", 0)
    )
    delay_minutes = _coerce_non_negative_int(delay_raw, 0)

    now_ts = int(_utc_now(now_epoch).timestamp())
    last_updated_iso = telemetry.get("last_updated_iso")
    cached_ts = _parse_iso_to_epoch(last_updated_iso)
    if cached_ts is None and telemetry.get("cached_at_epoch") is not None:
        cached_ts = int(telemetry["cached_at_epoch"])
        last_updated_iso = _utc_iso(cached_ts)
    if cached_ts is None:
        return None

    age_minutes = max(0, (now_ts - cached_ts) / 60.0)
    source = "STALE" if age_minutes > STALE_CACHE_THRESHOLD_MIN else "CACHED"

    return {
        "train_number": str(train_number),
        "current_station_code": station_code.strip().upper(),
        "delay_minutes": delay_minutes,
        "last_updated_iso": last_updated_iso or _utc_iso(cached_ts),
        "source": source,
        "provider": "dynamodb_cache",
    }


def _resolve_simulator_fallback(
    train_number: str,
    simulated_fallback: dict[str, Any] | None,
    now_epoch: int | None,
) -> dict[str, Any]:
    """Deterministic fallback from explicit simulated state or corridors.json."""
    if isinstance(simulated_fallback, dict):
        station_code = simulated_fallback.get("current_station_code") or simulated_fallback.get("current_stop_code")
        if isinstance(station_code, str) and station_code.strip():
            delay_raw = (
                simulated_fallback.get("delay_minutes")
                if simulated_fallback.get("delay_minutes") is not None
                else simulated_fallback.get("delay_min", 0)
            )
            return {
                "train_number": str(train_number),
                "current_station_code": station_code.strip().upper(),
                "delay_minutes": _coerce_non_negative_int(delay_raw, 0),
                "last_updated_iso": _utc_iso(now_epoch),
                "source": "SIMULATED",
                "provider": "simulator",
            }

    corridors = _load_corridors()
    match = next(
        (c for c in corridors if c.get("train_number") == str(train_number) or c.get("id") == str(train_number)),
        None,
    )
    if match and match.get("stops"):
        stops = match["stops"]
        sample_stop = stops[min(2, len(stops) - 1)]
        return {
            "train_number": str(train_number),
            "current_station_code": sample_stop["code"],
            "delay_minutes": 15,
            "last_updated_iso": _utc_iso(now_epoch),
            "source": "SIMULATED",
            "provider": "simulator",
        }

    return {
        "train_number": str(train_number),
        "current_station_code": "UNKNOWN",
        "delay_minutes": 0,
        "last_updated_iso": _utc_iso(now_epoch),
        "source": "SIMULATED",
        "provider": "simulator",
    }


def fetch_live_train_status(
    train_number: str,
    date_str: str | None = None,
    *,
    cached_trip: dict[str, Any] | None = None,
    simulated_fallback: dict[str, Any] | None = None,
    now_epoch: int | None = None,
) -> dict[str, Any]:
    """Fetch train telemetry using the strict 4-tier fallback chain.

    1. RailRadar (if RAILRADAR_API_KEY is set)
    2. IndianRailAPI (if INDIANRAILAPI_KEY is set)
    3. DynamoDB cache stored on the trip item (CACHED <= 45m, STALE > 45m)
    4. Deterministic simulator fallback (SIMULATED)
    """
    normalized_train = str(train_number).strip()

    railradar_result = _fetch_from_railradar(normalized_train, date_str, now_epoch)
    if railradar_result is not None:
        return railradar_result

    indianrail_result = _fetch_from_indianrailapi(normalized_train, date_str, now_epoch)
    if indianrail_result is not None:
        return indianrail_result

    cache_result = _resolve_dynamodb_cache(normalized_train, cached_trip, now_epoch)
    if cache_result is not None:
        return cache_result

    return _resolve_simulator_fallback(normalized_train, simulated_fallback, now_epoch)
