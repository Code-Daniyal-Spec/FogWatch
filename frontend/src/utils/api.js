import corridorsData from '../data/corridors.json';
import { getStationCoordinates } from '../weather';

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const STALE_UPDATE_THRESHOLD_MIN = 45;
const CONNECTION_WATCH_BUFFER_MIN = 20;

const localTripStore = new Map();

export function isRemoteApiConfigured() {
  return Boolean(API_BASE_URL);
}

export function findTriggerStation(stops, boardingCode, roadTravelMin, stationBufferMin = 15) {
  const boardingIdx = stops.findIndex((s) => s.code === boardingCode);
  if (boardingIdx === -1) {
    throw new Error(`Unknown boarding station: ${boardingCode}`);
  }

  const boardingOffset = stops[boardingIdx].offset_min;
  const totalLeadMin = Number(roadTravelMin) + Number(stationBufferMin);

  if (boardingIdx === 0) {
    return {
      trigger_station: { ...stops[0] },
      total_lead_min: totalLeadMin,
      rail_gap_min: 0,
    };
  }

  let chosenStop = stops[0];
  let railGapMin = Math.max(0, boardingOffset - chosenStop.offset_min);

  for (let i = boardingIdx - 1; i >= 0; i -= 1) {
    const candidate = stops[i];
    const gap = boardingOffset - candidate.offset_min;
    if (gap >= totalLeadMin) {
      chosenStop = candidate;
      railGapMin = gap;
      break;
    }
  }

  return {
    trigger_station: { ...chosenStop },
    total_lead_min: totalLeadMin,
    rail_gap_min: railGapMin,
  };
}

export function evaluateBoardingWatch({
  stops,
  boarding_code: boardingCode,
  road_travel_min: roadTravelMin,
  station_buffer_min: stationBufferMin,
  current_stop_code: currentStopCode,
  delay_min: delayMin,
  last_update_age_min: lastUpdateAgeMin,
}) {
  const currentIdx = stops.findIndex((s) => s.code === currentStopCode);
  const boardingIdx = stops.findIndex((s) => s.code === boardingCode);
  if (currentIdx === -1) {
    throw new Error(`Unknown current stop: ${currentStopCode}`);
  }

  const triggerInfo = findTriggerStation(stops, boardingCode, roadTravelMin, stationBufferMin);
  const triggerIdx = stops.findIndex((s) => s.code === triggerInfo.trigger_station.code);

  const confidence = lastUpdateAgeMin > STALE_UPDATE_THRESHOLD_MIN ? 'LOW_STALE' : 'HIGH';
  const scheduledRemaining = Math.max(0, stops[boardingIdx].offset_min - stops[currentIdx].offset_min);
  const worstCaseRemaining = Math.max(0, scheduledRemaining - Number(lastUpdateAgeMin));

  const passedOrAtTrigger = currentIdx >= triggerIdx;
  const staleSafetyBreach = confidence === 'LOW_STALE' && worstCaseRemaining <= triggerInfo.total_lead_min;

  let state = 'SLEEP_PROTECTED';
  let shouldAlert = false;
  let reason = '';

  if (passedOrAtTrigger || staleSafetyBreach) {
    state = 'LEAVE_NOW';
    shouldAlert = true;
    if (passedOrAtTrigger) {
      reason =
        `Train has reached ${stops[currentIdx].name} (${currentStopCode}), at or past physical trigger ` +
        `${triggerInfo.trigger_station.name} (${triggerInfo.trigger_station.code}). ` +
        `Leave now for your ${triggerInfo.total_lead_min}m door-to-platform lead time.`;
    } else {
      reason =
        `Telemetry is stale (${lastUpdateAgeMin}m old, LOW_STALE) and train could be within ` +
        `${worstCaseRemaining}m of ${boardingCode} (<= ${triggerInfo.total_lead_min}m lead). ` +
        `Conservative safety wake-up triggered.`;
    }
  } else {
    const delayNote = delayMin > 0 ? `Creeping +${delayMin}m ETA delay suppressed: ` : '';
    if (confidence === 'LOW_STALE') {
      reason =
        `${delayNote}Train last reported at ${stops[currentIdx].name} (${currentStopCode}) ` +
        `${lastUpdateAgeMin}m ago (LOW_STALE), still ~${worstCaseRemaining}m+ upstream of ${boardingCode} ` +
        `beyond ${triggerInfo.trigger_station.name} (${triggerInfo.trigger_station.code}).`;
    } else {
      reason =
        `${delayNote}Train is at ${stops[currentIdx].name} (${currentStopCode}), upstream of physical ` +
        `trigger ${triggerInfo.trigger_station.name} (${triggerInfo.trigger_station.code}). ` +
        `Sleep protected with ${triggerInfo.rail_gap_min}m trigger gap vs ${triggerInfo.total_lead_min}m lead.`;
    }
  }

  return {
    state,
    confidence,
    trigger_station: triggerInfo.trigger_station,
    total_lead_min: triggerInfo.total_lead_min,
    rail_gap_min: triggerInfo.rail_gap_min,
    eta_delay_min: Number(delayMin),
    reason,
    should_alert: shouldAlert,
  };
}

