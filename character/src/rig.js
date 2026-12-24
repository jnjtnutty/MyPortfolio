// ==============================================================================
// Skeleton definition
// ==============================================================================
//
// The bone names are fixed by the `threejs-character` contract. SB-11
// (mouse-follow) and any replacement model rely on them, so do not rename.
//
// Units are meters, feet at y = 0, facing +Z. "L" is the character's left,
// which is +X. The figure is the founder's Meshy chibi model, 1.20 m tall
// with the cap, about 2.5 heads tall.
//
// Joint positions were measured on the prepared mesh (src/assets/
// chibi-textured.glb): limb cross-section centres for arms and legs, the chin
// line for the neck. The arms hang in the model's own relaxed pose, so every
// bone has an identity rest rotation and clips are plain offsets from it.

import * as THREE from 'three';

export const BONE_NAMES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head', 'eyeL', 'eyeR',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL',
  'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL',
  'upperLegR', 'lowerLegR', 'footR',
];

// [name, parent, joint position in WORLD space at bind pose]
// Right-side joints mirror the left ones in x.
const LEFT = [
  ['shoulderL', 'chest', [0.06, 0.6, -0.02]],
  ['upperArmL', 'shoulderL', [0.15, 0.585, -0.03]],
  ['lowerArmL', 'upperArmL', [0.195, 0.45, -0.04]],
  ['handL', 'lowerArmL', [0.208, 0.345, -0.035]],
  ['upperLegL', 'hips', [0.085, 0.38, 0]],
  ['lowerLegL', 'upperLegL', [0.095, 0.21, 0]],
  ['footL', 'lowerLegL', [0.085, 0.075, -0.02]],
];
const mirror = ([name, parent, [x, y, z]]) => [name.replace(/L$/, 'R'), parent.replace(/L$/, 'R'), [-x, y, z]];

export const JOINTS = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 0.4, 0]],
  ['spine', 'hips', [0, 0.46, 0]],
  ['chest', 'spine', [0, 0.53, -0.01]],
  ['neck', 'chest', [0, 0.62, -0.01]],
  ['head', 'neck', [0, 0.675, 0]],
  // Eye pivots are the centres of the eyeball spheres. character.js replaces
  // these defaults with the socket positions found by prepare-mesh.mjs.
  ['eyeL', 'head', [0.082, 0.844, 0.05]],
  ['eyeR', 'head', [-0.082, 0.844, 0.05]],
  ...LEFT,
  ...LEFT.map(mirror),
];

/**
 * Build the bones in their bind pose. `overrides` may replace the world
 * position of any joint by name. Returns { root, bones, byName, world }.
 */
export function createBones(overrides = {}) {
  const byName = {};
  const world = {};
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
