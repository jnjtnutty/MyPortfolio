// ==============================================================================
// Review renders for founder approval (threejs-character checklist)
// ==============================================================================
//
//   npm run render
//
// Drives the preview page (which loads the compressed public/pattaraporn.glb)
// in headless Chrome and writes, to renders/ (not committed):
//   - views.png       front, three-quarter, side, back
//   - face.png        face close-ups: front, three-quarter, side
//   - limits.png      head + eyes + chest at their look limits
//   - clips.png       first, middle and last frame of idle, wave, sit
//   - reduced.png     the page with prefers-reduced-motion: reduce
//   - turntable.gif   a full turn, plus turn-8.png (eight stills around)
//   - stats.json      triangles, draw calls, fps, GPU string
// and the shipped still image public/pattaraporn-still.png (transparent).

import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'renders');
const frames = path.join(root, 'build/frames');
await rm(frames, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await mkdir(frames, { recursive: true });

const PORT = 5180;
const server = await createServer({ root, logLevel: 'error', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu'] });

async function openPreview(query, width, height) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:${PORT}/index.html${query}`);
  await page.waitForFunction('window.__charReady === true', { timeout: 30000 });
  return page;
}

async function shot(page, file, { view, turn = 0, clip = null, t = 0, look = null }) {
  await page.evaluate((v, tr, c, tt, l) => {
    window.__char.view(v, tr);
    window.__char.pose(c, tt, l);
    window.__char.render();
  }, view, turn, clip, t, look);
  const buf = await page.screenshot({ type: 'png', omitBackground: true });
  await writeFile(file, buf);
  return file;
}

/** Lay captioned images out in a grid and screenshot it as one PNG. */
async function sheet(file, items, columns, cellW, cellH, title) {
  const page = await browser.newPage();
  const imgs = await Promise.all(items.map(async ([f, caption]) => [
    `data:image/png;base64,${(await readFile(f)).toString('base64')}`, caption,
  ]));
  const html = `<html><body style="margin:0;background:#f6efe3;font:600 18px system-ui;color:#1c2b4a">
    <div style="padding:12px 16px 0">${title}</div>
    <div style="display:grid;grid-template-columns:repeat(${columns},${cellW}px);gap:8px;padding:12px 16px 16px">
    ${imgs.map(([src, c]) => `<figure style="margin:0"><img src="${src}" width="${cellW}" height="${cellH}" style="display:block;background:#efe6d6;border-radius:8px"><figcaption style="font-weight:400;font-size:15px;padding-top:4px">${c}</figcaption></figure>`).join('')}
    </div></body></html>`;
  await page.setViewport({ width: columns * (cellW + 8) + 32, height: 100, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await writeFile(file, await page.screenshot({ type: 'png', fullPage: true }));
  await page.close();
}

const f = (name) => path.join(frames, name);
try {
  const body = await openPreview('?capture', 600, 900);

  // ---- Views ------------------------------------------------------------------
  const views = [
    [await shot(body, f('front.png'), { view: 'front' }), 'Front'],
    [await shot(body, f('tq.png'), { view: 'threeQuarter' }), 'Three-quarter'],
    [await shot(body, f('side.png'), { view: 'side' }), 'Side (profile is inferred: no side photo)'],
    [await shot(body, f('back.png'), { view: 'back' }), 'Back'],
  ];
  await sheet(path.join(out, 'views.png'), views, 4, 400, 600, 'Bind pose (relaxed A-pose), compressed GLB, toon pass');

  const face = await openPreview('?capture', 700, 700);
  const faces = [
    [await shot(face, f('face.png'), { view: 'face' }), 'Face, front'],
    [await shot(face, f('face-tq.png'), { view: 'faceThreeQuarter' }), 'Face, three-quarter'],
    [await shot(face, f('face-side.png'), { view: 'faceSide' }), 'Face, side (inferred)'],
  ];
  // A closed-eye frame, so the blink morph is visible.
  faces.push([await shot(face, f('face-blink.png'), { view: 'face', clip: 'idle', t: 1.48 }), 'Blink (idle, 1.48 s)']);
  await sheet(path.join(out, 'face.png'), faces, 4, 420, 420, 'Face close-ups');

  // ---- Look limits (from src/limits.js) ---------------------------------------
  const L = { eyes: { yaw: 0.18, pitch: 0.12 }, head: { yaw: 0.5, pitch: 0.28 }, chest: { yaw: 0.15, pitch: 0.06 } };
  const look = (sy, sp) => ({
    eyes: { yaw: sy * L.eyes.yaw, pitch: sp * L.eyes.pitch },
    head: { yaw: sy * L.head.yaw, pitch: sp * L.head.pitch },
    chest: { yaw: sy * L.chest.yaw, pitch: sp * L.chest.pitch },
  });
  const limits = [];
  for (const [name, sy, sp] of [
    ['Turn left (her left)', 1, 0], ['Turn right', -1, 0], ['Look up', 0, -1], ['Look down', 0, 1],
  ]) {
    const key = name.replace(/\W+/g, '-');
    limits.push([await shot(face, f(`lim-${key}-front.png`), { view: 'faceThreeQuarter', look: look(sy, sp) }), `${name}, three-quarter`]);
    limits.push([await shot(face, f(`lim-${key}-back.png`), { view: 'faceBack', look: look(sy, sp) }), `${name}, back`]);
  }
  // Corners: turned AND tilted at once is where hair and hood meet.
  limits.push([await shot(face, f('lim-corner-a.png'), { view: 'faceSide', look: look(1, 1) }), 'Turn left + down, side']);
  limits.push([await shot(face, f('lim-corner-b.png'), { view: 'faceSide', turn: Math.PI, look: look(-1, 1) }), 'Turn right + down, other side']);
  await sheet(path.join(out, 'limits.png'), limits, 4, 360, 360, 'Head, eyes and chest at the look limits (src/limits.js)');

  // ---- Clips ------------------------------------------------------------------
  const clips = [];
  for (const [clip, times, v] of [
    ['idle', [0, 1, 4], 'threeQuarter'],
    ['wave', [0, 0.85, 2.2], 'front'],
    ['sit', [0, 0.5, 1.2], 'side'],
  ]) {
    for (const t of times) clips.push([await shot(body, f(`clip-${clip}-${t}.png`), { view: v, clip, t }), `${clip} ${t} s`]);
  }
  clips.push([await shot(body, f('clip-sit-tq.png'), { view: 'threeQuarter', clip: 'sit', t: 1.2 }), 'sit 1.2 s, three-quarter']);
  clips.push([await shot(body, f('clip-wave-tq.png'), { view: 'threeQuarter', clip: 'wave', t: 1.1 }), 'wave 1.1 s, three-quarter']);
  clips.push([await shot(body, f('clip-wave-side.png'), { view: 'side', turn: Math.PI, clip: 'wave', t: 0.85 }), 'wave 0.85 s, right side']);
  await sheet(path.join(out, 'clips.png'), clips, 3, 300, 450, 'Clips: first, middle and last frames');

  // ---- Turntable ------------------------------------------------------------
  const eight = [];
  for (let i = 0; i < 48; i++) {
    const file = f(`turn-${String(i).padStart(2, '0')}.png`);
    await shot(body, file, { view: 'front', turn: (i / 48) * Math.PI * 2, clip: 'idle', t: (i / 48) * 4 });
    if (i % 6 === 0) eight.push([file, `${Math.round((i / 48) * 360)}°`]);
  }
  await sheet(path.join(out, 'turn-8.png'), eight, 8, 200, 300, 'Eight frames around the character (idle playing)');
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-framerate', '12', '-i', path.join(frames, 'turn-%02d.png'),
    '-vf', 'scale=360:-1:flags=lanczos,split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse',
    '-loop', '0', path.join(out, 'turntable.gif'),
  ]);

  // ---- Still image for the page (transparent) -----------------------------------
  const still = await openPreview('?capture&transparent', 900, 1200);
  await shot(still, path.join(root, 'public/pattaraporn-still.png'), { view: 'hero' });

  // ---- Reduced motion -----------------------------------------------------------
  const rm1 = await browser.newPage();
  await rm1.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await rm1.setViewport({ width: 800, height: 900 });
  await rm1.goto(`http://localhost:${PORT}/index.html`);
  await rm1.waitForFunction('window.__charReady === true');
  await new Promise((r) => setTimeout(r, 1500));
  await writeFile(path.join(out, 'reduced.png'), await rm1.screenshot({ type: 'png' }));

  // ---- Numbers ------------------------------------------------------------------
  const live = await openPreview('', 1280, 800);
  const stats = await live.evaluate(() => window.__char.stats());
  stats.fps = Number((await live.evaluate(() => window.__char.measureFps(5000))).toFixed(1));
  stats.viewport = '1280x800 @1x, headless Chrome';
  await writeFile(path.join(out, 'stats.json'), JSON.stringify(stats, null, 2));
  console.log(JSON.stringify(stats, null, 2));
} finally {
  await browser.close();
  await server.close();
}
