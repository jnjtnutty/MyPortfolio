import type { Page } from 'puppeteer';
// ==============================================================================
// SB-24 check: the two-handed catch on the live hero
// ==============================================================================
//
//   (repo root) npm run build
//   (character) npm run catch-check
//
// Serves the static export in out/ and drives the hero in
// headless Chrome with a real mouse (a red dot marks it in the video). It
// writes to renders/catch/ (not committed):
//   catch.webm / catch.mp4 / catch.gif   the sequence below, real time
//   catch-*.png       reaching, caught, letting go, relaxed, from the stage
//   results.json      grip, reach and palm distance over time, and the gates
//
// Sequence: pointer above her head (look only) -> far to one side (she runs,
// stops with it at her side and catches it with one hand) -> onto the
// middle of her body (both hands) -> far to the other side (runs, one hand)
// -> up out of reach (hands open and relax). Then the gates of
// acceptance 3: a wave, `chaseEnabled = false` (SB-14 / sit) and reduced
// motion must all keep her from reaching.

import { mkdir, writeFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = path.join(repo, 'character/renders/catch');
await mkdir(out, { recursive: true });

const PORT = 3124;
const URL = `http://localhost:${PORT}/?debug-character`;
const server = spawn('npx', ['--yes', 'serve@latest', 'out', '-l', String(PORT)], { cwd: repo, stdio: 'ignore' });
const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: Record<string, unknown> = {};

// A red dot that follows the mouse, so the video shows where the cursor is
// (headless screenshots never include the real cursor).
const DOT = () => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#e0262b;box-shadow:0 0 0 2px #fff;pointer-events:none;z-index:99999;left:-20px;top:-20px';
  document.body.appendChild(d);
  addEventListener('pointermove', (e) => { d.style.left = `${e.clientX}px`; d.style.top = `${e.clientY}px`; });
};

const state = (page: Page) => page.evaluate(() => {
  const c = window.__heroCharacter;
  return {
    t: Number(c.time.toFixed(3)), x: Number(c.x.toFixed(3)), running: c.running, waving: c.wave.isRunning(),
    reachL: Number(c.reach.L.toFixed(3)), reachR: Number(c.reach.R.toFixed(3)), hands: c.hands, caught: c.caught,
    gripL: Number(c.grip.L.toFixed(3)), gripR: Number(c.grip.R.toFixed(3)),
  };
});

/** Page coordinates of a world point at absolute x (metres from the middle of the run area). */
const screenAt = (page: Page, x: number, y: number, z = 0.06) => page.evaluate((xx, yy, zz) => {
  const c = window.__heroCharacter;
  const v = c.bones.root.position.clone().set(xx, yy, zz).project(c.camera);
  const r = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, x, y, z);

/** Page coordinates of a world point on her (relative to her current x). */
const screenOf = (page: Page, dx: number, y: number, z = 0.06) => page.evaluate((ddx, yy, zz) => {
  const c = window.__heroCharacter;
  const v = c.bones.root.position.clone().set(c.x + ddx, yy, zz).project(c.camera);
  const r = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, dx, y, z);

async function open({ reduced = false } = {}) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e instanceof Error ? e.message : e));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.character-stage.is-live', { timeout: 30000 });
  await page.evaluate(DOT);
  await sleep(1200);
  return page;
}

