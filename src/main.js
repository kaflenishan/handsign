import {
  loadASLModel,
  isModelReady,
  predict,
  LABELS,
  CONFIDENCE_THRESHOLD,
} from './model.js';
import {
  isSupported as speechSupported,
  loadVoices,
  getVoices,
  speak,
  stopSpeaking,
} from './speech.js';
import { COMMON_WORDS } from './words.js';
import { SIGN_URLS } from './signUrls.js';
import { LETTER_HINTS } from './signs.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const MP_VERSION = '0.10.14';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MP_WASM = `${MP_URL}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Adaptive confirmation: the "hold" slider sets the max frames; a very confident
// prediction can commit earlier. ~20 fps detection.
const EARLY_CONFIDENCE = 0.92;
const EARLY_FRACTION = 0.6;
const DETECT_INTERVAL_MS = 50;

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const el = (id) => document.getElementById(id);
const video = el('video');
const overlay = el('overlay');
const ctx = overlay.getContext('2d');
const ui = {
  start: el('btnStart'),
  status: el('status'),
  placeholder: el('placeholder'),
  currentSign: el('currentSign'),
  stabilityBar: el('stabilityBar'),
  output: el('output'),
  space: el('btnSpace'),
  back: el('btnBack'),
  clear: el('btnClear'),
  speak: el('btnSpeak'),
  stop: el('btnStop'),
  manual: el('manualInput'),
  speakManual: el('btnSpeakManual'),
  autoSpeak: el('autoSpeak'),
  voice: el('voiceSelect'),
  hold: el('hold'),
  holdVal: el('holdVal'),
  rate: el('rate'),
  rateVal: el('rateVal'),
  pitch: el('pitch'),
  pitchVal: el('pitchVal'),
  suggestions: el('suggestions'),
  error: el('error'),
  legendGrid: el('legendGrid'),
  signGrid: el('signGrid'),
  lightbox: el('lightbox'),
  lightboxImg: el('lightboxImg'),
  lightboxCap: el('lightboxCap'),
  lightboxClose: el('lightboxClose'),
  cameraBtn: el('cameraBtn'),
};

const state = {
  detector: null,
  running: false,
  stream: null,
  lastVideoTime: -1,
  lastDetect: 0,
  buffer: [],
  lastEmitted: null,
  gap: 0,
  output: '',
  mirrored: false,
};

let modelPromise = null;

function ensureModel() {
  if (!modelPromise) modelPromise = loadASLModel(setStatus);
  return modelPromise;
}

function setStatus(msg) {
  ui.status.textContent = msg;
}

function setError(msg) {
  ui.error.textContent = msg || '';
}

function renderLegend() {
  ui.legendGrid.innerHTML = '';
  const descriptions = {
    del: 'delete last',
    nothing: 'no sign',
    space: 'open palm = space',
  };
  for (const label of LABELS) {
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `<b>${label === 'space' ? '␣' : label}</b><span>${
      descriptions[label] || 'letter'
    }</span>`;
    ui.legendGrid.appendChild(item);
  }
}

async function renderSigns() {
  ui.signGrid.innerHTML = '';
  let local = new Set();
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}signs/manifest.json`, { cache: 'no-store' });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) local = new Set(list);
    }
  } catch {
    /* nothing bundled locally — fall back to the Wikimedia URLs */
  }

  for (const letter of ALPHABET) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'sign-card';
    card.title = `Enlarge the sign for ${letter}`;

    const media = document.createElement('div');
    media.className = 'sign-media';
    const img = document.createElement('img');
    img.alt = `ASL handshape for ${letter}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = local.has(letter)
      ? `${import.meta.env.BASE_URL}signs/${letter}.svg`
      : SIGN_URLS[letter];
    img.addEventListener('error', () => {
      if (!img.dataset.fallback && img.src !== SIGN_URLS[letter]) {
        img.dataset.fallback = '1';
        img.src = SIGN_URLS[letter];
        return;
      }
      media.classList.add('missing');
      media.textContent = letter;
      img.remove();
    });
    media.appendChild(img);

    const label = document.createElement('div');
    label.className = 'sign-label';
    label.innerHTML = `<b>${letter}</b>`;

    const hint = document.createElement('div');
    hint.className = 'sign-hint';
    hint.textContent = LETTER_HINTS[letter] || '';

    card.append(media, label, hint);
    card.addEventListener('click', () => openLightbox(letter, img.currentSrc || img.src));
    ui.signGrid.appendChild(card);
  }
}

