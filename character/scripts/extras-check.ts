import type { Page } from 'puppeteer';
// ==============================================================================
// SB-15 check: the husky, the balloon fish and the petting on the built site
// ==============================================================================
//
//   (repo root) npm run build
//   (character) npm run extras-check
//
// Drives the production build in headless Chrome with a real mouse, one
// section per acceptance criterion, and writes to renders/extras/ (not
// committed): screenshots, extras.mp4 / extras.gif (the review clip) and
// results.json with every measured number (metres, seconds).

import { mkdir, writeFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer, { KnownDevices } from 'puppeteer';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = path.join(repo, 'character/renders/extras');
await mkdir(out, { recursive: true });

const PORT = 3125;
const BASE = `http://localhost:${PORT}/?debug-character`;
const server = spawn('npx', ['--yes', 'serve@latest', 'out', '-l', String(PORT)], { cwd: repo, stdio: 'ignore' });
const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r3 = (v: number) => Number(v.toFixed(3));
const results: Record<string, unknown> = {};

// A red dot that follows the mouse: headless screenshots have no cursor.
const DOT = () => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#e0262b;box-shadow:0 0 0 2px #fff;pointer-events:none;z-index:99999;left:-20px;top:-20px';
  document.body.appendChild(d);
  addEventListener('pointermove', (e) => { d.style.left = `${e.clientX}px`; d.style.top = `${e.clientY}px`; });
};

const state = (page: Page) => page.evaluate(() => {
  const c = window.__heroCharacter;
  const { dog, fish, level } = window.__heroExtras.get();
  const cam = c.camera;
  return {
    t: c.time, herX: c.x, petting: c.petting, petWeight: c.petWeight, idleFor: c.idleFor, running: c.running,
    reach: Math.max(c.reach.L, c.reach.R), level,
    dog: dog && {
      x: dog.x, y: dog.group.position.y, z: dog.group.position.z, mode: dog.mode, seated: dog.seated,
      walking: dog.walking, area: dog.area(cam), visible: dog.group.visible,
    },
    fish: fish && fish.fish.map((f) => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, hx: f.home.x, hy: f.home.y, fleeing: f.fleeing })),
  };
});

/** Page coordinates of a world point. */
const screen = (page: Page, x: number, y: number, z: number) => page.evaluate((xx, yy, zz) => {
  const c = window.__heroCharacter;
  const v = c.bones.root.position.clone().set(xx, yy, zz).project(c.camera);
  const r = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, x, y, z);

async function open({ width = 1440, height = 900, reduced = false, query = '', device = null }: { width?: number; height?: number; reduced?: boolean; query?: string; device?: import("puppeteer").Device | null } = {}) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e instanceof Error ? e.message : e));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  if (device) await page.emulate(device);
  else await page.setViewport({ width, height, deviceScaleFactor: 1 });
  if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.bringToFront(); // a background tab is drawn at a lower frame rate
  await page.goto(BASE + query, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.character-stage.is-live', { timeout: 30000 });
  await page.evaluate(DOT);
  await page.waitForFunction(() => window.__heroExtras?.get().dog || window.__heroExtras?.get().level === 0, { timeout: 30000 });
  return page;
}

