'use client';

// ==============================================================================
// The live 3D character in the hero (SB-11)
// ==============================================================================
//
// Loaded with next/dynamic (no server render), so three.js and the 0.5 MB
// model never delay the first paint: the still image is on screen until this
// has drawn its first frames, then `onReady` lets the stage fade it across.
//
// This file is the React and browser glue: canvas, camera, light, pointer
// events, pausing. What the figure DOES each frame is in ./controller.ts.
//
// SB-15 adds the extras: the husky (./dog.ts) and the silver balloon fish
// (./fish.ts). They load after she is on screen, so they never hold her up,
// and they are the first thing to go on a device that cannot keep the
// scene smooth (acceptance 5): fish first, then the dog, and only then
// would anything touch her (nothing here does).

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const { clamp } = THREE.MathUtils;
import { CharacterController, FRAMING } from './controller';
import { DogController } from './dog';
import { BalloonFish } from './fish';

// Copied from character/public/ by scripts/copy-media.ts before dev and
// build, so the character folder stays the single source of the model.
const MODEL_URL = '/character/pattaraporn.glb';
const DOG_URL = '/character/dog.glb';

// ---- Extras and frame rate (SB-15) ---------------------------------------------
// Level 2: dog and fish. 1: dog only. 0: neither. Measured over 2 s windows
// after a 2 s warm-up; a window under `minFps` drops one level. Levels are
// never raised again in the same visit, so the scene cannot flap between
// the two. `?extras=0|1|2` in the URL fixes the level (for testing).
const EXTRAS = { warmUp: 2, window: 2, minFps: 45 };

// ---- Husky zoomies (SB-27) -------------------------------------------------------
// The founder chose (SB-27): only after `after` seconds without input in
// the hero, once per quiet spell, and never with reduced motion (the dog
// refuses then; see DogController.startZoomies). Petting (8 s) waits until
// the dog is back on its spot. A click on the dog does not start it.
// A mouse move of more than `tolerance` px ends it (acceptance 2).
const ZOOMIES = { after: 4, tolerance: 24 };

type Props = {
  journey: React.RefObject<import('./journey').Journey>;
  reducedMotion: boolean;
  onReady: () => void;
};
type Extras = { dog: DogController | null; fish: BalloonFish | null };
type ExtraProps = { extras: React.RefObject<Extras>; reducedMotion: boolean };

declare global {
  interface Window {
    __heroCharacter?: CharacterController;
    __heroExtras?: {
      get(): Extras & { level: number; renderer: THREE.WebGLRenderer };
      setLevel: (level: number) => void;
    };
  }
}