function openLightbox(letter, src) {
  ui.lightboxImg.src = src;
  ui.lightboxImg.alt = `ASL handshape for ${letter}`;
  ui.lightboxCap.textContent = `${letter} — ${LETTER_HINTS[letter] || ''}`;
  ui.lightbox.hidden = false;
  document.body.classList.add('no-scroll');
}

function closeLightbox() {
  ui.lightbox.hidden = true;
  ui.lightboxImg.removeAttribute('src');
  document.body.classList.remove('no-scroll');
}

function speechOptions() {
  return {
    rate: Number(ui.rate.value),
    pitch: Number(ui.pitch.value),
    voiceURI: ui.voice.value,
  };
}

function refreshVoiceList() {
  const voices = getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
  const all = voices.length ? voices : getVoices();
  const current = ui.voice.value;
  ui.voice.innerHTML = '';
  for (const v of all) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    ui.voice.appendChild(opt);
  }
  if (current && all.some((v) => v.voiceURI === current)) ui.voice.value = current;
}

function syncOutput() {
  ui.output.value = state.output;
  ui.output.scrollTop = ui.output.scrollHeight;
}

const WORD_RE = /[A-Za-z']+$/;

function currentWord() {
  const match = state.output.match(WORD_RE);
  return match ? match[0].toUpperCase() : '';
}

function updateSuggestions() {
  ui.suggestions.innerHTML = '';
  const prefix = currentWord();
  if (prefix.length < 2) return;

  const seen = new Set();
  const matches = [];
  for (const w of COMMON_WORDS) {
    if (w.length <= prefix.length || !w.startsWith(prefix) || seen.has(w)) continue;
    seen.add(w);
    matches.push(w);
  }
  matches.sort((a, b) => a.length - b.length || a.localeCompare(b));

  for (const word of matches.slice(0, 6)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion';
    btn.title = `Complete "${word}"`;
    btn.innerHTML = `<span class="typed">${prefix}</span><span class="rest">${word.slice(
      prefix.length
    )}</span>`;
    btn.addEventListener('click', () => acceptSuggestion(word));
    ui.suggestions.appendChild(btn);
  }
}

function acceptSuggestion(word) {
  state.output = state.output.replace(WORD_RE, '') + word + ' ';
  syncOutput();
  if (ui.autoSpeak.value === 'words') speak(word, speechOptions());
  updateSuggestions();
  setStatus(`Completed “${word}”.`);
}

function commit(label) {
  if (label === 'nothing') return;

  if (label === 'del') {
    state.output = state.output.slice(0, -1);
    syncOutput();
    updateSuggestions();
    return;
  }

  if (label === 'space') {
    if (state.output && !state.output.endsWith(' ')) state.output += ' ';
    const word = (state.output.trim().split(/\s+/).pop() || '').trim();
    if (ui.autoSpeak.value === 'words' && word) speak(word, speechOptions());
    syncOutput();
    updateSuggestions();
    return;
  }

  // A–Z
  state.output += label;
  if (ui.autoSpeak.value === 'letters') speak(label, speechOptions());
  syncOutput();
  updateSuggestions();
}

const SIGN_GLYPH = { space: '␣', del: '⌫', nothing: '·' };

function holdFrames() {
  return Number(ui.hold.value) || 8;
}

function onPrediction(pred) {
  const rawLabel = pred?.label ?? null;
  const confidence = pred?.confidence ?? 0;
  const confident = pred && confidence >= CONFIDENCE_THRESHOLD ? pred.label : null;

  // Live badge: latest prediction + confidence.
  if (rawLabel) {
    ui.currentSign.textContent = SIGN_GLYPH[rawLabel] || rawLabel;
    ui.currentSign.title = `${rawLabel} — ${(confidence * 100).toFixed(0)}%`;
    ui.currentSign.style.opacity = confidence >= CONFIDENCE_THRESHOLD ? '1' : '0.45';
  } else {
    ui.currentSign.textContent = '–';
    ui.currentSign.title = '';
    ui.currentSign.style.opacity = '1';
  }

  const usable = confident && confident !== 'nothing' ? confident : null;
  const max = holdFrames();

  if (usable) {
    state.gap = 0;
    const prev = state.buffer[state.buffer.length - 1];
    if (prev && prev.label !== usable) state.buffer = [];
    state.buffer.push({ label: usable, confidence });
    if (state.buffer.length > max) state.buffer.shift();
  } else {
    state.buffer = [];
    state.gap += 1;
    if (state.gap > 5) state.lastEmitted = null;
  }

  const stable =
    state.buffer.length > 0 && state.buffer.every((b) => b.label === state.buffer[0].label);
  const avgConf = stable
    ? state.buffer.reduce((sum, b) => sum + b.confidence, 0) / state.buffer.length
    : 0;

  ui.stabilityBar.style.width = `${Math.min(100, (state.buffer.length / max) * 100)}%`;

  const earlyFrames = Math.max(4, Math.round(max * EARLY_FRACTION));
  const ready =
    stable &&
    (state.buffer.length >= max ||
      (state.buffer.length >= earlyFrames && avgConf >= EARLY_CONFIDENCE));

  if (ready) {
    const sign = state.buffer[0].label;
    if (sign !== state.lastEmitted) {
      commit(sign);
      state.lastEmitted = sign;
      state.buffer = [];
      ui.stabilityBar.style.width = '0%';
    }
  }
}

function drawResults(results) {
  if (!overlay.width || !overlay.height) return;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!results.landmarks) return;

  const w = overlay.width;
  const h = overlay.height;

  for (const lm of results.landmarks) {
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.strokeStyle = 'rgba(79, 140, 255, 0.9)';
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(lm[a].x * w, lm[a].y * h);
      ctx.lineTo(lm[b].x * w, lm[b].y * h);
    }
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    for (const p of lm) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(2, w * 0.006), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

async function initDetector() {
  setStatus('Loading hand-tracking model…');
  const { HandLandmarker, FilesetResolver } = await import(/* @vite-ignore */ MP_URL);
  const vision = await FilesetResolver.forVisionTasks(MP_WASM);
  const options = {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  };
  try {
    return await HandLandmarker.createFromOptions(vision, options);
  } catch (err) {
    options.baseOptions.delegate = 'CPU';
    return await HandLandmarker.createFromOptions(vision, options);
  }
}

let currentFacing = 'user';

async function startCamera() {
  setError('');
  try {
    if (!isModelReady()) {
      setStatus('Loading ASL model…');
      await ensureModel();
    }
    setStatus('Requesting camera…');
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: currentFacing },
      audio: false,
    });
    video.srcObject = state.stream;
    await video.play();
    
    // Apply mirror effect if enabled
    if (state.mirrored) {
      video.style.transform = 'scaleX(-1)';
      ui.mirrorToggle.checked = true;
    } else {
      video.style.transform = 'none';
      ui.mirrorToggle.checked = false;
    }
    
    ui.placeholder.classList.add('hidden');

    if (!state.detector) state.detector = await initDetector();

    state.running = true;
    ui.start.textContent = 'Camera on';
    ui.start.disabled = true;
    setStatus('Ready — hold a sign steady to add it.');
    loop();
  } catch (err) {
    console.error(err);
    setError(
      err?.name === 'NotAllowedError'
        ? 'Camera permission denied. Allow access and refresh.'
        : `Could not start camera: ${err?.message || err}`
    );
    setStatus('Camera not running.');
  }
}

