import type { Page } from 'puppeteer';
// ==============================================================================
// SB-11 check: the live hero character against the card's acceptance criteria
// ==============================================================================
//
//   (repo root) npm run build
//   (character) npm run hero-check
//
// Serves the static export in out/, drives it in headless Chrome
// with a real mouse, and writes to renders/hero/ (not committed):
//   swap-still.png / swap-live.png   still image vs the live canvas in bind pose
//   look-*.png      the pointer at the edges and corners of the window
//   chase-*.png     running after the pointer, arriving, reaching
//   wave-middle.png "Say hi" pressed five times quickly
//   reduced.png     reduced motion after the pointer has moved
//   sizes-*.png     390, 768 and 1440 px wide
//   results.json    every measured number (angles in degrees, x in metres)
// The page exposes its controller as window.__heroCharacter only with
// ?debug-character in the URL.

import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer, { KnownDevices } from 'puppeteer';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = path.join(repo, 'character/renders/hero');
await mkdir(out, { recursive: true });

const PORT = 3123;
const URL = `http://localhost:${PORT}/?debug-character`;
const server = spawn('npx', ['--yes', 'serve@latest', 'out', '-l', String(PORT)], { cwd: repo, stdio: 'ignore' });
const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const results: Record<string, unknown> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const deg = (r: number) => Number((r * 180 / Math.PI).toFixed(1));

