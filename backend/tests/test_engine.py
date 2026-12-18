"""Unit tests for the pure Python FogWatch decision engine and corridors."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.engine import (
    evaluate_boarding_watch,
    evaluate_connection_watch,
    find_trigger_station,
)

CORRIDORS_PATH = Path(__file__).resolve().parents[1] / "data" / "corridors.json"


@pytest.fixture(scope="module")
def corridors_data() -> dict:
    with CORRIDORS_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def hijli_stops(corridors_data: dict) -> list[dict]:
    return next(c for c in corridors_data["corridors"] if c["id"] == "12860")["stops"]


@pytest.fixture(scope="module")
def delhi_stops(corridors_data: dict) -> list[dict]:
    return next(c for c in corridors_data["corridors"] if c["id"] == "12310")["stops"]


@pytest.fixture(scope="module")
def fallback_trains(corridors_data: dict) -> list[dict]:
    return corridors_data["fallback_trains"]


class TestFindTriggerStation:
    def test_selects_closest_upstream_stop_meeting_total_lead(self, hijli_stops: list[dict]) -> None:
        # Boarding at HIJ (150m). road=35 + buffer=15 -> total_lead=50m.
        # BCK is 150-115=35m (<50), PKU is 150-96=54m (>=50).
        result = find_trigger_station(hijli_stops, "HIJ", road_travel_min=35, station_buffer_min=15)
        assert result["total_lead_min"] == 50
        assert result["trigger_station"]["code"] == "PKU"
        assert result["rail_gap_min"] == 54

    def test_dynamic_road_traffic_shifts_trigger_upstream(self, delhi_stops: list[dict]) -> None:
        # Boarding at NDLS (310m), buffer=15m.
        # Normal traffic 25m -> lead=40m -> GZB (310-265=45m).
        normal = find_trigger_station(delhi_stops, "NDLS", road_travel_min=25, station_buffer_min=15)
        assert normal["trigger_station"]["code"] == "GZB"
        assert normal["rail_gap_min"] == 45

        # Delhi Fog Rush 75m -> lead=90m -> ALJN (310-195=115m).
        rush = find_trigger_station(delhi_stops, "NDLS", road_travel_min=75, station_buffer_min=15)
        assert rush["trigger_station"]["code"] == "ALJN"
        assert rush["total_lead_min"] == 90
        assert rush["rail_gap_min"] == 115

    def test_falls_back_to_earliest_stop_when_route_shorter_than_lead(self, hijli_stops: list[dict]) -> None:
        # Boarding at SRC (18m from HWH), total_lead=135m > 18m -> falls back to HWH.
        result = find_trigger_station(hijli_stops, "SRC", road_travel_min=120, station_buffer_min=15)
        assert result["trigger_station"]["code"] == "HWH"
        assert result["rail_gap_min"] == 18

    def test_boarding_at_origin_returns_origin_zero_gap(self, hijli_stops: list[dict]) -> None:
        result = find_trigger_station(hijli_stops, "HWH", road_travel_min=30, station_buffer_min=15)
        assert result["trigger_station"]["code"] == "HWH"
        assert result["rail_gap_min"] == 0

    def test_invalid_inputs_raise_value_error(self, hijli_stops: list[dict]) -> None:
        with pytest.raises(ValueError):
            find_trigger_station(hijli_stops, "UNKNOWN", road_travel_min=30)
        with pytest.raises(ValueError):
            find_trigger_station(hijli_stops, "HIJ", road_travel_min=-5)


class TestEvaluateBoardingWatch:
    def test_sleep_protected_suppresses_creeping_eta_delay(self, hijli_stops: list[dict]) -> None:
        # Train still at ULB (upstream of PKU trigger) despite +120m creeping delay.
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="ULB",
            delay_min=120,
            last_update_age_min=10,
        )
        assert result["state"] == "SLEEP_PROTECTED"
        assert result["confidence"] == "HIGH"
        assert result["should_alert"] is False
        assert result["trigger_station"]["code"] == "PKU"
        assert result["eta_delay_min"] == 120
        assert "120m" in result["reason"]

    def test_leave_now_when_train_reaches_trigger_station(self, hijli_stops: list[dict]) -> None:
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="PKU",
            delay_min=150,
            last_update_age_min=5,
        )
        assert result["state"] == "LEAVE_NOW"
        assert result["confidence"] == "HIGH"
        assert result["should_alert"] is True

    def test_leave_now_when_train_passes_trigger_station(self, hijli_stops: list[dict]) -> None:
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="KGP",
            delay_min=90,
            last_update_age_min=5,
        )
        assert result["state"] == "LEAVE_NOW"
        assert result["should_alert"] is True

    def test_stale_telemetry_triggers_conservative_leave_now_within_lead(self, hijli_stops: list[dict]) -> None:
        # Train last seen at MCA (72m from HIJ) 50m ago -> worst-case 22m <= 50m lead.
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="MCA",
            delay_min=30,
            last_update_age_min=50,
        )
        assert result["confidence"] == "LOW_STALE"
        assert result["state"] == "LEAVE_NOW"
        assert result["should_alert"] is True

    def test_stale_telemetry_far_upstream_remains_sleep_protected_with_low_confidence(
        self, hijli_stops: list[dict]
    ) -> None:
        # Train last seen at HWH (150m from HIJ) 46m ago -> worst-case 104m > 50m lead.
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="HWH",
            delay_min=20,
            last_update_age_min=46,
        )
        assert result["confidence"] == "LOW_STALE"
        assert result["state"] == "SLEEP_PROTECTED"
        assert result["should_alert"] is False

    def test_boundary_45_min_update_age_is_still_high_confidence(self, hijli_stops: list[dict]) -> None:
        result = evaluate_boarding_watch(
            stops=hijli_stops,
            boarding_code="HIJ",
            road_travel_min=35,
            station_buffer_min=15,
            current_stop_code="MCA",
            delay_min=0,
            last_update_age_min=45,
        )
        assert result["confidence"] == "HIGH"
        assert result["state"] == "SLEEP_PROTECTED"


class TestEvaluateConnectionWatch:
    def test_safe_state_with_fresh_data_and_large_buffer(self, fallback_trains: list[dict]) -> None:
        # Leg1 arr=330, delay=15, transfer=25 -> ready=370; Leg2 dep=400 -> buffer=30m (>=20).
        result = evaluate_connection_watch(
            leg1_arr_min=330,
            leg2_dep_min=400,
            transfer_min=25,
            delay_min=15,
            last_update_age_min=8,
            fallback_trains=fallback_trains,
        )
        assert result["state"] == "SAFE"
        assert result["confidence"] == "HIGH"
        assert result["effective_buffer_min"] == 30
        assert result["should_alert"] is False
        assert result["fallbacks"] == []

    def test_watch_state_when_buffer_tight_between_0_and_19(self, fallback_trains: list[dict]) -> None:
        # Leg1 arr=330, delay=30, transfer=25 -> ready=385; Leg2 dep=395 -> buffer=10m.
        result = evaluate_connection_watch(
            leg1_arr_min=330,
            leg2_dep_min=395,
            transfer_min=25,
            delay_min=30,
            last_update_age_min=10,
            fallback_trains=fallback_trains,
        )
        assert result["state"] == "WATCH"
        assert result["confidence"] == "HIGH"
        assert result["effective_buffer_min"] == 10
        assert result["should_alert"] is False

    def test_watch_state_when_telemetry_stale_even_with_healthy_buffer(
        self, fallback_trains: list[dict]
    ) -> None:
        result = evaluate_connection_watch(
            leg1_arr_min=330,
            leg2_dep_min=400,
            transfer_min=25,
            delay_min=10,
            last_update_age_min=55,
            fallback_trains=fallback_trains,
        )
        assert result["state"] == "WATCH"
        assert result["confidence"] == "LOW_STALE"
        assert result["effective_buffer_min"] == 35
        assert result["should_alert"] is False

    def test_at_risk_returns_top_2_ranked_fallbacks(self, fallback_trains: list[dict]) -> None:
        # Leg1 arr=330, delay=50, transfer=25 -> ready=405; Leg2 dep=390 -> buffer=-15m.
        # Viable fallbacks from corridors.json (>=405): 12420 (405, wait 0), 12226 (440, wait 35), ...
        result = evaluate_connection_watch(
            leg1_arr_min=330,
            leg2_dep_min=390,
            transfer_min=25,
            delay_min=50,
            last_update_age_min=12,
            fallback_trains=fallback_trains,
        )
        assert result["state"] == "AT_RISK"
        assert result["effective_buffer_min"] == -15
        assert result["should_alert"] is True
        assert len(result["fallbacks"]) == 2
        assert result["fallbacks"][0]["train_number"] == "12420"
        assert result["fallbacks"][0]["wait_min"] == 0
        assert result["fallbacks"][1]["train_number"] == "12226"
        assert result["fallbacks"][1]["wait_min"] == 35

    def test_at_risk_overrides_stale_watch_precedence(self, fallback_trains: list[dict]) -> None:
        result = evaluate_connection_watch(
            leg1_arr_min=330,
            leg2_dep_min=390,
            transfer_min=25,
            delay_min=50,
            last_update_age_min=60,
            fallback_trains=fallback_trains,
        )
        assert result["state"] == "AT_RISK"
        assert result["confidence"] == "LOW_STALE"
        assert result["should_alert"] is True
