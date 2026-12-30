type Bones = Record<string, THREE.Bone>;
type Lids = Record<string, THREE.Mesh>;
// ==============================================================================
// Animation clips: idle, wave, sit, run
// ==============================================================================
//
// Every track is written as an OFFSET (Euler XYZ, radians) on top of the
// bone's rest rotation from rig.ts, so the A-pose stays the neutral pose and
// the clips read as "how far from rest" rather than absolute angles.
//
// - idle (4 s, loops): breathing in the chest, a small weight shift, a slow
//   head drift, and two blinks when the model has lids (it has none with the
//   painted eyes the founder chose on SB-23). First and last keys are
//   identical, so the loop has no visible jump.
// - wave (2.2 s, play once): right hand up, three waves, back to rest. Since
//   SB-24 the hand is open, fingers straight, palm turned to the visitor.
// - sit (1.2 s, play once and hold the last frame): lowers onto a seat about
//   0.21 m high (the chibi's knee height), hands resting on the thighs. Bam's
//   Info section places the seat; the clip does not include one.
//
// Mouse-following (SB-11) is NOT baked in. It is a layer applied after
// mixer.update(); see src/limits.ts for the safe angle ranges.

import * as THREE from 'three';
import { fingerBoneNames, gripAngle } from './hand';
import { FINGER_CURL_AXES } from './rig';

function quatTrack(bone: THREE.Bone, times: number[], offsets: number[][]) {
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

function posTrack(bone: THREE.Bone, times: number[], offsets: number[][]) {
  const values = [];
  for (const [x, y, z] of offsets) values.push(bone.position.x + x, bone.position.y + y, bone.position.z + z);
  return new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, values);
}

/**
 * SB-24: one side's ten finger bones following a grip curve, -1 = open
 * (fingers straight), 0 = the relaxed bind pose, 1 = closed (see GRIP in
 * src/hand.ts).
 */
function gripTracks(byName: Bones, side: string, times: number[], grips: number[]) {
  return fingerBoneNames(side).map((name) => {
    const bone = byName[name];
    const axis = new THREE.Vector3().fromArray(FINGER_CURL_AXES[name]);
    const q = new THREE.Quaternion();
    const values = [];
    for (const g of grips) {
      q.setFromAxisAngle(axis, gripAngle(name, g));
      const out = bone.quaternion.clone().multiply(q);
      values.push(out.x, out.y, out.z, out.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values);
  });
}

/**
 * Blink: morph target 0 of each lid mesh (lidL / lidR from character.ts)
 * goes from 0 (open, folded into the upper lid line) to 1 (closed) and back.
 */
// With no lids (painted eyes) this returns no tracks.
function blinkTracks(lids: Lids, times: number[], closedFlags: number[]) {
  return Object.values(lids).map((lid) => new THREE.NumberKeyframeTrack(
    `${lid.name}.morphTargetInfluences`, times, closedFlags.map((c) => (c ? 1 : 0)),
  ));
}

/** Build all clips against the bind-pose bones returned by buildCharacter(). */
export function buildClips(byName: Bones, lids: Lids) {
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
    ...blinkTracks(lids, [0, 1.4, 1.48, 1.58, 3.2, 3.28, 3.38, 4], [0, 0, 1, 0, 0, 1, 0, 0]),
  ]);

  // ---- wave ------------------------------------------------------------------
  // The right upper arm swings up, out and a little forward (z negative is
  // outward for R, y positive brings it forward), so the hand comes up beside
  // the face, in front of the hair that flares over the shoulder. The
  // forearm then stands up and rocks side to side from the elbow.
  const W = [0, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 2.2];
  const armUp = [0, 0.7, -1.35];
  const TW = -1.2; // turns the palm to the visitor (checked on close-up renders)
  const wave = new THREE.AnimationClip('wave', 2.2, [
    quatTrack(b.upperArmR, W, [[0, 0, 0], armUp, armUp, armUp, armUp, armUp, armUp, [0, 0, 0]]),
    quatTrack(b.lowerArmR, W, [
      [0, 0, 0], [0, 0, -1.3], [0, 0, -0.95], [0, 0, -1.6],
      [0, 0, -0.95], [0, 0, -1.6], [0, 0, -1.3], [0, 0, 0],
    ]),
    // SB-24: with open hands the palm should face the visitor, so the hand
    // turns about the forearm (y) while it rocks (z), and the fingers open.
    quatTrack(b.handR, W, [[0, 0, 0], [0, TW, 0], [0, TW, 0.2], [0, TW, -0.2], [0, TW, 0.2], [0, TW, -0.2], [0, TW, 0], [0, 0, 0]]),
    ...gripTracks(b, 'R', W, [0, -1, -1, -1, -1, -1, -1, 0]),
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

  // ---- run (SB-11) -------------------------------------------------------------
  // A running cycle IN PLACE: the page moves the figure along the floor and
  // turns it toward where it runs, so the clip has no root motion. Contact at
  // 0 s (left foot forward) and 0.3 s (right foot forward). The knee folds most
  // while that leg swings forward under the body (0.45 s for the left), and
  // the arms swing against the legs with the elbows bent. The spine leans
  // forward and the head tips back by part of that, so the face stays
  // readable. The arms ride a little outward (z) so the swinging fists clear
  // the wide cargo trousers. Signs follow `sit`: negative x on a thigh or
  // upper arm swings it forward; positive x on a shin folds the knee.
  const R = [0, 0.15, 0.3, 0.45, 0.6];
  const swingA = [-0.6, 0, 0.5, 0, -0.6]; // forward, pass, back, pass, forward
  const swingB = [0.5, 0, -0.6, 0, 0.5];
  const xs = (vals: number[], z = 0) => vals.map((v) => [v, 0, z]);
  const run = new THREE.AnimationClip('run', 0.6, [
    posTrack(b.hips, R, [[0, -0.012, 0], [0, 0.01, 0], [0, -0.012, 0], [0, 0.01, 0], [0, -0.012, 0]]),
    quatTrack(b.hips, R, [[0, 0.08, 0], [0, 0, 0], [0, -0.08, 0], [0, 0, 0], [0, 0.08, 0]]),
    quatTrack(b.spine, R, xs([0.12, 0.12, 0.12, 0.12, 0.12])),
    quatTrack(b.chest, R, [[0, -0.1, 0], [0, 0, 0], [0, 0.1, 0], [0, 0, 0], [0, -0.1, 0]]),
    quatTrack(b.head, R, xs([-0.07, -0.08, -0.07, -0.08, -0.07])),
    quatTrack(b.upperLegL, R, xs(swingA)),
    quatTrack(b.upperLegR, R, xs(swingB)),
    quatTrack(b.lowerLegL, R, xs([0.3, 0.5, 0.4, 1.2, 0.3])),
    quatTrack(b.lowerLegR, R, xs([0.4, 1.2, 0.3, 0.5, 0.4])),
    quatTrack(b.upperArmL, R, xs(swingB, 0.12)),
    quatTrack(b.upperArmR, R, xs(swingA, -0.12)),
    quatTrack(b.lowerArmL, R, xs([-1.1, -1.1, -1.1, -1.1, -1.1])),
    quatTrack(b.lowerArmR, R, xs([-1.1, -1.1, -1.1, -1.1, -1.1])),
    // SB-24: loosely curled hands while running; flat open hands looked
    // stiff swinging past the trousers.
    ...gripTracks(b, 'L', [0, 0.6], [0.5, 0.5]),
    ...gripTracks(b, 'R', [0, 0.6], [0.5, 0.5]),
  ]);

  return [idle, wave, sit, run];
}
