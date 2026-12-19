"""Live-traffic commute estimation via Amazon Location Service Routes V2 (geo-routes).

Automatically falls back to Haversine road estimation (1.35x road factor at 32 km/h)
whenever AWS credentials, network, or geo-routes API calls fail.
"""

from __future__ import annotations

import json
import math
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

DATA_PATH = Path(__file__).resolve().parent / "data" / "corridors.json"

MIN_COMMUTE_MINUTES = 5
MAX_COMMUTE_MINUTES = 240
HAVERSINE_ROAD_FACTOR = 1.35
HAVERSINE_SPEED_KMPH = 32.0
EARTH_RADIUS_KM = 6371.0088

_geo_routes_client = None


def _get_geo_routes_client():
    """Return a cached Amazon Location Service Routes V2 (geo-routes) client."""
    global _geo_routes_client
    if _geo_routes_client is None:
        region = os.environ.get("AWS_REGION", "ap-southeast-2")
        _geo_routes_client = boto3.client("geo-routes", region_name=region)
    return _geo_routes_client


@lru_cache(maxsize=1)
def _load_station_coordinates() -> dict[str, list[float]]:
    """Load station [lon, lat] coordinates from corridors.json."""
    with DATA_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    coords = data.get("station_coordinates", {})
    return {k.upper(): [float(v[0]), float(v[1])] for k, v in coords.items()}


def _clamp_minutes(minutes: float) -> int:
    return max(MIN_COMMUTE_MINUTES, min(MAX_COMMUTE_MINUTES, int(round(minutes))))


def _validate_coord(value: Any, name: str, min_val: float, max_val: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} must be a number")
    num = float(value)
    if not math.isfinite(num) or num < min_val or num > max_val:
        raise ValueError(f"{name} must be between {min_val} and {max_val}")
    return num


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in kilometers between two lat/lon points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(d_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_KM * c


def _haversine_fallback(
    origin_lat: float,
    origin_lon: float,
    station_lat: float,
    station_lon: float,
) -> dict[str, Any]:
    straight_km = _haversine_km(origin_lat, origin_lon, station_lat, station_lon)
    road_km = straight_km * HAVERSINE_ROAD_FACTOR
    duration_min = (road_km / HAVERSINE_SPEED_KMPH) * 60.0
    return {
        "commute_minutes": _clamp_minutes(duration_min),
        "distance_km": round(road_km, 1),
        "source": "HAVERSINE_FALLBACK",
        "traffic_aware": False,
    }


def _extract_route_metrics(response: dict[str, Any]) -> tuple[float, float] | None:
    """Extract (distance_meters, duration_seconds) from geo-routes CalculateRoutes output."""
    routes = response.get("Routes")
    if not isinstance(routes, list) or not routes:
        return None

    route = routes[0]
    summary = route.get("Summary")
    if isinstance(summary, dict) and summary.get("Distance") is not None and summary.get("Duration") is not None:
        return float(summary["Distance"]), float(summary["Duration"])

    legs = route.get("Legs")
    if isinstance(legs, list) and legs:
        total_dist = 0.0
        total_dur = 0.0
        found = False
        for leg in legs:
            vehicle = leg.get("VehicleLegDetails", {})
            overview = vehicle.get("Summary", {}).get("Overview", {})
            if overview.get("Distance") is not None and overview.get("Duration") is not None:
                total_dist += float(overview["Distance"])
                total_dur += float(overview["Duration"])
                found = True
        if found:
            return total_dist, total_dur

    return None


def estimate_commute(origin_lat: Any, origin_lon: Any, station_code: Any) -> dict[str, Any]:
    """Estimate live-traffic driving commute to a railway station with Haversine fallback."""
    lat = _validate_coord(origin_lat, "origin_lat", -90.0, 90.0)
    lon = _validate_coord(origin_lon, "origin_lon", -180.0, 180.0)

    if not isinstance(station_code, str) or not station_code.strip():
        raise ValueError("station_code must be a non-empty string")
    code = station_code.strip().upper()

    coords_map = _load_station_coordinates()
    if code not in coords_map:
        raise ValueError(f"Unknown station_code '{code}'")

    station_lon, station_lat = coords_map[code]

    try:
        client = _get_geo_routes_client()
        response = client.calculate_routes(
            Origin=[lon, lat],
            Destination=[station_lon, station_lat],
            TravelMode="Car",
            DepartNow=True,
            Traffic={"Usage": "UseTrafficData"},
        )
        metrics = _extract_route_metrics(response)
        if metrics is not None:
            distance_m, duration_s = metrics
            return {
                "commute_minutes": _clamp_minutes(duration_s / 60.0),
                "distance_km": round(distance_m / 1000.0, 1),
                "source": "AMAZON_LOCATION_TRAFFIC",
                "traffic_aware": True,
            }
    except (ClientError, BotoCoreError, Exception):
        pass

    return _haversine_fallback(lat, lon, station_lat, station_lon)
