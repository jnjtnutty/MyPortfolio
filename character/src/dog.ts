// ==============================================================================
// The dog — the founder's Meshy husky, rigged and animated in three.js
// ==============================================================================
//
// The founder supplied dog.glb as a textured mesh with no skeleton and no
// animation. scripts/prepare-dog.ts reduced and scaled it (0.50 m to the
// ear tips, paws at y = 0, facing +Z) into src/assets/dog-base.glb; this
// file adds a small skeleton, skin weights and the clips the site needs:
//
//   - in the hero the dog SITS beside the human  -> clip `sit` (plays once,
//     holds the last frame);
//   - while the visitor scrolls it FOLLOWS her   -> clip `follow` (a waddle
//     in place; the page moves the dog along its path);
//   - `idle` (breathing, head tilt, tail wag) runs on top of either. It only
//     touches chest, head and tail, so it never fights `sit` or `follow`,
//     which own the hips, legs and paws.
//
// The dog is a chibi standing on its hind legs, so "sit" means dropping onto
// its bottom with its stubby legs pointing forward, like a plush toy.
//
// Shape landmarks (measured by slicing dog-base.glb every 2 cm):
//   feet 0..0.04 m, hoodie body 0.04..0.19 m, head 0.19..0.50 m (ears from
//   0.40), paws hanging at the body's sides around 0.07..0.17 m, the tail
//   behind the body (z < -0.075) from 0.04 to 0.18 m. The body's centre line
//   is at x = +0.012 (the bounding box is pulled sideways by the tail).
// The dog's left is +X (it faces +Z).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import dogUrl from './assets/dog-base.glb?url';

const CX = 0.012; // body centre line

// Joint positions (world = bind pose; every bone has identity rest rotation).
const JOINTS: Record<string, number[]> = {
  root: [0, 0, 0],
  hips: [CX, 0.07, 0],
  spine: [CX, 0.12, 0],
  chest: [CX, 0.165, 0],
  head: [CX, 0.195, 0],
  legL: [CX + 0.045, 0.065, 0],
  footL: [CX + 0.048, 0.02, 0.01],
  legR: [CX - 0.045, 0.065, 0],
  footR: [CX - 0.048, 0.02, 0.01],
  armL: [CX + 0.085, 0.165, 0],
  pawL: [CX + 0.11, 0.1, 0.01],
  armR: [CX - 0.085, 0.165, 0],
  pawR: [CX - 0.11, 0.1, 0.01],
  tail: [CX - 0.02, 0.07, -0.06],
};
const PARENT: Record<string, string> = {
  hips: 'root', spine: 'hips', chest: 'spine', head: 'chest',
  legL: 'hips', footL: 'legL', legR: 'hips', footR: 'legR',
  armL: 'chest', pawL: 'armL', armR: 'chest', pawR: 'armR',
  tail: 'hips',
};
export const DOG_BONES = Object.keys(JOINTS);

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ==============================================================================
// Skin weights
// ==============================================================================
//
// Rules by position, from the landmarks above, each with a soft band so the
// fur bends instead of tearing:
//   - head: everything above the neck (blend 0.18..0.21 with the chest);
//   - tail: behind the body (z < -0.075) below the neck;
//   - arms: the paws and sleeves out at the sides, 0.06..0.18 m;
//   - legs: below 0.06 m, by side (blend into the hips up to 0.075 m);
//   - the rest of the body: hips / spine / chest by height.
// At most four bones per vertex (glTF's limit), normalized.

function computeDogWeights(geometry: THREE.BufferGeometry, index: Record<string, number>) {
  const pos = geometry.attributes.position;
  const skinIndex = [];
  const skinWeight = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const w = new Map<string, number>();
    const add = (bone: string, v: number) => { if (v > 0) w.set(bone, (w.get(bone) ?? 0) + v); };
    const side = x >= CX ? 'L' : 'R';
    const dx = Math.abs(x - CX);

    const head = smooth(0.18, 0.21, y);
    const tail = (1 - head) * smooth(-0.065, -0.085, z) * (y < 0.19 ? 1 : 0);
    const rest = 1 - head - tail;
    add('head', head);
    add('tail', tail);

    // Arms: out at the sides past the hoodie's flank, between hips and neck.
    const arm = rest * smooth(0.07, 0.09, dx) * smooth(0.055, 0.075, y) * (1 - smooth(0.17, 0.185, y)) * (z > -0.07 ? 1 : 0);
    // Below the elbow the paw follows the forearm bone; above, the shoulder.
    add(`paw${side}`, arm * (1 - smooth(0.11, 0.14, y)));
    add(`arm${side}`, arm * smooth(0.11, 0.14, y));

    const body = rest - arm;
    // Legs: the feet and the short legs above them.
    const leg = body * (1 - smooth(0.05, 0.075, y));
    add(`foot${side}`, leg * (1 - smooth(0.02, 0.04, y)));
    add(`leg${side}`, leg * smooth(0.02, 0.04, y));

    const torso = body - leg;
    const hipsW = 1 - smooth(0.08, 0.12, y);
    const chestW = smooth(0.13, 0.17, y);
    add('hips', torso * hipsW);
    add('chest', torso * chestW);
    add('spine', torso * Math.max(0, 1 - hipsW - chestW));

    const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, [, v]) => s + v, 0) || 1;
    for (let k = 0; k < 4; k++) {
      skinIndex.push(top[k] ? index[top[k][0]] : 0);
      skinWeight.push(top[k] ? top[k][1] / sum : 0);
    }
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
}

