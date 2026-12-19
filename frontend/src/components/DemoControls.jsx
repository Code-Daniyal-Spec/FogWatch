import React from 'react';

export default function DemoControls({
  mode,
  activeScenario,
  onSafeToSleep,
  onHitTrigger,
  onHeavyTraffic,
  onStaleFeed,
  onAdvanceStop,
  onReset,
  canAdvanceStop,
  onConnectionScenario,
}) {
  if (mode === 'connection') {
    return (
      <section className="rounded-2xl border border-[#E2E4E0] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#141E22]">One-Click Connection Scenarios</h3>
          <span className="text-sm text-slate-600">
            Test SAFE, AT RISK, and MISSED states instantly
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onConnectionScenario('safe')}
            className={`whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeScenario === 'safe'
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Safe Transfer (On-Time)
          </button>

          <button
            type="button"
            onClick={() => onConnectionScenario('at_risk')}
            className={`whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeScenario === 'at_risk'
                ? 'border-amber-700 bg-amber-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            At Risk (Fog Delay +70m)
          </button>

          <button
            type="button"
            onClick={() => onConnectionScenario('missed')}
            className={`whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeScenario === 'missed'
                ? 'border-rose-700 bg-rose-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Missed Connection (Auto-Reroute)
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-[#E2E4E0] bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#141E22]">Test FogWatch Scenarios</h3>
        <span className="text-sm text-slate-600">
          Works for whichever preset train is selected
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* 4 Universal Product-Test Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSafeToSleep}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition ${
              activeScenario === 'safe_sleep'
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Safe to Sleep (Creeping Fog)
          </button>

          <button
            type="button"
            onClick={onHitTrigger}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition ${
              activeScenario === 'hit_trigger'
                ? 'border-rose-700 bg-rose-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Hit Trigger Station (Wake-Up Alarm)
          </button>

          <button
            type="button"
            onClick={onHeavyTraffic}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition ${
              activeScenario === 'heavy_traffic'
                ? 'border-[#141E22] bg-[#141E22] text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Heavy Road Traffic (+40m)
          </button>

          <button
            type="button"
            onClick={onStaleFeed}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition ${
              activeScenario === 'stale_feed'
                ? 'border-amber-700 bg-amber-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Stale Feed (&gt;45m)
          </button>
        </div>

        {/* Tucked Right: Advance +1 Stop & Reset */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canAdvanceStop}
            onClick={onAdvanceStop}
            className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#141E22] transition hover:bg-[#ECEEE9] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Advance +1 Stop
          </button>
          <button
            type="button"
            onClick={onReset}
            className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#526066] transition hover:bg-[#F7F7F4] hover:text-[#141E22]"
          >
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}
