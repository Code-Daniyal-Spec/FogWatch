import React, { useEffect, useMemo, useState } from 'react';
import corridorsData from '../data/corridors.json';
import {
  startLoopingAlarm,
  stopAlarm,
  unlockAudioAndSpeech,
} from '../utils/alarm';
import { createTrip, tickTrip } from '../utils/api';
import { formatDataSourceLabel, getDataSourceStyle } from '../utils/statusLabels';
import DemoControls from './DemoControls';
import LiveWeatherPill from './LiveWeatherPill';

const PRESET = corridorsData.connection_presets[0];

function minutesToTimeStr(mins) {
  const safe = ((Number(mins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(safe / 60)).padStart(2, '0');
  const mm = String(safe % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export default function ConnectionWatch() {
  const leg1ArrMin = PRESET.leg1_arr_min; // 20:57 (1257)
  const leg2DepMin = PRESET.leg2_dep_min; // 22:25 (1345) -> 88 min scheduled gap

  const [stationBufferMin, setStationBufferMin] = useState(30);
  const [delayMin, setDelayMin] = useState(3); // On-time: 85m gap -> 55m spare above 30m buffer
  const [activeScenario, setActiveScenario] = useState('safe');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [alarmBanner, setAlarmBanner] = useState(null);

  const [tripId, setTripId] = useState(null);
  const [dataSource, setDataSource] = useState('SIMULATED');

  useEffect(() => () => stopAlarm(), []);

  const actualLeg1Arr = leg1ArrMin + delayMin;
  const rawGapMin = leg2DepMin - actualLeg1Arr; // Minutes available at Bilaspur before 18239 departs
  const spareAboveBufferMin = rawGapMin - stationBufferMin;
  const earliestReadyMin = actualLeg1Arr + stationBufferMin;

  // 3 clear states: SAFE (green) vs AT_RISK (amber) vs MISSED (red)
  const transferStatus = useMemo(() => {
    if (rawGapMin < 0) return 'MISSED';
    if (spareAboveBufferMin < 0) return 'AT_RISK';
    return 'SAFE';
  }, [rawGapMin, spareAboveBufferMin]);

  const fallbackTrains = useMemo(() => {
    return (PRESET.fallback_trains || [])
      .filter((t) => t.dep_min >= earliestReadyMin)
      .map((t) => ({
        ...t,
        margin_min: t.dep_min - earliestReadyMin,
      }))
      .sort((a, b) => a.dep_min - b.dep_min);
  }, [earliestReadyMin]);

  const syncTrip = async (nextDelay, nextBuffer, forceNew = false) => {
    const payload = {
      mode: 'connection',
      leg1_train_number: '18478',
      leg1_arr_min: leg1ArrMin,
      leg2_dep_min: leg2DepMin,
      transfer_min: nextBuffer,
      delay_min: nextDelay,
      last_update_age_min: 5,
    };

    try {
      if (!tripId || forceNew) {
        const res = await createTrip(payload);
        setTripId(res.trip.tripId);
        setDataSource(res.data_source || 'SIMULATED');
      } else {
        const res = await tickTrip(tripId, {
          transfer_min: nextBuffer,
          delay_min: nextDelay,
          last_update_age_min: 5,
        });
        setDataSource(res.data_source || 'SIMULATED');
      }
    } catch {
      // Sandbox state continues cleanly
    }
  };

  useEffect(() => {
    syncTrip(delayMin, stationBufferMin, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismissAlarm = () => {
    stopAlarm();
    setAlarmBanner(null);
  };

  const announceConnectionRisk = (status, gapMin, delayVal, nextFallback) => {
    unlockAudioAndSpeech();
    const fallbackLine = nextFallback
      ? `Next available train from Bilaspur to Nagpur is ${nextFallback.train_number} ${nextFallback.train_name} departing at ${nextFallback.dep_time}.`
      : '';

    const headline =
      status === 'MISSED'
        ? `Missed 18239 Shivnath Express — Auto-Rerouted to ${nextFallback?.train_number || 'Next Train'}`
        : `Transfer at Risk at Bilaspur (${gapMin}m left vs ${stationBufferMin}m buffer)`;

    const detail =
      status === 'MISSED'
        ? `18478 Kalinga Utkal Express is delayed +${delayVal}m and arrives ${Math.abs(
            gapMin
          )}m after 18239 departs. ${fallbackLine}`
        : `18478 Kalinga Utkal Express is delayed +${delayVal}m, leaving only ${gapMin}m at Bilaspur. ${fallbackLine}`;

    setAlarmBanner({ status, headline, detail });

    if (voiceEnabled) {
      startLoopingAlarm(() => `FogWatch connection alert. ${detail}`);
    }
  };

  const handleScenario = (scenario) => {
    dismissAlarm();
    setActiveScenario(scenario);

    if (scenario === 'safe') {
      const d = 3; // 21:00 arrival -> 85m before 22:25 -> 55m spare above 30m buffer
      setDelayMin(d);
      setStationBufferMin(30);
      syncTrip(d, 30);
    } else if (scenario === 'at_risk') {
      const d = 70; // 22:07 arrival -> 18m left at Bilaspur (below 30m buffer)
      setDelayMin(d);
      setStationBufferMin(30);
      syncTrip(d, 30);
      const nextReady = leg1ArrMin + d + 30;
      const topFallback = (PRESET.fallback_trains || []).find((t) => t.dep_min >= nextReady);
      announceConnectionRisk('AT_RISK', leg2DepMin - (leg1ArrMin + d), d, topFallback);
    } else if (scenario === 'missed') {
      const d = 110; // 22:47 arrival -> 22m after 22:25 departure -> MISSED
      setDelayMin(d);
      setStationBufferMin(30);
      syncTrip(d, 30);
      const nextReady = leg1ArrMin + d + 30;
      const topFallback = (PRESET.fallback_trains || []).find((t) => t.dep_min >= nextReady);
      announceConnectionRisk('MISSED', leg2DepMin - (leg1ArrMin + d), d, topFallback);
    }
  };

  const adjustBuffer = (nextVal) => {
    const clamped = Math.max(15, Math.min(60, nextVal));
    setStationBufferMin(clamped);
    syncTrip(delayMin, clamped);
    if (rawGapMin >= clamped) {
      dismissAlarm();
    }
  };

  const windowStart = leg1ArrMin - 10;
  const windowEnd = Math.max(leg2DepMin, earliestReadyMin) + 25;
  const span = Math.max(60, windowEnd - windowStart);
  const pct = (val) => Math.max(0, Math.min(100, ((val - windowStart) / span) * 100));

  const statusUI = {
    SAFE: {
      panel: 'border-emerald-200 bg-emerald-50/70',
      badge: 'border-emerald-300 bg-emerald-100 text-emerald-900',
      badgeText: 'SAFE',
      headline: `Safe Transfer at Bilaspur — ${spareAboveBufferMin} min spare above buffer`,
      detail: `18478 Kalinga Utkal Express arrives at ${minutesToTimeStr(
        actualLeg1Arr
      )} (${rawGapMin} min before 18239 departs at ${minutesToTimeStr(leg2DepMin)}).`,
    },
    AT_RISK: {
      panel: 'border-amber-300 bg-amber-50/80',
      badge: 'border-amber-300 bg-amber-100 text-amber-900',
      badgeText: 'AT RISK',
      headline: `Transfer at Risk — Only ${rawGapMin} min at Bilaspur (below ${stationBufferMin}m buffer)`,
      detail: `18478 is delayed +${delayMin}m. Drag Station Buffer below ${rawGapMin}m to test threshold sensitivity, or review backup BSP → NGP trains below.`,
    },
    MISSED: {
      panel: 'border-rose-300 bg-rose-50/80',
      badge: 'border-rose-300 bg-rose-100 text-rose-900',
      badgeText: 'MISSED',
      headline: `Missed 18239 Shivnath Express by ${Math.abs(rawGapMin)} min — Auto-Reroute Ready`,
      detail: `18478 arrives at ${minutesToTimeStr(actualLeg1Arr)}, after 18239 departs at ${minutesToTimeStr(
        leg2DepMin
      )}. Locked onto the next viable BSP → NGP train below.`,
    },
  }[transferStatus];

  return (
    <div className="space-y-5">
      {/* Dismissible Voice Alert Banner */}
      {alarmBanner && (
        <section
          role="alertdialog"
          aria-labelledby="demo-conn-alarm-title"
          className={`rounded-2xl border-2 p-5 shadow-lg ${
            alarmBanner.status === 'MISSED'
              ? 'border-rose-500 bg-rose-50'
              : 'border-amber-500 bg-amber-50'
          }`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <span
                className={`inline-block rounded-md px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-wider text-white ${
                  alarmBanner.status === 'MISSED' ? 'bg-rose-600' : 'bg-amber-600'
                }`}
              >
                {voiceEnabled ? 'Voice Alert Active' : 'Connection Alert'}
              </span>
              <h2 id="demo-conn-alarm-title" className="text-xl font-bold text-[#141E22]">
                {alarmBanner.headline}
              </h2>
              <p className="text-sm text-[#141E22]/85">{alarmBanner.detail}</p>
            </div>
            <button
              type="button"
              onClick={dismissAlarm}
              className="whitespace-nowrap rounded-xl bg-[#141E22] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#233137]"
            >
              Dismiss Alert
            </button>
          </div>
        </section>
      )}

      {/* Main 2-Column Clean Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Two-Leg Details & Interactive Station Buffer */}
        <section className="space-y-4 rounded-2xl border border-[#E2E4E0] bg-white p-5 lg:col-span-4">
          <div className="border-b border-[#E2E4E0] pb-3">
            <h2 className="text-base font-bold text-[#141E22]">Two-Leg Transfer Summary</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Bilaspur Jn (<span className="font-mono">BSP</span>) Interchange → Nagpur Jn (
              <span className="font-mono">NGP</span>)
            </p>
          </div>

          <div className="space-y-3 text-[15px]">
            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Train 1 (Incoming)
              </div>
              <div className="mt-1 font-semibold text-slate-900">{PRESET.leg1_train}</div>
              <div className="mt-1 text-sm text-slate-700">
                Sched Arrival: <span className="font-mono">{minutesToTimeStr(leg1ArrMin)}</span> ·
                Delay: <span className="font-mono">+{delayMin}m</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Connection Station
                </div>
                <div className="mt-1 font-semibold text-[#141E22]">
                  {PRESET.connection_station}
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Final Destination
                </div>
                <div className="mt-1 font-semibold text-[#141E22]">
                  {PRESET.final_destination}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Planned Train 2
              </div>
              <div className="mt-1 font-semibold text-[#141E22]">{PRESET.leg2_train}</div>
              <div className="mt-1 text-sm text-slate-700">
                Sched Departure: <span className="font-mono">{minutesToTimeStr(leg2DepMin)}</span>
              </div>
            </div>
          </div>

          {/* Interactive Station Buffer (15–60m slider + - / + stepper) */}
          <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#526066]">
                Station Buffer
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustBuffer(stationBufferMin - 5)}
                  disabled={stationBufferMin <= 15}
                  aria-label="Decrease station buffer by 5 minutes"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E2E4E0] bg-white font-mono text-sm font-bold text-[#141E22] hover:bg-[#ECEEE9] disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-[56px] text-center font-mono text-sm font-bold text-[#141E22]">
                  {stationBufferMin} min
                </span>
                <button
                  type="button"
                  onClick={() => adjustBuffer(stationBufferMin + 5)}
                  disabled={stationBufferMin >= 60}
                  aria-label="Increase station buffer by 5 minutes"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E2E4E0] bg-white font-mono text-sm font-bold text-[#141E22] hover:bg-[#ECEEE9] disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <input
              type="range"
              min={15}
              max={60}
              step={1}
              value={stationBufferMin}
              onChange={(e) => adjustBuffer(Number(e.target.value))}
              className="w-full cursor-pointer"
            />
            <div className="flex justify-between font-mono text-[11px] text-[#526066]">
              <span>15m (Tight)</span>
              <span>30m (Default)</span>
              <span>60m</span>
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3">
            <div>
              <div className="text-sm font-semibold text-[#141E22]">
                Voice Alert (Risk &amp; Reroute)
              </div>
              <div className="text-xs text-[#526066]">
                Announces risk and next BSP → NGP train option
              </div>
            </div>
            <input
              type="checkbox"
              checked={voiceEnabled}
              onChange={(e) => {
                setVoiceEnabled(e.target.checked);
                if (!e.target.checked) stopAlarm();
              }}
              className="h-4 w-4 rounded border-[#E2E4E0] text-[#141E22]"
            />
          </label>
        </section>

        {/* Right Column: Live Transfer Status, Margin Bar & Auto-Reroute Fallbacks */}
        <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3">
            <h2 className="text-sm font-bold text-[#141E22]">
              Junction Transfer Status · Bilaspur Jn (BSP)
            </h2>
            <LiveWeatherPill stationCode="BSP" />
          </div>

          <div className={`rounded-xl border p-5 ${statusUI.panel}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-xs font-bold tracking-wide ${statusUI.badge}`}
              >
                {statusUI.badgeText}
              </span>
              <span
                className={`inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${getDataSourceStyle(
                  dataSource
                )}`}
              >
                Source: {formatDataSourceLabel(dataSource)}
              </span>
            </div>

            <h3 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
              {statusUI.headline}
            </h3>
            <p className="mt-2.5 text-[15px] leading-relaxed text-slate-700">{statusUI.detail}</p>
          </div>

          {/* 3 Scannable Metrics */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Time at Bilaspur
              </div>
              <div
                className={`mt-1 font-mono text-lg font-bold ${
                  rawGapMin < 0
                    ? 'text-rose-700'
                    : spareAboveBufferMin < 0
                      ? 'text-amber-800'
                      : 'text-emerald-800'
                }`}
              >
                {rawGapMin >= 0 ? `${rawGapMin} min` : `Missed by ${Math.abs(rawGapMin)}m`}
              </div>
              <div className="mt-1 text-sm text-slate-700">
                Buffer required: {stationBufferMin} min
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                18478 Predicted Arrival
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                {minutesToTimeStr(actualLeg1Arr)}
              </div>
              <div className="mt-1 text-sm text-slate-700">
                Sched <span className="font-mono">{minutesToTimeStr(leg1ArrMin)}</span> (+
                {delayMin}m)
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                18239 Scheduled Dep
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[#141E22]">
                {minutesToTimeStr(leg2DepMin)}
              </div>
              <div className="mt-1 text-sm text-slate-700">
                <span className="font-mono">BSP</span> → Nagpur Jn (
                <span className="font-mono">NGP</span>)
              </div>
            </div>
          </div>

          {/* Transfer Margin Bar */}
          <div className="mt-5 border-t border-[#E2E4E0] pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#141E22]">
                Transfer Margin Bar (18478 Arrival + Buffer vs 18239 Departure)
              </span>
              <span className="text-sm text-slate-700">
                Ready <span className="font-mono">{minutesToTimeStr(earliestReadyMin)}</span> vs{' '}
                <span className="font-mono">18239</span>{' '}
                <span className="font-mono">{minutesToTimeStr(leg2DepMin)}</span>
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
                  width: `${Math.max(2, pct(earliestReadyMin) - pct(actualLeg1Arr))}%`,
                }}
              />
              <div
                className="absolute bottom-1.5 top-1.5 w-1.5 rounded bg-emerald-700"
                style={{ left: `${pct(leg2DepMin)}%` }}
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-700">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded bg-amber-400" /> 18478 Delay (+{delayMin} min)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded bg-indigo-300" /> Station Buffer (
                {stationBufferMin} min)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-1.5 rounded bg-emerald-700" /> 18239 Departure (
                <span className="font-mono">{minutesToTimeStr(leg2DepMin)}</span>)
              </span>
            </div>
          </div>

          {/* Fallback / Next Available BSP -> NGP Trains when AT_RISK or MISSED */}
          {transferStatus !== 'SAFE' && (
            <div className="mt-5 border-t border-[#E2E4E0] pt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#141E22]">
                    {transferStatus === 'MISSED'
                      ? 'Auto-Reroute — Next Available Trains (BSP → NGP)'
                      : 'Backup Trains Ready (BSP → NGP)'}
                  </h4>
                  <p className="text-xs text-[#526066]">
                    Viable departures from Bilaspur Jn (BSP) to Nagpur Jn (NGP) after{' '}
                    {minutesToTimeStr(earliestReadyMin)}
                  </p>
                </div>
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                  BSP → NGP
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {fallbackTrains.map((train, index) => (
                  <div
                    key={train.train_number}
                    className={`flex items-center justify-between rounded-xl border p-4 ${
                      index === 0 && transferStatus === 'MISSED'
                        ? 'border-emerald-400 bg-emerald-50/50'
                        : 'border-[#E2E4E0] bg-[#F7F7F4]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-bold text-emerald-800">
                          {index === 0 ? 'Recommended' : `#${index + 1}`}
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
                        +{train.margin_min}m margin
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3 One-Click Connection Scenarios */}
      <DemoControls
        mode="connection"
        activeScenario={activeScenario}
        onConnectionScenario={handleScenario}
      />
    </div>
  );
}
