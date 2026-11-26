// Web Speech API wrapper: text -> speech.

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let cachedVoices = [];

export function loadVoices() {
  if (!synth) return Promise.resolve([]);
  return new Promise((resolve) => {
    const tryGet = () => {
      const v = synth.getVoices() || [];
      if (v.length) {
        cachedVoices = v;
        resolve(v);
      } else {
        setTimeout(tryGet, 150);
      }
    };
    tryGet();
    synth.onvoiceschanged = () => {
      cachedVoices = synth.getVoices() || [];
    };
  });
}

export function getVoices() {
  if (synth) {
    const v = synth.getVoices();
    if (v && v.length) cachedVoices = v;
  }
  return cachedVoices;
}

export function isSupported() {
  return !!synth && typeof window.SpeechSynthesisUtterance !== 'undefined';
}

export function speak(text, { rate = 1, pitch = 1, voiceURI } = {}) {
  if (!isSupported() || !text) return false;
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = rate;
  utter.pitch = pitch;
  utter.lang = 'en-US';
  const voice = getVoices().find((v) => v.voiceURI === voiceURI);
  if (voice) utter.voice = voice;
  synth.speak(utter);
  return true;
}

export function stopSpeaking() {
  if (synth) synth.cancel();
}
