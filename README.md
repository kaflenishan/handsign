# SignSpeak

Browser-based **ASL fingerspelling → text → speech** translator.

- **Hand tracking:** [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (21 hand landmarks, runs in-browser).
- **Recognition:** a **pre-trained TensorFlow.js model** trained on MediaPipe landmarks — a real neural network, not hand-written rules.
- **Speech:** the browser's built-in Web Speech API.

Everything runs locally in the browser; no video leaves the device.

## Model files

The classifier is a TF.js layers model from the open-source
[`feniatriestocode/sign-translate`](https://github.com/feniatriestocode/sign-translate)
project. The model expects a 63-value vector (21 landmarks × x, y, z) and outputs
29 classes: `A–Z`, `del`, `nothing`, `space`.

Three files are required and already placed in `public/models/asl/`:

| File | Size |
| ---- | ---- |
| `model.json` | ~4 KB (topology + weights manifest) |
| `group1-shard1of1.bin` | ~582 KB (weights) |
| `minmax_scaler.json` | ~5 KB (the exact sklearn MinMaxScaler it was trained with) |

To re-download them (or fetch on another machine):

```powershell
$dir = "public\models\asl"; New-Item -ItemType Directory -Force -Path $dir | Out-Null
$base = "https://cdn.jsdelivr.net/gh/feniatriestocode/sign-translate@main/docs"
foreach ($f in "model.json","group1-shard1of1.bin","minmax_scaler.json") {
  curl.exe -L -o "$dir\$f" "$base/$f"
}
```

> Check the upstream repo's license before redistribution; it is a third-party model.

## Preprocessing (must match training)

The model was trained on **raw image-space landmarks**, so we apply exactly its
published scaler — `scaled = raw * scale_ + min_` (sklearn `MinMaxScaler`). A
wrist-relative transform would *not* match this model and lowers accuracy. The
scaling lives in `src/model.js`.

## Run

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5173` URL (use `npm run dev -- --host` and an
HTTPS tunnel for phones), click **Start camera**, and allow camera access.

Production: `npm run build` → `npm run preview`.

## Learn the signs (reference gallery)

The page has a **Learn the signs** panel: all 26 ASL handshapes with a short hint;
tap a card to enlarge. The images are public-domain SVG handshapes (wpclipart.com,
via Wikimedia Commons `Category:ASL_letters`).

They are **not committed** by default. The gallery falls back to the Wikimedia
URLs at runtime, so it still shows in any normal browser. To make it
self-contained/offline, download them locally once:

```bash
npm run fetch-signs
```

That writes `public/signs/<LETTER>.svg` plus a `manifest.json`. If downloads return
HTTP 403 (Wikimedia blocks some datacenter IPs), open
<https://commons.wikimedia.org/wiki/Category:ASL_letters>, save each
`Sign language X.svg` as `public/signs/X.svg`, and write a `manifest.json` listing
the letters you saved, e.g. `["A","B","C"]`.

## How it works

1. MediaPipe extracts 21 hand landmarks per frame.
2. `src/model.js` flattens them to 63 values, applies the scaler, runs the TF.js
   model (WebGL backend, CPU fallback) and returns the top class + confidence.
3. `src/main.js` accepts a letter only when the **same class repeats with ≥ 80%
   confidence**. It's adaptive: very confident predictions (≥92%) commit early
   (~60% of the hold), otherwise it waits for the hold length set by the
   **Hold to confirm** slider (default 8 frames ≈ 400 ms at ~20 fps).
4. Confirmed signs append to the transcript:
   - `A–Z` add a letter, `del` deletes the last character,
   - `space` (open palm) adds a space and **speaks the finished word**,
   - `nothing` is ignored.
5. **Speak sentence** reads the whole transcript aloud.

## Controls

- **Space / ⌫ / Clear** — manual transcript fixes.
- **Word suggestions** — once you've spelled 2+ letters, matching words appear;
  click one to complete + space + speak it (great for longer words).
- **Hold to confirm** — shorter = faster typing, longer = fewer mistakes.
- **Auto-speak**: each word (default), each letter, or off.
- Voice / rate / pitch selectors.

## Limitations

- Recognises **static fingerspelling**, not full grammatical sign language or
  motion-based word signs.
- The model was trained on hand-cropped ASL-alphabet images; webcam accuracy
  varies with lighting, framing and camera distance. Good centring of the hand
  helps.
- One hand at a time (first detected).

## Next steps

- Re-train or fine-tune on webcam data for higher accuracy (the scaler/model
  format makes this a drop-in swap).
- Add motion/word-level signs with an LSTM/Transformer on a video dataset (e.g. WLASL).
