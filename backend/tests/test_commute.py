"""Unit tests for Amazon Location Routes V2 (geo-routes) commute estimation & Haversine fallback."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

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

from botocore.exceptions import ClientError  # noqa: E402

from backend import commute, handler  # noqa: E402


def test_estimate_commute_uses_amazon_location_geo_routes(monkeypatch: pytest.MonkeyPatch) -> None:
    mock_client = MagicMock()
    mock_client.calculate_routes.return_value = {
        "Routes": [
            {
                "Summary": {
                    "Distance": 14200,
                    "Duration": 1860,
                }
            }
        ]
    }
    monkeypatch.setattr(commute, "_get_geo_routes_client", lambda: mock_client)

    result = commute.estimate_commute(origin_lat=28.5562, origin_lon=77.1000, station_code="ndls")

    mock_client.calculate_routes.assert_called_once_with(
        Origin=[77.1000, 28.5562],
        Destination=[77.2193, 28.6419],
        TravelMode="Car",
        DepartNow=True,
        Traffic={"Usage": "UseTrafficData"},
    )
    assert result == {
        "commute_minutes": 31,
        "distance_km": 14.2,
        "source": "AMAZON_LOCATION_TRAFFIC",
        "traffic_aware": True,
    }


def test_estimate_commute_clamps_duration_between_5_and_240(monkeypatch: pytest.MonkeyPatch) -> None:
    mock_client = MagicMock()
    mock_client.calculate_routes.return_value = {
        "Routes": [{"Summary": {"Distance": 900, "Duration": 90}}]
    }
    monkeypatch.setattr(commute, "_get_geo_routes_client", lambda: mock_client)
    short = commute.estimate_commute(22.315, 87.311, "HIJ")
    assert short["commute_minutes"] == 5

    mock_client.calculate_routes.return_value = {
        "Routes": [{"Summary": {"Distance": 300000, "Duration": 25000}}]
    }
    long_trip = commute.estimate_commute(22.315, 87.311, "DBRG")
    assert long_trip["commute_minutes"] == 240


def test_estimate_commute_falls_back_to_haversine_on_client_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    mock_client = MagicMock()
    mock_client.calculate_routes.side_effect = ClientError(
        {"Error": {"Code": "AccessDeniedException", "Message": "Denied"}},
        "CalculateRoutes",
    )
    monkeypatch.setattr(commute, "_get_geo_routes_client", lambda: mock_client)

    # IIT Kharagpur campus (~4 km from Hijli HIJ) -> Haversine * 1.35 at 32 km/h
    result = commute.estimate_commute(origin_lat=22.3190, origin_lon=87.3091, station_code="HIJ")

    assert result["source"] == "HAVERSINE_FALLBACK"
    assert result["traffic_aware"] is False
    assert isinstance(result["distance_km"], float)
    assert 5 <= result["commute_minutes"] <= 240

    # Farther point (~15 km straight line -> ~20.3 km road -> ~38 min at 32 km/h)
    far_result = commute.estimate_commute(origin_lat=28.5562, origin_lon=77.1000, station_code="NDLS")
    assert far_result["source"] == "HAVERSINE_FALLBACK"
    assert far_result["traffic_aware"] is False
    assert far_result["distance_km"] > 15.0
    assert 30 <= far_result["commute_minutes"] <= 45


def test_handler_post_commute_endpoint_and_validation(monkeypatch: pytest.MonkeyPatch) -> None:
    mock_client = MagicMock()
    mock_client.calculate_routes.return_value = {
        "Routes": [
            {
                "Legs": [
                    {
                        "VehicleLegDetails": {
                            "Summary": {
                                "Overview": {"Distance": 18500, "Duration": 2220}
                            }
                        }
                    }
                ]
            }
        ]
    }
    monkeypatch.setattr(commute, "_get_geo_routes_client", lambda: mock_client)

    ok_res = handler.lambda_handler(
        {
            "requestContext": {"http": {"method": "POST"}},
            "rawPath": "/commute",
            "body": json.dumps(
                {"origin_lat": 22.0700, "origin_lon": 82.1200, "station_code": "BSP"}
            ),
        },
        None,
    )
    assert ok_res["statusCode"] == 200
    body = json.loads(ok_res["body"])
    assert body == {
        "commute_minutes": 37,
        "distance_km": 18.5,
        "source": "AMAZON_LOCATION_TRAFFIC",
        "traffic_aware": True,
    }

    bad_res = handler.lambda_handler(
        {
            "requestContext": {"http": {"method": "POST"}},
            "rawPath": "/commute",
            "body": json.dumps(
                {"origin_lat": 22.0700, "origin_lon": 82.1200, "station_code": "INVALID"}
            ),
        },
        None,
    )
    assert bad_res["statusCode"] == 400