export default function CharacterCanvas({ journey, active, reducedMotion, onReady }: Props & { active: boolean }) {
  return (
    <Canvas
      // Never render while the hero is off screen (acceptance 6). The tab
      // being hidden already stops requestAnimationFrame.
      frameloop={active ? 'always' : 'never'}
      resize={{ offsetSize: true, scroll: false }}
      dpr={[1, 2]}
      // `flat` = no tone mapping, matching the preview and the still image.
      flat
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      camera={{ fov: FRAMING.fov, near: 0.05, far: 30 }}
      aria-hidden="true"
    >
      <Lights />
      <Suspense fallback={null}>
        <Character journey={journey} reducedMotion={reducedMotion} onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}

// One soft sky light and one key light, as in the preview (direction B: no
// shadow maps). The contact shadow is a baked blob under the feet.
function Lights() {
  const blob = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(40,30,20,0.32)');
    grad.addColorStop(1, 'rgba(40,30,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => blob.dispose(), [blob]);
  return (
    <>
      <hemisphereLight args={['#ffffff', '#d8cdbd', 1.6]} />
      <directionalLight position={[0.8, 2.0, 3.0]} intensity={2.2} />
      <mesh name="contact-shadow" rotation-x={-Math.PI / 2} position-y={0.001}>
        <planeGeometry args={[0.7, 0.7]} />
        <meshBasicMaterial map={blob} transparent depthWrite={false} />
      </mesh>
    </>
  );
}

function Character({ journey, reducedMotion, onReady }: Props) {
  const gltf = useLoader(GLTFLoader, MODEL_URL);
  const [live, setLive] = useState(false); // she has drawn: start loading the extras
  const forced = useMemo(() => {
    const v = new URLSearchParams(window.location.search).get('extras');
    return v === null ? null : clamp(Number(v) || 0, 0, 2);
  }, []);
  const [level, setLevel] = useState(forced ?? 2);
  // The extras' update functions, run in her frame (below) right after her.
  const extras = useRef<Extras>({ dog: null, fish: null });
  const fpsMeter = useRef({ t: 0, frames: 0, warm: 0 });
  const lastMove = useRef(performance.now());
  // SB-27: the idle zoomies play once per quiet spell; any input re-arms them.
  const zoomArmed = useRef(true);
  const headCentre = useMemo(() => new THREE.Vector3(), []);
  const { gl, size } = useThree();
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const shadow = useThree((s) => s.scene.getObjectByName('contact-shadow'));

  // Each controller owns its rig and mixer. A repeated render must never
  // reparent the cached scene or take bones from the visible character.
  const controller = useMemo(
    () => new CharacterController(clone(gltf.scene), gltf.animations, { reducedMotion }),
    [gltf, reducedMotion],
  );

  // ---- Camera: frame her exactly like the still image ---------------------------
  // The still is 3:4 and shown with object-fit: contain. When the stage is
  // narrower than 3:4 the image shrinks to fit the width, so the camera
  // widens its vertical field of view by the same ratio to keep her the same
  // size and position on screen.
  useLayoutEffect(() => {
    const aspect = size.width / size.height;
    const imageHeightShare = Math.min(1, aspect / FRAMING.stillAspect);
    const half = THREE.MathUtils.degToRad(FRAMING.fov / 2);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / imageHeightShare));
    camera.position.set(
      0,
      FRAMING.target + Math.sin(FRAMING.elevation) * FRAMING.distance,
      Math.cos(FRAMING.elevation) * FRAMING.distance,
    );
    camera.lookAt(0, FRAMING.target, 0);
    camera.updateProjectionMatrix();
  }, [camera, size]);

  // ---- Pointer ------------------------------------------------------------------
  // Listen on the window, not the canvas: she reacts to the pointer anywhere
  // on the page, and chases it anywhere inside the hero section.
  useEffect(() => {
    const canvas = gl.domElement;
    const hero = canvas.closest('.hero');
    let last: { x: number; y: number; touch: boolean } | null = null;
    const project = () => {
      if (!last) return;
      const r = canvas.getBoundingClientRect();
      const h = hero?.getBoundingClientRect();
      const inHero = !!h && last.y >= h.top && last.y <= h.bottom && last.x >= h.left && last.x <= h.right;
      controller.setPointer(
        ((last.x - r.left) / r.width) * 2 - 1,
        -((last.y - r.top) / r.height) * 2 + 1,
        { inHero, touch: last.touch },
      );
    };
    const move = (e: PointerEvent) => {
      // SB-27: a deliberate mouse move ends the zoomies; the dog goes back
      // to following it.
      const dog = extras.current.dog;
      if (dog?.zoom && e.pointerType === 'mouse' && last && !last.touch) {
        dog.zoom.moved += Math.hypot(e.clientX - last.x, e.clientY - last.y);
        if (dog.zoom.moved > ZOOMIES.tolerance) dog.stopZoomies();
      }
      last = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      project();
      lastMove.current = performance.now();
      controller.noteInput();
      zoomArmed.current = true;
    };
    // Any other input also ends the petting and restarts its 8 s count.
    const input = () => { controller.noteInput(); zoomArmed.current = true; };
    // A finger only "points" while it is down.
    const up = (e: PointerEvent) => { if (e.pointerType === 'touch') controller.pointerLeft(); };
    // The mouse left the window (relatedTarget is null when it leaves the page).
    const out = (e: PointerEvent) => { if (!e.relatedTarget && e.pointerType !== 'touch') controller.pointerLeft(); };
    // Scrolling moves the hero under a still mouse.
    const scroll = () => { controller.noteInput(); zoomArmed.current = true; if (controller.pointer.active) project(); };

    // Phones and tablets start in the look-around loop until a finger lands.
    controller.pointer.touch = window.matchMedia('(hover: none)').matches;

    const opts = { passive: true };
    window.addEventListener('pointermove', move, opts);
    window.addEventListener('pointerdown', move, opts);
    window.addEventListener('pointerup', up, opts);
    window.addEventListener('pointercancel', up, opts);
    document.addEventListener('pointerout', out, opts);
    window.addEventListener('scroll', scroll, opts);
    window.addEventListener('keydown', input, opts);
    window.addEventListener('wheel', input, opts);
    window.addEventListener('touchstart', input, opts);
    return () => {
      window.removeEventListener('keydown', input);
      window.removeEventListener('wheel', input);
      window.removeEventListener('touchstart', input);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.removeEventListener('pointerout', out);
      window.removeEventListener('scroll', scroll);
    };
  }, [gl, controller]);

  // ---- Wave: from "Say hi" or a click on her -------------------------------------
  useEffect(() => {
    const wave = () => controller.sayHi();
    window.addEventListener('character:wave', wave);
    return () => window.removeEventListener('character:wave', wave);
  }, [controller]);

  // Test hook for the review renders (character/scripts/hero-check.ts).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug-character')) return;
    window.__heroCharacter = controller;
    window.__heroExtras = { get: () => ({ ...extras.current, level, renderer: gl }), setLevel };
    return () => { delete window.__heroCharacter; delete window.__heroExtras; };
  }, [controller, level, gl]);

  // A level that drops the dog takes it away from her too (no petting).
  useEffect(() => { if (level < 1) controller.dog = null; }, [level, controller]);

  // ---- Frame -----------------------------------------------------------------------
  // Two frames after the model is in, the canvas shows the same picture as the
  // still image, so the stage can cross-fade. A long gap (returning from off
  // screen) is capped so she does not jump.
  const seat = useRef<THREE.Group>(null!);
  const geometry = useMemo(() => new RoundedBoxGeometry(0.36, 0.21, 0.30, 2, 0.025), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const frames = useRef(0);
  useFrame((_, delta) => {
    const state = journey.current;
    controller.chaseEnabled = state.progress === 0;
    controller.sitProgress = state.sit;
    controller.travelVelocity = !state.onShelf && !reducedMotion && state.progress > 0 && state.sit === 0
      && performance.now() - state.lastMove < 150 ? state.velocity : 0;
    seat.current.visible = state.seat > 0;
    seat.current.scale.setScalar(state.seat);
    if (state.waveDue && performance.now() >= state.waveDue && !state.waved && controller.sayHi()) {
      state.waved = true;
    }
    const dt = Math.min(delta, 0.1);
    controller.update(dt, camera);
    if (shadow) shadow.position.x = controller.x;

    // The extras, after her: the dog keeps out of her way, so it needs
    // where she is this frame. The pointer ray is the one she just used.
    const p = controller.pointer;
    const pointerRay = p.active && p.inHero ? controller.tmp.ray.ray : null;
    const now = performance.now();
    const { dog, fish } = extras.current;
    if (fish && state.onShelf) fish.group.visible = false;
    // SB-27 review (the founder): the dog only in the hero. It fades out as
    // soon as her scroll travel starts (it is drawn in her canvas, which
    // moves with her, so it would otherwise ride along to Info) and trots
    // back in when the visitor is back at the top. While away it is neither
    // drawn nor updated; her petting count is already off during travel
    // (chaseEnabled is false).
    const dogHere = dog ? dog.present(dt, state.progress === 0 && !state.onShelf, camera) : false;
    // SB-27: the idle zoomies, once per quiet spell, before the petting.
    if (dog && dogHere && zoomArmed.current && controller.idleFor >= ZOOMIES.after && !controller.petting
      && controller.chaseEnabled && dog.startZoomies()) zoomArmed.current = false;
    if (dog && dogHere) dog.update(dt, camera, {
      human: controller,
      // The dog follows a mouse only, like her chase, and only in the hero.
      ray: pointerRay && !p.touch && controller.chaseEnabled ? pointerRay : null,
      stillFor: (now - lastMove.current) / 1000,
      travel: {
        progress: state.progress,
        sit: state.sit,
        moving: controller.travelVelocity !== 0,
        direction: Math.sign(controller.travelVelocity),
        velocity: controller.travelVelocity,
      },
    });
    if (fish && !state.onShelf) {
      // Her head's centre: the head bone is the chin pivot, the face's
      // middle about 0.18 m above it.
      const head = controller.bones.head.getWorldPosition(headCentre).setY(headCentre.y + 0.18);
      fish.update(dt, camera, { ray: pointerRay, travel: state.progress, head });
    }

    // Frame rate: drop one level of extras for each slow window. A long gap
    // (tab hidden, off screen) is capped to one sample. Not
    // with reduced motion: nothing moves then, so nothing can stutter, and
    // some browsers draw a still page at 30 fps (headless Chrome does).
    const m = fpsMeter.current;
    if (forced === null && !reducedMotion && level > 0) {
      // Count sustained stalls too. Bound the contribution of a single
      // suspended frame when the tab or the moving layer becomes visible.
      const sample = Math.min(delta, 0.25);
      m.warm += sample;
      if (m.warm > EXTRAS.warmUp) {
        m.t += sample;
        m.frames += 1;
        if (m.t >= EXTRAS.window) {
          const fps = m.frames / m.t;
          if (fps < EXTRAS.minFps) {
            console.info(`Hero 3D at ${fps.toFixed(0)} fps: removing the ${level === 2 ? 'balloon fish' : 'dog'}.`);
            setLevel(level - 1);
            m.warm = 0; // give the lighter scene its own warm-up
          }
          m.t = 0;
          m.frames = 0;
        }
      }
    }

    if (frames.current < 3 && ++frames.current === 3) { onReady(); setLive(true); }
  });

  return <>
    <primitive object={controller.group} />
    {live && level >= 2 && <Fish extras={extras} reducedMotion={reducedMotion} />}
    {live && level >= 1 && (
      // Its own Suspense: the dog's 1.1 MB arrives after she is on screen.
      <Suspense fallback={null}>
        <Dog extras={extras} controller={controller} reducedMotion={reducedMotion} />
      </Suspense>
    )}
    <group ref={seat} visible={false}>
      <mesh geometry={geometry} position={[0, 0.105, -0.045]}>
        <meshToonMaterial color="#1c2b4a" />
      </mesh>
      <mesh geometry={geometry} position={[0, 0.105, -0.045]} scale={1.035}>
        <meshBasicMaterial color="#101a30" side={THREE.BackSide} />
      </mesh>
    </group>
  </>;
}

