export function formatForSpeech(text) {
  if (!text) return '';
  return String(text)
    .replace(/\bFogWatch\b/gi, 'Fog Watch')
    .replace(/\bJn\.?\b/g, 'Junction')
    .replace(/\bSched\b/g, 'Scheduled')
    .replace(/\s*\([A-Z0-9]{2,6}\)/g, '')
    .replace(/\b(\d)(\d)(\d)(\d)(\d)\b/g, '$1 $2 $3 $4 $5')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function selectBestEnglishVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const preferredLangs = ['en-IN', 'en-GB', 'en-US'];

  for (const lang of preferredLangs) {
    const exactNatural = voices.find(
      (v) =>
        v.lang === lang &&
        (v.localService || /natural|neural|google|samantha|daniel|rishi|veena/i.test(v.name))
    );
    if (exactNatural) return exactNatural;

    const exact = voices.find((v) => v.lang === lang);
    if (exact) return exact;
  }

  return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en')) || null;
}

export function speakAlertText(text) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const formatted = formatForSpeech(text);
    if (!formatted) return false;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(formatted);
    const voices = window.speechSynthesis.getVoices();
    const chosenVoice = selectBestEnglishVoice(voices);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    } else {
      utterance.lang = 'en-IN';
    }
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