// ==============================================================================
// Clips
// ==============================================================================

const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).toArray();
/** Rotation track from [time, [x, y, z]] keys (radians, Euler XYZ). */
function rot(bone: string, keys: [number, number[]][]) {
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, keys.map((k) => k[0]), keys.flatMap((k) => q(k[1][0], k[1][1], k[1][2])));
}
/** Position track: offsets from the bone's bind position. */
function move(bone: string, keys: [number, number[]][]) {
  const base = JOINTS[bone];
  const parent = JOINTS[PARENT[bone]] ?? [0, 0, 0];
  return new THREE.VectorKeyframeTrack(`${bone}.position`, keys.map((k) => k[0]),
    keys.flatMap((k) => [0, 1, 2].map((c) => base[c] - parent[c] + k[1][c])));
}

function buildDogClips() {
  // idle (3 s, loop): breathing in the chest, a slow head tilt, tail wag.
  // Chest, head and tail only, so it layers over `sit` and `follow`.
  const wag: [number, number[]][] = [];
  for (let k = 0; k <= 8; k++) wag.push([k * 0.375, [0, k % 2 ? 0.35 : -0.35, 0]]);
  const idle = new THREE.AnimationClip('idle', 3, [
    rot('chest', [[0, [0, 0, 0]], [1.5, [0.03, 0, 0]], [3, [0, 0, 0]]]),
    rot('head', [[0, [0, 0, 0]], [0.9, [0.04, 0.08, 0.1]], [1.8, [0.02, -0.04, -0.04]], [3, [0, 0, 0]]]),
    rot('tail', wag),
  ]);

  // sit (0.8 s, once, hold the last frame): drop onto the bottom, legs
  // swing forward to point at the viewer, paws come to rest in the lap.
  const drop = -0.035;
  const sit = new THREE.AnimationClip('sit', 0.8, [
    move('hips', [[0, [0, 0, 0]], [0.5, [0, drop - 0.004, 0.005]], [0.8, [0, drop, 0.005]]]),
    rot('hips', [[0, [0, 0, 0]], [0.5, [-0.12, 0, 0]], [0.8, [-0.08, 0, 0]]]),
    rot('legL', [[0, [0, 0, 0]], [0.5, [-1.35, 0, 0.12]], [0.8, [-1.3, 0, 0.12]]]),
    rot('legR', [[0, [0, 0, 0]], [0.5, [-1.35, 0, -0.12]], [0.8, [-1.3, 0, -0.12]]]),
    rot('footL', [[0, [0, 0, 0]], [0.8, [0.5, 0, 0]]]),
    rot('footR', [[0, [0, 0, 0]], [0.8, [0.5, 0, 0]]]),
    rot('armL', [[0, [0, 0, 0]], [0.8, [-0.45, 0, -0.1]]]),
    rot('armR', [[0, [0, 0, 0]], [0.8, [-0.45, 0, 0.1]]]),
  ]);

  // follow (0.6 s, loop): a toddler waddle in place. The body rocks side to
  // side over the stepping foot and bobs on each step; legs and paws swing
  // in opposition. The page moves the dog along its path.
  const T = 0.6;
  const steps = [0, T / 4, T / 2, (3 * T) / 4, T];
  const follow = new THREE.AnimationClip('follow', T, [
    move('hips', steps.map((t, i) => [t, [0, i % 2 ? 0.008 : 0, 0]])),
    rot('hips', [[0, [0, 0, 0.1]], [T / 2, [0, 0, -0.1]], [T, [0, 0, 0.1]]]),
    rot('legL', [[0, [0.45, 0, 0]], [T / 2, [-0.45, 0, 0]], [T, [0.45, 0, 0]]]),
    rot('legR', [[0, [-0.45, 0, 0]], [T / 2, [0.45, 0, 0]], [T, [-0.45, 0, 0]]]),
    rot('armL', [[0, [-0.4, 0, 0]], [T / 2, [0.4, 0, 0]], [T, [-0.4, 0, 0]]]),
    rot('armR', [[0, [0.4, 0, 0]], [T / 2, [-0.4, 0, 0]], [T, [0.4, 0, 0]]]),
  ]);
  return [idle, sit, follow];
}

// ==============================================================================
// Build
// ==============================================================================

/** Load the prepared dog and rig it. Returns { group, mesh, byName, clips }. */
export async function buildDog() {
  const gltf = await new GLTFLoader().loadAsync(dogUrl);
  let source!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) source = o; });
  const geometry = source.geometry;

  const byName: Record<string, THREE.Bone> = {};
  const bones = DOG_BONES.map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    byName[name] = b;
    return b;
  });
  for (const name of DOG_BONES) {
    const parent = PARENT[name];
    if (!parent) continue;
    const p = JOINTS[name], pp = JOINTS[parent];
    byName[name].position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    byName[parent].add(byName[name]);
  }
  computeDogWeights(geometry, Object.fromEntries(DOG_BONES.map((n, i) => [n, i])));

  const material = source.material;
  material.name = 'dog';
  if (material.map) material.map.userData.mimeType = 'image/jpeg';
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'dog';
  mesh.add(byName.root);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false; // `sit` moves the body below its bind-pose bounds

  const group = new THREE.Group();
  group.name = 'dog';
  group.add(mesh);
  return { group, mesh, byName, clips: buildDogClips() };
}