function Fish({ extras, reducedMotion }: ExtraProps) {
  const fish = useMemo(() => new BalloonFish({ reducedMotion, count: 3 }), [reducedMotion]);
  useEffect(() => {
    extras.current.fish = fish;
    return () => { extras.current.fish = null; fish.dispose(); };
  }, [extras, fish]);
  return <primitive object={fish.group} />;
}

function Dog({ extras, controller, reducedMotion }: ExtraProps & { controller: CharacterController }) {
  const gltf = useLoader(GLTFLoader, DOG_URL);
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const controllerDog = useMemo(() => {
    const d = new DogController(clone(gltf.scene), gltf.animations, { reducedMotion, startX: 0 });
    // Start off the right edge of the picture, so it trots in to its spot
    // beside her instead of popping up. With reduced motion it is simply
    // there, seated.
    if (!reducedMotion) d.x = d.area(camera) + 0.45;
    return d;
    // The camera object never changes; only its settings do.
  }, [gltf, reducedMotion, camera]);
  useEffect(() => {
    extras.current.dog = controllerDog;
    controller.dog = controllerDog;
    return () => {
      extras.current.dog = null;
      if (controller.dog === controllerDog) controller.dog = null;
      controllerDog.dispose();
    };
  }, [extras, controller, controllerDog]);
  return <primitive object={controllerDog.group} />;
}
