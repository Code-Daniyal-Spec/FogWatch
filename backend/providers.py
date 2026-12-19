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


def _parse_hhmm_minutes(value: Any) -> tuple[str | None, int | None]:
    """Parse HH:MM or ISO timestamp string into (display_hhmm, minutes_since_midnight)."""
    if not isinstance(value, str):
        return None, None
    raw = value.strip()
    if not raw or raw.lower() in ("source", "destination", "--", "--:--", "na", "n/a"):
        return None, None

    if "T" in raw:
        epoch = _parse_iso_to_epoch(raw)
        if epoch is not None:
            dt = datetime.fromtimestamp(epoch, tz=timezone.utc)
            return dt.strftime("%H:%M"), dt.hour * 60 + dt.minute

    parts = raw.split(":")
    if len(parts) >= 2 and parts[0].isdigit() and parts[1][:2].isdigit():
        hh = int(parts[0])
        mm = int(parts[1][:2])
        if 0 <= hh < 24 and 0 <= mm < 60:
            return f"{hh:02d}:{mm:02d}", hh * 60 + mm

    return None, None


def _coerce_optional_float(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return max(0.0, float(value))
    if isinstance(value, str):
        cleaned = value.strip().lower().replace("km", "").strip()
        try:
            return max(0.0, float(cleaned))
        except ValueError:
            return None
    return None


def _extract_railradar_route(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Extract and normalize RailRadar v1 data.route into compact ordered stop dicts."""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    raw_route = data.get("route")
    if not isinstance(raw_route, list) or not raw_route:
        return []

    normalized: list[dict[str, Any]] = []
    origin_epoch: int | None = None
    origin_clock_min: int | None = None
    day_rollovers = 0
    prev_clock_min: int | None = None
    prev_offset = 0

    for idx, stop in enumerate(raw_route):
        if not isinstance(stop, dict):
            continue

        code_raw = stop.get("stationCode") or stop.get("code") or stop.get("station_code")
        if not isinstance(code_raw, str) or not code_raw.strip():
            continue
        code = code_raw.strip().upper()

        name_raw = stop.get("stationName") or stop.get("name") or stop.get("station_name")
        name = name_raw.strip() if isinstance(name_raw, str) and name_raw.strip() else code

        distance_km = _coerce_optional_float(
            stop.get("distanceFromOriginKm")
            if stop.get("distanceFromOriginKm") is not None
            else stop.get("distanceKm")
            if stop.get("distanceKm") is not None
            else stop.get("distance")
        )

        sched_raw = None
        for key in (
            "scheduledArrival",
            "sta",
            "arrivalTime",
            "scheduledDeparture",
            "std",
            "departureTime",
        ):
            val = stop.get(key)
            if val is not None and str(val).strip() and str(val).strip().lower() not in ("source", "destination", "--", "--:--"):
                sched_raw = val
                break

        scheduled_arrival: str | int | None = None
        computed_offset: int | None = None

        if isinstance(sched_raw, (int, float)) and not isinstance(sched_raw, bool):
            mins = max(0, int(round(sched_raw)))
            scheduled_arrival = mins
            if origin_clock_min is None:
                origin_clock_min = mins
            computed_offset = max(0, mins - origin_clock_min)
        elif isinstance(sched_raw, str):
            raw_str = sched_raw.strip()
            if "T" in raw_str:
                epoch = _parse_iso_to_epoch(raw_str)
                if epoch is not None:
                    if origin_epoch is None:
                        origin_epoch = epoch
                    computed_offset = max(0, int((epoch - origin_epoch) // 60))
                    hhmm, _ = _parse_hhmm_minutes(raw_str)
                    scheduled_arrival = hhmm or raw_str
            else:
                hhmm, clock_min = _parse_hhmm_minutes(raw_str)
                if clock_min is not None:
                    scheduled_arrival = hhmm
                    day_num = stop.get("day") or stop.get("dayOfJourney") or stop.get("arrivalDay")
                    if isinstance(day_num, int) and day_num >= 1:
                        abs_min = (day_num - 1) * 1440 + clock_min
                    else:
                        if prev_clock_min is not None and clock_min < prev_clock_min:
                            day_rollovers += 1
                        prev_clock_min = clock_min
                        abs_min = day_rollovers * 1440 + clock_min
                    if origin_clock_min is None:
                        origin_clock_min = abs_min
                    computed_offset = max(0, abs_min - origin_clock_min)

        if computed_offset is None:
            if distance_km is not None:
                # ~60 km/h => ~1 minute per km
                computed_offset = int(round(distance_km))
            else:
                computed_offset = 0 if idx == 0 else prev_offset + 20

        offset_min = 0 if not normalized else max(prev_offset, computed_offset)
        prev_offset = offset_min

        entry: dict[str, Any] = {
            "code": code,
            "name": name,
            "offset_min": offset_min,
        }
        if distance_km is not None:
            entry["distance_km"] = round(distance_km, 1)
        if scheduled_arrival is not None:
            entry["scheduled_arrival"] = scheduled_arrival
        elif distance_km is not None:
            entry["scheduled_arrival"] = offset_min

        normalized.append(entry)

    return normalized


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

    result: dict[str, Any] = {
        "train_number": str(train_number),
        "current_station_code": station_code,
        "delay_minutes": delay_minutes,
        "last_updated_iso": last_updated_iso or _utc_iso(now_epoch),
        "source": "LIVE_API",
        "provider": "railradar",
    }

    normalized_route = _extract_railradar_route(payload)
    if normalized_route:
        result["route"] = normalized_route

    return result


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
