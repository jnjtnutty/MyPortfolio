// ==============================================================================
// Build the GLB: export in headless Chrome, then compress with glTF-Transform
// ==============================================================================
//
//   npm run export
//
// 1. Start Vite and open export.html in headless Chrome (GLTFExporter needs
//    browser APIs that plain Node does not have).
// 2. Save the raw export to build/pattaraporn.raw.glb (not committed).
// 3. Compress: dedup + prune, then quantize vertex attributes
//    (KHR_mesh_quantization, which three.js GLTFLoader reads without a
//    decoder). Write public/pattaraporn.glb — the file the site ships.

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
const rawPath = path.join(root, 'build/pattaraporn.raw.glb');
const outPath = path.join(root, 'public/pattaraporn.glb');

const server = await createServer({ root, logLevel: 'error', server: { port: 5178, strictPort: true } });
await server.listen();
const browser = await puppeteer.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:5178/export.html');
  await page.waitForFunction('window.exportReady === true', { timeout: 30000 });
  const base64 = await page.evaluate(() => window.exportCharacter());
  await mkdir(path.dirname(rawPath), { recursive: true });
  await writeFile(rawPath, Buffer.from(base64, 'base64'));
} finally {
  await browser.close();
  await server.close();
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(rawPath);
await doc.transform(dedup(), prune(), quantize());
await mkdir(path.dirname(outPath), { recursive: true });
await io.write(outPath, doc);

const kb = async (p) => ((await stat(p)).size / 1024).toFixed(1);
console.log(`raw:        ${await kb(rawPath)} KB  ${path.relative(root, rawPath)}`);
console.log(`compressed: ${await kb(outPath)} KB  ${path.relative(root, outPath)}`);