function switchCamera() {
  // Toggle between front (user) and back (environment)
  currentFacing = currentFacing === 'user' ? 'environment' : 'user';

  // Update button text
  ui.cameraBtn.textContent = currentFacing === 'user' ? 'Front' : 'Back';

  // If camera is running, stop and restart with new facing mode
  if (state.running) {
    state.running = false;
    ui.start.textContent = 'Start camera';
    ui.start.disabled = false;
    // Stop existing stream
    if (state.stream) {
      state.stream.getTracks().forEach(track => track.stop());
    }
    // Restart camera
    startCamera();
  }
}

function toggleMirror() {
  state.mirrored = !state.mirrored;
  ui.start.title = state.mirrored ? 'Mirror on' : 'Mirror off';
  
  // Apply CSS transform to video element
  if (state.mirrored) {
    video.style.transform = 'scaleX(-1)';
  } else {
    video.style.transform = 'none';
  }
}

function loop() {
  if (!state.running) return;
  const now = performance.now();
  const due =
    !document.hidden &&
    video.readyState >= 2 &&
    state.detector &&
    video.currentTime !== state.lastVideoTime &&
    now - state.lastDetect >= DETECT_INTERVAL_MS;

  if (due) {
    state.lastDetect = now;
    state.lastVideoTime = video.currentTime;
    try {
      const results = state.detector.detectForVideo(video, now);
      drawResults(results);
      const hand = results.landmarks && results.landmarks[0];
      onPrediction(hand ? predict(hand) : null);
    } catch (err) {
      console.error(err);
    }
  }
  requestAnimationFrame(loop);
}

