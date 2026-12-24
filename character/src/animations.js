// ==============================================================================
// Animation clips: idle, wave, sit
// ==============================================================================
//
// Every track is written as an OFFSET (Euler XYZ, radians) on top of the
// bone's rest rotation from rig.js, so the A-pose stays the neutral pose and
// the clips read as "how far from rest" rather than absolute angles.
//
// - idle (4 s, loops): breathing in the chest, a small weight shift, a slow
//   head drift and two blinks. First and last keys are identical, so the loop
//   has no visible jump.
// - wave (2.2 s, play once): right hand up, three waves, back to rest.
// - sit (1.2 s, play once and hold the last frame): lowers onto a seat about
//   0.21 m high (the chibi's knee height), hands resting on the thighs. Bam's
//   Info section places the seat; the clip does not include one.
//
// Mouse-following (SB-11) is NOT baked in. It is a layer applied after
// mixer.update(); see src/limits.js for the safe angle ranges.

import * as THREE from 'three';
import { LID_SCALE } from './character.js';

function quatTrack(bone, times, offsets) {
  const values = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [x, y, z] of offsets) {
    q.setFromEuler(e.set(x, y, z));
    const out = bone.quaternion.clone().multiply(q); // rest * offset
    values.push(out.x, out.y, out.z, out.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, values);
}

function posTrack(bone, times, offsets) {
  const values = [];
  for (const [x, y, z] of offsets) values.push(bone.position.x + x, bone.position.y + y, bone.position.z + z);
  return new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, values);
}

/** Blink: both lids (lidL / lidR from character.js) stretch down and back up. */
function blinkTracks(times, closedFlags) {
  const values = [];
  for (const closed of closedFlags) values.push(1, closed ? LID_SCALE.closed : LID_SCALE.open, 1);
  return ['lidL', 'lidR'].map((n) => new THREE.VectorKeyframeTrack(`${n}.scale`, times, values));
}

/** Build all clips against the bind-pose bones returned by buildCharacter(). */
export function buildClips(byName) {
  const b = byName;

  // ---- idle ------------------------------------------------------------------
  const T = [0, 1, 2, 3, 4];
  const idle = new THREE.AnimationClip('idle', 4, [
    quatTrack(b.chest, T, [[0, 0, 0], [-0.022, 0, 0], [0, 0, 0], [-0.022, 0, 0], [0, 0, 0]]),
    quatTrack(b.spine, T, [[0, 0, 0], [0, 0, 0.014], [0, 0, 0], [0, 0, -0.014], [0, 0, 0]]),
    quatTrack(b.hips, T, [[0, 0, 0], [0, 0, -0.012], [0, 0, 0], [0, 0, 0.012], [0, 0, 0]]),
    posTrack(b.hips, T, [[0, 0, 0], [0.005, -0.002, 0], [0, 0, 0], [-0.005, -0.002, 0], [0, 0, 0]]),
    quatTrack(b.head, T, [[0, 0, 0], [0.015, 0.02, -0.012], [0, 0, 0], [0.015, -0.02, 0.012], [0, 0, 0]]),
    quatTrack(b.upperArmL, T, [[0, 0, 0], [0, 0, 0.02], [0, 0, 0], [0, 0, 0.02], [0, 0, 0]]),
    quatTrack(b.upperArmR, T, [[0, 0, 0], [0, 0, -0.02], [0, 0, 0], [0, 0, -0.02], [0, 0, 0]]),
    quatTrack(b.upperLegL, T, [[0, 0, 0], [0, 0, 0.012], [0, 0, 0], [0, 0, -0.012], [0, 0, 0]]),
    quatTrack(b.upperLegR, T, [[0, 0, 0], [0, 0, 0.012], [0, 0, 0], [0, 0, -0.012], [0, 0, 0]]),
    // Two quick blinks at different gaps so the rhythm does not feel robotic.
    ...blinkTracks([0, 1.4, 1.48, 1.58, 3.2, 3.28, 3.38, 4], [0, 0, 1, 0, 0, 1, 0, 0]),
  ]);

  // ---- wave ------------------------------------------------------------------
  // The right upper arm swings up and mostly forward (z negative is outward
  // for R, y positive brings it forward): the hand clears the big hair, and
  // the underarm, which Meshy joined to the body, stretches less. The
  // forearm then stands up and rocks side to side from the elbow.
  const W = [0, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 2.2];
  const armUp = [0, 1.05, -1.25];
  const wave = new THREE.AnimationClip('wave', 2.2, [
    quatTrack(b.upperArmR, W, [[0, 0, 0], armUp, armUp, armUp, armUp, armUp, armUp, [0, 0, 0]]),
    quatTrack(b.lowerArmR, W, [
      [0, 0, 0], [0, 0, -0.9], [0, 0, -0.5], [0, 0, -1.2],
      [0, 0, -0.5], [0, 0, -1.2], [0, 0, -0.9], [0, 0, 0],
    ]),
    quatTrack(b.handR, W, [[0, 0, 0], [0, 0, 0], [0, 0, 0.2], [0, 0, -0.2], [0, 0, 0.2], [0, 0, -0.2], [0, 0, 0], [0, 0, 0]]),
    quatTrack(b.chest, W, [[0, 0, 0], [0, 0, 0.04], [0, 0, 0.04], [0, 0, 0.04], [0, 0, 0.04], [0, 0, 0.04], [0, 0, 0.04], [0, 0, 0]]),
    quatTrack(b.head, W, [[0, 0, 0], [0.03, 0, 0.06], [0.03, 0, 0.06], [0.03, 0, 0.06], [0.03, 0, 0.06], [0.03, 0, 0.06], [0.03, 0, 0.05], [0, 0, 0]]),
  ]);

  // ---- sit -------------------------------------------------------------------
  // Hips drop 0.17 m onto a 0.21 m seat while the thighs swing forward to
  // horizontal and the shins hang straight down; the hands come to rest on
  // the thighs. The chibi's legs are short, so the seat is low.
  const S = [0, 0.5, 1.2];
  const sit = new THREE.AnimationClip('sit', 1.2, [
    posTrack(b.hips, S, [[0, 0, 0], [0, -0.08, -0.01], [0, -0.17, -0.02]]),
    quatTrack(b.upperLegL, S, [[0, 0, 0], [-0.8, 0, 0], [-1.52, 0, 0.05]]),
    quatTrack(b.upperLegR, S, [[0, 0, 0], [-0.8, 0, 0], [-1.52, 0, -0.05]]),
    quatTrack(b.lowerLegL, S, [[0, 0, 0], [0.8, 0, 0], [1.52, 0, 0]]),
    quatTrack(b.lowerLegR, S, [[0, 0, 0], [0.8, 0, 0], [1.52, 0, 0]]),
    quatTrack(b.spine, S, [[0, 0, 0], [0.04, 0, 0], [0.06, 0, 0]]),
    quatTrack(b.upperArmL, S, [[0, 0, 0], [-0.3, 0, -0.05], [-0.6, 0, -0.1]]),
    quatTrack(b.upperArmR, S, [[0, 0, 0], [-0.3, 0, 0.05], [-0.6, 0, 0.1]]),
    quatTrack(b.lowerArmL, S, [[0, 0, 0], [-0.3, 0, 0], [-0.7, 0, 0]]),
    quatTrack(b.lowerArmR, S, [[0, 0, 0], [-0.3, 0, 0], [-0.7, 0, 0]]),
  ]);

  return [idle, wave, sit];
}
