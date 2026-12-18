"""AWS Lambda HTTP API & EventBridge handler for FogWatch (ap-southeast-2)."""

from __future__ import annotations

import json
import os
import time
import uuid
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import ClientError

try:
    from engine import evaluate_boarding_watch, evaluate_connection_watch
except ImportError:
    from backend.engine import evaluate_boarding_watch, evaluate_connection_watch

DATA_PATH = Path(__file__).resolve().parent / "data" / "corridors.json"
DEFAULT_TTL_SECONDS = 86400

SERVER_OWNED_FIELDS = frozenset({
    "trigger_station",
    "state",
    "should_alert",
    "confidence",
    "effective_buffer_min",
    "alert_sent",
    "tripId",
})

CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
}

_dynamodb_table = None
_sns_client = None


def _get_table():
    """Return a cached DynamoDB Table resource."""
    global _dynamodb_table
    if _dynamodb_table is None:
        table_name = os.environ.get("TRIPS_TABLE_NAME", "fogwatch-trips")
        _dynamodb_table = boto3.resource("dynamodb").Table(table_name)
    return _dynamodb_table


def _get_sns_client():
    """Return a cached SNS client."""
    global _sns_client
    if _sns_client is None:
        _sns_client = boto3.client("sns")
    return _sns_client


@lru_cache(maxsize=1)
def _load_corridors_data() -> dict[str, Any]:
    """Load static simulated corridors and fallback trains from disk."""
    with DATA_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _find_corridor(corridor_id: str) -> dict[str, Any] | None:
    """Look up a train corridor by id or train_number."""
    data = _load_corridors_data()
    for corridor in data.get("corridors", []):
        if corridor["id"] == corridor_id or corridor["train_number"] == corridor_id:
            return corridor
    return None


def _to_json_safe(value: Any) -> Any:
    """Convert DynamoDB Decimal values recursively to int or float for JSON."""
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {k: _to_json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_json_safe(v) for v in value]
    return value


def _to_ddb_safe(value: Any) -> Any:
    """Convert float values recursively to Decimal for DynamoDB resource writes."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: _to_ddb_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_ddb_safe(v) for v in value]
    return value


def _response(status_code: int, body: dict[str, Any] | None = None) -> dict[str, Any]:
    """Format an HTTP API Gateway v2 JSON response with CORS headers."""
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": "" if body is None else json.dumps(_to_json_safe(body)),
    }


def _parse_body(event: dict[str, Any]) -> dict[str, Any]:
    """Decode JSON request body safely, rejecting non-object payloads."""
    raw = event.get("body")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON body: {exc.msg}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


def _reject_server_owned_fields(body: dict[str, Any]) -> None:
    """Reject client tampering attempts that supply server-computed fields."""
    forbidden = sorted(SERVER_OWNED_FIELDS.intersection(body.keys()))
    if forbidden:
        raise ValueError(
            f"Client-supplied server-owned fields are not permitted: {', '.join(forbidden)}"
        )


def _require_int_range(value: Any, field_name: str, min_val: int, max_val: int) -> int:
    """Validate that value is a non-boolean integer within [min_val, max_val]."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{field_name} must be an integer")
    if value < min_val or value > max_val:
        raise ValueError(f"{field_name} must be between {min_val} and {max_val}")
    return value


def _require_station_code(corridor: dict[str, Any], code: Any, field_name: str) -> str:
    """Validate that station code is a string present in the corridor stop list."""
    if not isinstance(code, str) or not code.strip():
        raise ValueError(f"{field_name} must be a valid station code string")
    normalized = code.strip().upper()
    valid_codes = {stop["code"] for stop in corridor.get("stops", [])}
    if normalized not in valid_codes:
        raise ValueError(
            f"Unknown {field_name} '{normalized}' for corridor '{corridor['id']}'"
        )
    return normalized


