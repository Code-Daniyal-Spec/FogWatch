"""Pure Python deterministic decision engine for FogWatch.

Zero AWS imports. Evaluates upstream physical station checkpoints,
dynamic road-traffic lead times, telemetry staleness, and Leg 1 -> Leg 2
connection risk during winter fog.
"""

from __future__ import annotations

from typing import Any

STALE_UPDATE_THRESHOLD_MIN = 45
CONNECTION_WATCH_BUFFER_MIN = 20


def _index_stops(stops: list[dict[str, Any]]) -> dict[str, int]:
    """Return a mapping of station code to index in the ordered stop list."""
    if not stops:
        raise ValueError("stops list must not be empty")
    return {stop["code"]: idx for idx, stop in enumerate(stops)}


def find_trigger_station(
    stops: list[dict[str, Any]],
    boarding_code: str,
    road_travel_min: int,
    station_buffer_min: int = 15,
) -> dict[str, Any]:
    """Walk backward from boarding_code to pick the physical trigger station.

    Selects the closest upstream stop whose scheduled rail offset gap to the
    boarding station is >= road_travel_min + station_buffer_min, or the
    earliest stop on the route if the route is shorter than total_lead_min.
    """
    if road_travel_min < 0 or station_buffer_min < 0:
        raise ValueError("road_travel_min and station_buffer_min must be non-negative")

    code_to_idx = _index_stops(stops)
    if boarding_code not in code_to_idx:
        raise ValueError(f"Unknown boarding_code: {boarding_code}")

    boarding_idx = code_to_idx[boarding_code]
    boarding_offset = int(stops[boarding_idx]["offset_min"])
    total_lead_min = int(road_travel_min) + int(station_buffer_min)

    chosen_stop = stops[0]
    rail_gap_min = max(0, boarding_offset - int(chosen_stop["offset_min"]))

    if boarding_idx == 0:
        return {
            "trigger_station": dict(stops[0]),
            "total_lead_min": total_lead_min,
            "rail_gap_min": 0,
        }

    for idx in range(boarding_idx - 1, -1, -1):
        candidate = stops[idx]
        gap = boarding_offset - int(candidate["offset_min"])
        if gap >= total_lead_min:
            chosen_stop = candidate
            rail_gap_min = gap
            break

    return {
        "trigger_station": dict(chosen_stop),
        "total_lead_min": total_lead_min,
        "rail_gap_min": rail_gap_min,
    }


def evaluate_boarding_watch(
    stops: list[dict[str, Any]],
    boarding_code: str,
    road_travel_min: int,
    station_buffer_min: int,
    current_stop_code: str,
    delay_min: int,
    last_update_age_min: int,
) -> dict[str, Any]:
    """Evaluate whether a passenger can stay asleep or must leave now.

    Creeping ETA delays are ignored while the train remains physically
    upstream of the trigger station and telemetry is fresh. Stale feeds
    (>45m) drop confidence to LOW_STALE and trigger a conservative LEAVE_NOW
    safety alert once the worst-case remaining rail time enters total_lead_min.
    """
    code_to_idx = _index_stops(stops)
    if current_stop_code not in code_to_idx:
        raise ValueError(f"Unknown current_stop_code: {current_stop_code}")
    if delay_min < 0 or last_update_age_min < 0:
        raise ValueError("delay_min and last_update_age_min must be non-negative")

    trigger_info = find_trigger_station(
        stops=stops,
        boarding_code=boarding_code,
        road_travel_min=road_travel_min,
        station_buffer_min=station_buffer_min,
    )
    trigger_station = trigger_info["trigger_station"]
    total_lead_min = trigger_info["total_lead_min"]
    rail_gap_min = trigger_info["rail_gap_min"]

    current_idx = code_to_idx[current_stop_code]
    trigger_idx = code_to_idx[trigger_station["code"]]
    boarding_idx = code_to_idx[boarding_code]

    current_offset = int(stops[current_idx]["offset_min"])
    boarding_offset = int(stops[boarding_idx]["offset_min"])

    confidence = (
        "LOW_STALE"
        if last_update_age_min > STALE_UPDATE_THRESHOLD_MIN
        else "HIGH"
    )

    scheduled_remaining_min = max(0, boarding_offset - current_offset)
    # During a stale telemetry window, the train may have progressed unseen.
    worst_case_remaining_min = max(0, scheduled_remaining_min - int(last_update_age_min))

    passed_or_at_trigger = current_idx >= trigger_idx
    stale_safety_breach = (
        confidence == "LOW_STALE" and worst_case_remaining_min <= total_lead_min
    )

    if passed_or_at_trigger or stale_safety_breach:
        state = "LEAVE_NOW"
        should_alert = True
        if passed_or_at_trigger:
            reason = (
                f"Train has reached {stops[current_idx]['name']} ({current_stop_code}), "
                f"at or past physical trigger {trigger_station['name']} ({trigger_station['code']}). "
                f"Leave now for your {total_lead_min}m door-to-platform lead time."
            )
        else:
            reason = (
                f"Telemetry is stale ({last_update_age_min}m old, LOW_STALE) and train could be "
                f"within {worst_case_remaining_min}m of {boarding_code} (<= {total_lead_min}m lead). "
                "Conservative safety wake-up triggered."
            )
    else:
        state = "SLEEP_PROTECTED"
        should_alert = False
        delay_note = (
            f"Creeping +{delay_min}m ETA delay suppressed: "
            if delay_min > 0
            else ""
        )
        if confidence == "LOW_STALE":
            reason = (
                f"{delay_note}Train last reported at {stops[current_idx]['name']} ({current_stop_code}) "
                f"{last_update_age_min}m ago (LOW_STALE), still ~{worst_case_remaining_min}m+ "
                f"upstream of {boarding_code} beyond {trigger_station['name']} ({trigger_station['code']})."
            )
        else:
            reason = (
                f"{delay_note}Train is at {stops[current_idx]['name']} ({current_stop_code}), "
                f"upstream of physical trigger {trigger_station['name']} ({trigger_station['code']}). "
                f"Sleep protected with {rail_gap_min}m trigger gap vs {total_lead_min}m lead."
            )

    return {
        "state": state,
        "confidence": confidence,
        "trigger_station": trigger_station,
        "total_lead_min": total_lead_min,
        "rail_gap_min": rail_gap_min,
        "eta_delay_min": int(delay_min),
        "reason": reason,
        "should_alert": should_alert,
    }


