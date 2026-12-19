import React, { useEffect, useMemo, useState } from 'react';
import corridorsData from '../data/corridors.json';
import {
  startLoopingAlarm,
  stopAlarm,
  unlockAudioAndSpeech,
} from '../utils/alarm';
import {
  createTrip,
  evaluateBoardingWatch,
  findTriggerStation,
  tickTrip,
} from '../utils/api';
import {
  formatDataSourceLabel,
  formatStatusLabel,
  getDataSourceStyle,
} from '../utils/statusLabels';
import DemoControls from './DemoControls';
import LiveWeatherPill from './LiveWeatherPill';

const BOARDING_PRESETS = corridorsData.demo_boarding_presets || [];

function formatClockWithDelay(hhmm, delayMin) {
  if (!hhmm) return '--:--';
  const [hStr, mStr] = hhmm.split(':');
  const total = (Number(hStr) * 60 + Number(mStr) + Number(delayMin)) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getUpstreamStopCode(stops, triggerCode, stepsBack = 3) {
  const triggerIdx = stops.findIndex((s) => s.code === triggerCode);
  const idx = Math.max(0, (triggerIdx === -1 ? 0 : triggerIdx) - stepsBack);
  return stops[idx]?.code || stops[0].code;
}

export default function BoardingWatch({ onNavigate }) {
  const [presetId, setPresetId] = useState(BOARDING_PRESETS[0]?.id || '12860');
  const preset = useMemo(
    () => BOARDING_PRESETS.find((p) => p.id === presetId) || BOARDING_PRESETS[0],
    [presetId]
  );

  const corridor = useMemo(
    () =>
      corridorsData.corridors.find((c) => c.id === preset.corridor_id) ||
      corridorsData.corridors[0],
    [preset.corridor_id]
  );

  const baseTrigger = useMemo(
    () =>
      findTriggerStation(
        corridor.stops,
        preset.boarding_code,
        preset.base_road_min,
        preset.station_buffer_min
      ),
    [corridor.stops, preset]
  );

  const [roadTravelMin, setRoadTravelMin] = useState(preset.base_road_min);
  const [stationBufferMin, setStationBufferMin] = useState(preset.station_buffer_min);
  const [currentStopCode, setCurrentStopCode] = useState(() =>
    getUpstreamStopCode(corridor.stops, baseTrigger.trigger_station.code, 3)
  );
  const [delayMin, setDelayMin] = useState(30);
  const [lastUpdateAgeMin, setLastUpdateAgeMin] = useState(6);
  const [activeScenario, setActiveScenario] = useState('safe_sleep');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [alarmActive, setAlarmActive] = useState(false);

  const [tripId, setTripId] = useState(null);
  const [dataSource, setDataSource] = useState('SIMULATED');
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => () => stopAlarm(), []);

  const evaluation = useMemo(() => {
    const safeCurrent = corridor.stops.some((s) => s.code === currentStopCode)
      ? currentStopCode
      : corridor.stops[0].code;

    return evaluateBoardingWatch({
      stops: corridor.stops,
      boarding_code: preset.boarding_code,
      road_travel_min: roadTravelMin,
      station_buffer_min: stationBufferMin,
      current_stop_code: safeCurrent,
      delay_min: delayMin,
      last_update_age_min: lastUpdateAgeMin,
    });
  }, [
    corridor.stops,
    preset.boarding_code,
    roadTravelMin,
    stationBufferMin,
    currentStopCode,
    delayMin,
    lastUpdateAgeMin,
  ]);

  const currentIdx = corridor.stops.findIndex((s) => s.code === currentStopCode);
  const boardingIdx = corridor.stops.findIndex((s) => s.code === preset.boarding_code);
  const triggerIdx = corridor.stops.findIndex((s) => s.code === evaluation.trigger_station.code);
  const boardingStop = corridor.stops[boardingIdx] || corridor.stops[0];

  const syncTripState = async (override = {}) => {
    const payload = {
      mode: 'boarding',
      corridor_id: override.corridorId ?? corridor.id,
      boarding_code: override.boardingCode ?? preset.boarding_code,
      road_travel_min: override.roadTravelMin ?? roadTravelMin,
      station_buffer_min: override.stationBufferMin ?? stationBufferMin,
      current_stop_code: override.currentStopCode ?? currentStopCode,
      delay_min: override.delayMin ?? delayMin,
      last_update_age_min: override.lastUpdateAgeMin ?? lastUpdateAgeMin,
    };

    try {
      if (!tripId || override.forceNew) {
        const res = await createTrip(payload);
        setTripId(res.trip.tripId);
        setDataSource(res.data_source || 'SIMULATED');
      } else {
        const res = await tickTrip(tripId, {
          boarding_code: payload.boarding_code,
          road_travel_min: payload.road_travel_min,
          station_buffer_min: payload.station_buffer_min,
          current_stop_code: payload.current_stop_code,
          delay_min: payload.delay_min,
          last_update_age_min: payload.last_update_age_min,
        });
        setDataSource(res.data_source || 'SIMULATED');
      }
    } catch {
      // Deterministic evaluation already active in sandbox
    }
  };

  useEffect(() => {
    syncTripState({ forceNew: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset.id]);

  const triggerWakeAlarm = (triggerName, targetBoardingName, trainNumber) => {
    unlockAudioAndSpeech();
    setAlarmActive(true);
    if (voiceEnabled) {
      startLoopingAlarm(
        () =>
          `FogWatch wake up alarm. Train ${trainNumber} has reached checkpoint ${triggerName}. Leave now for ${targetBoardingName}.`
      );
    }
  };

  const dismissWakeAlarm = () => {
    stopAlarm();
    setAlarmActive(false);
  };

  const handleSelectPreset = (nextPreset) => {
    dismissWakeAlarm();
    const nextCorridor =
      corridorsData.corridors.find((c) => c.id === nextPreset.corridor_id) ||
      corridorsData.corridors[0];
    const nextTrig = findTriggerStation(
      nextCorridor.stops,
      nextPreset.boarding_code,
      nextPreset.base_road_min,
      nextPreset.station_buffer_min
    );
    const startCode = getUpstreamStopCode(nextCorridor.stops, nextTrig.trigger_station.code, 3);

    setPresetId(nextPreset.id);
    setRoadTravelMin(nextPreset.base_road_min);
    setStationBufferMin(nextPreset.station_buffer_min);
    setCurrentStopCode(startCode);
    setDelayMin(30);
    setLastUpdateAgeMin(6);
    setActiveScenario('safe_sleep');
    setStatusNote(
      `Loaded ${nextPreset.train_number} ${nextPreset.name} · Pinned origin: ${nextPreset.pinned_origin}.`
    );

    syncTripState({
      forceNew: true,
      corridorId: nextCorridor.id,
      boardingCode: nextPreset.boarding_code,
      roadTravelMin: nextPreset.base_road_min,
      stationBufferMin: nextPreset.station_buffer_min,
      currentStopCode: startCode,
      delayMin: 30,
      lastUpdateAgeMin: 6,
    });
  };

  // Scenario 1: Safe to Sleep (Creeping Fog)
  const handleSafeToSleep = () => {
    dismissWakeAlarm();
    const trig = findTriggerStation(
      corridor.stops,
      preset.boarding_code,
      preset.base_road_min,
      preset.station_buffer_min
    );
    const safeCode = getUpstreamStopCode(corridor.stops, trig.trigger_station.code, 3);
    setRoadTravelMin(preset.base_road_min);
    setStationBufferMin(preset.station_buffer_min);
    setCurrentStopCode(safeCode);
    setDelayMin(30);
    setLastUpdateAgeMin(6);
    setActiveScenario('safe_sleep');
    setStatusNote(
      `Train placed 3 stops upstream (${safeCode}) with +30m creeping fog delay — FogWatch stays silent.`
    );
    syncTripState({
      roadTravelMin: preset.base_road_min,
      stationBufferMin: preset.station_buffer_min,
      currentStopCode: safeCode,
      delayMin: 30,
      lastUpdateAgeMin: 6,
    });
  };

  // Scenario 2: Hit Trigger Station (Wake-Up Alarm)
  const handleHitTrigger = () => {
    const trigCode = evaluation.trigger_station.code;
    setCurrentStopCode(trigCode);
    setLastUpdateAgeMin(4);
    setActiveScenario('hit_trigger');
    setStatusNote(
      `Train reached physical Trigger Station ${evaluation.trigger_station.name} (${trigCode}) — looping alarm active.`
    );
    triggerWakeAlarm(
      evaluation.trigger_station.name,
      boardingStop.name,
      preset.train_number
    );
    syncTripState({ currentStopCode: trigCode, lastUpdateAgeMin: 4 });
  };

  // Scenario 3: Heavy Road Traffic (+40m)
  const handleHeavyTraffic = () => {
    dismissWakeAlarm();
    const prevTrigger = findTriggerStation(
      corridor.stops,
      preset.boarding_code,
      preset.base_road_min,
      stationBufferMin
    );
    const heavyRoad = Math.min(120, preset.base_road_min + 40);
    const nextTrigger = findTriggerStation(
      corridor.stops,
      preset.boarding_code,
      heavyRoad,
      stationBufferMin
    );
    const safeCode = getUpstreamStopCode(corridor.stops, nextTrigger.trigger_station.code, 2);

    setRoadTravelMin(heavyRoad);
    setCurrentStopCode(safeCode);
    setLastUpdateAgeMin(6);
    setActiveScenario('heavy_traffic');
    setStatusNote(
      `Heavy traffic (+40m → ${heavyRoad}m road): Trigger Station shifted upstream ${prevTrigger.trigger_station.name} (${prevTrigger.trigger_station.code}) → ${nextTrigger.trigger_station.name} (${nextTrigger.trigger_station.code}).`
    );
    syncTripState({
      roadTravelMin: heavyRoad,
      currentStopCode: safeCode,
      lastUpdateAgeMin: 6,
    });
  };

  // Scenario 4: Stale Feed (>45m)
  const handleStaleFeed = () => {
    dismissWakeAlarm();
    const trigIdx = corridor.stops.findIndex((s) => s.code === evaluation.trigger_station.code);
    const oneUpstream = corridor.stops[Math.max(0, trigIdx - 1)]?.code || corridor.stops[0].code;
    setCurrentStopCode(oneUpstream);
    setLastUpdateAgeMin(52);
    setActiveScenario('stale_feed');
    setStatusNote(
      `Telemetry is 52m old (>45m) — FogWatch drops confidence to Signal Delayed (>45m) instead of pretending certainty.`
    );
    syncTripState({ currentStopCode: oneUpstream, lastUpdateAgeMin: 52 });
  };

  const handleAdvanceStop = () => {
    if (currentIdx >= corridor.stops.length - 1) return;
    const nextStop = corridor.stops[currentIdx + 1];
    const nextIdx = currentIdx + 1;
    setCurrentStopCode(nextStop.code);
    setActiveScenario('');
    setStatusNote(`Advanced simulated train to ${nextStop.name} (${nextStop.code}).`);
    syncTripState({ currentStopCode: nextStop.code });

    if (nextIdx >= triggerIdx && !alarmActive) {
      triggerWakeAlarm(
        evaluation.trigger_station.name,
        boardingStop.name,
        preset.train_number
      );
    }
  };

  const handleReset = () => {
    handleSafeToSleep();
  };

  const isLeaveNow = evaluation.state === 'LEAVE_NOW';
  const isStale = evaluation.confidence === 'LOW_STALE';

  return (
    <div className="space-y-5">
      {/* Prominent Dismissible Looping Wake-Up Alarm Banner */}
      {alarmActive && (
        <section
          role="alertdialog"
          aria-labelledby="demo-boarding-alarm-title"
          className="rounded-2xl border-2 border-rose-500 bg-rose-50 p-5 shadow-lg"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <span className="inline-block rounded-md bg-rose-600 px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-wider text-white">
                Looping Voice Alarm Active
              </span>
              <h2 id="demo-boarding-alarm-title" className="text-2xl font-bold text-[#141E22]">
                Wake Up — Train {preset.train_number} Reached {evaluation.trigger_station.name}
              </h2>
              <p className="text-sm text-rose-950">
                Leave now for {boardingStop.name} (<span className="font-mono">{boardingStop.code}</span>). Chime + full
                voice alert repeats until dismissed.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissWakeAlarm}
              className="whitespace-nowrap rounded-xl bg-rose-700 px-6 py-3.5 text-base font-bold text-white shadow-md transition hover:bg-rose-800"
            >
              I&apos;m Awake — Dismiss Alarm
            </button>
          </div>
        </section>
      )}

      {/* 3 Clean Train Preset Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {BOARDING_PRESETS.map((item) => {
          const selected = item.id === preset.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPreset(item)}
              className={`rounded-2xl border p-4 text-left transition ${
                selected
                  ? 'border-[#141E22] bg-[#141E22] text-white shadow-sm'
                  : 'border-[#E2E4E0] bg-white text-[#141E22] hover:bg-[#F7F7F4]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold">{item.train_number}</span>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    selected ? 'bg-white/15 text-white' : 'bg-[#F7F7F4] text-[#526066]'
                  }`}
                >
                  {item.boarding_code}
                </span>
              </div>
              <div className="mt-1 text-base font-bold">{item.name}</div>
              <div
                className={`mt-1 text-sm ${selected ? 'text-slate-200' : 'text-slate-700'}`}
              >
                Boarding: <span className="font-semibold">{item.boarding_label}</span>
              </div>
              <div
                className={`mt-0.5 text-sm ${selected ? 'text-slate-300' : 'text-slate-600'}`}
              >
                Pinned origin: {item.pinned_origin}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Clean Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Pinned Commute & Trigger Summary */}
        <section className="space-y-4 rounded-2xl border border-[#E2E4E0] bg-white p-5 lg:col-span-4">
          <div className="border-b border-[#E2E4E0] pb-3">
            <h2 className="text-base font-bold text-[#141E22]">Commute &amp; Trigger Setup</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              <span className="font-mono font-semibold text-[#141E22]">{preset.train_number}</span>{' '}
              {preset.name} → {boardingStop.name} (<span className="font-mono">{boardingStop.code}</span>)
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Commute Travel Time
              </span>
              <span className="rounded-md border border-[#E2E4E0] bg-[#F7F7F4] px-2.5 py-0.5 text-sm font-bold text-[#141E22]">
                <span className="font-mono">{roadTravelMin} min</span> · {preset.pinned_origin}
              </span>
            </div>

            <input
              type="range"
              min={15}
              max={120}
              step={5}
              value={roadTravelMin}
              onChange={(e) => {
                setActiveScenario('');
                setRoadTravelMin(Number(e.target.value));
              }}
              onMouseUp={() => syncTripState()}
              onTouchEnd={() => syncTripState()}
              className="w-full cursor-pointer"
            />

            {/* Explicit Pinned Location Info Note */}
            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5 text-[15px] leading-relaxed text-slate-700">
              <span className="font-semibold text-slate-900">Demo Mode:</span> Origin is pinned near
              the boarding station so you can test traffic-adjusted lead times from anywhere. In the
              real app (
              <button
                type="button"
                onClick={() => onNavigate?.('/app')}
                className="font-mono font-semibold text-slate-900 underline underline-offset-2"
              >
                /app
              </button>
              ), your live GPS is used.
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Station Buffer
              </span>
              <div className="flex items-center gap-1.5">
                {[10, 15, 20, 30].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setStationBufferMin(m);
                      syncTripState({ stationBufferMin: m });
                    }}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition ${
                      stationBufferMin === m
                        ? 'bg-[#141E22] text-white'
                        : 'border border-[#E2E4E0] bg-white text-slate-700 hover:text-[#141E22]'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-900">
              Active Trigger Station
            </div>
            <div className="mt-1 text-lg font-bold text-[#141E22]">
              {evaluation.trigger_station.name}{' '}
              <span className="font-mono text-sm text-amber-900">
                ({evaluation.trigger_station.code})
              </span>
            </div>
            <p className="mt-1 text-sm text-amber-950">
              {evaluation.rail_gap_min} min rail gap covers your {evaluation.total_lead_min} min
              total lead time.
            </p>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
            <div>
              <div className="text-sm font-semibold text-[#141E22]">Looping Voice Alarm</div>
              <div className="text-sm text-slate-600">
                Auto-speaks when Hit Trigger Station is triggered
              </div>
            </div>
            <input
              type="checkbox"
              checked={voiceEnabled}
              onChange={(e) => {
                setVoiceEnabled(e.target.checked);
                if (!e.target.checked) dismissWakeAlarm();
              }}
              className="h-4 w-4 rounded border-[#E2E4E0] text-[#141E22]"
            />
          </label>
        </section>

        {/* Right Column: Live Status & Physical Checkpoint Timeline */}
        <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3">
            <h2 className="text-sm font-bold text-[#141E22]">Live Status &amp; Checkpoint Timeline</h2>
            <LiveWeatherPill stationCode={preset.boarding_code} />
          </div>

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
                {isStale ? formatStatusLabel('LOW_STALE') : formatStatusLabel('HIGH')} (
                {lastUpdateAgeMin}m old)
              </span>
            </div>

            <h3 className="mt-3 text-2xl font-bold tracking-tight text-[#141E22] md:text-3xl">
              {isLeaveNow
                ? `Leave now for ${boardingStop.name} (${boardingStop.code})`
                : `Safe to sleep — waiting for ${evaluation.trigger_station.name}`}
            </h3>

            <p className="mt-2.5 text-[15px] leading-relaxed text-slate-700">{evaluation.reason}</p>
            {statusNote && (
              <p className="mt-2 text-[15px] font-medium text-slate-900">{statusNote}</p>
            )}
          </div>

          {/* 3 Scannable Metrics */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Trigger Station
              </div>
              <div className="mt-1 text-lg font-bold text-[#141E22]">
                {evaluation.trigger_station.name}{' '}
                <span className="font-mono text-sm text-slate-600">
                  ({evaluation.trigger_station.code})
                </span>
              </div>
              <div className="mt-1 text-sm text-slate-700">
                {evaluation.rail_gap_min} min rail gap to{' '}
                <span className="font-mono">{boardingStop.code}</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Predicted ETA
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                {formatClockWithDelay(boardingStop.scheduled_time, delayMin)}
              </div>
              <div className="mt-1 text-sm text-slate-700">
                Sched <span className="font-mono">{boardingStop.scheduled_time}</span> (+{delayMin}m
                fog delay)
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Total Lead Time
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                {evaluation.total_lead_min} min
              </div>
              <div className="mt-1 text-sm text-slate-700">
                {roadTravelMin} min road + {stationBufferMin} min buffer
              </div>
            </div>
          </div>

          {/* Physical Checkpoint Timeline */}
          <div className="mt-5 border-t border-[#E2E4E0] pt-4">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="text-sm font-bold text-[#141E22]">
                  Physical Checkpoint Timeline
                </span>
                <p className="mt-0.5 text-sm text-slate-600">
                  Click any stop to place the simulated train
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-700">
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
              <div className="flex min-w-[700px] items-start justify-between gap-2 pt-2">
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
                        setActiveScenario('');
                        setCurrentStopCode(stop.code);
                        setStatusNote(`Moved simulated train to ${stop.name} (${stop.code}).`);
                        syncTripState({ currentStopCode: stop.code });
                        if (idx >= triggerIdx) {
                          triggerWakeAlarm(
                            evaluation.trigger_station.name,
                            boardingStop.name,
                            preset.train_number
                          );
                        } else {
                          dismissWakeAlarm();
                        }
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
                      <div className="mt-0.5 max-w-[96px] text-sm font-medium leading-snug text-[#141E22]">
                        {stop.name}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-slate-600">
                        {stop.scheduled_time}
                      </div>

                      <div className="mt-1 flex flex-col items-center gap-0.5">
                        {isTrigger && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-900">
                            TRIGGER
                          </span>
                        )}
                        {isCurrent && (
                          <span className="rounded bg-[#141E22] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">
                            TRAIN
                          </span>
                        )}
                        {isBoarding && (
                          <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-indigo-800">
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

      {/* 4 Universal Product-Test Buttons + Advance/Reset */}
      <DemoControls
        mode="boarding"
        activeScenario={activeScenario}
        onSafeToSleep={handleSafeToSleep}
        onHitTrigger={handleHitTrigger}
        onHeavyTraffic={handleHeavyTraffic}
        onStaleFeed={handleStaleFeed}
        onAdvanceStop={handleAdvanceStop}
        onReset={handleReset}
        canAdvanceStop={currentIdx < corridor.stops.length - 1}
      />
    </div>
  );
}
