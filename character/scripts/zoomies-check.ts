type ZoomSample = {
  t: number; herX: number; petting: boolean; idleFor: number; x: number; y: number; z: number;
  yaw: number; visible: boolean; zooming: boolean; entering: boolean; mode: string; phase: string | null; seated: number; area: number;
  v: number; foot: number; footY: number; gait: number;
};
declare global { interface Window { __zlog: ZoomSample[] } }
import type { Page } from 'puppeteer';
// ==============================================================================
// SB-27 check: the naughty husky zoomies on the built site
// ==============================================================================
//
//   (repo root) npm run build
//   (character) npm run zoomies-check
//
// Drives the production build in headless Chrome, one section per
// acceptance criterion of SB-27, and writes to renders/zoomies/ (not
// committed): screenshots, zoomies.mp4 (the review clip) and results.json
// with every measured number (metres, radians, seconds, fps).
//
// Positions are sampled on every animation frame inside the page (not every
// 60 ms from outside, as extras-check does), so a snap of one frame shows up
// as a large per-frame step.

import { mkdir, writeFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = path.join(repo, 'character/renders/zoomies');
await mkdir(out, { recursive: true });

const PORT = 3127;
const BASE = `http://localhost:${PORT}/?debug-character`;
const server = spawn('npx', ['--yes', 'serve@latest', 'out', '-l', String(PORT)], { cwd: repo, stdio: 'ignore' });
const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r3 = (v: number) => (v === null || v === undefined ? v : Number(v.toFixed(3)));
const results: Record<string, unknown> = {};

// A red dot that follows the mouse: headless screenshots have no cursor.
const DOT = () => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#e0262b;box-shadow:0 0 0 2px #fff;pointer-events:none;z-index:99999;left:-20px;top:-20px';
  document.body.appendChild(d);
  addEventListener('pointermove', (e) => { d.style.left = `${e.clientX}px`; d.style.top = `${e.clientY}px`; });
};

// Per-frame recorder in the page: the dog's place, facing and routine phase.
const RECORDER = () => {
  window.__zlog = [];
  const tick = () => {
    const c = window.__heroCharacter;
    const dog = window.__heroExtras?.get().dog;
    if (c && dog) {
      window.__zlog.push({
        t: c.time, herX: c.x, petting: c.petting, idleFor: c.idleFor,
        x: dog.x, y: dog.group.position.y, z: dog.group.position.z, yaw: dog.group.rotation.y,
        visible: dog.group.visible, zooming: dog.zooming, entering: dog.entering,
        mode: dog.mode, phase: dog.zoom?.phase ?? null, seated: dog.seated, area: dog.area(c.camera),
        v: dog.zoom ? Math.hypot(dog.vx, dog.vz) : Math.abs(dog.speed),
        // Left foot, forward of the dog's centre along the way it faces (m):
        // how far the legs really swing (founder's review: "legs not moving").
        foot: (() => {
          const f = dog.bones.footL.getWorldPosition(dog.tmp.h);
          return (f.x - dog.group.position.x) * Math.sin(dog.yaw) + (f.z - dog.group.position.z) * Math.cos(dog.yaw);
        })(),
        footY: dog.bones.footL.getWorldPosition(dog.tmp.h).y,
        gait: dog.walkWeight,
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
const takeLog = (page: Page) => page.evaluate(() => { const l = window.__zlog; window.__zlog = []; return l; });

/** Page coordinates of a world point. */
const screen = (page: Page, x: number, y: number, z: number) => page.evaluate((xx, yy, zz) => {
  const c = window.__heroCharacter;
  const v = c.bones.root.position.clone().set(xx, yy, zz).project(c.camera);
  const r = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, x, y, z);

const dogScreen = async (page: Page) => {
  const d = await page.evaluate(() => { const g = window.__heroExtras.get().dog; return { x: g.x, z: g.zNow }; });
  return screen(page, d.x, 0.25, d.z);
};

async function open({ width = 1440, height = 900, reduced = false } = {}) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e instanceof Error ? e.message : e));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.bringToFront(); // a background tab is drawn at a lower frame rate
  await page.goto(BASE + '&extras=2', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.character-stage.is-live', { timeout: 30000 });
  await page.evaluate(DOT);
  await page.waitForFunction(() => window.__heroExtras?.get().dog, { timeout: 30000 });
  await page.evaluate(RECORDER);
  return page;
}

/** Summary of a stretch of per-frame samples. */
function summarise(log: ZoomSample[]) {
  let maxStep = 0;
  let maxYawStep = 0;
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1], b = log[i];
    if (b.t - a.t <= 0) continue;
    maxStep = Math.max(maxStep, Math.hypot(b.x - a.x, b.z - a.z));
    maxYawStep = Math.max(maxYawStep, Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))));
  }
  const xs = log.map((s) => s.x), zs = log.map((s) => s.z);
  return {
    frames: log.length,
    seconds: r3(log.at(-1)!.t - log[0].t),
    xRange: [r3(Math.min(...xs)), r3(Math.max(...xs))],
    zRange: [r3(Math.min(...zs)), r3(Math.max(...zs))],
    allowedHalfWidth: r3(log[0].area),
    insideScene: log.every((s) => Math.abs(s.x) <= s.area + 1e-6),
    onGround: log.every((s) => s.y === 0),
    minDistanceToHer: r3(Math.min(...log.map((s) => Math.hypot(s.x - s.herX, s.z)))),
    topSpeed: r3(Math.max(...log.map((s) => s.v))),
    maxStepPerFrame: r3(maxStep),
    maxYawStepPerFrame: r3(maxYawStep),
    // Fore-aft swing of the left foot while moving faster than 0.3 m/s.
    footSwing: (() => {
      const m = log.filter((s) => s.v > 0.3).map((s) => s.foot);
      return m.length ? r3(Math.max(...m) - Math.min(...m)) : null;
    })(),
    lowestFoot: r3(Math.min(...log.map((s) => s.footY))),
  };
}

