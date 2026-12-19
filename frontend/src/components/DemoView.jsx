import React, { useState } from 'react';
import { stopLoopingAlarm } from '../utils/alarm';
import BoardingWatch from './BoardingWatch';
import ConnectionWatch from './ConnectionWatch';

export default function DemoView({ onNavigate }) {
  const [mode, setMode] = useState('boarding');

  const handleSwitchMode = (nextMode) => {
    if (nextMode === mode) return;
    stopLoopingAlarm();
    setMode(nextMode);
  };

  return (
    <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 pt-10 pb-14 space-y-6">
      {/* Clean 1-line Simulated Sandbox Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-[15px] text-amber-950">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-amber-950">
            Simulated Sandbox
          </span>
          <span>
            Uses deterministic fog &amp; train data so you can test alerts instantly. Switch to{' '}
            <button
              type="button"
              onClick={() => onNavigate?.('/app')}
              className="font-mono font-semibold underline underline-offset-4 hover:text-[#141E22]"
            >
              /app
            </button>{' '}
            for live rail tracking.
          </span>
        </div>
      </div>

      {/* Header & Clean 2-Tab Mode Toggle (matching /app) */}
      <div className="flex flex-col gap-3 border-b border-[#E2E4E0] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
            Judges&apos; Live Demo
          </h1>
          <p className="mt-1.5 text-base leading-relaxed text-slate-700">
            Test physical checkpoint wake-ups, live-traffic trigger shifts, staleness honesty, and
            missed-connection recovery in seconds.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Demo Watch Mode"
          className="inline-flex shrink-0 rounded-xl border border-[#E2E4E0] bg-white p-1 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'boarding'}
            onClick={() => handleSwitchMode('boarding')}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === 'boarding'
                ? 'bg-[#141E22] text-white'
                : 'text-[#526066] hover:text-[#141E22]'
            }`}
          >
            Boarding Watch
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'connection'}
            onClick={() => handleSwitchMode('connection')}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === 'connection'
                ? 'bg-[#141E22] text-white'
                : 'text-[#526066] hover:text-[#141E22]'
            }`}
          >
            Connection Watch
          </button>
        </div>
      </div>

      {mode === 'boarding' ? (
        <BoardingWatch onNavigate={onNavigate} />
      ) : (
        <ConnectionWatch onNavigate={onNavigate} />
      )}
    </div>
  );
}
