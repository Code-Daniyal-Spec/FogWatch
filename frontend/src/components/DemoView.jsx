import React, { useState } from 'react';
import { isRemoteApiConfigured } from '../utils/api';
import BoardingWatch from './BoardingWatch';
import ConnectionWatch from './ConnectionWatch';

export default function DemoView() {
  const [mode, setMode] = useState('boarding');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [pendingPreset, setPendingPreset] = useState(null);
  const remoteApi = isRemoteApiConfigured();

  const triggerPreset = (targetMode, name) => {
    setMode(targetMode);
    setPendingPreset({ name, nonce: Date.now() });
  };

  return (
    <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 py-6">
      {/* Demo Header & Mode Toggle */}
      <div className="mb-5 flex flex-col gap-3 border-b border-[#E2E4E0] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold tracking-tight text-[#141E22]">
              Interactive Live Demo
            </h1>
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              SIMULATED TRAIN FEED
            </span>
            <span className="rounded-md border border-[#E2E4E0] bg-white px-2 py-0.5 font-mono text-[11px] text-[#526066]">
              {remoteApi ? 'AWS HTTP API' : 'LOCAL MOCK ENGINE'}
            </span>
          </div>
          <p className="mt-1.5 text-base text-[#526066]">
            Adjust commute lead times, inspect physical upstream checkpoints, and simulate winter fog
            delays or stale telemetry.
          </p>
        </div>

        {/* Single-line Mode Toggle */}
        <div
          role="tablist"
          aria-label="Watch Mode"
          className="inline-flex shrink-0 rounded-xl border border-[#E2E4E0] bg-white p-1 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'boarding'}
            onClick={() => setMode('boarding')}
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
            onClick={() => setMode('connection')}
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
        <BoardingWatch
          voiceEnabled={voiceEnabled}
          onToggleVoice={setVoiceEnabled}
          pendingPreset={pendingPreset}
          onConsumePreset={() => setPendingPreset(null)}
          onSwitchToConnectionPreset={(name) => triggerPreset('connection', name)}
        />
      ) : (
        <ConnectionWatch
          voiceEnabled={voiceEnabled}
          onToggleVoice={setVoiceEnabled}
          pendingPreset={pendingPreset}
          onConsumePreset={() => setPendingPreset(null)}
          onSwitchToBoardingPreset={(name) => triggerPreset('boarding', name)}
        />
      )}
    </div>
  );
}
