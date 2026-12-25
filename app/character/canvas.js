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
// events, pausing. What the figure DOES each frame is in ./controller.js.

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CharacterController, FRAMING } from './controller';

// Copied from character/public/ by scripts/copy-character.mjs before dev and
// build, so the character folder stays the single source of the model.
const MODEL_URL = '/character/pattaraporn.glb';

export default function CharacterCanvas({ journey, active, reducedMotion, onReady }) {
  return (
    <Canvas
      // Never render while the hero is off screen (acceptance 6). The tab
      // being hidden already stops requestAnimationFrame.
      frameloop={active ? 'always' : 'never'}
      resize={{ offsetSize: true }}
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
    const g = c.getContext('2d');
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

function Character({ journey, reducedMotion, onReady }) {
  const gltf = useLoader(GLTFLoader, MODEL_URL);
  const { camera, gl, size } = useThree();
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
    let last = null;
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
    const move = (e) => {
      last = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      project();
    };
    // A finger only "points" while it is down.
    const up = (e) => { if (e.pointerType === 'touch') controller.pointerLeft(); };
    // The mouse left the window (relatedTarget is null when it leaves the page).
    const out = (e) => { if (!e.relatedTarget && e.pointerType !== 'touch') controller.pointerLeft(); };
    // Scrolling moves the hero under a still mouse.
    const scroll = () => { if (controller.pointer.active) project(); };

    // Phones and tablets start in the look-around loop until a finger lands.
    controller.pointer.touch = window.matchMedia('(hover: none)').matches;

    const opts = { passive: true };
    window.addEventListener('pointermove', move, opts);
    window.addEventListener('pointerdown', move, opts);
    window.addEventListener('pointerup', up, opts);
    window.addEventListener('pointercancel', up, opts);
    document.addEventListener('pointerout', out, opts);
    window.addEventListener('scroll', scroll, opts);
    return () => {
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

  // Test hook for the review renders (character/scripts/hero-check.mjs).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug-character')) return;
    window.__heroCharacter = controller;
    return () => { delete window.__heroCharacter; };
  }, [controller]);

  // ---- Frame -----------------------------------------------------------------------
  // Two frames after the model is in, the canvas shows the same picture as the
  // still image, so the stage can cross-fade. A long gap (returning from off
  // screen) is capped so she does not jump.
  const seat = useRef(null);
  const geometry = useMemo(() => new RoundedBoxGeometry(0.36, 0.21, 0.30, 2, 0.025), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const frames = useRef(0);
  useFrame((_, delta) => {
    const state = journey.current;
    controller.chaseEnabled = state.progress === 0;
    controller.sitProgress = state.sit;
    controller.travelVelocity = !reducedMotion && state.progress > 0 && state.sit === 0
      && performance.now() - state.lastMove < 150 ? state.velocity : 0;
    seat.current.visible = state.seat > 0;
    seat.current.scale.setScalar(state.seat);
    if (state.waveDue && performance.now() >= state.waveDue && !state.waved && controller.sayHi()) {
      state.waved = true;
    }
    controller.update(Math.min(delta, 0.1), camera);
    if (shadow) shadow.position.x = controller.x;
    if (frames.current < 3 && ++frames.current === 3) onReady();
  });

  return <>
    <primitive object={controller.group} />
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
