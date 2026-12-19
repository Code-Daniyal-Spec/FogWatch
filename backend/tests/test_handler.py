"""Unit tests for backend.handler validation, tampering protection, and alert deduplication."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

# Provide lightweight stub if boto3 is not installed in local dev venv
if "boto3" not in sys.modules:
    boto3_stub = MagicMock()
    botocore_stub = MagicMock()

    class _StubBotoCoreError(Exception):
        pass

    class _StubClientError(Exception):
        def __init__(self, error_response: dict[str, Any], operation_name: str):
            super().__init__(operation_name)
            self.response = error_response

    botocore_stub.exceptions.BotoCoreError = _StubBotoCoreError
    botocore_stub.exceptions.ClientError = _StubClientError
    sys.modules["boto3"] = boto3_stub
    sys.modules["botocore"] = botocore_stub
    sys.modules["botocore.exceptions"] = botocore_stub.exceptions

from backend import handler  # noqa: E402


class InMemoryTable:
    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}
        self.name = "fogwatch-trips"

    def put_item(self, Item: dict[str, Any]) -> None:
        self.items[Item["tripId"]] = dict(Item)

    def get_item(self, Key: dict[str, Any]) -> dict[str, Any]:
        item = self.items.get(Key["tripId"])
        return {"Item": dict(item)} if item else {}


@pytest.fixture(autouse=True)
def mock_aws_deps(monkeypatch: pytest.MonkeyPatch) -> tuple[InMemoryTable, MagicMock]:
    table = InMemoryTable()
    sns = MagicMock()
    monkeypatch.setattr(handler, "_get_table", lambda: table)
    monkeypatch.setattr(handler, "_get_sns_client", lambda: sns)
    monkeypatch.setenv("FOGWATCH_ALERTS_TOPIC_ARN", "arn:aws:sns:ap-southeast-2:123456789012:fogwatch-alerts")
    return table, sns


def _http_event(method: str, path: str, body: dict[str, Any] | None = None, query: dict[str, str] | None = None) -> dict[str, Any]:
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "queryStringParameters": query or {},
        "body": json.dumps(body) if body is not None else None,
    }


def test_create_trip_rejects_client_supplied_server_fields() -> None:
    res = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {
                "mode": "boarding",
                "corridor_id": "12860",
                "boarding_code": "HIJ",
                "state": "LEAVE_NOW",
                "trigger_station": {"code": "HWH"},
                "should_alert": True,
            },
        ),
        None,
    )
    assert res["statusCode"] == 400
    assert "not permitted" in json.loads(res["body"])["error"]


def test_create_trip_validates_station_codes_and_numeric_bounds() -> None:
    bad_station = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {"mode": "boarding", "corridor_id": "12860", "boarding_code": "FAKE"},
        ),
        None,
    )
    assert bad_station["statusCode"] == 400

    bad_road = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {"mode": "boarding", "corridor_id": "12860", "road_travel_min": 5},
        ),
        None,
    )
    assert bad_road["statusCode"] == 400

    bad_bool = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {"mode": "boarding", "corridor_id": "12860", "delay_min": True},
        ),
        None,
    )
    assert bad_bool["statusCode"] == 400


def test_get_trip_ignores_query_tampering_and_recomputes_server_side() -> None:
    created = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {
                "mode": "boarding",
                "corridor_id": "12860",
                "boarding_code": "HIJ",
                "current_stop_code": "ULB",
                "road_travel_min": 35,
                "station_buffer_min": 15,
                "delay_min": 60,
                "last_update_age_min": 5,
            },
        ),
        None,
    )
    assert created["statusCode"] == 201
    trip_id = json.loads(created["body"])["trip"]["tripId"]
    assert len(trip_id) == 36  # UUIDv4

    tampered_get = handler.lambda_handler(
        _http_event(
            "GET",
            f"/trips/{trip_id}",
            query={"state": "LEAVE_NOW", "delay_min": "999", "trigger_station": "HWH"},
        ),
        None,
    )
    assert tampered_get["statusCode"] == 200
    data = json.loads(tampered_get["body"])
    assert data["evaluation"]["state"] == "SLEEP_PROTECTED"
    assert data["evaluation"]["trigger_station"]["code"] == "PKU"


def test_tick_trip_deduplicates_sns_alert_and_validates_updates(mock_aws_deps: tuple[InMemoryTable, MagicMock]) -> None:
    _, sns = mock_aws_deps
    created = handler.lambda_handler(
        _http_event(
            "POST",
            "/trips",
            {
                "mode": "boarding",
                "corridor_id": "12860",
                "boarding_code": "HIJ",
                "current_stop_code": "MCA",
                "road_travel_min": 35,
                "station_buffer_min": 15,
            },
        ),
        None,
    )
    trip_id = json.loads(created["body"])["trip"]["tripId"]

    # First transition into LEAVE_NOW triggers SNS once
    tick1 = handler.lambda_handler(
        _http_event("POST", f"/trips/{trip_id}/tick", {"current_stop_code": "PKU"}),
        None,
    )
    assert tick1["statusCode"] == 200
    body1 = json.loads(tick1["body"])
    assert body1["evaluation"]["state"] == "LEAVE_NOW"
    assert body1["alert_triggered_now"] is True
    assert body1["alert_sent"] is True
    assert sns.publish.call_count == 1

    # Second tick in LEAVE_NOW does not re-publish
    tick2 = handler.lambda_handler(
        _http_event("POST", f"/trips/{trip_id}/tick", {"current_stop_code": "KGP"}),
        None,
    )
    assert tick2["statusCode"] == 200
    body2 = json.loads(tick2["body"])
    assert body2["alert_triggered_now"] is False
    assert sns.publish.call_count == 1