def evaluate_connection_watch(
    leg1_arr_min: int,
    leg2_dep_min: int,
    transfer_min: int,
    delay_min: int,
    last_update_age_min: int,
    fallback_trains: list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate Leg 1 -> Leg 2 transfer safety and rank fallback Leg 2 trains."""
    if transfer_min < 0 or delay_min < 0 or last_update_age_min < 0:
        raise ValueError("transfer_min, delay_min, and last_update_age_min must be non-negative")

    earliest_ready_min = int(leg1_arr_min) + int(delay_min) + int(transfer_min)
    effective_buffer_min = int(leg2_dep_min) - earliest_ready_min
    confidence = (
        "LOW_STALE"
        if last_update_age_min > STALE_UPDATE_THRESHOLD_MIN
        else "HIGH"
    )

    fallbacks: list[dict[str, Any]] = []

    if effective_buffer_min < 0:
        state = "AT_RISK"
        should_alert = True
        viable = [
            {
                **train,
                "wait_min": int(train["dep_min"]) - earliest_ready_min,
            }
            for train in fallback_trains
            if int(train["dep_min"]) >= earliest_ready_min
        ]
        viable.sort(key=lambda t: int(t["dep_min"]))
        fallbacks = viable[:2]
        reason = (
            f"Connection AT RISK: Leg 1 (+{delay_min}m delay) plus {transfer_min}m transfer "
            f"misses Leg 2 by {abs(effective_buffer_min)}m. "
            f"Showing {len(fallbacks)} viable fallback train(s)."
        )
    elif effective_buffer_min < CONNECTION_WATCH_BUFFER_MIN or confidence == "LOW_STALE":
        state = "WATCH"
        should_alert = False
        if confidence == "LOW_STALE" and effective_buffer_min >= CONNECTION_WATCH_BUFFER_MIN:
            reason = (
                f"Connection WATCH: {effective_buffer_min}m nominal buffer, but Leg 1 telemetry is "
                f"{last_update_age_min}m old (LOW_STALE). Monitor closely."
            )
        else:
            reason = (
                f"Connection WATCH: Only {effective_buffer_min}m buffer remains after "
                f"+{delay_min}m delay and {transfer_min}m transfer ({confidence})."
            )
    else:
        state = "SAFE"
        should_alert = False
        reason = (
            f"Connection SAFE: {effective_buffer_min}m buffer remains after +{delay_min}m delay "
            f"and {transfer_min}m transfer with fresh telemetry."
        )

    return {
        "state": state,
        "confidence": confidence,
        "effective_buffer_min": effective_buffer_min,
        "reason": reason,
        "should_alert": should_alert,
        "fallbacks": fallbacks,
    }
