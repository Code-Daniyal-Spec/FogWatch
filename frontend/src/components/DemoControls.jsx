import React from 'react';
import corridorsData from '../data/corridors.json';

const TRAIN_PRESETS = corridorsData.demo_train_presets || [];

export default function DemoControls({
  mode,
  isAnimating,
  activePreset,
  activeTrainPresetId,
  onSelectTrainPreset,
  onRunHijliDemo,
  onStopAnimation,
  onRunDelhiRushDemo,
  onSelectConnectionPreset,
  onAdvanceStop,
  onAddDelay,
  onToggleStale,
  onReset,
  isStale,
  canAdvanceStop,
}) {
  return (
    <section className="rounded-2xl border border-[#E2E4E0] bg-white p-5 space-y-4">
      {/* Live Demo Presets: 5 Curated Trains */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-sm font-bold text-[#141E22]">Live Demo Presets</h3>
            <span className="rounded-md border border-[#E2E4E0] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] font-medium text-[#526066]">
              5 Corridors
            </span>
          </div>
          <span className="font-mono text-xs text-[#526066]">
            Select any train to load corridor &amp; checkpoints
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {TRAIN_PRESETS.map((preset) => {
            const isSelected = activeTrainPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectTrainPreset?.(preset)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  isSelected
                    ? 'border-[#141E22] bg-[#141E22] text-white'
                    : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-xs font-bold">{preset.train_number}</span>
                  <span
                    className={`font-mono text-[11px] ${
                      isSelected ? 'text-slate-300' : 'text-[#526066]'
                    }`}
                  >
                    {preset.route}
                  </span>
                </div>
                <div className="mt-1 truncate text-xs font-semibold">{preset.name}</div>
                <div
                  className={`mt-0.5 truncate text-[11px] ${
                    isSelected ? 'text-slate-300' : 'text-[#526066]'
                  }`}
                >
                  {preset.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Simulate Winter Fog Scenario Controls */}
      <div className="border-t border-[#E2E4E0] pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-sm font-bold text-[#141E22]">3. Simulate Winter Fog</h3>
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              SIMULATED SCENARIOS
            </span>
          </div>
          <span className="font-mono text-xs text-[#526066]">
            One-click deterministic scenarios
          </span>
        </div>

        {/* Unified Preset Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={isAnimating ? onStopAnimation : onRunHijliDemo}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              isAnimating || activePreset === 'hijli'
                ? 'border-[#141E22] bg-[#141E22] text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            {isAnimating ? 'Stop Hijli Playback' : 'Hijli 2:30 → 5:00 AM (Creeping Fog)'}
          </button>

          <button
            type="button"
            onClick={onRunDelhiRushDemo}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePreset === 'delhi'
                ? 'border-[#141E22] bg-[#141E22] text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Delhi Fog Rush (75m Traffic)
          </button>

          <button
            type="button"
            onClick={() => onSelectConnectionPreset('normal')}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePreset === 'normal'
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Normal Fog
          </button>

          <button
            type="button"
            onClick={() => onSelectConnectionPreset('stale')}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePreset === 'stale'
                ? 'border-amber-700 bg-amber-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Stale Update (&gt;45m)
          </button>

          <button
            type="button"
            onClick={() => onSelectConnectionPreset('heavy')}
            className={`whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePreset === 'heavy'
                ? 'border-rose-700 bg-rose-700 text-white'
                : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
            }`}
          >
            Heavy Fog (+50m)
          </button>

          <button
            type="button"
            onClick={onReset}
            className="ml-auto whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-3.5 py-2 text-xs font-semibold text-[#526066] transition hover:bg-[#F7F7F4] hover:text-[#141E22]"
          >
            Reset
          </button>
        </div>

        {/* Fine-grained Step Controls for Boarding Mode */}
        {mode === 'boarding' && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E2E4E0] pt-3">
            <span className="mr-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
              Manual Ticks:
            </span>
            <button
              type="button"
              disabled={!canAdvanceStop || isAnimating}
              onClick={onAdvanceStop}
              className="rounded-lg border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-1.5 text-xs font-semibold text-[#141E22] transition hover:bg-[#ECEEE9] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Advance +1 Stop
            </button>
            <button
              type="button"
              disabled={isAnimating}
              onClick={onAddDelay}
              className="rounded-lg border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-1.5 text-xs font-semibold text-[#141E22] transition hover:bg-[#ECEEE9] disabled:cursor-not-allowed disabled:opacity-40"
            >
              +30m ETA Creep
            </button>
            <button
              type="button"
              disabled={isAnimating}
              onClick={onToggleStale}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                isStale
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border-[#E2E4E0] bg-[#F7F7F4] text-[#141E22] hover:bg-[#ECEEE9]'
              }`}
            >
              {isStale ? 'Restore Fresh Feed (4m)' : 'Simulate Stale Feed (52m)'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
