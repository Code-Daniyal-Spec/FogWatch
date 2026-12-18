import React, { useState } from 'react';
import { speakAlertText } from '../utils/speech';

export { speakAlertText };

export default function AlertChannelCard({
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  alertSent,
  isRemoteApi,
}) {
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const handleTest = () => {
    const ok = onTestVoice();
    setVoiceFeedback(
      ok
        ? 'Speaking test alert via browser speechSynthesis.'
        : 'Speech synthesis is not supported in this browser.'
    );
  };

  return (
    <div className="rounded-2xl border border-[#E2E4E0] bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#526066]">
          Alert Channels
        </span>
        {alertSent ? (
          <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-800">
            SNS SENT (DEDUPED)
          </span>
        ) : (
          <span className="rounded-md border border-[#E2E4E0] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] text-[#526066]">
            ARMED
          </span>
        )}
      </div>

      <div className="mt-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#141E22]">
            SNS Email Alert (via AWS ap-southeast-2)
          </span>
        </div>
        <p className="mt-1 text-xs text-[#526066]">
          {isRemoteApi
            ? 'Publishes once on first transition into Leave Now or Connection at Risk.'
            : 'Simulated locally via alert_sent deduplication until VITE_API_URL is set.'}
        </p>
      </div>

      <div className="mt-3 space-y-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-3">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[#141E22]">
              Speak Alert Out Loud (Voice)
            </div>
            <div className="text-xs text-[#526066]">
              Auto-speaks on transition to Leave Now / Connection at Risk
            </div>
          </div>
          <input
            type="checkbox"
            checked={voiceEnabled}
            onChange={(e) => onToggleVoice(e.target.checked)}
            className="h-4 w-4 rounded border-[#E2E4E0] text-[#141E22] focus:ring-[#141E22]"
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleTest}
            className="whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-white px-3 py-1.5 text-xs font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
          >
            Test Voice Alert
          </button>
          {!speechSupported && (
            <span className="font-mono text-[11px] text-amber-700">Voice API unavailable</span>
          )}
        </div>

        {voiceFeedback && <p className="text-xs text-[#526066]">{voiceFeedback}</p>}
      </div>
    </div>
  );
}