/** Frame rate over `ms`, counted with requestAnimationFrame. */
const fps = (page: Page, ms = 3000) => page.evaluate(async (dur) => {
  let frames = 0;
  const start = performance.now();
  await new Promise<void>((res) => { const tick = () => { frames++; if (performance.now() - start < dur) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
  return Number((frames / ((performance.now() - start) / 1000)).toFixed(1));
}, ms);

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }

  // ==============================================================================
  // 1440 x 900, recorded: idle zoomies, then the click, then a mouse move mid-run
  // ==============================================================================
  const page = await open();
  const stage = await page.$('.character-stage');
  const shot = (name: string) => stage!.screenshot({ path: path.join(out, `${name}.png`) });
  const recorder = await page.screencast({ path: path.join(out, 'zoomies.webm') as `${string}.webm` });

  // ---- Idle: the mouse rests in the hero; at 4 s the zoomies, then petting ---------
  const rest = await screen(page, -0.4, 0.55, 0.06);
  await page.mouse.move(rest.x, rest.y, { steps: 10 });
  await takeLog(page);
  const shots = { bow: false, front: false, behind: false, skid: false, stare: false };
  const end = Date.now() + 17000;
  while (Date.now() < end) {
    const s = await page.evaluate(() => { const d = window.__heroExtras.get().dog; return { phase: d.zoom?.phase, z: d.zNow, skid: d.pose.skid }; });
    if (s.phase === 'bow' && !shots.bow) { await sleep(500); await shot('1-play-bow'); shots.bow = true; }
    if (s.phase === 'loop' && !shots.behind && s.z < -0.2) { await shot('2-loop-behind-her'); shots.behind = true; }
    if (s.phase === 'loop' && !shots.front && s.z > 0.12) { await shot('3-loop-front'); shots.front = true; }
    if (s.skid > 0.5 && !shots.skid) { await shot('4-skid'); shots.skid = true; }
    if (s.phase === 'stare' && !shots.stare) { await sleep(300); await shot('5-stop-and-stare'); shots.stare = true; }
    await sleep(30);
  }
  await shot('6-petting-after');
  const idle = await takeLog(page);
  const zoomed = idle.filter((s) => s.mode === 'zoom');
  const firstZoom = zoomed[0];
  const lastZoom = zoomed.at(-1);
  const petStart = idle.find((s) => s.petting);
  results.idleZoomies = {
    startedAtIdleFor: firstZoom ? r3(firstZoom.idleFor) : null,
    phases: [...new Set(zoomed.map((s) => s.phase))],
    length: lastZoom ? r3(lastZoom.t - firstZoom.t) : null,
    run: zoomed.length ? summarise(zoomed) : null,
    wentBehindHer: zoomed.some((s) => s.z < -0.2),
    pettingStartedAfterZoomiesEnded: petStart && lastZoom ? r3(petStart.t - lastZoom.t) : null,
    pettingDuringZoomies: zoomed.some((s) => s.petting),
  };

  // ---- A click on the dog: no zoomies. A mouse move 2.5 s into a run ends it (AC 2) --
  // A small move first ends the petting, so the dog is back to following.
  await page.mouse.move(rest.x + 40, rest.y, { steps: 4 });
  await sleep(2500);
  const onDog = await dogScreen(page);
  await page.mouse.move(onDog.x, onDog.y, { steps: 8 });
  await sleep(1300); // it walks to the cursor; aim again at where it is now
  const onDog2 = await dogScreen(page);
  await page.mouse.move(onDog2.x, onDog2.y, { steps: 3 });
  // The founder chose the idle trigger only: a click on the dog must not
  // start the run (it is a click on the stage, so she waves).
  await page.mouse.click(onDog2.x, onDog2.y);
  await sleep(300);
  const clickState = await page.evaluate(() => ({ zooming: window.__heroExtras.get().dog.zooming, waving: window.__heroCharacter.wave.isRunning() }));
  await sleep(2500);
  // Start a run through the test hook, then move the mouse 2.5 s into it.
  await takeLog(page);
  await page.evaluate(() => window.__heroExtras.get().dog.startZoomies());
  await sleep(2500);
  const midRun = await page.evaluate(() => { const d = window.__heroExtras.get().dog; return { phase: d.zoom?.phase ?? null, v: Math.hypot(d.vx, d.vz) }; });
  const away = await screen(page, 0.35, 0.3, 0.12);
  await page.mouse.move(away.x, away.y, { steps: 20 });
  await sleep(3500);
  await shot('7-back-to-following');
  const clickLog = await takeLog(page);
  const stopAt = clickLog.findIndex((s, i) => i > 0 && clickLog[i - 1].mode === 'zoom' && s.mode !== 'zoom');
  const after = stopAt >= 0 ? clickLog.slice(Math.max(0, stopAt - 3)) : [];
  const sat = after.find((s) => s.seated > 0.95);
  results.clickThenMouseMove = {
    clickOnDogStartedZoomies: clickState.zooming,
    clickOnDogMadeHerWave: clickState.waving,
    whenMouseMoved: { phase: midRun.phase, speed: r3(midRun.v) },
    modeAfter: clickLog.at(-1)!.mode,
    // Continuity across the hand-over from the run to following.
    handover: after.length ? summarise(after.slice(0, 40)) : null,
    seatedAfterHandover: sat ? r3(sat.t - after[0].t) : null,
  };

  // Frame rate: dog at rest vs. dog in the zoomies (same page, same machine).
  await sleep(1500);
  const dogAtRest = await fps(page);
  await page.evaluate(() => window.__heroExtras.get().dog.startZoomies());
  results.fps1440 = { dogAtRest, zoomies: await fps(page, 3000) };
  await sleep(4000);

  await recorder.stop();

  // ---- Only in the hero (the founder's review): scroll away hides the dog, ----------
  // ---- scrolling back brings it back. Recorded on its own as scroll.mp4. ------------
  // Scrolled with the wheel, in small steps, as a visitor would.
  const wheel = async (dy: number, n: number) => { for (let i = 0; i < n; i++) { await page.mouse.wheel({ deltaY: dy }); await sleep(70); } };
  const dogState = () => page.evaluate(() => {
    const d = window.__heroExtras.get().dog;
    const c = window.__heroCharacter;
    return { t: c.time, clock: d.mixer.time, visible: d.group.visible, away: d.away, opacity: d.opacity, mode: d.mode,
      zooming: d.zooming, entering: d.entering, seated: d.seated, x: d.x, petting: c.petting, idleFor: c.idleFor };
  });
  const scrollRec = await page.screencast({ path: path.join(out, 'scroll.webm') as `${string}.webm` });
  await page.mouse.move(rest.x, rest.y, { steps: 5 });
  await sleep(2500);
  await page.evaluate(() => window.__heroExtras.get().dog.startZoomies());
  await sleep(1800);
  const zoomBeforeScroll = await page.evaluate(() => window.__heroExtras.get().dog.zooming);
  await takeLog(page);
  // Down: a few wheel steps, then on to Info.
  await wheel(100, 4);
  await sleep(400);
  const fading = await takeLog(page);
  await wheel(120, 8);
  await sleep(1500);
  await page.screenshot({ path: path.join(out, '9-at-info-no-dog.png') });
  const info0 = await dogState();
  await sleep(1500);
  const info1 = await dogState();
  // Back up to the top of the hero.
  await wheel(-120, 14);
  await page.evaluate(() => window.scrollTo(0, 0));
  const backAt = (await dogState()).t;
  await sleep(4000);
  const back = await takeLog(page);
  await shot('10-back-in-hero');
  await scrollRec.stop();
  const firstFade = fading.find((s) => s.mode === 'travel');
  const shown = back.filter((s) => s.t >= backAt);
  const arrived = shown.find((s) => s.seated > 0.95);
  results.onlyInHero = {
    zoomingBeforeScroll: zoomBeforeScroll,
    zoomiesEndedOnScroll: fading.length ? !fading.at(-1)!.zooming && fading.some((s) => s.mode === 'travel') : null,
    // Seconds from the first travel frame to fully hidden.
    hiddenAfter: firstFade ? r3((fading.concat(back).find((s) => s.t > firstFade.t && !s.visible) ?? { t: NaN }).t - firstFade.t) : null,
    atInfo: { visible: info1.visible, away: info1.away, zooming: info1.zooming, dogClockAdvancedIn1500ms: r3(info1.clock - info0.clock), herPettingCount: r3(info1.idleFor) },
    backInHero: {
      // The dog reappears off the right edge and trots in to its spot.
      firstShownX: shown[0] ? r3(shown[0].x) : null,
      enteringFromEdge: shown[0]?.entering ?? null,
      seatedAtSpotAfter: arrived ? r3(arrived.t - backAt) : null,
      endMode: shown.at(-1)?.mode ?? null,
    },
  };
  await page.close();

  // ==============================================================================
  // Legs close up (the founder's review): walking after the cursor, then a run
  // ==============================================================================
  {
    const pg = await open({ width: 1440, height: 900 });
    await sleep(3000);
    const rec = await pg.screencast({ path: path.join(out, 'legs.webm') as `${string}.webm` });
    // Walk: the cursor goes slowly from one side of her to the other.
    const a = await screen(pg, -0.35, 0.3, 0.12);
    const b = await screen(pg, 0.35, 0.3, 0.12);
    await pg.mouse.move(a.x, a.y, { steps: 40 });
    await sleep(2500);
    await takeLog(pg);
    await pg.mouse.move(b.x, b.y, { steps: 120 });
    await sleep(2000);
    const walk = (await takeLog(pg)).filter((s) => s.mode === 'follow');
    // Run: zoomies through the test hook.
    await pg.evaluate(() => window.__heroExtras.get().dog.startZoomies());
    await sleep(9000);
    const run = (await takeLog(pg)).filter((s) => s.mode === 'zoom');
    await rec.stop();
    const sw = (l: ZoomSample[]) => { const m = l.filter((s) => s.v > 0.3).map((s) => s.foot); return m.length ? r3(Math.max(...m) - Math.min(...m)) : null; };
    results.legs = {
      walkFootSwing: sw(walk), walkTopSpeed: r3(Math.max(...walk.map((s) => s.v))),
      runFootSwing: sw(run), runTopSpeed: r3(Math.max(...run.map((s) => s.v))),
      lowestFoot: r3(Math.min(...walk.concat(run).map((s) => s.footY))),
    };
    // Still frames of the run, close up, for the review.
    await pg.close();
  }

  // ==============================================================================
  // Reduced motion: no zoomies, neither from a click nor from idling
  // ==============================================================================
  {
    const rm = await open({ reduced: true });
    const clicked = await rm.evaluate(() => window.__heroExtras.get().dog.startZoomies());
    await takeLog(rm);
    await sleep(7000);
    const log = await takeLog(rm);
    const xs = log.map((s) => s.x);
    results.reducedMotion = {
      startRefused: !clicked,
      everZoomed: log.some((s) => s.mode === 'zoom'),
      dogMoved: r3(Math.max(...xs) - Math.min(...xs)),
    };
    await rm.close();
  }

  // ==============================================================================
  // 768 px: too narrow to get round her, so it shuttles in front of her
  // ==============================================================================
  {
    const pg = await open({ width: 768, height: 1024 });
    await sleep(3000);
    await takeLog(pg);
    await pg.evaluate(() => window.__heroExtras.get().dog.startZoomies());
    let shotTaken = false;
    const e = Date.now() + 8000;
    while (Date.now() < e) {
      const ph = await pg.evaluate(() => window.__heroExtras.get().dog.zoom?.phase);
      if ((ph === 'shuttle' || ph === 'loop') && !shotTaken) {
        await sleep(400);
        await (await pg.$('.character-stage'))!.screenshot({ path: path.join(out, '8-768-run.png') });
        shotTaken = true;
      }
      await sleep(50);
    }
    const log = (await takeLog(pg)).filter((s) => s.mode === 'zoom');
    results.narrow768 = log.length ? { phases: [...new Set(log.map((s) => s.phase))], run: summarise(log) } : { zoomed: false };
    await pg.close();
  }
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.kill();
}

// The clip in a format an issue comment can show.
const webm = path.join(out, 'zoomies.webm');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-movflags', '+faststart', path.join(out, 'zoomies.mp4')]);
// The legs, close up: the floor strip of the picture, at full size.
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(out, 'scroll.webm'), '-vf', 'fps=30,scale=960:-2,format=yuv420p', '-movflags', '+faststart', path.join(out, 'scroll.mp4')]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(out, 'legs.webm'), '-vf', 'fps=30,crop=iw*0.5:ih*0.42:iw*0.5:ih*0.5,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-movflags', '+faststart', path.join(out, 'legs.mp4')]);
console.log(JSON.stringify(results, null, 2));
