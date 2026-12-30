// ==============================================================================
// Verify the shipped GLB (acceptance checks 2 and 4 on SB-12)
// ==============================================================================
//
//   npm run verify
//
// Loads public/pattaraporn.glb with the stock GLTFLoader in headless Chrome,
// then checks: all fixed bone names and (SB-24) the 20 finger bones present,
// clips idle/wave/sit/run present,
// file size <= 5 MB. Prints a JSON report and exits non-zero on failure.

import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { BONE_NAMES, FINGER_CURL_AXES } from '../src/rig';

// SB-24: the 20 finger bones of the open hands, on top of the 22 contract names.
const FINGER_BONES = Object.keys(FINGER_CURL_AXES);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const glb = path.join(root, 'public/pattaraporn.glb');
const REQUIRED_CLIPS = ['idle', 'wave', 'sit', 'run'];
const MAX_BYTES = 5_000_000; // SB-23: "under 5,000,000 bytes"

const server = await createServer({ root, logLevel: 'error', server: { port: 5179, strictPort: true } });
await server.listen();
const browser = await puppeteer.launch({ headless: true });
let report;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e instanceof Error ? e.message : e));
  await page.goto('http://localhost:5179/verify.html');
  await page.waitForFunction('window.verifyReady === true', { timeout: 30000 });
  report = await page.evaluate(() => window.verify());
} finally {
  await browser.close();
  await server.close();
}

const bytes = (await stat(glb)).size;
const missingBones = BONE_NAMES.filter((n) => !report.bones.includes(n));
const missingFingers = FINGER_BONES.filter((n) => !report.bones.includes(n));
const missingClips = REQUIRED_CLIPS.filter((n) => !report.clips.some((c) => c.name === n));
const result = {
  file: path.relative(root, glb),
  bytes,
  megabytes: Number((bytes / 1024 / 1024).toFixed(3)),
  ...report,
  checks: {
    allBonesPresent: missingBones.length === 0,
    missingBones,
    allFingerBonesPresent: missingFingers.length === 0,
    missingFingers,
    allClipsPresent: missingClips.length === 0,
    missingClips,
    underFiveMB: bytes < MAX_BYTES,
  },
};
console.log(JSON.stringify(result, null, 2));
const ok = result.checks.allBonesPresent && result.checks.allFingerBonesPresent && result.checks.allClipsPresent && result.checks.underFiveMB;
process.exit(ok ? 0 : 1);