export function evaluateConnectionWatch({
  leg1_arr_min: leg1ArrMin,
  leg2_dep_min: leg2DepMin,
  transfer_min: transferMin,
  delay_min: delayMin,
  last_update_age_min: lastUpdateAgeMin,
  fallback_trains: fallbackTrains = corridorsData.fallback_trains,
}) {
  const earliestReadyMin = Number(leg1ArrMin) + Number(delayMin) + Number(transferMin);
  const effectiveBufferMin = Number(leg2DepMin) - earliestReadyMin;
  const confidence = lastUpdateAgeMin > STALE_UPDATE_THRESHOLD_MIN ? 'LOW_STALE' : 'HIGH';

  let state = 'SAFE';
  let shouldAlert = false;
  let fallbacks = [];
  let reason = '';

  if (effectiveBufferMin < 0) {
    state = 'AT_RISK';
    shouldAlert = true;
    fallbacks = fallbackTrains
      .filter((t) => t.dep_min >= earliestReadyMin)
      .map((t) => ({ ...t, wait_min: t.dep_min - earliestReadyMin }))
      .sort((a, b) => a.dep_min - b.dep_min)
      .slice(0, 2);
    reason =
      `Connection AT RISK: Leg 1 (+${delayMin}m delay) plus ${transferMin}m transfer ` +
      `misses Leg 2 by ${Math.abs(effectiveBufferMin)}m. Showing ${fallbacks.length} viable fallback train(s).`;
  } else if (effectiveBufferMin < CONNECTION_WATCH_BUFFER_MIN || confidence === 'LOW_STALE') {
    state = 'WATCH';
    reason =
      confidence === 'LOW_STALE' && effectiveBufferMin >= CONNECTION_WATCH_BUFFER_MIN
        ? `Connection WATCH: ${effectiveBufferMin}m nominal buffer, but Leg 1 telemetry is ${lastUpdateAgeMin}m old (LOW_STALE). Monitor closely.`
        : `Connection WATCH: Only ${effectiveBufferMin}m buffer remains after +${delayMin}m delay and ${transferMin}m transfer (${confidence}).`;
  } else {
    reason = `Connection SAFE: ${effectiveBufferMin}m buffer remains after +${delayMin}m delay and ${transferMin}m transfer with fresh telemetry.`;
  }

  return {
    state,
    confidence,
    effective_buffer_min: effectiveBufferMin,
    reason,
    should_alert: shouldAlert,
    fallbacks,
  };
}

function evaluateLocalTrip(trip) {
  if (trip.mode === 'boarding') {
    const corridor = corridorsData.corridors.find((c) => c.id === trip.corridor_id);
    return evaluateBoardingWatch({ ...trip, stops: corridor.stops });
  }
  return evaluateConnectionWatch({ ...trip, fallback_trains: corridorsData.fallback_trains });
}

