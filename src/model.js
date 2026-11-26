import * as tf from '@tensorflow/tfjs';

// Pre-trained ASL classifier (TensorFlow.js layers model trained on MediaPipe
// hand landmarks). Model + scaler live in public/models/asl/.
const BASE = import.meta.env.BASE_URL;
const MODEL_URL = `${BASE}models/asl/model.json`;
const SCALER_URL = `${BASE}models/asl/minmax_scaler.json`;

// Class order comes from sklearn LabelEncoder over the dataset folder names,
// sorted alphabetically: A..Z, then "del", "nothing", "space" (29 classes total).
export const LABELS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  'del', 'nothing', 'space',
];

export const CONFIDENCE_THRESHOLD = 0.8;

let model = null;
let scaler = null;

export function isModelReady() {
  return !!model && !!scaler;
}

export async function loadASLModel(onStatus = () => {}) {
  if (isModelReady()) return;

  onStatus('Starting TensorFlow.js…');
  try {
    await tf.setBackend('webgl');
    await tf.ready();
  } catch {
    await tf.setBackend('cpu');
    await tf.ready();
  }

  onStatus('Loading ASL model…');
  model = await tf.loadLayersModel(MODEL_URL);

  const res = await fetch(SCALER_URL);
  if (!res.ok) throw new Error(`Could not load scaler (${res.status})`);
  scaler = await res.json();

  // Warm up the graph so the first real prediction isn't slow.
  tf.tidy(() => model.predict(tf.zeros([1, 63])).dataSync());

  onStatus('ASL model ready');
}

// Flatten 21 landmarks to the 63-vector the model expects (x, y, z per point).
function flatten(landmarks) {
  const out = new Array(63);
  for (let i = 0; i < 21; i++) {
    const p = landmarks[i];
    out[i * 3] = p.x;
    out[i * 3 + 1] = p.y;
    out[i * 3 + 2] = p.z ?? 0;
  }
  return out;
}

// Apply the same transform the model was trained with (sklearn MinMaxScaler):
//   X_scaled = X * scale_ + min_
function scale(raw) {
  const scaled = new Array(63);
  for (let i = 0; i < 63; i++) scaled[i] = raw[i] * scaler.scale_[i] + scaler.min_[i];
  return scaled;
}

export function predict(landmarks) {
  if (!isModelReady() || !landmarks || landmarks.length < 21) return null;

  const input = scale(flatten(landmarks));

  return tf.tidy(() => {
    const logits = model.predict(tf.tensor2d([input], [1, 63]));
    const probs = logits.dataSync();
    let best = 0;
    for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
    return {
      label: LABELS[best],
      confidence: probs[best],
      index: best,
    };
  });
}
