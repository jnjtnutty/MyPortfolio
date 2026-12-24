// ==============================================================================
// Preview page for the exported character
// ==============================================================================
//
// Loads the COMPRESSED GLB from public/ (the file the site will ship), applies
// the toon pass and lets a reviewer play the clips and turn the figure.
// scripts/render.mjs drives the same page through window.__char to capture
// the review renders, so what the founder sees is what the file contains.
//
// This is a review tool, not the site. Mouse-follow belongs to SB-11 and page
// layout to Bam, so neither is here.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { applyToon } from './toon.js';
import { applyLook } from './limits.js';
import { PALETTE } from './palette.js';

const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture'); // driven by scripts, render on demand
const TRANSPARENT = params.has('transparent');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Renderer, scene, light ------------------------------------------------
const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: TRANSPARENT, preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
if (!TRANSPARENT) scene.background = new THREE.Color(PALETTE.backdrop);
else document.documentElement.style.background = document.body.style.background = 'transparent';

// One key light and a soft fill. No shadow maps (direction B).
scene.add(new THREE.HemisphereLight('#ffffff', '#d8cdbd', 1.6));
const key = new THREE.DirectionalLight('#ffffff', 2.2);
key.position.set(0.8, 2.0, 3.0);
scene.add(key);

// Baked contact shadow: a soft radial blob under the feet.
{
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(40,30,20,0.32)');
  grad.addColorStop(1, 'rgba(40,30,20,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.8).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  blob.position.y = 0.001;
  scene.add(blob);
}

const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
const VIEWS = {
  front: { az: 0, el: 0.05, dist: 4.1, y: 0.8 },
  threeQuarter: { az: Math.PI * 0.22, el: 0.07, dist: 4.1, y: 0.8 },
  side: { az: Math.PI / 2, el: 0.05, dist: 4.1, y: 0.8 },
  back: { az: Math.PI, el: 0.05, dist: 4.1, y: 0.8 },
  face: { az: 0, el: 0.02, dist: 1.25, y: 1.3 },
  faceThreeQuarter: { az: Math.PI * 0.22, el: 0.02, dist: 1.25, y: 1.3 },
  faceSide: { az: Math.PI / 2, el: 0.02, dist: 1.25, y: 1.3 },
  faceBack: { az: Math.PI * 0.85, el: 0.05, dist: 1.5, y: 1.22 },
  hero: { az: Math.PI * 0.12, el: 0.06, dist: 3.75, y: 0.79 },
};
let view = { ...VIEWS.front };
let turn = 0; // extra azimuth from the turntable

function placeCamera() {
  const az = view.az + turn;
  camera.position.set(
    Math.sin(az) * Math.cos(view.el) * view.dist,
    view.y + Math.sin(view.el) * view.dist,
    Math.cos(az) * Math.cos(view.el) * view.dist,
  );
  camera.lookAt(0, view.y, 0);
}

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---- Load the character ------------------------------------------------------
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync('/pattaraporn.glb');
const character = gltf.scene;
scene.add(character);
const toon = applyToon(character);
const byName = {};
character.traverse((o) => { if (o.isBone) byName[o.name] = o; });

const mixer = new THREE.AnimationMixer(character);
const actions = Object.fromEntries(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
for (const name of ['wave', 'sit']) {
  actions[name].setLoop(THREE.LoopOnce, 1);
  actions[name].clampWhenFinished = true;
}

// ---- Clip control --------------------------------------------------------------
// Crossfade between clips. A repeated wave while one is playing is ignored so
// gestures never stack; when the wave ends we fade back to idle.
let current = null;
function play(name) {
  const next = actions[name];
  if (current === next && next.isRunning()) return;
  if (current === actions.wave && actions.wave.isRunning()) return;
  next.reset().setEffectiveWeight(1).play();
  if (current) current.crossFadeTo(next, 0.3, false);
  current = next;
}
mixer.addEventListener('finished', (e) => {
  if (e.action === actions.wave) play('idle');
});

let turning = false;
const ui = document.querySelector('.controls');
if (CAPTURE) {
  ui.remove();
  document.querySelector('.note').remove();
}
else {
  ui.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.clip) play(btn.dataset.clip);
    if (btn.dataset.view) { view = { ...VIEWS[btn.dataset.view] }; turn = 0; }
    if (btn.dataset.turn !== undefined) {
      turning = !turning;
      btn.setAttribute('aria-pressed', String(turning));
    }
  });
  if (reducedMotion) {
    // Still pose: no idle loop, no turntable. Gestures still work on request.
    document.querySelector('[data-turn]').disabled = true;
    document.querySelector('.note').textContent = 'Reduced motion is on: showing a still pose.';
  } else {
    play('idle');
  }
}

// ---- Frame loop ------------------------------------------------------------------
const clock = new THREE.Clock();
let visible = true;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; clock.getDelta(); });

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (turning) turn += dt * 0.6;
  mixer.update(dt);
  toon.update();
  placeCamera();
  renderer.render(scene, camera);
}

if (!CAPTURE) {
  renderer.setAnimationLoop(() => { if (visible) frame(); });
}

// ---- Script API (used by scripts/render.mjs) ---------------------------------------
window.__char = {
  /** Pose the figure at clip `name` time `t` (or bind pose if name is null). */
  pose(name, t = 0, look = null) {
    mixer.stopAllAction();
    character.traverse((o) => { if (o.isBone) { o.position.copy(o.userData.restP); o.quaternion.copy(o.userData.restQ); } });
    const body = character.getObjectByName('body');
    if (body?.morphTargetInfluences) body.morphTargetInfluences[0] = 0;
    if (name) {
      const a = actions[name];
      a.reset().play();
      a.time = t;
      mixer.update(0);
    }
    if (look) applyLook(byName, look);
    toon.update();
  },
  view(name, extraTurn = 0) { view = { ...VIEWS[name] }; turn = extraTurn; },
  render() { placeCamera(); renderer.render(scene, camera); },
  stats() {
    let triangles = 0;
    let vertices = 0;
    character.traverse((o) => {
      if (o.isMesh && !o.name.endsWith('_outline')) {
        triangles += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
        vertices += o.geometry.attributes.position.count;
      }
    });
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      triangles, vertices,
      drawCalls: renderer.info.render.calls,
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
    };
  },
  /** Run the live loop for `ms` with idle playing and the turntable on; return fps. */
  async measureFps(ms = 5000) {
    play('idle');
    turning = true;
    let frames = 0;
    const start = performance.now();
    clock.getDelta();
    await new Promise((resolve) => {
      const tick = () => {
        frame();
        frames++;
        if (performance.now() - start < ms) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    turning = false;
    return frames / ((performance.now() - start) / 1000);
  },
};
character.traverse((o) => { if (o.isBone) { o.userData.restP = o.position.clone(); o.userData.restQ = o.quaternion.clone(); } });
window.__charReady = true;