def _evaluate_trip_item(trip: dict[str, Any]) -> dict[str, Any]:
    """Run pure engine evaluation against a stored or incoming trip record."""
    mode = trip["mode"]
    data = _load_corridors_data()

    if mode == "boarding":
        corridor = _find_corridor(trip["corridor_id"])
        if corridor is None:
            raise ValueError(f"Unknown corridor_id: {trip['corridor_id']}")
        return evaluate_boarding_watch(
            stops=corridor["stops"],
            boarding_code=trip["boarding_code"],
            road_travel_min=int(trip["road_travel_min"]),
            station_buffer_min=int(trip["station_buffer_min"]),
            current_stop_code=trip["current_stop_code"],
            delay_min=int(trip["delay_min"]),
            last_update_age_min=int(trip["last_update_age_min"]),
        )

    if mode == "connection":
        return evaluate_connection_watch(
            leg1_arr_min=int(trip["leg1_arr_min"]),
            leg2_dep_min=int(trip["leg2_dep_min"]),
            transfer_min=int(trip["transfer_min"]),
            delay_min=int(trip["delay_min"]),
            last_update_age_min=int(trip["last_update_age_min"]),
            fallback_trains=data.get("fallback_trains", []),
        )

    raise ValueError(f"Unsupported mode: {mode}")


def _publish_alert(trip: dict[str, Any], evaluation: dict[str, Any]) -> bool:
    """Publish an SNS alert when FOGWATCH_ALERTS_TOPIC_ARN is configured."""
    topic_arn = os.environ.get("FOGWATCH_ALERTS_TOPIC_ARN", "").strip()
    if not topic_arn:
        return False

    subject = f"FogWatch {evaluation['state']} Alert ({trip['tripId']})"
    payload = {
        "tripId": trip["tripId"],
        "mode": trip["mode"],
        "feed_status": "SIMULATED",
        "state": evaluation["state"],
        "confidence": evaluation["confidence"],
        "reason": evaluation["reason"],
    }
    _get_sns_client().publish(
        TopicArn=topic_arn,
        Subject=subject[:100],
        Message=json.dumps(_to_json_safe(payload)),
    )
    return True


def _handle_create_trip(body: dict[str, Any]) -> dict[str, Any]:
    """Create a Boarding or Connection watch in DynamoDB and evaluate it."""
    _reject_server_owned_fields(body)

    mode = body.get("mode")
    if mode not in ("boarding", "connection"):
        return _response(400, {"error": "mode must be 'boarding' or 'connection'"})

    now_epoch = int(time.time())
    trip_id = str(uuid.uuid4())

    if mode == "boarding":
        corridor_id = str(body.get("corridor_id", "12860"))
        corridor = _find_corridor(corridor_id)
        if corridor is None:
            return _response(400, {"error": f"Unknown corridor_id: {corridor_id}"})

        stops = corridor["stops"]
        boarding_code = _require_station_code(
            corridor,
            body.get("boarding_code", corridor["default_boarding_code"]),
            "boarding_code",
        )
        current_stop_code = _require_station_code(
            corridor,
            body.get("current_stop_code", stops[0]["code"]),
            "current_stop_code",
        )
        road_travel_min = _require_int_range(
            body.get("road_travel_min", 35), "road_travel_min", 15, 180
        )
        station_buffer_min = _require_int_range(
            body.get("station_buffer_min", 15), "station_buffer_min", 5, 60
        )
        delay_min = _require_int_range(body.get("delay_min", 0), "delay_min", 0, 720)
        last_update_age_min = _require_int_range(
            body.get("last_update_age_min", 5), "last_update_age_min", 0, 1440
        )

        trip: dict[str, Any] = {
            "tripId": trip_id,
            "mode": "boarding",
            "feed_status": "SIMULATED",
            "corridor_id": corridor["id"],
            "boarding_code": boarding_code,
            "road_travel_min": road_travel_min,
            "station_buffer_min": station_buffer_min,
            "current_stop_code": current_stop_code,
            "delay_min": delay_min,
            "last_update_age_min": last_update_age_min,
            "alert_sent": False,
            "created_at": now_epoch,
            "updated_at": now_epoch,
            "ttl": now_epoch + DEFAULT_TTL_SECONDS,
        }
    else:
        leg1_arr_min = _require_int_range(
            body.get("leg1_arr_min", 330), "leg1_arr_min", 0, 2880
        )
        leg2_dep_min = _require_int_range(
            body.get("leg2_dep_min", 390), "leg2_dep_min", 0, 2880
        )
        transfer_min = _require_int_range(
            body.get("transfer_min", 25), "transfer_min", 5, 180
        )
        delay_min = _require_int_range(body.get("delay_min", 10), "delay_min", 0, 720)
        last_update_age_min = _require_int_range(
            body.get("last_update_age_min", 5), "last_update_age_min", 0, 1440
        )

        trip = {
            "tripId": trip_id,
            "mode": "connection",
            "feed_status": "SIMULATED",
            "leg1_arr_min": leg1_arr_min,
            "leg2_dep_min": leg2_dep_min,
            "transfer_min": transfer_min,
            "delay_min": delay_min,
            "last_update_age_min": last_update_age_min,
            "alert_sent": False,
            "created_at": now_epoch,
            "updated_at": now_epoch,
            "ttl": now_epoch + DEFAULT_TTL_SECONDS,
        }

    evaluation = _evaluate_trip_item(trip)
    trip["last_evaluation"] = evaluation

    _get_table().put_item(Item=_to_ddb_safe(trip))
    return _response(201, {"trip": trip, "evaluation": evaluation})


