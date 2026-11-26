// Downloads the 26 public-domain ASL handshapes into public/signs/<LETTER>.svg
// so the "Learn the signs" gallery can serve them locally (offline, no hotlinking).
//
// Run:  node scripts/fetch-signs.mjs
//
// The gallery works without this (it falls back to the Wikimedia URLs at runtime),
// but running this makes it self-contained. If downloads fail with HTTP 403 your
// network is blocking Wikimedia's media CDN — in that case open
//   https://commons.wikimedia.org/wiki/Category:ASL_letters
// in a browser and save each "Sign language X.svg" into public/signs/ as X.svg.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGN_URLS } from '../src/signUrls.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'public', 'signs');
fs.mkdirSync(outDir, { recursive: true });

// Wikimedia asks for a descriptive User-Agent with real contact info.
// Replace the contact address before publishing if you reuse this.
const UA = 'SignSpeak-dev/1.0 (local ASL demo; contact: dev@example.com)';

async function fetchOne(letter, url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!/<svg[\s>]/i.test(text)) throw new Error('response was not SVG');
  fs.writeFileSync(path.join(outDir, `${letter}.svg`), text);
  return text.length;
}

let ok = 0;
let fail = 0;
const saved = [];
for (const [letter, url] of Object.entries(SIGN_URLS)) {
  try {
    const bytes = await fetchOne(letter, url);
    console.log(`  ${letter}.svg  ${bytes} bytes`);
    saved.push(letter);
    ok += 1;
  } catch (err) {
    console.warn(`  ${letter}.svg  FAILED: ${err.message}`);
    fail += 1;
  }
  await new Promise((r) => setTimeout(r, 350));
}

if (saved.length) {
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(saved));
}
console.log(`\nSaved ${ok}, failed ${fail} -> ${outDir}`);
if (fail) {
  console.warn('For any failures, download them by hand from');
  console.warn('https://commons.wikimedia.org/wiki/Category:ASL_letters');
  console.warn('and save as public/signs/<LETTER>.svg');
}