function resizeOverlay() {
  if (video.videoWidth) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
  }
}

function bindEvents() {
  ui.start.addEventListener('click', startCamera);
  ui.cameraBtn.addEventListener('click', switchCamera);
  ui.mirrorToggle.addEventListener('change', toggleMirror);
  video.addEventListener('loadedmetadata', resizeOverlay);

  ui.lightboxClose.addEventListener('click', closeLightbox);
  ui.lightbox.addEventListener('click', (e) => {
    if (e.target === ui.lightbox) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !ui.lightbox.hidden) closeLightbox();
  });

  ui.space.addEventListener('click', () => commit('space'));
  ui.back.addEventListener('click', () => {
    state.output = state.output.slice(0, -1);
    syncOutput();
  });
  ui.clear.addEventListener('click', () => {
    state.output = '';
    state.lastEmitted = null;
    state.buffer = [];
    syncOutput();
    setStatus('Cleared.');
  });
  ui.speak.addEventListener('click', () => {
    const text = state.output.trim();
    if (!text) {
      setStatus('Nothing to speak yet.');
      return;
    }
    speak(text, speechOptions());
  });
  ui.stop.addEventListener('click', () => stopSpeaking());

  ui.speakManual.addEventListener('click', speakManual);
  ui.manual.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') speakManual();
  });

  ui.output.addEventListener('input', () => {
    state.output = ui.output.value;
    updateSuggestions();
  });

  ui.hold.addEventListener('input', () => {
    ui.holdVal.textContent = `${ui.hold.value} frames`;
    state.buffer = [];
    ui.stabilityBar.style.width = '0%';
  });

  ui.rate.addEventListener('input', () => {
    ui.rateVal.textContent = Number(ui.rate.value).toFixed(1);
  });
  ui.pitch.addEventListener('input', () => {
    ui.pitchVal.textContent = Number(ui.pitch.value).toFixed(1);
  });
}

function speakManual() {
  const text = ui.manual.value.trim();
  if (!text) return;
  if (!speak(text, speechOptions())) {
    setError('Speech synthesis is not available in this browser.');
    return;
  }
  ui.manual.value = '';
}

async function init() {
  renderLegend();
  renderSigns();
  bindEvents();

  setStatus('Loading ASL model…');
  ensureModel()
    .then(() => {
      if (!state.running) setStatus('Model ready — click Start camera.');
    })
    .catch((e) => setError(`ASL model failed to load: ${e.message}`));

  if (!speechSupported()) {
    setError('Speech synthesis is not supported in this browser. Text output will still work.');
  } else {
    loadVoices().then(refreshVoiceList);
    setTimeout(refreshVoiceList, 400);
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    setError('Camera API unavailable. Use a modern browser on https:// or localhost.');
    ui.start.disabled = true;
  }
}

init();