def _handle_get_trip(trip_id: str) -> dict[str, Any]:
    """Fetch a trip from DynamoDB and recompute its current evaluation."""
    if not trip_id or not trip_id.strip():
        return _response(400, {"error": "Missing tripId"})

    result = _get_table().get_item(Key={"tripId": trip_id})
    item = result.get("Item")
    if not item:
        return _response(404, {"error": f"Trip '{trip_id}' not found"})

    trip = _to_json_safe(item)
    evaluation = _evaluate_trip_item(trip)
    return _response(200, {"trip": trip, "evaluation": evaluation})


def _handle_tick_trip(trip_id: str, body: dict[str, Any]) -> dict[str, Any]:
    """Apply validated simulated telemetry updates, persist, and deduplicate SNS alerts."""
    _reject_server_owned_fields(body)

    table = _get_table()
    result = table.get_item(Key={"tripId": trip_id})
    item = result.get("Item")
    if not item:
        return _response(404, {"error": f"Trip '{trip_id}' not found"})

    trip = _to_json_safe(item)
    mode = trip["mode"]

    if mode == "boarding":
        corridor = _find_corridor(trip["corridor_id"])
        if corridor is None:
            return _response(400, {"error": f"Unknown corridor_id: {trip['corridor_id']}"})

        if "boarding_code" in body and body["boarding_code"] is not None:
            trip["boarding_code"] = _require_station_code(
                corridor, body["boarding_code"], "boarding_code"
            )
        if "current_stop_code" in body and body["current_stop_code"] is not None:
            trip["current_stop_code"] = _require_station_code(
                corridor, body["current_stop_code"], "current_stop_code"
            )
        if "road_travel_min" in body and body["road_travel_min"] is not None:
            trip["road_travel_min"] = _require_int_range(
                body["road_travel_min"], "road_travel_min", 15, 180
            )
        if "station_buffer_min" in body and body["station_buffer_min"] is not None:
            trip["station_buffer_min"] = _require_int_range(
                body["station_buffer_min"], "station_buffer_min", 5, 60
            )
        if "delay_min" in body and body["delay_min"] is not None:
            trip["delay_min"] = _require_int_range(body["delay_min"], "delay_min", 0, 720)
        if "last_update_age_min" in body and body["last_update_age_min"] is not None:
            trip["last_update_age_min"] = _require_int_range(
                body["last_update_age_min"], "last_update_age_min", 0, 1440
            )
    else:
        if "leg1_arr_min" in body and body["leg1_arr_min"] is not None:
            trip["leg1_arr_min"] = _require_int_range(
                body["leg1_arr_min"], "leg1_arr_min", 0, 2880
            )
        if "leg2_dep_min" in body and body["leg2_dep_min"] is not None:
            trip["leg2_dep_min"] = _require_int_range(
                body["leg2_dep_min"], "leg2_dep_min", 0, 2880
            )
        if "transfer_min" in body and body["transfer_min"] is not None:
            trip["transfer_min"] = _require_int_range(
                body["transfer_min"], "transfer_min", 5, 180
            )
        if "delay_min" in body and body["delay_min"] is not None:
            trip["delay_min"] = _require_int_range(body["delay_min"], "delay_min", 0, 720)
        if "last_update_age_min" in body and body["last_update_age_min"] is not None:
            trip["last_update_age_min"] = _require_int_range(
                body["last_update_age_min"], "last_update_age_min", 0, 1440
            )

    evaluation = _evaluate_trip_item(trip)
    is_alert_state = evaluation["state"] in ("LEAVE_NOW", "AT_RISK")
    already_sent = bool(trip.get("alert_sent", False))

    alert_triggered_now = False
    if is_alert_state and not already_sent:
        _publish_alert(trip, evaluation)
        trip["alert_sent"] = True
        alert_triggered_now = True

    trip["updated_at"] = int(time.time())
    trip["last_evaluation"] = evaluation

    table.put_item(Item=_to_ddb_safe(trip))
    return _response(
        200,
        {
            "trip": trip,
            "evaluation": evaluation,
            "alert_triggered_now": alert_triggered_now,
            "alert_sent": trip["alert_sent"],
        },
    )


