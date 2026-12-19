import React, { useEffect, useMemo, useRef, useState } from 'react';
import corridorsData from '../data/corridors.json';
import {
  createTrip,
  evaluateConnectionWatch,
  getTrip,
  isRemoteApiConfigured,
  tickTrip,
} from '../utils/api';
import {
  formatDataSourceLabel,
  formatStatusLabel,
  getDataSourceStyle,
} from '../utils/statusLabels';
import AlertChannelCard, { speakAlertText } from './AlertChannelCard';
import DemoControls from './DemoControls';
import LiveWeatherPill from './LiveWeatherPill';

const PRIMARY_PRESET = corridorsData.connection_presets[0];

function minutesToTimeStr(mins) {
  const safe = ((Number(mins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(safe / 60)).padStart(2, '0');
  const mm = String(safe % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function timeStrToMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function extractStationCode(label, fallback = 'BSP') {
  const match = /\(([A-Z]{2,5})\)/.exec(label || '');
  return match ? match[1] : fallback;
}

export default function ConnectionWatch({
  voiceEnabled,
  onToggleVoice,
  pendingPreset,
  onConsumePreset,
  onSwitchToBoardingPreset,
}) {
  const [leg1Train, setLeg1Train] = useState(PRIMARY_PRESET.leg1_train);
  const [boardingStation, setBoardingStation] = useState(PRIMARY_PRESET.boarding_station);
  const [connectionStation, setConnectionStation] = useState(PRIMARY_PRESET.connection_station);
  const [finalDestination, setFinalDestination] = useState(PRIMARY_PRESET.final_destination);
  const [leg2Train, setLeg2Train] = useState(PRIMARY_PRESET.leg2_train);

  const [leg1ArrMin, setLeg1ArrMin] = useState(PRIMARY_PRESET.leg1_arr_min);
  const [leg2DepMin, setLeg2DepMin] = useState(PRIMARY_PRESET.leg2_dep_min);
  const [transferMin, setTransferMin] = useState(20);
  const [delayMin, setDelayMin] = useState(15);
  const [lastUpdateAgeMin, setLastUpdateAgeMin] = useState(8);
  const [activePreset, setActivePreset] = useState('normal');

  const [tripId, setTripId] = useState(null);
  const [dataSource, setDataSource] = useState('SIMULATED');
  const [providerName, setProviderName] = useState('simulator');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [alertSent, setAlertSent] = useState(false);
  const [alertNotice, setAlertNotice] = useState('');

  const prevEvalStateRef = useRef(null);
  const connectionCode = extractStationCode(connectionStation, PRIMARY_PRESET.connection_code);

  const effectiveLeg2DepMin = leg2DepMin < leg1ArrMin ? leg2DepMin + 1440 : leg2DepMin;

  const evaluation = useMemo(
    () =>
      evaluateConnectionWatch({
        leg1_arr_min: leg1ArrMin,
        leg2_dep_min: effectiveLeg2DepMin,
        transfer_min: transferMin,
        delay_min: delayMin,
        last_update_age_min: lastUpdateAgeMin,
        fallback_trains: PRIMARY_PRESET.fallback_trains,
      }),
    [leg1ArrMin, effectiveLeg2DepMin, transferMin, delayMin, lastUpdateAgeMin]
  );

  // Auto-speak when transitioning into AT_RISK
  useEffect(() => {
    const prev = prevEvalStateRef.current;
    prevEvalStateRef.current = evaluation.state;
    if (voiceEnabled && prev && prev !== 'AT_RISK' && evaluation.state === 'AT_RISK') {
      const nextTrain = evaluation.fallbacks[0];
      const fallbackMsg = nextTrain
        ? `Next viable train from ${connectionStation} to ${finalDestination} is ${nextTrain.train_number} ${nextTrain.train_name} at ${nextTrain.dep_time}.`
        : '';
      speakAlertText(
        `FogWatch connection alert. ${leg1Train} arrival plus transfer misses ${leg2Train} at ${connectionStation} by ${Math.abs(
          evaluation.effective_buffer_min
        )} minutes. ${fallbackMsg}`
      );
    }
  }, [
    evaluation.state,
    evaluation.effective_buffer_min,
    evaluation.fallbacks,
    voiceEnabled,
    leg1Train,
    leg2Train,
    connectionStation,
    finalDestination,
  ]);

  const syncTrip = async (override = {}) => {
    const nextLeg1 = override.leg1ArrMin ?? leg1ArrMin;
    const rawLeg2 = override.leg2DepMin ?? leg2DepMin;
    const nextLeg2 = rawLeg2 < nextLeg1 ? rawLeg2 + 1440 : rawLeg2;

    const createPayload = {
      mode: 'connection',
      leg1_arr_min: nextLeg1,
      leg2_dep_min: nextLeg2,
      transfer_min: override.transferMin ?? transferMin,
      delay_min: override.delayMin ?? delayMin,
      last_update_age_min: override.lastUpdateAgeMin ?? lastUpdateAgeMin,
    };

    const tickPatch = {
      leg1_arr_min: createPayload.leg1_arr_min,
      leg2_dep_min: createPayload.leg2_dep_min,
      transfer_min: createPayload.transfer_min,
      delay_min: createPayload.delay_min,
      last_update_age_min: createPayload.last_update_age_min,
    };

    try {
      if (!tripId || override.forceNew) {
        const res = await createTrip(createPayload);
        setTripId(res.trip.tripId);
        setDataSource(res.data_source || res.trip?.data_source || 'SIMULATED');
        setProviderName(res.provider || res.trip?.provider || 'simulator');
        setAlertSent(Boolean(res.trip.alert_sent));
        setAlertNotice('');
      } else {
        const res = await tickTrip(tripId, tickPatch);
        setDataSource(res.data_source || res.trip?.data_source || 'SIMULATED');
        setProviderName(res.provider || res.trip?.provider || 'simulator');
        setAlertSent(Boolean(res.alert_sent));
        if (res.alert_triggered_now) {
          setAlertNotice(
            'SNS alert dispatched on first transition into Connection at Risk (deduplicated).'
          );
        }
      }
    } catch {
      // Local evaluation renders cleanly as fallback
    }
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
      if (typeof refreshed.trip?.delay_min === 'number') {
        setDelayMin(refreshed.trip.delay_min);
      }
      if (typeof refreshed.trip?.last_update_age_min === 'number') {
        setLastUpdateAgeMin(refreshed.trip.last_update_age_min);
      }
      setAlertNotice(
        `Refreshed Leg 1 via ${formatDataSourceLabel(nextSource)} (${nextProvider}).`
      );
    } catch (err) {
      setAlertNotice(err.message);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    syncTrip({ forceNew: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset) => {
    setActivePreset(preset);
    setLeg1Train(PRIMARY_PRESET.leg1_train);
    setBoardingStation(PRIMARY_PRESET.boarding_station);
    setConnectionStation(PRIMARY_PRESET.connection_station);
    setFinalDestination(PRIMARY_PRESET.final_destination);
    setLeg2Train(PRIMARY_PRESET.leg2_train);

    const baseArr = PRIMARY_PRESET.leg1_arr_min;
    const baseDep = PRIMARY_PRESET.leg2_dep_min;

    if (preset === 'normal') {
      setLeg1ArrMin(baseArr);
      setLeg2DepMin(baseDep);
      setTransferMin(20);
      setDelayMin(15);
      setLastUpdateAgeMin(8);
      syncTrip({
        leg1ArrMin: baseArr,
        leg2DepMin: baseDep,
        transferMin: 20,
        delayMin: 15,
        lastUpdateAgeMin: 8,
      });
    } else if (preset === 'stale') {
      setLeg1ArrMin(baseArr);
      setLeg2DepMin(baseDep);
      setTransferMin(20);
      setDelayMin(15);
      setLastUpdateAgeMin(55);
      syncTrip({
        leg1ArrMin: baseArr,
        leg2DepMin: baseDep,
        transferMin: 20,
        delayMin: 15,
        lastUpdateAgeMin: 55,
      });
    } else if (preset === 'heavy') {
      setLeg1ArrMin(baseArr);
      setLeg2DepMin(baseDep);
      setTransferMin(25);
      setDelayMin(50);
      setLastUpdateAgeMin(12);
      syncTrip({
        leg1ArrMin: baseArr,
        leg2DepMin: baseDep,
        transferMin: 25,
        delayMin: 50,
        lastUpdateAgeMin: 12,
      });
    }
  };

  useEffect(() => {
    if (!pendingPreset) return;
    if (['normal', 'stale', 'heavy'].includes(pendingPreset.name)) {
      applyPreset(pendingPreset.name);
      onConsumePreset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPreset]);

  const actualLeg1Arr = leg1ArrMin + delayMin;
  const readyForLeg2 = actualLeg1Arr + transferMin;

  const windowStart = Math.min(leg1ArrMin, effectiveLeg2DepMin) - 10;
  const windowEnd = Math.max(effectiveLeg2DepMin, readyForLeg2) + 25;
  const span = Math.max(60, windowEnd - windowStart);
  const pct = (val) => Math.max(0, Math.min(100, ((val - windowStart) / span) * 100));

  const stateStyles = {
    SAFE: {
      panel: 'border-emerald-200 bg-emerald-50/70',
      badge: 'border-emerald-300 bg-emerald-100 text-emerald-900',
      headline: `Safe Connection at ${connectionStation} (+${evaluation.effective_buffer_min}m spare)`,
    },
    WATCH: {
      panel: 'border-amber-300 bg-amber-50/80',
      badge: 'border-amber-300 bg-amber-100 text-amber-900',
      headline:
        evaluation.confidence === 'LOW_STALE'
          ? `Signal delayed (>45m) for ${leg1Train} into ${connectionStation}`
          : `Tight transfer margin at ${connectionStation} (+${evaluation.effective_buffer_min}m)`,
    },
    AT_RISK: {
      panel: 'border-rose-300 bg-rose-50/80',
      badge: 'border-rose-300 bg-rose-100 text-rose-900',
      headline: `Connection at Risk — ${leg2Train} missed by ${Math.abs(
        evaluation.effective_buffer_min
      )}m`,
    },
  }[evaluation.state];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: 1. Trip & Alerts */}
        <div className="space-y-5 lg:col-span-4">
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-5">
            <div className="mb-4 flex items-center justify-between border-b border-[#E2E4E0] pb-3">
              <h2 className="text-sm font-bold text-[#141E22]">1. Trip &amp; Alerts</h2>
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                {connectionCode} TRANSFER
              </span>
            </div>

            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="leg1-train"
                  className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                >
                  Leg 1 Train
                </label>
                <input
                  id="leg1-train"
                  type="text"
                  value={leg1Train}
                  onChange={(e) => setLeg1Train(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2 text-sm font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                <div>
                  <label
                    htmlFor="boarding-station"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                  >
                    Boarding
                  </label>
                  <input
                    id="boarding-station"
                    type="text"
                    value={boardingStation}
                    onChange={(e) => setBoardingStation(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-2.5 py-2 text-xs font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="connection-station"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                  >
                    Connection
                  </label>
                  <input
                    id="connection-station"
                    type="text"
                    value={connectionStation}
                    onChange={(e) => setConnectionStation(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-2.5 py-2 text-xs font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="final-destination"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                  >
                    Destination
                  </label>
                  <input
                    id="final-destination"
                    type="text"
                    value={finalDestination}
                    onChange={(e) => setFinalDestination(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-2.5 py-2 text-xs font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="leg2-train"
                  className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                >
                  Planned Leg 2 Train
                </label>
                <input
                  id="leg2-train"
                  type="text"
                  value={leg2Train}
                  onChange={(e) => setLeg2Train(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2 text-sm font-medium text-[#141E22] focus:border-[#141E22] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label
                    htmlFor="leg1-arr"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                  >
                    Leg 1 Arrival
                  </label>
                  <input
                    id="leg1-arr"
                    type="time"
                    value={minutesToTimeStr(leg1ArrMin)}
                    onChange={(e) => {
                      const val = timeStrToMinutes(e.target.value);
                      setLeg1ArrMin(val);
                      setActivePreset('');
                      syncTrip({ leg1ArrMin: val });
                    }}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2 font-mono text-sm font-semibold text-[#141E22] focus:border-[#141E22] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="leg2-dep"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#526066]"
                  >
                    Leg 2 Departure
                  </label>
                  <input
                    id="leg2-dep"
                    type="time"
                    value={minutesToTimeStr(leg2DepMin)}
                    onChange={(e) => {
                      const val = timeStrToMinutes(e.target.value);
                      setLeg2DepMin(val);
                      setActivePreset('');
                      syncTrip({ leg2DepMin: val });
                    }}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2 font-mono text-sm font-semibold text-[#141E22] focus:border-[#141E22] focus:outline-none"
                  />
                </div>
              </div>

              <div className="border-t border-[#E2E4E0] pt-3.5">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[#526066]">
                    Transfer Buffer (mins)
                  </span>
                  <span className="font-mono text-sm font-bold text-[#141E22]">
                    {transferMin} min
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  step={5}
                  value={transferMin}
                  onChange={(e) => {
                    setTransferMin(Number(e.target.value));
                    setActivePreset('');
                  }}
                  onMouseUp={() => syncTrip()}
                  onTouchEnd={() => syncTrip()}
                  className="w-full cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[#526066]">
                    Simulated Leg 1 Fog Delay
                  </span>
                  <span className="font-mono text-sm font-bold text-[#141E22]">
                    +{delayMin} min
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={5}
                  value={delayMin}
                  onChange={(e) => {
                    setDelayMin(Number(e.target.value));
                    setActivePreset('');
                  }}
                  onMouseUp={() => syncTrip()}
                  onTouchEnd={() => syncTrip()}
                  className="w-full cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[#526066]">
                    Telemetry Update Age
                  </span>
                  <span
                    className={`font-mono text-sm font-bold ${
                      lastUpdateAgeMin > 45 ? 'text-amber-800' : 'text-[#141E22]'
                    }`}
                  >
                    {lastUpdateAgeMin} min
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={75}
                  step={1}
                  value={lastUpdateAgeMin}
                  onChange={(e) => {
                    setLastUpdateAgeMin(Number(e.target.value));
                    setActivePreset('');
                  }}
                  onMouseUp={() => syncTrip()}
                  onTouchEnd={() => syncTrip()}
                  className="w-full cursor-pointer"
                />
              </div>
            </div>
          </section>

          <AlertChannelCard
            voiceEnabled={voiceEnabled}
            onToggleVoice={onToggleVoice}
            onTestVoice={() =>
              speakAlertText(
                `FogWatch connection test for ${leg1Train} connecting to ${leg2Train} at ${connectionStation}. Status is ${formatStatusLabel(
                  evaluation.state
                )}, with effective buffer ${evaluation.effective_buffer_min} minutes.`
              )
            }
            alertSent={alertSent}
            isRemoteApi={isRemoteApiConfigured()}
          />
        </div>

        {/* Right Column: 2. Live Status & Transfer Margin Bar */}
        <div className="space-y-5 lg:col-span-8">
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#141E22]">
                  2. Live Status &amp; Transfer Margin
                </h2>
                <p className="mt-0.5 text-xs text-[#526066]">
                  {boardingStation} → {connectionStation} → {finalDestination}
                </p>
              </div>
              <LiveWeatherPill stationCode={connectionCode} />
            </div>

            {/* Status Banner */}
            <div className={`rounded-xl border p-5 ${stateStyles.panel}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-bold tracking-wide ${stateStyles.badge}`}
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
                    evaluation.confidence === 'LOW_STALE'
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {evaluation.confidence === 'LOW_STALE'
                    ? formatStatusLabel('LOW_STALE')
                    : formatStatusLabel('HIGH')}{' '}
                  ({lastUpdateAgeMin}m old)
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
                {stateStyles.headline}
              </h3>

              <p className="mt-2 text-sm leading-relaxed text-[#526066]">{evaluation.reason}</p>
              {alertNotice && (
                <p className="mt-2 font-mono text-xs font-medium text-[#141E22]">{alertNotice}</p>
              )}
            </div>

            {/* Scannable Metrics */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Transfer Buffer Margin
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-bold ${
                    evaluation.effective_buffer_min < 0
                      ? 'text-rose-700'
                      : evaluation.effective_buffer_min < 20
                        ? 'text-amber-800'
                        : 'text-emerald-800'
                  }`}
                >
                  {evaluation.effective_buffer_min >= 0
                    ? `+${evaluation.effective_buffer_min} min spare`
                    : `${evaluation.effective_buffer_min} min`}
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  Ready at {minutesToTimeStr(readyForLeg2)}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Leg 1 Predicted Arrival
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                  {minutesToTimeStr(actualLeg1Arr)}
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  Sched {minutesToTimeStr(leg1ArrMin)} (+{delayMin}m) · {leg1Train.split(' ')[0]}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
                  Leg 2 Scheduled Dep
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                  {minutesToTimeStr(leg2DepMin)}
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#526066]">
                  Transfer {transferMin}m · {leg2Train.split(' ')[0]}
                </div>
              </div>
            </div>

            {/* Transfer Margin Bar */}
            <div className="mt-5 border-t border-[#E2E4E0] pt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#526066]">
                  Transfer Margin Bar (Leg 1 + Delay → Transfer → Leg 2)
                </span>
                <span className="font-mono text-xs text-[#526066]">
                  Ready {minutesToTimeStr(readyForLeg2)} vs Leg 2 {minutesToTimeStr(leg2DepMin)}
                </span>
              </div>

              <div className="relative h-14 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2">
                <div
                  className="absolute top-3.5 h-5 rounded-l bg-amber-300/80 ring-1 ring-amber-400"
                  style={{
                    left: `${pct(leg1ArrMin)}%`,
                    width: `${Math.max(2, pct(actualLeg1Arr) - pct(leg1ArrMin))}%`,
                  }}
                />
                <div
                  className="absolute top-3.5 h-5 rounded-r bg-indigo-200 ring-1 ring-indigo-400"
                  style={{
                    left: `${pct(actualLeg1Arr)}%`,
                    width: `${Math.max(2, pct(readyForLeg2) - pct(actualLeg1Arr))}%`,
                  }}
                />
                <div
                  className="absolute bottom-1.5 top-1.5 w-1.5 rounded bg-emerald-700"
                  style={{ left: `${pct(effectiveLeg2DepMin)}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-4 font-mono text-xs text-[#526066]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded bg-amber-400" /> Leg 1 Delay (+{delayMin}m)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded bg-indigo-300" /> Platform Transfer (
                  {transferMin}m)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-1.5 rounded bg-emerald-700" /> Leg 2 Departure (
                  {minutesToTimeStr(leg2DepMin)})
                </span>
              </div>
            </div>

            {/* Ranked Top 2 Viable Fallback Trains */}
            {evaluation.state === 'AT_RISK' && (
              <div className="mt-5 border-t border-[#E2E4E0] pt-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#141E22]">
                      Next Viable Fallback Trains ({connectionStation} → {finalDestination})
                    </h4>
                    <p className="text-xs text-[#526066]">
                      Ranked by earliest departure after your {minutesToTimeStr(readyForLeg2)} ready
                      time
                    </p>
                  </div>
                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                    SIMULATED
                  </span>
                </div>

                {evaluation.fallbacks.length === 0 ? (
                  <p className="text-sm text-[#526066]">
                    No simulated fallback departures remain after {minutesToTimeStr(readyForLeg2)}.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {evaluation.fallbacks.map((train, index) => (
                      <div
                        key={train.train_number}
                        className="flex items-center justify-between rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-bold text-emerald-800">
                              #{index + 1}
                            </span>
                            <span className="font-mono text-sm font-bold text-[#141E22]">
                              {train.train_number}
                            </span>
                          </div>
                          <div className="mt-1 text-sm font-semibold text-[#141E22]">
                            {train.train_name}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-[#526066]">
                            {train.origin} → {train.destination}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-lg font-bold text-emerald-800">
                            {train.dep_time}
                          </div>
                          <div className="font-mono text-xs text-[#526066]">
                            +{train.wait_min}m buffer
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Bottom Live Demo Presets & 3. Simulate Winter Fog Bar */}
      <DemoControls
        mode="connection"
        isAnimating={false}
        activePreset={activePreset}
        activeTrainPresetId=""
        onSelectTrainPreset={(preset) => onSwitchToBoardingPreset('train_preset', preset)}
        onRunHijliDemo={() => onSwitchToBoardingPreset('hijli')}
        onStopAnimation={() => {}}
        onRunDelhiRushDemo={() => onSwitchToBoardingPreset('delhi')}
        onSelectConnectionPreset={applyPreset}
        onReset={() => applyPreset('normal')}
      />
    </div>
  );
}
