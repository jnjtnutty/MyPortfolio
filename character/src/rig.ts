import type { Joint, World } from './hand';
// ==============================================================================
// Skeleton definition
// ==============================================================================
//
// The bone names are fixed by the `threejs-character` contract. SB-11
// (mouse-follow) and any replacement model rely on them, so do not rename.
//
// Units are meters, feet at y = 0, facing +Z. "L" is the character's left,
// which is +X. The figure is the founder's low-poly Meshy model (SB-23),
// 1.20 m tall with the cap, about 2.3 heads tall.
//
// Joint positions were measured on gridded front and side x-ray renders of
// the prepared mesh (src/assets/lowpoly-base.glb): limb centre lines for arms
// and legs (the arms checked on horizontal slices of the mesh), the chin
// line (0.69 m) for the head, the collar for the neck.
// The arms hang in the model's own relaxed pose, so every bone has an
// identity rest rotation and clips are plain offsets from it.

import * as THREE from 'three';
import { FINGER_BONE_NAMES, curlAxes, fingerJoints } from './hand';

export const BONE_NAMES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head', 'eyeL', 'eyeR',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL',
  'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL',
  'upperLegR', 'lowerLegR', 'footR',
];

// [name, parent, joint position in WORLD space at bind pose]
// Right-side joints mirror the left ones in x.
const LEFT: Joint[] = [
  ['shoulderL', 'chest', [0.04, 0.555, -0.02]],
  ['upperArmL', 'shoulderL', [0.125, 0.5, -0.04]],
  ['lowerArmL', 'upperArmL', [0.183, 0.41, -0.045]],
  ['handL', 'lowerArmL', [0.212, 0.325, -0.04]],
  ['upperLegL', 'hips', [0.07, 0.35, -0.01]],
  ['lowerLegL', 'upperLegL', [0.078, 0.19, -0.02]],
  ['footL', 'lowerLegL', [0.08, 0.068, -0.03]],
];
const mirror = ([name, parent, [x, y, z]]: Joint): Joint => [name.replace(/L$/, 'R'), parent!.replace(/L$/, 'R'), [-x, y, z]];

const BODY_JOINTS: Joint[] = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 0.37, -0.01]],
  ['spine', 'hips', [0, 0.43, -0.01]],
  ['chest', 'spine', [0, 0.5, -0.015]],
  ['neck', 'chest', [0, 0.605, -0.015]],
  ['head', 'neck', [0, 0.675, -0.02]],
  // Eye pivots are the centres of the eyeball spheres. character.ts replaces
  // these defaults with the pivots it fits to Meshy's painted eyes.
  ['eyeL', 'head', [0.07, 0.84, 0.04]],
  ['eyeR', 'head', [-0.07, 0.84, 0.04]],
  ...LEFT,
  ...LEFT.map(mirror),
];

// SB-24: two-segment fingers and thumb on each open hand (src/hand.ts),
// placed from the wrist and elbow above. These 20 bones are additions; the
// 22 contract names above are unchanged.
export const ALL_BONE_NAMES = [...BONE_NAMES, ...FINGER_BONE_NAMES];
const bindWorld = Object.fromEntries(BODY_JOINTS.map(([name, , p]) => [name, new THREE.Vector3().fromArray(p)]));
export const JOINTS = [...BODY_JOINTS, ...fingerJoints(bindWorld)];

// Curl axis of every finger bone in its own space (identity rest rotations,
// so the bind-pose axis), as plain arrays: rotating a finger bone about its
// axis by a positive angle closes it toward the palm. Used by the clips and
// by the page's catch.
export const FINGER_CURL_AXES = Object.fromEntries(
  Object.entries(curlAxes(bindWorld)).map(([name, v]) => [name, v.toArray()]),
);

/**
 * Build the bones in their bind pose. `overrides` may replace the world
 * position of any joint by name. Returns { root, bones, byName, world }.
 */
export function createBones(overrides: Record<string, number[]> = {}) {
  const byName: Record<string, THREE.Bone> = {};
  const world: World = {};
  const bones = [];
  for (const [name, parent, defaultPos] of JOINTS) {
    const p = new THREE.Vector3().fromArray(overrides[name] ?? defaultPos);
    world[name] = p;
    const bone = new THREE.Bone();
    bone.name = name;
    // Identity rest rotations, so a bone's local offset is just the
    // difference of world positions.
    bone.position.copy(parent ? p.clone().sub(world[parent]) : p);
    if (parent) byName[parent].add(bone);
    byName[name] = bone;
    bones.push(bone);
  }
  byName.root.updateMatrixWorld(true);
  return { root: byName.root, bones, byName, world };
}