def _handle_scheduled_check() -> dict[str, Any]:
    """Handle EventBridge scheduled sweeps over active trips."""
    table = _get_table()
    dynamodb_client = table.meta.client
    paginator = dynamodb_client.get_paginator("scan")

    checked = 0
    alerts_sent = 0
    for page in paginator.paginate(TableName=table.name):
        for raw_item in page.get("Items", []):
            trip = _to_json_safe(raw_item)
            if "mode" not in trip:
                continue
            checked += 1
            evaluation = _evaluate_trip_item(trip)
            if evaluation["state"] in ("LEAVE_NOW", "AT_RISK") and not trip.get("alert_sent", False):
                _publish_alert(trip, evaluation)
                trip["alert_sent"] = True
                trip["last_evaluation"] = evaluation
                trip["updated_at"] = int(time.time())
                table.put_item(Item=_to_ddb_safe(trip))
                alerts_sent += 1

    return {"status": "ok", "checked": checked, "alerts_sent": alerts_sent}


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """Entry point for API Gateway HTTP API v2 and EventBridge schedule events.

    URL query parameters are intentionally ignored; DynamoDB is the sole
    source of truth for persisted trips and evaluations.
    """
    if event.get("source") == "aws.events" or "detail-type" in event:
        try:
            return _handle_scheduled_check()
        except ClientError as exc:
            return {"status": "error", "error": str(exc)}

    http_ctx = event.get("requestContext", {}).get("http", {})
    method = http_ctx.get("method") or event.get("httpMethod", "")
    raw_path = event.get("rawPath") or event.get("path", "")
    path_params = event.get("pathParameters") or {}

    if method == "OPTIONS":
        return _response(204)

    try:
        if method == "POST" and raw_path.rstrip("/") == "/trips":
            body = _parse_body(event)
            return _handle_create_trip(body)

        if method == "GET" and raw_path.startswith("/trips/"):
            trip_id = path_params.get("tripId") or raw_path.rstrip("/").split("/")[-1]
            return _handle_get_trip(trip_id)

        if method == "POST" and raw_path.startswith("/trips/") and raw_path.rstrip("/").endswith("/tick"):
            parts = [p for p in raw_path.split("/") if p]
            trip_id = path_params.get("tripId") or (parts[1] if len(parts) >= 3 else "")
            if not trip_id:
                return _response(400, {"error": "Missing tripId in path"})
            body = _parse_body(event)
            return _handle_tick_trip(trip_id, body)

        return _response(404, {"error": f"Route not found: {method} {raw_path}"})
    except ValueError as exc:
        return _response(400, {"error": str(exc)})
    except ClientError as exc:
        return _response(500, {"error": f"AWS service error: {exc.response['Error']['Code']}"})
