"""Unit tests for the 4-tier Live Railway API provider chain."""

from __future__ import annotations

import io
import json
import sys
import urllib.error
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.providers import fetch_live_train_status


class _FakeHTTPResponse:
    def __init__(self, body: str, status: int = 200) -> None:
        self._bytes = body.encode("utf-8")
        self.status = status

    def read(self) -> bytes:
        return self._bytes

    def __enter__(self) -> _FakeHTTPResponse:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
        return False


def _http_error(url: str, code: int, msg: str) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(url, code, msg, hdrs=None, fp=io.BytesIO(b"{}"))


@pytest.fixture(autouse=True)
def clear_provider_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RAILRADAR_API_KEY", raising=False)
    monkeypatch.delenv("INDIANRAILAPI_KEY", raising=False)


def test_railradar_valid_response_returns_live_api(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-secret-key")
    captured_headers: dict[str, str] = {}
    captured_timeout: list[int] = []

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        captured_headers.update(dict(req.header_items()))
        captured_timeout.append(timeout)
        return _FakeHTTPResponse(
            json.dumps(
                {
                    "data": {
                        "current_station_code": "pku",
                        "delay_minutes": 42,
                        "last_updated_iso": "2026-12-19T02:15:00Z",
                    }
                }
            )
        )

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("12860", date_str="2026-12-19")

    assert captured_timeout == [4]
    assert captured_headers.get("X-api-key") == "rr-secret-key"
    assert result == {
        "train_number": "12860",
        "current_station_code": "PKU",
        "delay_minutes": 42,
        "last_updated_iso": "2026-12-19T02:15:00Z",
        "source": "LIVE_API",
        "provider": "railradar",
    }


def test_railradar_429_falls_back_to_indianrailapi(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-key")
    monkeypatch.setenv("INDIANRAILAPI_KEY", "ir-key")

    calls: list[str] = []

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        calls.append(req.full_url)
        if "railradar" in req.full_url:
            raise _http_error(req.full_url, 429, "Too Many Requests")
        return _FakeHTTPResponse(
            json.dumps(
                {
                    "CurrentStation": {
                        "StationCode": "ROU",
                        "DelayInArrival": "35 Min",
                    },
                    "last_updated_iso": "2026-12-19T13:10:00Z",
                }
            )
        )

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("18478")

    assert len(calls) == 2
    assert "railradar" in calls[0]
    assert "indianrailapi" in calls[1]
    assert result["source"] == "LIVE_API"
    assert result["provider"] == "indianrailapi"
    assert result["current_station_code"] == "ROU"
    assert result["delay_minutes"] == 35


def test_timeout_and_5xx_fall_back_to_fresh_dynamodb_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-key")
    monkeypatch.setenv("INDIANRAILAPI_KEY", "ir-key")

    now_epoch = 1_766_140_000
    # 20 minutes old -> CACHED
    cached_trip = {
        "tripId": "trip-1",
        "cached_telemetry": {
            "current_station_code": "GZB",
            "delay_minutes": 25,
            "cached_at_epoch": now_epoch - 20 * 60,
        },
    }

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        if "railradar" in req.full_url:
            raise TimeoutError("timed out")
        raise _http_error(req.full_url, 503, "Service Unavailable")

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("12505", cached_trip=cached_trip, now_epoch=now_epoch)

    assert result["source"] == "CACHED"
    assert result["provider"] == "dynamodb_cache"
    assert result["current_station_code"] == "GZB"
    assert result["delay_minutes"] == 25


def test_old_dynamodb_cache_returns_stale_when_over_45_minutes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-key")

    now_epoch = 1_766_140_000
    # 55 minutes old -> STALE
    cached_trip = {
        "tripId": "trip-2",
        "cached_telemetry": {
            "current_station_code": "CNB",
            "delay_minutes": 70,
            "cached_at_epoch": now_epoch - 55 * 60,
        },
    }

    with patch("backend.providers.urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        result = fetch_live_train_status("12424", cached_trip=cached_trip, now_epoch=now_epoch)

    assert result["source"] == "STALE"
    assert result["provider"] == "dynamodb_cache"
    assert result["current_station_code"] == "CNB"
    assert result["delay_minutes"] == 70


def test_malformed_json_and_missing_cache_fall_back_to_simulator(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-key")

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse("not-valid-json{{{")

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("18239")

    assert result["source"] == "SIMULATED"
    assert result["provider"] == "simulator"
    assert result["train_number"] == "18239"
    assert result["current_station_code"] == "R"


def test_no_api_keys_skips_network_and_uses_simulator() -> None:
    with patch("backend.providers.urllib.request.urlopen") as mocked_open:
        result = fetch_live_train_status(
            "12860",
            simulated_fallback={"current_stop_code": "ULB", "delay_min": 45},
        )

    mocked_open.assert_not_called()
    assert result["source"] == "SIMULATED"
    assert result["provider"] == "simulator"
    assert result["current_station_code"] == "ULB"
    assert result["delay_minutes"] == 45


def test_railradar_v1_live_response_format(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-v1-live-key")
    captured_url: list[str] = []
    captured_headers: dict[str, str] = {}

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        captured_url.append(req.full_url)
        captured_headers.update(dict(req.header_items()))
        return _FakeHTTPResponse(
            json.dumps(
                {
                    "success": True,
                    "data": {
                        "trainNumber": "18478",
                        "currentLocation": {
                            "stationCode": "BSP",
                            "delayMinutes": 159,
                        },
                        "previousHalt": {
                            "stationCode": "CPH",
                        },
                        "delayMinutes": 159,
                        "lastUpdatedAt": "2026-12-20T03:40:27+05:30",
                    },
                }
            )
        )

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("18478")

    assert captured_url == ["https://api.railradar.in/v1/trains/18478/live"]
    assert captured_headers.get("Authorization") == "Bearer rr-v1-live-key"
    assert captured_headers.get("X-api-key") == "rr-v1-live-key"
    assert result == {
        "train_number": "18478",
        "current_station_code": "BSP",
        "delay_minutes": 159,
        "last_updated_iso": "2026-12-19T22:10:27Z",
        "source": "LIVE_API",
        "provider": "railradar",
    }


def test_railradar_v1_extracts_normalized_route(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILRADAR_API_KEY", "rr-v1-route-key")

    def fake_urlopen(req: Any, timeout: int = 0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse(
            json.dumps(
                {
                    "success": True,
                    "data": {
                        "trainNumber": "22893",
                        "currentLocation": {
                            "stationCode": "GJ",
                            "delayMinutes": 12,
                        },
                        "delayMinutes": 12,
                        "lastUpdatedAt": "2026-12-20T04:10:00+05:30",
                        "route": [
                            {
                                "stationCode": "dgg",
                                "stationName": "Dongargarh",
                                "distanceFromOriginKm": 100.0,
                                "scheduledArrival": "03:20",
                            },
                            {
                                "stationCode": "GJ",
                                "stationName": "Gangajhari",
                                "distanceFromOriginKm": 155.0,
                                "scheduledArrival": "04:10",
                            },
                            {
                                "stationCode": "G",
                                "stationName": "Gondia Jn",
                                "distanceFromOriginKm": 168.5,
                                "scheduledArrival": "04:20",
                            },
                        ],
                    },
                }
            )
        )

    with patch("backend.providers.urllib.request.urlopen", side_effect=fake_urlopen):
        result = fetch_live_train_status("22893")

    assert result["source"] == "LIVE_API"
    assert result["provider"] == "railradar"
    assert result["current_station_code"] == "GJ"
    assert result["delay_minutes"] == 12
    assert "route" in result
    assert result["route"] == [
        {
            "code": "DGG",
            "name": "Dongargarh",
            "offset_min": 0,
            "distance_km": 100.0,
            "scheduled_arrival": "03:20",
        },
        {
            "code": "GJ",
            "name": "Gangajhari",
            "offset_min": 50,
            "distance_km": 155.0,
            "scheduled_arrival": "04:10",
        },
        {
            "code": "G",
            "name": "Gondia Jn",
            "offset_min": 60,
            "distance_km": 168.5,
            "scheduled_arrival": "04:20",
        },
    ]