type Sample = Awaited<ReturnType<typeof state>> & { phase: string };
async function watch(page: Page, ms: number, log: Sample[], phase: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    log.push({ phase, ...(await state(page)) });
    await sleep(60);
  }
  return log;
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }

  // ==============================================================================
  // The review sequence at 1440 x 900, recorded
  // ==============================================================================
  const page = await open();
  const stage = await page.$('.character-stage');
  const shot = (name: string) => stage!.screenshot({ path: path.join(out, `${name}.png`) });
  const recorder = await page.screencast({ path: path.join(out, 'extras.webm') as `${string}.webm` });
  const log: Sample[] = [];

  // Arrival: the dog trots in from the right edge to its spot and sits.
  await watch(page, 3500, log, 'arrive');
  await shot('1-arrived');
  results.arrival = { end: log.at(-1)!.dog };

  // ---- Acceptance 1: follow across the hero, on the ground, inside the scene
  const left = await screen(page, -0.75, 0.3, 0.12);
  const right = await screen(page, 0.75, 0.3, 0.12);
  const a1: Sample[] = [];
  await page.mouse.move(left.x, left.y, { steps: 25 });
  await watch(page, 2500, a1, 'follow left');
  await shot('2-follow-left');
  await page.mouse.move(right.x, right.y, { steps: 60 });
  await watch(page, 3500, a1, 'follow right');
  log.push(...a1);
  const dogs = a1.map((s) => s.dog);
  results.acceptance1 = {
    dogXRange: [r3(Math.min(...dogs.map((d) => d.x))), r3(Math.max(...dogs.map((d) => d.x)))],
    allowedHalfWidth: r3(dogs[0].area),
    insideScene: dogs.every((d) => Math.abs(d.x) <= d.area + 1e-6),
    onGround: dogs.every((d) => d.y === 0),
    minDistanceToHer: r3(Math.min(...a1.map((s) => Math.abs(s.dog.x - s.herX)))),
    walked: dogs.some((d) => d.walking),
  };

  // ---- Acceptance 2: mouse stops, the dog arrives, then sits ------------------------
  const stop = await screen(page, 0.45, 0.25, 0.12);
  await page.mouse.move(stop.x, stop.y, { steps: 15 });
  const a2 = await watch(page, 3500, [], 'stopped');
  log.push(...a2);
  await shot('3-sitting');
  const t0 = a2[0].t;
  const arrived = a2.find((s) => !s.dog.walking && Math.abs(s.dog.x - a2.at(-1)!.dog.x) < 0.02);
  const sat = a2.find((s) => s.dog.seated > 0.95);
  results.acceptance2 = {
    arrivedAfter: arrived ? r3(arrived.t - t0) : null,
    seatedAfter: sat ? r3(sat.t - t0) : null,
    seatedAtEnd: r3(a2.at(-1)!.dog.seated),
  };

  // ---- Acceptance 3: a fish drifts away from the cursor and later returns ------------
  const before = (await state(page)).fish;
  const f0 = before[0];
  const onFish = await screen(page, f0.x, f0.y, f0.z);
  await page.mouse.move(onFish.x - 80, onFish.y + 40, { steps: 6 });
  await page.mouse.move(onFish.x, onFish.y, { steps: 12 });
  const a3 = await watch(page, 1800, [], 'cursor on fish');
  await shot('4-fish-flee');
  // Away to the other side of the hero, low, far from every fish.
  const away = await screen(page, 0.3, 0.15, 0.12);
  await page.mouse.move(away.x, away.y, { steps: 20 });
  await watch(page, 5000, a3, 'cursor gone');
  log.push(...a3);
  const dist = (s: Sample) => Math.hypot(s.fish[0].x - s.fish[0].hx, s.fish[0].y - s.fish[0].hy);
  const onPhase = a3.filter((s) => s.phase === 'cursor on fish');
  const gone = a3.filter((s) => s.phase === 'cursor gone');
  const back = gone.find((s) => dist(s) < 0.05);
  results.acceptance3 = {
    fishStart: { x: r3(f0.x), y: r3(f0.y) },
    maxDistanceFromHome: r3(Math.max(...onPhase.map(dist))),
    distanceWhenCursorLeft: r3(dist(onPhase.at(-1)!)),
    backWithin5cmAfter: back ? r3(back.t - gone[0].t) : null,
    distanceAtEnd: r3(dist(gone.at(-1)!)),
  };

  // ---- Acceptance 4: 8 s without input -> petting; any input -> following -----------
  // The mouse rests in the hero beside her. Nothing is touched for 17 s:
  // since SB-27 the dog has its zoomies at 4 s (about 6 s), and she pets it
  // 1.5 s after it is back on its spot.
  const rest = await screen(page, -0.35, 0.5, 0.06);
  await page.mouse.move(rest.x, rest.y, { steps: 10 });
  const restT = (await state(page)).t;
  const a4 = await watch(page, 17000, [], 'no input');
  log.push(...a4);
  await shot('5-petting');
  const petStart = a4.find((s) => s.petting);
  const crouched = a4.find((s) => s.petWeight > 0.9);
  const pet = await state(page);
  const mid = (pet.herX + pet.dog.x) / 2;
  const clip = async (name: string) => {
    const tl = await screen(page, mid - 0.45, 1.05, 0.1);
    const br = await screen(page, mid + 0.45, 0.0, 0.1);
    await page.screenshot({ path: path.join(out, `${name}.png`), clip: { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y } });
  };
  await clip('6-petting-close-0');
  for (const i of [1, 2]) { await sleep(280); await clip(`6-petting-close-${i}`); }

  // One small mouse move: she gets up and follows again.
  await page.mouse.move(rest.x + 3, rest.y, { steps: 1 });
  const b4 = await watch(page, 2500, [], 'input');
  log.push(...b4);
  await shot('7-back-to-following');
  const up = b4.find((s) => s.petWeight < 0.1);
  results.acceptance4 = {
    pettingStartedAfterNoInput: petStart ? r3(petStart.t - restT) : null,
    crouchedAfter: crouched ? r3(crouched.t - restT) : null,
    dogModeWhilePetting: a4.at(-1)!.dog.mode,
    afterInput: { pettingAtFirstSample: b4[0].petting, upWithin: up ? r3(up.t - b4[0].t) : null, dogMode: b4.at(-1)!.dog.mode },
  };

  // Every sample: the dog on the floor, inside the area; the fish inside the picture.
  results.everySample = {
    samples: log.length,
    dogInside: log.every((s) => Math.abs(s.dog.x) <= s.dog.area + 1e-6 || s.phase === 'arrive'),
    dogOnGround: log.every((s) => s.dog.y === 0),
  };

  // Scene cost.
  results.scene = await page.evaluate(() => {
    const { renderer } = window.__heroExtras.get();
    const info = renderer.info.render;
    return { drawCalls: info.calls, triangles: info.triangles };
  });

  // Frame rate with everything on.
  results.fps1440 = await page.evaluate(async () => {
    let frames = 0;
    const start = performance.now();
    await new Promise<void>((res) => { const tick = () => { frames++; if (performance.now() - start < 3000) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
    return Number((frames / ((performance.now() - start) / 1000)).toFixed(1));
  });

  // ---- SB-14 travel: scroll to Info. Since the SB-27 review the dog stays in -------
  // ---- the hero: hidden at Info, back (trotting in) at the top. ----------------------
  await page.evaluate(() => document.querySelector('#info')!.scrollIntoView({ block: 'center' }));
  await sleep(2500);
  const info = await state(page);
  await page.screenshot({ path: path.join(out, '8-at-info.png') });
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2500);
  results.travel = {
    atInfo: { dogVisible: info.dog.visible, fishLifted: info.fish.every((f) => f.y > 2), petting: info.petting },
    backInHero: await state(page).then((s) => ({ dogVisible: s.dog.visible, dogMode: s.dog.mode })),
  };
  await recorder.stop();
  await page.close();

  // ==============================================================================
  // Acceptance 5: a device that cannot keep up loses the fish, then the dog
  // ==============================================================================
  {
    const slow = await open();
    const cdp = await slow.createCDPSession();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 30 });
    const s: { level: number; live: boolean; character: boolean }[] = [];
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      s.push(await slow.evaluate(() => ({ level: window.__heroExtras.get().level, character: !!window.__heroCharacter, live: !!document.querySelector('.character-stage.is-live') })));
      if (s.at(-1)!.level === 0) break;
      await sleep(500);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const firstAt = (lvl: number) => { const i = s.findIndex((v) => v.level <= lvl); return i < 0 ? null : r3(i * 0.5); };
    results.acceptance5 = {
      cpuThrottle: 30,
      levels: s.map((v) => v.level).join(''),
      fishRemovedAfterSeconds: firstAt(1),
      dogRemovedAfterSeconds: firstAt(0),
      characterStillLive: s.at(-1)!.live && s.at(-1)!.character,
    };
    await slow.close();
  }

  // ==============================================================================
  // Reduced motion: nothing follows, drifts or pets
  // ==============================================================================
  {
    const rm = await open({ reduced: true });
    const p = await screen(rm, -0.5, 0.4, 0.12);
    await rm.mouse.move(p.x, p.y, { steps: 10 });
    const s = await watch(rm, 9500, [], 'reduced');
    await (await rm.$('.character-stage'))!.screenshot({ path: path.join(out, '9-reduced-motion.png') });
    const xs = s.map((v) => v.dog.x);
    const fx = s.map((v) => v.fish[0].x);
    results.reducedMotion = {
      dogMoved: r3(Math.max(...xs) - Math.min(...xs)),
      fishMoved: r3(Math.max(...fx) - Math.min(...fx)),
      dogSeated: r3(s.at(-1)!.dog.seated),
      everPetted: s.some((v) => v.petting || v.petWeight > 0),
    };
    await rm.close();
  }

  // ==============================================================================
  // One fish from eight angles, close up (review), as fish-turnaround.png
  // ==============================================================================
  {
    const pg = await browser.newPage();
    await pg.setViewport({ width: 1440, height: 900, deviceScaleFactor: 3 });
    await pg.bringToFront();
    await pg.goto(BASE + '&extras=2', { waitUntil: 'networkidle0' });
    await pg.waitForSelector('.character-stage.is-live');
    await sleep(1500);
    for (let k = 0; k < 8; k++) {
      // Yaw -pi/2 turns the fish's nose (+x) to the camera; then 45 degrees a step.
      const box = await pg.evaluate((yaw) => {
        const { fish } = window.__heroExtras.get();
        fish.reducedMotion = true; // hold it still; its yaw is then left alone
        const f = fish.fish[0];
        f.yaw = yaw;
        const c = window.__heroCharacter;
        const r = document.querySelector<HTMLCanvasElement>('.character-stage canvas')!.getBoundingClientRect();
        const pr = (x: number, y: number) => {
          const v = c.bones.root.position.clone().set(x, y, f.z).project(c.camera);
          return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
        };
        const [x0, y0] = pr(f.pos.x - 0.13, f.pos.y + 0.11);
        const [x1, y1] = pr(f.pos.x + 0.13, f.pos.y - 0.15);
        return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      }, -Math.PI / 2 + k * Math.PI / 4);
      await sleep(150);
      await pg.screenshot({ path: path.join(out, `fish-turn-${k}.png`), clip: box });
    }
    await pg.close();
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-start_number', '0', '-i', path.join(out, 'fish-turn-%d.png'),
      '-vf', 'scale=240:-1,tile=4x2', '-frames:v', '1', path.join(out, 'fish-turnaround.png')]);
  }

  // ==============================================================================
  // Sizes
  // ==============================================================================
  for (const [name, opts] of [
    ['390-phone', { device: KnownDevices['iPhone 13'] }],
    ['768', { width: 768, height: 1024 }],
    ['1440', { width: 1440, height: 900 }],
  ] as const) {
    // Layout only, so the extras are fixed on (`?extras=2`); headless Chrome's
    // frame rate here says nothing about a real phone.
    const pg = await open({ ...opts, query: '&extras=2' });
    await sleep(3500);
    const st = await state(pg);
    await (await pg.$('.character-stage'))!.screenshot({ path: path.join(out, `size-${name}.png`) });
    results[`size-${name}`] = { dogX: r3(st.dog.x), dogArea: r3(st.dog.area), dogInside: Math.abs(st.dog.x) <= st.dog.area + 1e-6, fish: st.fish.map((f) => [r3(f.x), r3(f.y)]) };
    await pg.close();
  }
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.kill();
}

// The clip in formats an issue comment can show.
const webm = path.join(out, 'extras.webm');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-movflags', '+faststart', path.join(out, 'extras.mp4')]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'fps=10,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', path.join(out, 'extras.gif')]);
console.log(JSON.stringify(results, null, 2));