async function requestJson(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    console.error(`[FogWatch API] Network/CORS failure for ${url}:`, err);
    throw new Error(
      `Unable to reach FogWatch API at ${url}. Check VITE_API_URL, network connectivity, or API Gateway CORS (${err?.message || 'network error'}).`
    );
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const message = errBody.error || `HTTP ${res.status} ${res.statusText || ''}`.trim();
    console.error(`[FogWatch API] Request failed (${res.status}) for ${url}:`, message);
    throw new Error(`FogWatch API error (${res.status}) at ${url}: ${message}`);
  }

  return res.json();
}

export async function createTrip(payload) {
  if (API_BASE_URL) {
    return requestJson(`${API_BASE_URL}/trips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  const tripId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  const trip = {
    tripId,
    feed_status: 'SIMULATED',
    alert_sent: false,
    ...payload,
  };
  const evaluation = evaluateLocalTrip(trip);
  localTripStore.set(tripId, trip);
  return { trip, evaluation, data_source: 'SIMULATED', provider: 'simulator' };
}

export async function getTrip(tripId) {
  if (API_BASE_URL) {
    return requestJson(`${API_BASE_URL}/trips/${encodeURIComponent(tripId)}`);
  }

  const trip = localTripStore.get(tripId);
  if (!trip) {
    throw new Error(`Trip '${tripId}' not found`);
  }
  return {
    trip,
    evaluation: evaluateLocalTrip(trip),
    data_source: 'SIMULATED',
    provider: 'simulator',
  };
}

export async function tickTrip(tripId, patch) {
  if (API_BASE_URL) {
    return requestJson(`${API_BASE_URL}/trips/${encodeURIComponent(tripId)}/tick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  }

  const existing = localTripStore.get(tripId);
  if (!existing) {
    throw new Error(`Trip '${tripId}' not found`);
  }
  const updated = { ...existing, ...patch };
  const evaluation = evaluateLocalTrip(updated);
  const isAlertState = evaluation.state === 'LEAVE_NOW' || evaluation.state === 'AT_RISK';
  let alertTriggeredNow = false;
  if (isAlertState && !updated.alert_sent) {
    updated.alert_sent = true;
    alertTriggeredNow = true;
  }
  localTripStore.set(tripId, updated);
  return {
    trip: updated,
    evaluation,
    data_source: 'SIMULATED',
    provider: 'simulator',
    alert_triggered_now: alertTriggeredNow,
    alert_sent: updated.alert_sent,
  };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return 6371.0088 * c;
}

export async function estimateCommute(originLat, originLon, stationCode) {
  if (API_BASE_URL) {
    return requestJson(`${API_BASE_URL}/commute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin_lat: originLat,
        origin_lon: originLon,
        station_code: stationCode,
      }),
    });
  }

  const target = getStationCoordinates(stationCode);
  const straightKm = haversineKm(originLat, originLon, target.lat, target.lon);
  const roadKm = straightKm * 1.35;
  const rawMin = (roadKm / 32.0) * 60.0;
  const commuteMinutes = Math.max(5, Math.min(240, Math.round(rawMin)));

  return {
    commute_minutes: commuteMinutes,
    distance_km: Number(roadKm.toFixed(1)),
    source: 'HAVERSINE_FALLBACK',
    traffic_aware: false,
  };
}

export async function fetchTrainStatus(trainNumber) {
  const cleaned = String(trainNumber || '').replace(/\D/g, '').slice(0, 5);
  if (API_BASE_URL && cleaned.length === 5) {
    try {
      return await requestJson(`${API_BASE_URL}/trains/${encodeURIComponent(cleaned)}/status`);
    } catch {
      // Fall back below if /trains/{trainNumber}/status is not yet deployed on stack
    }
  }

  const corridor = corridorsData.corridors.find(
    (c) => c.train_number === cleaned || c.id === cleaned
  );
  const sampleStop = corridor?.stops?.[Math.min(2, corridor.stops.length - 1)];
  return {
    train_number: cleaned || '00000',
    current_station_code: sampleStop?.code || 'SRC',
    delay_minutes: 20,
    last_updated_iso: new Date().toISOString(),
    source: 'SIMULATED',
    data_source: 'SIMULATED',
    provider: 'simulator',
  };
}
