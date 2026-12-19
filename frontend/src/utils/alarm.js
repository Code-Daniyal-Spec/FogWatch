import { createSpeechUtterance, formatForSpeech } from './speech';

export { formatForSpeech };

const REPEAT_PAUSE_MS = 2500;
const CHIME_LEAD_MS = 450;

let sharedAudioCtx = null;
let currentLoopToken = 0;
let chimeDelayTimer = null;
let repeatDelayTimer = null;
let fallbackEndTimer = null;
let activeWakeLockControllers = new Set();

function getOrCreateAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function clearPendingTimers() {
  if (chimeDelayTimer !== null) {
    clearTimeout(chimeDelayTimer);
    chimeDelayTimer = null;
  }
  if (repeatDelayTimer !== null) {
    clearTimeout(repeatDelayTimer);
    repeatDelayTimer = null;
  }
  if (fallbackEndTimer !== null) {
    clearTimeout(fallbackEndTimer);
    fallbackEndTimer = null;
  }
}

/**
 * Unlock Web Audio and Web Speech synthesis inside a user click gesture
 * so subsequent background polling ticks can play chimes and voice alerts.
 */
export function unlockAudioAndSpeech() {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }
  } catch {
    // Ignore audio context restrictions
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Ignore speech synthesis init errors
  }
}

/**
 * Play a subtle two-tone wake-up chime using the Web Audio API.
 */
export function playAlarmChime() {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0, duration: 0.22 },
      { freq: 659.25, start: 0.24, duration: 0.34 },
    ];

    notes.forEach(({ freq, start, duration }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    });

    return true;
  } catch {
    return false;
  }
}

/**
 * Immediately cancel speechSynthesis, clear any pending loop/fallback timeouts,
 * and release any active Screen Wake Locks.
 */
export function stopAlarm() {
  currentLoopToken += 1;
  clearPendingTimers();

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore
  }

  activeWakeLockControllers.forEach((controller) => {
    controller.stop().catch(() => {});
  });
}

export const stopLoopingAlarm = stopAlarm;

/**
 * Start an utterance.onend-driven voice alarm loop:
 * plays the subtle chime, speaks the entire formatted utterance without cutting off,
 * then waits 2.5 seconds after onend (with a safe fallback timeout) before repeating.
 */
export function startLoopingAlarm(getMessage, pauseMs = REPEAT_PAUSE_MS) {
  currentLoopToken += 1;
  clearPendingTimers();
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore
  }

  const token = currentLoopToken;

  const scheduleNextCycle = () => {
    if (token !== currentLoopToken) return;
    if (fallbackEndTimer !== null) {
      clearTimeout(fallbackEndTimer);
      fallbackEndTimer = null;
    }
    repeatDelayTimer = setTimeout(() => {
      repeatDelayTimer = null;
      runCycle();
    }, pauseMs);
  };

  const runCycle = () => {
    if (token !== currentLoopToken) return;

    playAlarmChime();

    const rawMsg = typeof getMessage === 'function' ? getMessage() : String(getMessage || '');
    const formatted = formatForSpeech(rawMsg);

    chimeDelayTimer = setTimeout(() => {
      chimeDelayTimer = null;
      if (token !== currentLoopToken) return;

      if (!formatted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        scheduleNextCycle();
        return;
      }

      const utterance = createSpeechUtterance(formatted);
      if (!utterance) {
        scheduleNextCycle();
        return;
      }

      let cycleFinished = false;
      const onFinish = () => {
        if (cycleFinished || token !== currentLoopToken) return;
        cycleFinished = true;
        scheduleNextCycle();
      };

      utterance.onend = onFinish;
      utterance.onerror = onFinish;

      // Safe fallback timeout in case a browser drops utterance.onend
      const estimatedDurationMs = Math.max(12000, Math.min(35000, formatted.length * 120));
      fallbackEndTimer = setTimeout(onFinish, estimatedDurationMs);

      try {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        onFinish();
      }
    }, CHIME_LEAD_MS);
  };

  runCycle();
  return () => stopAlarm();
}

/**
 * Manage Screen Wake Lock with automatic re-acquire when tab becomes visible again.
 */
export function createWakeLockController(onChange) {
  let sentinel = null;
  let desired = false;

  const notify = (locked) => {
    if (typeof onChange === 'function') {
      onChange(locked);
    }
  };

  const acquire = async () => {
    if (
      !desired ||
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible'
    ) {
      return false;
    }
    try {
      if (sentinel && !sentinel.released) {
        notify(true);
        return true;
      }
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        notify(false);
      });
      notify(true);
      return true;
    } catch {
      notify(false);
      return false;
    }
  };

  const handleVisibilityChange = () => {
    if (desired && document.visibilityState === 'visible') {
      acquire();
    }
  };

  const controller = {
    async start() {
      desired = true;
      activeWakeLockControllers.add(controller);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      return acquire();
    },
    async stop() {
      desired = false;
      activeWakeLockControllers.delete(controller);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (sentinel) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release errors
        }
        sentinel = null;
      }
      notify(false);
    },
  };

  return controller;
}
