// ==============================================================================
// Skeleton definition
// ==============================================================================
//
// The bone names are fixed by the `threejs-character` contract. SB-11
// (mouse-follow) and any replacement model rely on them, so do not rename.
//
// Units are meters, feet at y = 0, facing +Z. "L" is the character's left,
// which is +X. The figure is about 1.56 m tall including the cap, and the
// head is about a quarter of that: a toy proportion of roughly 4 heads.

import * as THREE from 'three';

export const BONE_NAMES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head', 'eyeL', 'eyeR',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL',
  'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL',
  'upperLegR', 'lowerLegR', 'footR',
];

// The arms hang 0.40 rad out from the body (relaxed A-pose) with a slight
// forward bend at the elbow. These rest rotations ARE the bind pose, so
// clips are written as offsets on top of them (see animations.js).
const ARM_OUT = 0.4;
const ELBOW = -0.15;

// [name, parent, offset from parent, rest rotation (Euler XYZ)]
const DEFINITION = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 0.76, 0]],
  ['spine', 'hips', [0, 0.1, 0]],
  ['chest', 'spine', [0, 0.12, 0]],
  ['neck', 'chest', [0, 0.14, 0]],
  ['head', 'neck', [0, 0.06, 0]],
  // Eye pivots sit 9 cm behind the eye surface, so a small turn slides the
  // eye across the face instead of swinging it out of the head.
  ['eyeL', 'head', [0.062, 0.13, 0.06]],
  ['eyeR', 'head', [-0.062, 0.13, 0.06]],
  ['shoulderL', 'chest', [0.06, 0.09, 0]],
  ['upperArmL', 'shoulderL', [0.13, 0.01, 0], [0, 0, ARM_OUT]],
  ['lowerArmL', 'upperArmL', [0, -0.24, 0], [ELBOW, 0, 0]],
  ['handL', 'lowerArmL', [0, -0.21, 0]],
  ['shoulderR', 'chest', [-0.06, 0.09, 0]],
  ['upperArmR', 'shoulderR', [-0.13, 0.01, 0], [0, 0, -ARM_OUT]],
  ['lowerArmR', 'upperArmR', [0, -0.24, 0], [ELBOW, 0, 0]],
  ['handR', 'lowerArmR', [0, -0.21, 0]],
  ['upperLegL', 'hips', [0.09, -0.04, 0]],
  ['lowerLegL', 'upperLegL', [0, -0.33, 0]],
  ['footL', 'lowerLegL', [0, -0.31, 0]],
  ['upperLegR', 'hips', [-0.09, -0.04, 0]],
  ['lowerLegR', 'upperLegR', [0, -0.33, 0]],
  ['footR', 'lowerLegR', [0, -0.31, 0]],
];

/** Build the bones in their bind pose. Returns { root, bones, byName }. */
export function createBones() {
  const byName = {};
  const bones = [];
  for (const [name, parent, offset, rot] of DEFINITION) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.fromArray(offset);
    if (rot) bone.rotation.set(rot[0], rot[1], rot[2]);
    if (parent) byName[parent].add(bone);
    byName[name] = bone;
    bones.push(bone);
  }
  byName.root.updateMatrixWorld(true);
  return { root: byName.root, bones, byName };
}