/** Sample state every ~50 ms for `ms`, labelled with a phase name. */
type Sample = Awaited<ReturnType<typeof state>> & { phase: string };
async function watch(page: Page, phase: string, ms: number, log: Sample[]) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    log.push({ phase, ...(await state(page)) });
    await sleep(50);
  }
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }

  // ---- The catch sequence, recorded ------------------------------------------------
  const page = await open();
  const stage = await page.$('.character-stage');
  const shot = async (name: string) => stage!.screenshot({ path: path.join(out, `catch-${name}.png`) });
  const log: Sample[] = [];
  const recorder = await page.screencast({ path: path.join(out, 'catch.webm') as `${string}.webm` });

  // Look only: above her head.
  let p = await screenOf(page, 0, 1.45);
  await page.mouse.move(p.x, p.y, { steps: 10 });
  await watch(page, 'above head (look only)', 1200, log);

  // Far to her right (screen left) at hand height: she runs, stops with it
  // at her side, and catches it with that one hand.
  p = await screenAt(page, -0.42, 0.42);
  await page.mouse.move(p.x, p.y, { steps: 20 });
  await watch(page, 'left side: run + one hand', 500, log);
  await shot('1-running');
  await watch(page, 'left side: run + one hand', 2300, log);
  await shot('2-one-hand-left');

  // Onto the middle of her body: both hands.
  const me = await state(page);
  p = await screenAt(page, me.x, 0.46);
  await page.mouse.move(p.x, p.y, { steps: 15 });
  await watch(page, 'middle: two hands', 2300, log);
  await shot('3-two-hands');

  // Far to the other side: she runs across and catches one-handed.
  p = await screenAt(page, 0.42, 0.45);
  await page.mouse.move(p.x, p.y, { steps: 20 });
  await watch(page, 'right side: run + one hand', 3000, log);
  await shot('4-one-hand-right');

  // Up out of reach: she lets go and relaxes.
  p = await screenOf(page, 0.1, 1.42);
  await page.mouse.move(p.x, p.y, { steps: 20 });
  await watch(page, 'moved away', 300, log);
  await shot('5-letting-go');
  await watch(page, 'moved away', 1700, log);
  await recorder.stop();

  // Catch pose from other angles, for review. The page camera is fixed, so
  // the figure is turned AFTER each frame's solve: the arms are solved for
  // her normal facing, then the whole figure is shown turned. Debug only.
  p = await screenOf(page, 0, 0.46);
  await page.mouse.move(p.x, p.y, { steps: 10 });
  await sleep(2000);
  for (const [name, extra] of [['front', 0], ['three-quarter', 0.7], ['side', Math.PI / 2], ['three-quarter-other', -0.7]] as const) {
    await page.evaluate((e) => {
      const c = window.__heroCharacter;
      c.__update = c.__update ?? c.update;
      c.update = function patched(dt, cam) {
        this.__update(dt, cam);
        // Absolute: 0 faces the camera square on.
        this.group.rotation.y = e;
        this.group.updateMatrixWorld(true);
      };
    }, extra);
    await sleep(400);
    await shot(`angle-${name}`);
  }
  await page.evaluate(() => { const c = window.__heroCharacter; c.update = c.__update; });

  // Summary numbers per phase, and the biggest grip change between two
  // samples (about 50 ms apart): a measure of "no snapping".
  const phases = [...new Set(log.map((s) => s.phase))];
  results.phases = Object.fromEntries(phases.map((ph) => {
    const ss = log.filter((s) => s.phase === ph);
    const last = ss[ss.length - 1];
    const firstCaught = ss.find((s) => s.caught);
    return [ph, {
      seconds: Number((last.t - ss[0].t).toFixed(2)),
      end: { hands: last.hands, reachL: last.reachL, reachR: last.reachR, caught: last.caught, gripL: last.gripL, gripR: last.gripR, x: last.x },
      ranFrom: ss[0].x,
      caughtAfter: firstCaught ? Number((firstCaught.t - ss[0].t).toFixed(2)) : null,
    }];
  }));
  let maxStep = 0;
  for (let i = 1; i < log.length; i++) {
    const dg = Math.max(Math.abs(log[i].gripL - log[i - 1].gripL), Math.abs(log[i].gripR - log[i - 1].gripR));
    maxStep = Math.max(maxStep, dg);
  }
  results.gripLargestStepBetweenSamples = Number(maxStep.toFixed(3));
  // Release: from moving away to fingers and arms back within 0.05 of relaxed.
  const away = log.filter((s) => s.phase === 'moved away');
  const relaxed = away.find((s) => Math.abs(s.gripL) < 0.05 && Math.abs(s.gripR) < 0.05 && s.reachL < 0.05 && s.reachR < 0.05);
  results.releaseToRelaxedSeconds = relaxed ? Number((relaxed.t - away[0].t).toFixed(2)) : null;
  results.log = log;

  // ---- Gates (acceptance 3) ------------------------------------------------------------
  // Wave: "Say hi", then the pointer to her chest: no reach while waving.
  p = await screenOf(page, 0.3, 1.4);
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await sleep(2500);
  await (await page.$('.say-hi'))!.click();
  p = await screenOf(page, 0, 0.46);
  await page.mouse.move(p.x, p.y, { steps: 5 });
  const wave: Sample[] = [];
  await watch(page, 'wave', 1500, wave);
  const waving = wave.filter((s) => s.waving);
  results.duringWave = { samplesWaving: waving.length, maxReach: Math.max(0, ...waving.map((s) => Math.max(s.reachL, s.reachR))) };

  // SB-14 scroll animations and `sit` switch the chase off: chaseEnabled = false.
  await sleep(2500);
  const before = await state(page);
  await page.evaluate(() => { window.__heroCharacter.chaseEnabled = false; });
  const off: Sample[] = [];
  await watch(page, 'chaseEnabled false', 2500, off);
  results.chaseDisabled = { before: { caught: before.caught, reachL: before.reachL, reachR: before.reachR }, end: off[off.length - 1] };
  await page.evaluate(() => { window.__heroCharacter.chaseEnabled = true; });
  await page.close();

  // Reduced motion.
  {
    const rm = await open({ reduced: true });
    const q = await screenOf(rm, 0, 0.46);
    await rm.mouse.move(q.x, q.y, { steps: 10 });
    const s: Sample[] = [];
    await watch(rm, 'reduced', 2500, s);
    results.reducedMotion = {
      maxReach: Math.max(...s.map((v) => Math.max(v.reachL, v.reachR))),
      maxGrip: Math.max(...s.map((v) => Math.max(Math.abs(v.gripL), Math.abs(v.gripR)))),
    };
    await rm.close();
  }
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.kill();
}

// The video in formats an issue comment can show.
const webm = path.join(out, 'catch.webm');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-movflags', '+faststart', path.join(out, 'catch.mp4')]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'fps=12,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', path.join(out, 'catch.gif')]);
const { log, ...summary } = results;
console.log(JSON.stringify(summary, null, 2));
