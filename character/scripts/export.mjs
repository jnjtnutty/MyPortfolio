// ==============================================================================
// Build the GLB: export in headless Chrome, then compress with glTF-Transform
// ==============================================================================
//
//   npm run export
//
// 1. Start Vite and open export.html in headless Chrome (GLTFExporter needs
//    browser APIs that plain Node does not have).
// 2. Save the raw exports to build/<name>.raw.glb (not committed).
// 3. Compress: dedup + prune, then quantize vertex attributes
//    (KHR_mesh_quantization, which three.js GLTFLoader reads without a
//    decoder). Write public/pattaraporn.glb and public/dog.glb — the files
//    the site ships.

import { mkdir, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize } from '@gltf-transform/functions';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '..');
// Each export: page function -> file name. The human and the dog are
// separate files so the page can place and animate them independently.
const EXPORTS = [
  ['exportCharacter', 'pattaraporn'],
  ['exportDog', 'dog'],
];

const server = await createServer({ root, logLevel: 'error', server: { port: 5178, strictPort: true } });
await server.listen();
const browser = await puppeteer.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:5178/export.html');
  await page.waitForFunction('window.exportReady === true', { timeout: 30000 });
  for (const [fn, name] of EXPORTS) {
    const base64 = await page.evaluate((f) => window[f](), fn);
    const rawPath = path.join(root, `build/${name}.raw.glb`);
    await mkdir(path.dirname(rawPath), { recursive: true });
    await writeFile(rawPath, Buffer.from(base64, 'base64'));
  }
  // The eye openings fitted to Meshy's painted eyes (src/character.js).
  const openings = await page.evaluate(() => window.eyeOpenings);
  for (const [side, o] of Object.entries(openings ?? {})) {
    console.log(`eye ${side}: ${o.fitted ? 'fitted' : 'default'} cx ${o.cx.toFixed(4)} cy ${o.cy.toFixed(4)} hw ${o.hw.toFixed(4)} hh ${o.hh.toFixed(4)}`);
  }
} finally {
  await browser.close();
  await server.close();
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const kb = async (p) => ((await stat(p)).size / 1024).toFixed(1);
for (const [, name] of EXPORTS) {
  const rawPath = path.join(root, `build/${name}.raw.glb`);
  const outPath = path.join(root, `public/${name}.glb`);
  const doc = await io.read(rawPath);
  await doc.transform(dedup(), prune(), quantize());
  await mkdir(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);
  console.log(`${name}: raw ${await kb(rawPath)} KB, compressed ${await kb(outPath)} KB  ${path.relative(root, outPath)}`);
}