async function countFps(page: Page, ms: number) {
  return page.evaluate(async (dur) => {
    let frames = 0;
    const start = performance.now();
    await new Promise<void>((res) => {
      const tick = () => { frames++; if (performance.now() - start < dur) requestAnimationFrame(tick); else res(); };
      requestAnimationFrame(tick);
    });
    return Number((frames / ((performance.now() - start) / 1000)).toFixed(1));
  }, ms);
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }

  async function open(width: number, height: number, { reduced = false } = {}) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e instanceof Error ? e.message : e));
    page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(URL, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.character-stage.is-live', { timeout: 30000 });
    await sleep(1200); // let the cross-fade finish
    return page;
  }
  const state = (page: Page) => page.evaluate(() => {
    const c = window.__heroCharacter;
    return {
      time: c.time, x: c.x, running: c.running, runWeight: c.runWeight, waveWeight: c.waveWeight,
      waving: c.wave.isRunning(), waveTime: c.wave.time,
      look: JSON.parse(JSON.stringify(c.look)), reach: { ...c.reach }, hands: c.hands, caught: c.caught, grip: { ...c.grip },
      halfWidth: c.halfWidth,
    };
  });
  const stage = (page: Page) => page.$('.character-stage');
  const shotStage = async (page: Page, name: string) => (await stage(page))!.screenshot({ path: path.join(out, `${name}.png`) });

  // ---- Swap: still image vs live canvas ------------------------------------------
  {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    // Block the model, so the still image is all there is.
    await page.setRequestInterception(true);
    page.on('request', (r) => (r.url().endsWith('.glb') ? r.abort() : r.continue()));
    await page.goto(URL, { waitUntil: 'networkidle0' });
    await sleep(500);
    await shotStage(page, 'swap-still');
    await page.close();
    // Reduced motion holds the bind pose, the exact pose the still shows.
    const live = await open(1440, 900, { reduced: true });
    await shotStage(live, 'swap-live');
    await live.close();
  }

  // ---- Desktop 1440: look, chase, reach, leave, wave, pause, fps ------------------------
  const page = await open(1440, 900);
  const box = (await (await stage(page))!.boundingBox())!;
  results.stage1440 = box;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * 0.3;

  // Look order: one jump of the pointer straight up (no chase), sampled every
  // 50 ms. Head should lead the chest.
  await page.mouse.move(cx, cy);
  await sleep(1500);
  const samples = [];
  await page.mouse.move(cx, box.y + 4);
  for (let i = 0; i < 16; i++) { samples.push(await state(page)); await sleep(50); }
  results.lookOrder = samples.map((s, i) => ({ ms: i * 50, headPitch: deg(s.look.head.pitch), chestPitch: deg(s.look.chest.pitch) }));

  // Edges and corners of the window (acceptance 2).
  const edges: Record<string, unknown> = {};
  results.edges = edges;
  const W = 1440;
  const H = 900;
  for (const [name, x, y] of [['left', 2, H / 2], ['right', W - 2, H / 2], ['top', cx, 2], ['top-left', 2, 2], ['top-right', W - 2, 2], ['bottom-left', 2, H - 2], ['bottom-right', W - 2, H - 2]] as const) {
    await page.mouse.move(x, y, { steps: 8 });
    await sleep(2500);
    const s = await state(page);
    edges[name] = { headYaw: deg(s.look.head.yaw), headPitch: deg(s.look.head.pitch), chestYaw: deg(s.look.chest.yaw), chestPitch: deg(s.look.chest.pitch), x: Number(s.x.toFixed(3)) };
    await shotStage(page, `look-${name}`);
  }

  // Chase: pointer to the far left of the stage, then the far right.
  await page.mouse.move(box.x + 20, box.y + box.height * 0.6, { steps: 5 });
  await sleep(250);
  await shotStage(page, 'chase-running-left');
  results.chaseMid = await state(page);
  await sleep(2500);
  await shotStage(page, 'chase-arrived-left');
  results.chaseArrived = await state(page);
  await page.mouse.move(box.x + box.width - 20, box.y + box.height * 0.6, { steps: 5 });
  await sleep(300);
  await shotStage(page, 'chase-running-right');
  await sleep(2500);
  results.chaseRight = await state(page);

  // Reach: the pointer just beside her, at hand height.
  const s0 = await state(page);
  await page.mouse.move(cx + (s0.x / s0.halfWidth) * box.width / 2 + 110, box.y + box.height * 0.55, { steps: 5 });
  await sleep(2500);
  await shotStage(page, 'chase-reach');
  results.reach = await state(page);

  // Leave the window (acceptance 3). Puppeteer cannot move the mouse out of
  // the window, so send the same event the browser sends when it does.
  await page.mouse.move(cx + 200, cy - 200, { steps: 4 });
  await sleep(1500);
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: null, pointerType: 'mouse' })));
  const leave = [];
  let elapsed = 0;
  for (const ms of [0, 500, 900, 1500, 2500, 3500]) {
    await sleep(ms - elapsed);
    elapsed = ms;
    const s = await state(page);
    leave.push({ ms, headYaw: deg(s.look.head.yaw), headPitch: deg(s.look.head.pitch), chestYaw: deg(s.look.chest.yaw), x: Number(s.x.toFixed(3)) });
  }
  results.leave = leave;

  // "Say hi" five times in about half a second (acceptance 4).
  const btn = (await page.$('.say-hi'))!;
  results.sayHiVisible = await btn.isVisible();
  const waves = [];
  for (let i = 0; i < 5; i++) { await btn.click(); waves.push(await state(page)); await sleep(100); }
  await sleep(400);
  await shotStage(page, 'wave-middle');
  await sleep(2200);
  const after = await state(page);
  results.wave = { waveTimeAfterEachClick: waves.map((w) => Number(w.waveTime.toFixed(2))), waveWeightAfter: after.waveWeight, wavingAfter: after.waving };

  // Pause off screen (acceptance 6): the controller clock only advances when
  // a frame renders.
  // The character travels to #info and remains visible there. Move the
  // observed layer itself outside the viewport for this measurement.
  const offscreen = await page.addStyleTag({
    content: '.character-layer { transform: translateY(-300vh) !important; }',
  });
  await sleep(800);
  const t1 = (await state(page)).time;
  await sleep(1500);
  const t2 = (await state(page)).time;
  await offscreen.evaluate((style) => style.remove());
  await sleep(800);
  const t3 = (await state(page)).time;
  await sleep(1000);
  const t4 = (await state(page)).time;
  results.pause = { secondsRenderedWhileOffScreen: Number((t2 - t1).toFixed(3)), secondsRenderedAfterReturn: Number((t4 - t3).toFixed(3)) };

  if (t2 !== t1 || t4 <= t3) throw new Error('Character failed to pause or resume');

  // Frame rate: idle with the pointer still, then while chasing back and forth.
  results.fpsIdle = await countFps(page, 4000);
  const chasing = (async () => {
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(box.x + (i % 2 ? box.width - 30 : 30), box.y + box.height * 0.5, { steps: 10 });
      await sleep(150);
    }
  })();
  results.fpsChasing = await countFps(page, 4000);
  await chasing;
  results.gpu = await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getContext('webgl2')!;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  await page.close();

  // ---- Reduced motion (acceptance 5) -------------------------------------------------
  {
    const rm = await open(1440, 900, { reduced: true });
    const b = (await (await stage(rm))!.boundingBox())!;
    const before = await state(rm);
    for (let i = 0; i < 6; i++) { await rm.mouse.move(b.x + (i % 2 ? 40 : b.width - 40), b.y + 80 + i * 60, { steps: 6 }); await sleep(300); }
    const s = await state(rm);
    results.reduced = { headYaw: deg(s.look.head.yaw), headPitch: deg(s.look.head.pitch), chestYaw: deg(s.look.chest.yaw), x: s.x, xBefore: before.x, running: s.running };
    await rm.screenshot({ path: path.join(out, 'reduced.png') });
    await rm.close();
  }

  // ---- Sizes and touch ------------------------------------------------------------------
  for (const [w, h] of [[390, 844], [768, 1024], [1440, 900]]) {
    const p = await open(w, h);
    await p.screenshot({ path: path.join(out, `sizes-${w}.png`) });
    await p.close();
  }
  {
    // Emulated phone: with no finger down she looks around on her own.
    const p = await browser.newPage();
    await p.emulate(KnownDevices['iPhone 13']);
    await p.goto(URL, { waitUntil: 'networkidle0' });
    await p.waitForSelector('.character-stage.is-live', { timeout: 30000 });
    const a = await state(p);
    await sleep(2000);
    const b = await state(p);
    results.touchWander = { headYawStart: deg(a.look.head.yaw), headYawAfter2s: deg(b.look.head.yaw), x: b.x, running: b.running };
    await p.close();
  }
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.kill();
}
console.log(JSON.stringify(results, null, 2));
