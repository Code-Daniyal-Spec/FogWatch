import React, { useEffect, useMemo, useRef, useState } from 'react';
import corridorsData from '../data/corridors.json';
import {
  createTrip,
  estimateCommute,
  evaluateBoardingWatch,
  getTrip,
  isRemoteApiConfigured,
  tickTrip,
} from '../utils/api';
import AlertChannelCard, { speakAlertText } from './AlertChannelCard';
import DemoControls from './DemoControls';
import LiveWeatherPill from './LiveWeatherPill';
import {
  formatDataSourceLabel,
  formatStatusLabel,
  getDataSourceStyle,
} from '../utils/statusLabels';

function formatClockWithDelay(hhmm, delayMin) {
  if (!hhmm) return '--:--';
  const [hStr, mStr] = hhmm.split(':');
  const total = (Number(hStr) * 60 + Number(mStr) + Number(delayMin)) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export default function BoardingWatch({
  voiceEnabled,
  onToggleVoice,
  pendingPreset,
  onConsumePreset,
  onSwitchToConnectionPreset,
}) {
  const corridors = corridorsData.corridors;

  const [corridorId, setCorridorId] = useState('12860');
  const corridor = useMemo(
    () => corridors.find((c) => c.id === corridorId) || corridors[0],
    [corridors, corridorId]
  );

  const [boardingCode, setBoardingCode] = useState(corridor.default_boarding_code);
  const [roadTravelMin, setRoadTravelMin] = useState(35);
  const [stationBufferMin, setStationBufferMin] = useState(15);
  const [currentStopCode, setCurrentStopCode] = useState(corridor.stops[2].code);
  const [delayMin, setDelayMin] = useState(30);
  const [lastUpdateAgeMin, setLastUpdateAgeMin] = useState(6);

  const [tripId, setTripId] = useState(null);
  const [dataSource, setDataSource] = useState('SIMULATED');
  const [providerName, setProviderName] = useState('simulator');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [commuteEstimate, setCommuteEstimate] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [alertSent, setAlertSent] = useState(false);
  const [alertBannerNotice, setAlertBannerNotice] = useState('');
  const [isAnimating, setIsAnimating] = useState(false);
  const [activePreset, setActivePreset] = useState('');
  const [statusNote, setStatusNote] = useState('');

  const timersRef = useRef([]);
  const prevEvalStateRef = useRef(null);

  const clearTimers = () => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
    setIsAnimating(false);
  };

  useEffect(() => () => clearTimers(), []);

  const evaluation = useMemo(() => {
    const safeBoarding = corridor.stops.some((s) => s.code === boardingCode)
      ? boardingCode
      : corridor.default_boarding_code;
    const safeCurrent = corridor.stops.some((s) => s.code === currentStopCode)
      ? currentStopCode
      : corridor.stops[0].code;

    return evaluateBoardingWatch({
      stops: corridor.stops,
      boarding_code: safeBoarding,
      road_travel_min: roadTravelMin,
      station_buffer_min: stationBufferMin,
      current_stop_code: safeCurrent,
      delay_min: delayMin,
      last_update_age_min: lastUpdateAgeMin,
    });
  }, [
    corridor,
    boardingCode,
    roadTravelMin,
    stationBufferMin,
    currentStopCode,
    delayMin,
    lastUpdateAgeMin,
  ]);

  const currentIdx = corridor.stops.findIndex((s) => s.code === currentStopCode);
  const boardingIdx = corridor.stops.findIndex((s) => s.code === boardingCode);
  const triggerIdx = corridor.stops.findIndex((s) => s.code === evaluation.trigger_station.code);
  const boardingStop = corridor.stops[boardingIdx] || corridor.stops[0];

  // Auto-speak when transitioning into LEAVE_NOW
  useEffect(() => {
    const prev = prevEvalStateRef.current;
    prevEvalStateRef.current = evaluation.state;
    if (voiceEnabled && prev && prev !== 'LEAVE_NOW' && evaluation.state === 'LEAVE_NOW') {
      speakAlertText(
        `FogWatch alert. Leave now for ${boardingStop.name}. Train has reached ${evaluation.trigger_station.name}.`
      );
    }
  }, [evaluation.state, evaluation.trigger_station.name, boardingStop.name, voiceEnabled]);

  const syncTripState = async (overrideParams = {}) => {
    const activeCorridorId = overrideParams.corridorId ?? corridor.id;
    const createPayload = {
      mode: 'boarding',
      corridor_id: activeCorridorId,
      boarding_code: overrideParams.boardingCode ?? boardingCode,
      road_travel_min: overrideParams.roadTravelMin ?? roadTravelMin,
      station_buffer_min: overrideParams.stationBufferMin ?? stationBufferMin,
      current_stop_code: overrideParams.currentStopCode ?? currentStopCode,
      delay_min: overrideParams.delayMin ?? delayMin,
      last_update_age_min: overrideParams.lastUpdateAgeMin ?? lastUpdateAgeMin,
    };

    const tickPatch = {
      boarding_code: createPayload.boarding_code,
      road_travel_min: createPayload.road_travel_min,
      station_buffer_min: createPayload.station_buffer_min,
      current_stop_code: createPayload.current_stop_code,
      delay_min: createPayload.delay_min,
      last_update_age_min: createPayload.last_update_age_min,
    };

    try {
      if (!tripId || overrideParams.forceNewTrip) {
        const created = await createTrip(createPayload);
        setTripId(created.trip.tripId);
        setDataSource(created.data_source || created.trip?.data_source || 'SIMULATED');
        setProviderName(created.provider || created.trip?.provider || 'simulator');
        setAlertSent(Boolean(created.trip.alert_sent));
        setAlertBannerNotice('');
      } else {
        const ticked = await tickTrip(tripId, tickPatch);
        setDataSource(ticked.data_source || ticked.trip?.data_source || 'SIMULATED');
        setProviderName(ticked.provider || ticked.trip?.provider || 'simulator');
        setAlertSent(Boolean(ticked.alert_sent));
        if (ticked.alert_triggered_now) {
          setAlertBannerNotice(
            'SNS alert dispatched on first transition into LEAVE_NOW (deduplicated).'
          );
        }
      }
    } catch (err) {
      setStatusNote(err.message);
    }
  };

  useEffect(() => {
    syncTripState({ forceNewTrip: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corridor.id]);

  const handleRunHijliDemo = () => {
    clearTimers();
    setActivePreset('hijli');
    setCorridorId('12860');
    setBoardingCode('HIJ');
    setRoadTravelMin(35);
    setStationBufferMin(15);
    setLastUpdateAgeMin(5);
    setIsAnimating(true);
    setAlertBannerNotice('');

    const steps = [
      {
        stop: 'SRC',
        delay: 30,
        note: '02:00 AM: Railway ETA slips +30m (03:00 AM). Train at Santragachi — SLEEP_PROTECTED.',
      },
      {
        stop: 'ULB',
        delay: 75,
        note: '02:45 AM: Fog deepens, ETA creeps +75m (03:45 AM). Train at Uluberia — SLEEP_PROTECTED.',
      },
      {
        stop: 'BZN',
        delay: 120,
        note: '03:15 AM: ETA creeps +120m (04:30 AM). Train at Bagnan — still upstream of PKU trigger.',
      },
      {
        stop: 'MCA',
        delay: 150,
        note: '03:45 AM: ETA hits 05:00 AM (+150m). Train at Mecheda — SLEEP_PROTECTED until PKU.',
      },
      {
        stop: 'PKU',
        delay: 150,
        note: '04:06 AM: Train reached Panskura (PKU) checkpoint (54m gap >= 50m lead) → LEAVE_NOW.',
      },
    ];

    const applyStep = async (step, isFirst) => {
      setCurrentStopCode(step.stop);
      setDelayMin(step.delay);
      setStatusNote(step.note);
      await syncTripState({
        forceNewTrip: isFirst,
        corridorId: '12860',
        boardingCode: 'HIJ',
        roadTravelMin: 35,
        stationBufferMin: 15,
        currentStopCode: step.stop,
        delayMin: step.delay,
        lastUpdateAgeMin: 5,
      });
    };

    applyStep(steps[0], true);
    steps.slice(1).forEach((step, idx) => {
      const id = setTimeout(() => {
        applyStep(step, false);
        if (idx === steps.length - 2) {
          setIsAnimating(false);
        }
      }, (idx + 1) * 1400);
      timersRef.current.push(id);
    });
  };

  const handleRunDelhiRushDemo = () => {
    clearTimers();
    setActivePreset('delhi');
    setCorridorId('12310');
    setBoardingCode('NDLS');
    setRoadTravelMin(25);
    setStationBufferMin(15);
    setCurrentStopCode('TDL');
    setDelayMin(35);
    setLastUpdateAgeMin(6);
    setStatusNote(
      'Starting at 25m road commute: Trigger Station is Ghaziabad (GZB, 45m rail gap).'
    );

    syncTripState({
      forceNewTrip: true,
      corridorId: '12310',
      boardingCode: 'NDLS',
      roadTravelMin: 25,
      stationBufferMin: 15,
      currentStopCode: 'TDL',
      delayMin: 35,
      lastUpdateAgeMin: 6,
    });

    const id = setTimeout(() => {
      setRoadTravelMin(75);
      setStatusNote(
        'Delhi Fog Rush: Commute snapped 25m → 75m (90m lead). Trigger jumped upstream GZB → Aligarh (ALJN).'
      );
      syncTripState({
        corridorId: '12310',
        boardingCode: 'NDLS',
        roadTravelMin: 75,
        stationBufferMin: 15,
        currentStopCode: 'TDL',
        delayMin: 35,
        lastUpdateAgeMin: 6,
      });
    }, 850);
    timersRef.current.push(id);
  };

  const handleSelectTrainPreset = (preset) => {
    clearTimers();
    setActivePreset('');
    setCorridorId(preset.corridor_id);
    setBoardingCode(preset.boarding_code);
    setCurrentStopCode(preset.current_stop_code);
    setRoadTravelMin(preset.road_travel_min);
    setStationBufferMin(preset.station_buffer_min);
    setDelayMin(preset.delay_min);
    setLastUpdateAgeMin(6);
    setAlertBannerNotice('');
    setStatusNote(`Loaded ${preset.train_number} ${preset.name} (${preset.route}).`);

    syncTripState({
      forceNewTrip: true,
      corridorId: preset.corridor_id,
      boardingCode: preset.boarding_code,
      currentStopCode: preset.current_stop_code,
      roadTravelMin: preset.road_travel_min,
      stationBufferMin: preset.station_buffer_min,
      delayMin: preset.delay_min,
      lastUpdateAgeMin: 6,
    });
  };

  const handleRefreshLive = async () => {
    if (!tripId || isRefreshing) return;
    setIsRefreshing(true);
    try {
      const refreshed = await getTrip(tripId);
      const nextSource = refreshed.data_source || refreshed.trip?.data_source || 'SIMULATED';
      const nextProvider = refreshed.provider || refreshed.trip?.provider || 'simulator';
      setDataSource(nextSource);
      setProviderName(nextProvider);
      if (refreshed.trip?.current_stop_code) {
        setCurrentStopCode(refreshed.trip.current_stop_code);
      }
      if (typeof refreshed.trip?.delay_min === 'number') {
        setDelayMin(refreshed.trip.delay_min);
      }
      if (typeof refreshed.trip?.last_update_age_min === 'number') {
        setLastUpdateAgeMin(refreshed.trip.last_update_age_min);
      }
      setStatusNote(
        `Refreshed train ${corridor.train_number} via ${formatDataSourceLabel(nextSource)} (${nextProvider}).`
      );
    } catch (err) {
      setStatusNote(err.message);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!pendingPreset) return;
    if (pendingPreset.name === 'hijli') {
      handleRunHijliDemo();
      onConsumePreset();
    } else if (pendingPreset.name === 'delhi') {
      handleRunDelhiRushDemo();
      onConsumePreset();
    } else if (pendingPreset.name === 'train_preset' && pendingPreset.payload) {
      handleSelectTrainPreset(pendingPreset.payload);
      onConsumePreset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPreset]);

  const handleUseMyLocation = () => {
    setLocationError('');
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError('Geolocation is not supported by this browser. Use the slider below.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const result = await estimateCommute(
            pos.coords.latitude,
            pos.coords.longitude,
            boardingCode
          );
          clearTimers();
          setActivePreset('');
          const sliderVal = Math.max(15, Math.min(120, Number(result.commute_minutes) || 35));
          setRoadTravelMin(sliderVal);
          setCommuteEstimate(result);
          setStatusNote(
            result.traffic_aware
              ? `Live traffic commute to ${boardingStop.name}: ${result.distance_km} km (${result.commute_minutes} min).`
              : `Estimated commute to ${boardingStop.name}: ~${result.distance_km} km (~${result.commute_minutes} min fallback).`
          );
          await syncTripState({ roadTravelMin: sliderVal });
        } catch (err) {
          setLocationError(
            err?.message || 'Unable to estimate commute right now. Use the slider below.'
          );
        } finally {
          setIsLocating(false);
        }
      },
      (err) => {
        setIsLocating(false);
        if (err.code === 1) {
          setLocationError('Location permission denied — adjust commute manually.');
        } else if (err.code === 3) {
          setLocationError('Location request timed out — adjust commute manually.');
        } else {
          setLocationError('Location unavailable — adjust commute manually.');
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleCorridorChange = (nextId) => {
    clearTimers();
    setActivePreset('');
    setCommuteEstimate(null);
    setLocationError('');
    const next = corridors.find((c) => c.id === nextId) || corridors[0];
    setCorridorId(next.id);
    setBoardingCode(next.default_boarding_code);
    setCurrentStopCode(next.stops[1]?.code || next.stops[0].code);
    setDelayMin(15);
    setLastUpdateAgeMin(6);
    setStatusNote('');
  };

  const handleAdvanceStop = () => {
    if (currentIdx < corridor.stops.length - 1) {
      setActivePreset('');
      const nextCode = corridor.stops[currentIdx + 1].code;
      setCurrentStopCode(nextCode);
      setStatusNote(
        `Simulated train moved to ${corridor.stops[currentIdx + 1].name} (${nextCode}).`
      );
      syncTripState({ currentStopCode: nextCode });
    }
  };

  const handleAddDelay = () => {
    setActivePreset('');
    const nextDelay = Math.min(720, delayMin + 30);
    setDelayMin(nextDelay);
    setStatusNote(`Simulated railway ETA crept +30m (now +${nextDelay}m).`);
    syncTripState({ delayMin: nextDelay });
  };

  const handleToggleStale = () => {
    setActivePreset('');
    const nextAge = lastUpdateAgeMin > 45 ? 4 : 52;
    setLastUpdateAgeMin(nextAge);
    setStatusNote(
      nextAge > 45
        ? 'Telemetry blackout simulated: last update 52m ago (LOW_STALE).'
        : 'Fresh telemetry restored (4m ago).'
    );
    syncTripState({ lastUpdateAgeMin: nextAge });
  };

  const handleReset = () => {
    clearTimers();
    setActivePreset('');
    const initialStop = corridor.stops[2]?.code || corridor.stops[0].code;
    setCurrentStopCode(initialStop);
    setDelayMin(30);
    setLastUpdateAgeMin(6);
    setRoadTravelMin(35);
    setStationBufferMin(15);
    setStatusNote('');
    setAlertBannerNotice('');
    syncTripState({
      forceNewTrip: true,
      currentStopCode: initialStop,
      delayMin: 30,
      lastUpdateAgeMin: 6,
      roadTravelMin: 35,
      stationBufferMin: 15,
    });
  };

  const isLeaveNow = evaluation.state === 'LEAVE_NOW';
  const isStale = evaluation.confidence === 'LOW_STALE';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: 1. Trip & Alerts */}
        <div className="space-y-5 lg:col-span-4">
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-5">
            <div className="mb-4 flex items-center justify-between border-b border-[#E2E4E0] pb-3">
              <h2 className="text-sm font-bold text-[#141E22]">1. Trip &amp; Alerts</h2>
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                SIMULATED
              </span>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="corridor-select"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                >
                  Train Corridor
                </label>
                <select
                  id="corridor-select"
                  value={corridor.id}
                  onChange={(e) => handleCorridorChange(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2.5 text-sm font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                >
                  {corridors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.train_number} — {c.train_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="boarding-select"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                >
                  Boarding Station
                </label>
                <select
                  id="boarding-select"
                  value={boardingCode}
                  onChange={(e) => {
                    clearTimers();
                    setActivePreset('');
                    setCommuteEstimate(null);
                    setLocationError('');
                    setBoardingCode(e.target.value);
                    syncTripState({ boardingCode: e.target.value });
                  }}
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2.5 text-sm font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                >
                  {corridor.stops.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code}) — Sched {s.scheduled_time}
                    </option>
                  ))}
                </select>
              </div>

              <div className="border-t border-[#E2E4E0] pt-4">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[#526066]">
                    Commute Travel Time
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleUseMyLocation}
                      disabled={isLocating}
                      className="whitespace-nowrap rounded-md border border-[#E2E4E0] bg-[#F7F7F4] px-2 py-0.5 text-[11px] font-semibold text-[#141E22] transition hover:bg-[#ECEEE9] disabled:opacity-50"
                    >
                      {isLocating ? 'Locating...' : 'Use My Location (Live Traffic)'}
                    </button>
                    <span className="font-mono text-sm font-bold text-[#141E22]">
                      {roadTravelMin} min
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={15}
                  max={120}
                  step={1}
                  value={roadTravelMin}
                  onChange={(e) => {
                    clearTimers();
                    setActivePreset('');
                    setCommuteEstimate(null);
                    setRoadTravelMin(Number(e.target.value));
                  }}
                  onMouseUp={() => syncTripState()}
                  onTouchEnd={() => syncTripState()}
                  className="w-full cursor-pointer"
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] text-[#526066]">
                  <span>15m Clear</span>
                  <span>75m Fog Rush</span>
                  <span>120m</span>
                </div>
                {commuteEstimate && (
                  <div className="mt-2">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        commuteEstimate.traffic_aware
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#526066]'
                      }`}
                    >
                      {commuteEstimate.traffic_aware
                        ? `${commuteEstimate.distance_km} km · ${commuteEstimate.commute_minutes} min (Live Traffic)`
                        : `~${commuteEstimate.distance_km} km · ~${commuteEstimate.commute_minutes} min (Est. Fallback)`}
                    </span>
                  </div>
                )}
                {locationError && (
                  <p className="mt-1.5 text-xs text-amber-800">{locationError}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[#526066]">
                    Station Buffer
                  </span>
                  <span className="font-mono text-sm font-bold text-[#141E22]">
                    {stationBufferMin} min
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={30}
                  step={5}
                  value={stationBufferMin}
                  onChange={(e) => {
                    clearTimers();
                    setActivePreset('');
                    setStationBufferMin(Number(e.target.value));
                  }}
                  onMouseUp={() => syncTripState()}
                  onTouchEnd={() => syncTripState()}
                  className="w-full cursor-pointer"
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] text-[#526066]">
                  <span>10m</span>
                  <span>20m</span>
                  <span>30m</span>
                </div>
              </div>
            </div>
          </section>

          <AlertChannelCard
            voiceEnabled={voiceEnabled}
            onToggleVoice={onToggleVoice}
            onTestVoice={() =>
              speakAlertText(
                `FogWatch test alert. ${boardingStop.name} checkpoint is ${evaluation.trigger_station.name}. Current status is ${formatStatusLabel(evaluation.state)}.`
              )
            }
            alertSent={alertSent}
            isRemoteApi={isRemoteApiConfigured()}
          />
        </div>

        {/* Right Column: 2. Live Status & Checkpoint Timeline */}
        <div className="space-y-5 lg:col-span-8">
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3">
              <h2 className="text-sm font-bold text-[#141E22]">
                2. Live Status &amp; Checkpoint Timeline
              </h2>
              <LiveWeatherPill stationCode={boardingCode} />
            </div>

            {/* Status Banner */}
            <div
              className={`rounded-xl border p-5 ${
                isLeaveNow
                  ? 'border-rose-200 bg-rose-50/70'
                  : 'border-indigo-200 bg-indigo-50/50'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-bold tracking-wide ${
                    isLeaveNow
                      ? 'border-rose-300 bg-rose-100 text-rose-900'
                      : 'border-indigo-200 bg-indigo-100 text-indigo-900'
                  }`}
                >
                  {formatStatusLabel(evaluation.state)}
                </span>
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${getDataSourceStyle(
                    dataSource
                  )}`}
                  title={`Provider: ${providerName}`}
                >
                  Source: {formatDataSourceLabel(dataSource)}
                </span>
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${
                    isStale
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {isStale ? formatStatusLabel('LOW_STALE') : formatStatusLabel('HIGH')} ({lastUpdateAgeMin}m old)
                </span>
                <button
                  type="button"
                  onClick={handleRefreshLive}
                  disabled={!tripId || isRefreshing}
                  className="ml-auto whitespace-nowrap rounded-md border border-[#E2E4E0] bg-white px-2.5 py-1 text-xs font-semibold text-[#141E22] transition hover:bg-[#ECEEE9] disabled:opacity-50"
                >
                  {isRefreshing ? 'Refreshing...' : 'Refresh Live'}
                </button>
              </div>

              <h3 className="mt-3 text-2xl font-bold tracking-tight text-[#141E22] md:text-3xl">
                {isLeaveNow
                  ? `Leave now for ${boardingStop.name} (${boardingStop.code})`
                  : `Sleep protected for ${boardingStop.name} (${boardingStop.code})`}
              </h3>

              <p className="mt-2 text-sm leading-relaxed text-[#526066]">{evaluation.reason}</p>

              {(alertBannerNotice || statusNote) && (
                <p className="mt-2 font-mono text-xs font-medium text-[#141E22]">
                  {alertBannerNotice || statusNote}
                </p>
              )}

              {isStale && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
                  {formatStatusLabel('LOW_STALE')}: Last train position update is {lastUpdateAgeMin}{' '}
                  minutes old. Conservative safety wake-up applies when worst-case distance enters
                  your lead time.
                </div>
              )}
            </div>

            {/* Scannable Metrics */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Trigger Station
                </div>
                <div className="mt-1 text-lg font-bold text-[#141E22]">
                  {evaluation.trigger_station.name}{' '}
                  <span className="font-mono text-sm text-[#526066]">
                    ({evaluation.trigger_station.code})
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  {evaluation.rail_gap_min}m rail gap to {boardingStop.code}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Predicted ETA
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                  {formatClockWithDelay(boardingStop.scheduled_time, delayMin)}
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  Sched {boardingStop.scheduled_time} (+{delayMin}m fog creep)
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Total Lead Time
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                  {evaluation.total_lead_min} min
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  {roadTravelMin}m road + {stationBufferMin}m buffer
                </div>
              </div>
            </div>

            {/* Horizontal Physical Checkpoint Timeline */}
            <div className="mt-5 border-t border-[#E2E4E0] pt-4">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#141E22]">
                    Physical Checkpoint Timeline
                  </span>
                  <p className="mt-0.5 text-xs text-[#526066]">
                    Click any stop to move simulated train
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#526066]">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#141E22]" /> Train Now
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Trigger
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" /> Boarding
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto pb-2">
                <div className="flex min-w-[720px] items-start justify-between gap-2 pt-2">
                  {corridor.stops.map((stop, idx) => {
                    const isCurrent = idx === currentIdx;
                    const isTrigger = idx === triggerIdx;
                    const isBoarding = idx === boardingIdx;
                    const isPastTrain = idx < currentIdx;
                    const inWakeZone = idx >= triggerIdx && idx <= boardingIdx;

                    return (
                      <button
                        key={stop.code}
                        type="button"
                        onClick={() => {
                          clearTimers();
                          setActivePreset('');
                          setCurrentStopCode(stop.code);
                          setStatusNote(`Moved simulated train to ${stop.name} (${stop.code}).`);
                          syncTripState({ currentStopCode: stop.code });
                        }}
                        className="group relative flex flex-1 flex-col items-center text-center focus:outline-none"
                      >
                        {idx < corridor.stops.length - 1 && (
                          <div
                            className={`absolute left-1/2 top-4 h-1 w-full -translate-y-1/2 ${
                              isPastTrain
                                ? 'bg-[#141E22]'
                                : inWakeZone
                                  ? 'bg-amber-300'
                                  : 'bg-[#E2E4E0]'
                            }`}
                          />
                        )}

                        <div
                          className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-[10px] font-bold transition ${
                            isCurrent
                              ? 'scale-110 border-[#141E22] bg-[#141E22] text-white shadow-sm'
                              : isTrigger
                                ? 'border-amber-600 bg-amber-400 text-[#141E22]'
                                : isBoarding
                                  ? 'border-indigo-700 bg-indigo-600 text-white'
                                  : isPastTrain
                                    ? 'border-[#141E22] bg-white text-[#141E22]'
                                    : 'border-[#D1D5CF] bg-[#F7F7F4] text-[#526066] group-hover:border-[#141E22]'
                          }`}
                        >
                          {isCurrent ? 'TRN' : isTrigger ? 'TRG' : isBoarding ? 'BRD' : idx + 1}
                        </div>

                        <div className="mt-2 font-mono text-xs font-bold text-[#141E22]">
                          {stop.code}
                        </div>
                        <div className="mt-0.5 max-w-[92px] text-sm font-medium leading-tight text-[#141E22]">
                          {stop.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#526066]">
                          {stop.scheduled_time}
                        </div>

                        <div className="mt-1.5 flex flex-col items-center gap-1">
                          {isTrigger && (
                            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-amber-900">
                              TRIGGER
                            </span>
                          )}
                          {isCurrent && (
                            <span className="rounded bg-[#141E22] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-white">
                              TRAIN
                            </span>
                          )}
                          {isBoarding && (
                            <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-indigo-800">
                              BOARD
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Live Demo Presets & 3. Simulate Winter Fog Bar */}
      <DemoControls
        mode="boarding"
        isAnimating={isAnimating}
        activePreset={activePreset}
        activeTrainPresetId={corridor.id}
        onSelectTrainPreset={handleSelectTrainPreset}
        onRunHijliDemo={handleRunHijliDemo}
        onStopAnimation={clearTimers}
        onRunDelhiRushDemo={handleRunDelhiRushDemo}
        onSelectConnectionPreset={onSwitchToConnectionPreset}
        onAdvanceStop={handleAdvanceStop}
        onAddDelay={handleAddDelay}
        onToggleStale={handleToggleStale}
        onReset={handleReset}
        isStale={isStale}
        canAdvanceStop={currentIdx < corridor.stops.length - 1}
      />
    </div>
  );
}
