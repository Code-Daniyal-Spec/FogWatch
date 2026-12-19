import React, { useEffect, useState } from 'react';
import {
  startLoopingAlarm,
  stopLoopingAlarm,
  unlockAudioAndSpeech,
} from '../utils/alarm';
import { speakAlertText } from '../utils/speech';

export { speakAlertText };

export default function AlertChannelCard({
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  getLoopAlarmMessage,
  alertSent,
  isRemoteApi,
}) {
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const [isLoopingTest, setIsLoopingTest] = useState(false);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      stopLoopingAlarm();
    };
  }, []);

  const handleTest = () => {
    const ok = onTestVoice();
    setVoiceFeedback(
      ok
        ? 'Speaking single test alert via browser speechSynthesis.'
        : 'Speech synthesis is not supported in this browser.'
    );
  };

  const handleStartLoopTest = () => {
    unlockAudioAndSpeech();
    setIsLoopingTest(true);
    setVoiceFeedback('Looping voice alarm active (pauses 2.5s after each announcement until dismissed).');
    startLoopingAlarm(() => {
      if (typeof getLoopAlarmMessage === 'function') {
        return getLoopAlarmMessage();
      }
      return 'FogWatch wake up alarm. Your train has crossed the physical trigger checkpoint. Leave now for the station.';
    });
  };

  const handleDismissLoopTest = () => {
    stopLoopingAlarm();
    setIsLoopingTest(false);
    setVoiceFeedback('Alarm dismissed.');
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

      {isLoopingTest && (
        <div
          role="alertdialog"
          aria-label="Looping Voice Alarm Active"
          className="mt-3 rounded-xl border-2 border-rose-500 bg-rose-50 p-3.5"
        >
          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-rose-800">
            Looping Alarm Active
          </div>
          <p className="mt-1 text-sm text-rose-950">
            Chime + full voice announcement repeats cleanly until dismissed.
          </p>
          <button
            type="button"
            onClick={handleDismissLoopTest}
            className="mt-2.5 w-full rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-800"
          >
            I&apos;m Awake — Dismiss Alarm
          </button>
        </div>
      )}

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={isLoopingTest ? handleDismissLoopTest : handleStartLoopTest}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isLoopingTest
                ? 'bg-rose-700 text-white hover:bg-rose-800'
                : 'bg-[#141E22] text-white hover:bg-[#233137]'
            }`}
          >
            {isLoopingTest ? 'Dismiss Looping Alarm' : 'Test Looping Voice Alarm'}
          </button>
          <button
            type="button"
            onClick={handleTest}
            className="whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-white px-3 py-1.5 text-xs font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
          >
            Single Voice Test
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
