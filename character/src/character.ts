type V = THREE.Vector3;
type Geometry = THREE.BufferGeometry;
type Rig = ReturnType<typeof createBones>;
type Pixels = ReturnType<typeof readTexture>;
type EyeImage = ReturnType<typeof captureEye>;
type Eye = ReturnType<typeof measureEye>;
type Weight = [string, number];
type Surface = (x: number, y: number) => { p: number[]; n: number[] };
type Materials = Record<'sclera' | 'mask' | 'lid' | 'iris', (map: THREE.Texture) => THREE.Material>;

// ==============================================================================
// Pattaraporn — the founder's low-poly Meshy model (SB-23), rigged in three.js
// ==============================================================================
//
// Who made what:
//   - Meshy made the whole figure (head, hair, cap, clothes, bag, hands and
//     shoes) as ONE textured mesh of 10,000 triangles with the eyes painted
//     into the texture. The founder chose it on SB-23 and asked to keep its
//     look, so the shape and the texture are used as they are (only scaled,
//     scripts/prepare-lowpoly.ts).
//   - This file builds everything else in code: the 22-bone skeleton and the
//     skin weights, and (SB-24) the open hands with 20 finger bones that
//     replace Meshy's fists (src/hand.ts).
//
// Eyes: Meshy painted them into the face of the single mesh, so on their own
// they can neither move nor close. Two options were shown to the founder on
// SB-23: (A) rebuild them as separate layers that follow the pointer and
// blink (the "Eyes" section below), or (B) keep Meshy's painted eyes as they
// are. The founder chose B, so SEPARATE_EYES is false: the painted eyes ship
// untouched, nothing blinks, and the eyeL / eyeR bones stay in the skeleton
// (the contract names them) but carry no geometry.
//
// The option A code is kept, switched off, so the choice can be reversed by
// flipping the flag (and restoring the eye limits in src/limits.ts) without
// rebuilding it from scratch. It has no cost in the shipped GLB.
//
// Shading is plain MeshStandardMaterial with Meshy's texture, no outline.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBones } from './rig';
import { buildHands } from './hand';
import baseUrl from './assets/lowpoly-base.glb?url';

// The founder's choice on SB-23: option B, Meshy's painted eyes (see above).
const SEPARATE_EYES = false;

// Where the eye bones sit with option B: the pivots option A fitted to the
// painted eyes (centres of the eyeball spheres), so the bones stay where the
// eyes are even though nothing is attached to them.
const PAINTED_EYE_PIVOTS = { eyeL: [0.0689, 0.8523, 0.0358], eyeR: [-0.0684, 0.8429, 0.027] };

// ==============================================================================
// Texture sampling and body regions
// ==============================================================================
//
// The mesh carries no labels, so each vertex's region is read from the
// texture colour under it. Regions decide which bones may move a vertex
// (trousers never follow an arm, hair follows the head).

export const REGION = { skin: 0, hair: 1, dark: 2, grey: 3, light: 4 };

export function readTexture(map: THREE.Texture) {
  const img = map.image as HTMLImageElement;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  return { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
}

/** Bilinear colour at glTF UV (u, v), v measured from the top (flipY false). */
function sample(tex: Pixels, u: number, v: number, out = [0, 0, 0]) {
  const x = Math.min(Math.max(u * tex.w - 0.5, 0), tex.w - 1.001);
  const y = Math.min(Math.max(v * tex.h - 0.5, 0), tex.h - 1.001);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  for (let k = 0; k < 3; k++) {
    const at = (xx: number, yy: number) => tex.data[(yy * tex.w + xx) * 4 + k];
    out[k] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy)
      + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  }
  return out;
}

const lum = ([r, g, b]: number[]) => 0.299 * r + 0.587 * g + 0.114 * b;
const isWhite = ([r, g, b]: number[]) => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 50;
const isSkin = ([r, g, b]: number[]) => r > 150 && g > 95 && r - b > 30 && lum([r, g, b]) > 135;

function classify(c: number[]) {
  if (isWhite(c)) return REGION.light; // shoe trim, bag, drawstrings, cap logo
  if (isSkin(c)) return REGION.skin;
  const [r, , b] = c;
  if (r - b > 12 && lum(c) < 150) return REGION.hair; // warm brown
  if (lum(c) < 42) return REGION.dark; // the black top, cap and straps
  return REGION.grey; // charcoal trousers
}

/**
 * One region per welded vertex position. UV seams split a position into
 * several vertices; they must get the same weights or the mesh tears, so the
 * colour is averaged over every triangle around the position, sampled a
 * third of the way toward each triangle's centre (a vertex sitting exactly on
 * a UV island's border would otherwise pick up the black gutter).
 */
function regionsByPosition(geometry: Geometry, tex: Pixels) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const index = geometry.index!.array;
  const keyOf = (i: number) => `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
  const group = new Int32Array(pos.count);
  const keys = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    if (!keys.has(k)) keys.set(k, keys.size);
    group[i] = keys.get(k)!;
  }
  const sums = new Float32Array(keys.size * 4);
  const c = [0, 0, 0];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, d] = [index[t], index[t + 1], index[t + 2]];
    const cu = (uv.getX(a) + uv.getX(b) + uv.getX(d)) / 3;
    const cv = (uv.getY(a) + uv.getY(b) + uv.getY(d)) / 3;
    for (const v of [a, b, d]) {
      sample(tex, uv.getX(v) * 0.67 + cu * 0.33, uv.getY(v) * 0.67 + cv * 0.33, c);
      const s = group[v] * 4;
      sums[s] += c[0];
      sums[s + 1] += c[1];
      sums[s + 2] += c[2];
      sums[s + 3] += 1;
    }
  }
  const region = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const s = group[i] * 4;
    const n = sums[s + 3] || 1;
    region[i] = classify([sums[s] / n, sums[s + 1] / n, sums[s + 2] / n]);
  }
  return region;
}

// ==============================================================================
// Skin weights
// ==============================================================================
//
// Each bone is a capsule (segment + radius). A vertex is weighted to the
// capsules nearest to it, measured in radii, among the bones its region and
// position allow. Fixed rules come first:
//   - everything above the chin (0.70 m) is the head: face, cap and hair;
//   - hair below the chin blends from head to chest, so the long ends do not
//     swing through the shoulders when the head turns;
//   - below the armpit the arms hang against the body: a vertex is arm only
//     if it is outside |x| = 0.125 m (front x-ray render) AND within 5.5 cm
//     of the arm's centre line, so the bag strap stays with the body;
//   - trousers, shoes and the bag never follow an arm; the legs are weighted
//     by height (legWeights).

const CHIN_Y = 0.7;
const ARM_SPLIT_X = 0.125;
const ARMPIT_Y = 0.49;

function capsules(world: Rig['world']) {
  const v = (name: string) => world[name];
  const offset = (name: string, dx: number, dy: number, dz: number) => world[name].clone().add(new THREE.Vector3(dx, dy, dz));
  const list: [string, V, V, number][] = [
    ['neck', v('neck'), v('head'), 0.05],
    ['chest', v('chest'), v('neck'), 0.12],
    ['spine', v('spine'), v('chest'), 0.12],
    ['hips', v('hips'), v('spine'), 0.13],
  ];
  for (const s of ['L', 'R'] as const) {
    list.push(
      [`shoulder${s}`, v(`shoulder${s}`), v(`upperArm${s}`), 0.05],
      [`upperArm${s}`, v(`upperArm${s}`), v(`lowerArm${s}`), 0.04],
      [`lowerArm${s}`, v(`lowerArm${s}`), v(`hand${s}`), 0.038],
      [`hand${s}`, v(`hand${s}`), offset(`hand${s}`, 0, -0.06, 0), 0.04],
      [`upperLeg${s}`, v(`upperLeg${s}`), v(`lowerLeg${s}`), 0.07],
      [`lowerLeg${s}`, v(`lowerLeg${s}`), v(`foot${s}`), 0.065],
      [`foot${s}`, v(`foot${s}`), offset(`foot${s}`, 0, -0.05, 0.07), 0.06],
    );
  }
  return Object.fromEntries(list.map(([name, a, b, r]) => [name, { name, a, b, r }]));
}

const TORSO = ['hips', 'spine', 'chest', 'neck'];
const ARM = ['shoulder', 'upperArm', 'lowerArm', 'hand'];
const LEG = ['upperLeg', 'lowerLeg', 'foot'];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// Sleeves are about 3.5 cm in radius around the arm's centre line.
const ARM_REACH = 0.055;
let armSegments: Record<string, THREE.Line3[]>; // set by computeSkinWeights: { L: [Line3...], R: [...] }
const armTmp = new THREE.Vector3();
function armDistance(p: V, s: string) {
  return Math.min(...armSegments[s].map((seg) => seg.closestPointToPoint(p, true, armTmp).distanceTo(p)));
}

/**
 * Legs by height, not distance: the wide cargo trousers sit far from the leg
 * bones, and distance blending smeared their side pockets between hips and
 * thigh, which tore when the thighs swing forward 90 degrees in `sit`. Each
 * side follows its own leg (the middle 3 cm is shared); hips fade into the
 * thigh around the hip joint (0.35 m), thigh into shin around the knee
 * (0.19 m), shin into foot around the ankle (0.07 m).
 */
function legWeights({ x, y }: V) {
  const hip = smooth(0.3, 0.41, y);
  const knee = smooth(0.15, 0.23, y);
  const ankle = smooth(0.05, 0.1, y);
  const parts: Weight[] = [
    ['upperLeg', (1 - hip) * knee],
    ['lowerLeg', (1 - hip) * (1 - knee) * ankle],
    ['foot', (1 - hip) * (1 - knee) * (1 - ankle)],
  ];
  const left = smooth(-0.015, 0.015, x);
  const out: Weight[] = [['hips', hip * (1 - smooth(0.41, 0.45, y))], ['spine', hip * smooth(0.41, 0.45, y)]];
  for (const [name, w] of parts) out.push([`${name}L`, w * left], [`${name}R`, w * (1 - left)]);
  return out;
}

/** Fixed weights for a vertex, or a list of bones to choose from by distance. */
function weightRule(region: number, p: V): { fixed: Weight[] } | { fixed?: undefined; pick: string[]; power: number } {
  const { x, y } = p;
  const side = (parts: string[], s: string) => parts.map((n) => n + s);
  if (y >= CHIN_Y) return { fixed: [['head', 1]] };
  if (region === REGION.hair && y > 0.42) {
    const t = smooth(0.5, CHIN_Y, y);
    return { fixed: [['head', t], ['chest', 1 - t]] };
  }
  // The neck between collar and chin bends with neck and head.
  if (y > 0.6 && Math.abs(x) < 0.09 && region !== REGION.hair) {
    const t = smooth(0.62, CHIN_Y, y);
    return { fixed: [['head', t], ['neck', 1 - t]] };
  }
  const armSide = x > 0 ? 'L' : 'R';
  // Trousers, the straps and drawstrings hanging on them, and the shoes.
  if (region === REGION.grey || y < 0.3) {
    if (!(region === REGION.skin && y > 0.24)) return { fixed: legWeights(p) };
  }
  if (region === REGION.light) return { pick: ['hips', 'spine', 'chest'], power: 4 }; // bag
  // Hands hang to 0.26 m beside the trouser pockets: skin there is hand.
  if (region === REGION.skin && y < 0.36) return { pick: side(['lowerArm', 'hand'], armSide), power: 6 };
  if (y < ARMPIT_Y && y > 0.26) {
    // Arm only if close to the arm's centre line: the bag strap and the side
    // of the top hang right next to the sleeve and must stay with the body.
    return Math.abs(x) > ARM_SPLIT_X && armDistance(p, armSide) < ARM_REACH
      ? { pick: side(ARM, armSide), power: 6 } : { pick: TORSO, power: 4 };
  }
  // Shoulders and chest: torso plus the near arm, by distance.
  return { pick: Math.abs(x) > 0.05 ? [...TORSO, ...side(['shoulder', 'upperArm'], armSide)] : TORSO, power: 6 };
}

function computeSkinWeights(geometry: Geometry, region: Uint8Array, bones: THREE.Bone[], world: Rig['world']) {
  const caps = capsules(world);
  armSegments = Object.fromEntries(['L', 'R'].map((s) => [s, ['upperArm', 'lowerArm', 'hand'].map((b) => new THREE.Line3(caps[b + s].a, caps[b + s].b))]));
  const boneIndex = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const pos = geometry.attributes.position;
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  const p = new THREE.Vector3();
  const seg = new THREE.Line3();
  const closest = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const rule = weightRule(region[i], p);
    let weights: Weight[];
    if (rule.fixed) weights = rule.fixed;
    else {
      weights = rule.pick.map((name) => {
        const c = caps[name];
        seg.set(c.a, c.b).closestPointToPoint(p, true, closest);
        return [name, Math.max(closest.distanceTo(p) / c.r, 0.05) ** -rule.power];
      });
    }
    weights = weights.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let total = weights.reduce((a, [, w]) => a + w, 0);
    weights = weights.map<Weight>(([n, w]) => [n, w / total]).filter(([, w]) => w > 0.03);
    total = weights.reduce((a, [, w]) => a + w, 0);
    weights.forEach(([name, w], k) => {
      skinIndex[i * 4 + k] = boneIndex[name];
      skinWeight[i * 4 + k] = w / total;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
}

/**
 * Meshy joined the hanging arms to the body: below the armpit, some
 * triangles run from the inside of the sleeve to the side of the top or the
 * trousers. Raising the arm (wave) stretches them into long shards, so they
 * are removed. At rest the arm covers the seam; the body material is
 * double-sided, so the opening shows cloth, not the background.
 */
function freeArms(geometry: Geometry, bones: THREE.Bone[]) {
  const armBones = new Set(bones.map((b, i) => (/^(upperArm|lowerArm|hand)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const idx = geometry.attributes.skinIndex;
  const wgt = geometry.attributes.skinWeight;
  const pos = geometry.attributes.position;
  const armWeight = (v: number) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (armBones.has(idx.getComponent(v, k))) w += wgt.getComponent(v, k);
    return w;
  };
  const index = geometry.index!.array;
  const keep = [];
  let removed = 0;
  for (let t = 0; t < index.length; t += 3) {
    const vs = [index[t], index[t + 1], index[t + 2]];
    const ws = vs.map(armWeight);
    const top = Math.max(...vs.map((v) => pos.getY(v)));
    if (top < ARMPIT_Y && Math.max(...ws) > 0.7 && Math.min(...ws) < 0.3) {
      removed++;
      continue;
    }
    keep.push(...vs);
  }
  geometry.setIndex(keep);
  return removed;
}

// ==============================================================================
// Open hands (SB-24)
// ==============================================================================
//
// Meshy's fists are part of the single body mesh and cannot open. They are
// cut out and the open hands from src/hand.ts are appended to the SAME
// geometry, skinned to the new finger bones, so the figure stays one mesh,
// one material and one draw call.
//
// What counts as fist: a triangle with any corner that is skin, below the
// cuff (y < 0.335 m) and out at the arms (|x| > 0.15 m). The face and neck
// are far above. Triangles that join the fist's skin to the sleeve go too
// (kept, they stuck out of the cuff as skin-coloured shards), so the cuff is
// left open and the new wrist starts inside it.

const FIST = { maxY: 0.335, minX: 0.15 };

/**
 * One UV inside the painted skin of the fists where the colour is most even
 * (lowest variance over a 7 x 7 texel window, among spots near the median
 * brightness). Every hand vertex uses it, so the hands take the skin tone of
 * Meshy's texture without needing their own texture.
 */
function pickSkinUV(geometry: Geometry, region: Uint8Array, tex: Pixels) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const c = [0, 0, 0];
  const spots = [];
  for (let i = 0; i < pos.count; i++) {
    if (region[i] !== REGION.skin || pos.getY(i) >= FIST.maxY || Math.abs(pos.getX(i)) <= FIST.minX) continue;
    const u0 = uv.getX(i);
    const v0 = uv.getY(i);
    let sum = 0;
    let sq = 0;
    let n = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        sample(tex, u0 + dx / tex.w, v0 + dy / tex.h, c);
        const l = lum(c);
        sum += l;
        sq += l * l;
        n++;
      }
    }
    const mean = sum / n;
    sample(tex, u0, v0, c);
    if (!isSkin(c)) continue;
    spots.push({ uv: [u0, v0], mean, variance: sq / n - mean * mean });
  }
  const means = spots.map((s) => s.mean).sort((a, b) => a - b);
  const median = means[Math.floor(means.length / 2)];
  const best = spots
    .filter((s) => Math.abs(s.mean - median) < 8)
    .sort((a, b) => a.variance - b.variance)[0];
  return best.uv;
}

// TODO: the body's arm weights (weightRule) tear dark shards of the top
// under the arm when it swings forward (run, catch), seen only from the
// side. Painted or smoother weights near the bag strap would fix it.
function replaceFists(geometry: Geometry, region: Uint8Array, tex: Pixels, bones: THREE.Bone[], world: Rig['world']) {
  const skinUV = pickSkinUV(geometry, region, tex);

  // 1. Cut the fists out of the index (their vertices stay, unused, and are
  //    dropped by the exporter's prune step).
  const pos = geometry.attributes.position;
  const isFist = (v: number) => region[v] === REGION.skin && pos.getY(v) < FIST.maxY && Math.abs(pos.getX(v)) > FIST.minX;
  const old = geometry.index!.array;
  const kept = [];
  let cut = 0;
  for (let t = 0; t < old.length; t += 3) {
    if (isFist(old[t]) || isFist(old[t + 1]) || isFist(old[t + 2])) { cut++; continue; }
    kept.push(old[t], old[t + 1], old[t + 2]);
  }

  // 2. The body's own vertices that the `hand` bones still move are now
  //    only the sleeve cuffs (the fists are gone). Hand them to the forearm,
  //    or the cuff twists with the wrist (the open-palm wave turns it 1.2
  //    rad) and tears into dark shards.
  const boneIndex = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const skinIdx = geometry.attributes.skinIndex;
  let cuffMoved = 0;
  for (const s of ['L', 'R'] as const) {
    const from = boneIndex[`hand${s}`];
    const to = boneIndex[`lowerArm${s}`];
    for (let i = 0; i < skinIdx.count; i++) {
      for (let k = 0; k < 4; k++) {
        if (skinIdx.getComponent(i, k) === from) { skinIdx.setComponent(i, k, to); cuffMoved++; }
      }
    }
  }

  // 3. Append the hands to every attribute and to the index.
  const hands = buildHands(world, boneIndex, skinUV);
  const base = pos.count;
  const grow = (name: string, extra: ArrayLike<number>, Type: Float32ArrayConstructor | Uint16ArrayConstructor) => {
    // Copy element by element: the loaded attributes may be views into a
    // shared or interleaved glTF buffer, so `a.array` is not just this data.
    const a = geometry.attributes[name];
    const n = a.count * a.itemSize;
    const out = new Type(n + extra.length);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    out.set(extra, n);
    geometry.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
  };
  const known = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'];
  for (const name of Object.keys(geometry.attributes)) {
    if (!known.includes(name)) throw new Error(`replaceFists: unexpected attribute ${name}`);
  }
  grow('position', hands.position, Float32Array);
  grow('normal', hands.normal, Float32Array);
  grow('uv', hands.uv, Float32Array);
  grow('skinIndex', hands.skinIndex, Uint16Array);
  grow('skinWeight', hands.skinWeight, Float32Array);
  for (const i of hands.index) kept.push(i + base);
  geometry.setIndex(kept);
  geometry.computeBoundingSphere();
  return { fistTrianglesCut: cut, cuffWeightsMovedToForearm: cuffMoved, handTriangles: hands.triangles, handVertices: hands.vertices, skinUV };
}

// ==============================================================================
// Eyes
// ==============================================================================
//
// Meshy's eyes are painted into the face texture of a single mesh, so they can
// neither move nor close. Each eye is rebuilt from an image of the painted
// eye, so the look does not change:
//
//   cut    the face triangles over the painted eye opening are removed;
//   sclera (head)    the painted eye with the iris painted out, laid 4.5 mm
//                    behind the face and 12 mm wider than the opening, so the
//                    eye sits a little into the head, as a real eye does;
//   iris   (eyeL/R)  the painted iris, pupil and highlight on a sphere around
//                    the eye bone, between the white and the face. Turning the
//                    bone slides it over the white like an eyeball;
//   lid    (lidL/R)  skin with a lash line along its lower edge, just under
//                    the face. Its morph target 0 closes it: at 0 it is folded
//                    into the upper lid line, at 1 it covers the eye;
//   mask   (head)    a copy of the face around the eye with the opening cut
//                    out, 0.6 mm above the face. It keeps Meshy's lash line
//                    and lower lashes, and hides the cut edge and the iris
//                    when it slides past the opening.
//
// Why not one eyeball sphere for everything: the face around these eyes is
// flat across the middle and wraps 2 cm back at the outer corner, so no
// sphere fits it; a sphere in front of the face bulged up to 2 cm.
//
// The eye frame for each eye is the face's own orientation at the painted
// iris: +z out of the face, +x toward the character's left (+X), +y up.

const IRIS_GUESS = { L: [0.081, 0.841], R: [-0.08, 0.835] }; // painted iris centres, front x-ray render
const PATCH = { w: 0.2, h: 0.13, px: 4000 }; // eye-image size in metres, pixels per metre
// Depths relative to the face surface (metres, + is outward).
const DEPTH = { sclera: -0.0045, irisMax: -0.001, lid: -0.0004, mask: 0.0006 };
const SCLERA_GROW = 0.012; // the white reaches this far past the opening (seen through it at an angle; it sits up to 9 mm deep)
const IRIS_EXT = 0.008; // the iris continues this far past the lids

/** The head's triangles near the eye, in eye-frame coordinates. */
function frameTriangles(geometry: Geometry, frame: THREE.Object3D, radius: number) {
  const pos = geometry.attributes.position;
  const nrm = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const index = geometry.index!.array;
  const tris = [];
  const v = new THREE.Vector3();
  const toFrame = (i: number) => frame.worldToLocal(v.fromBufferAttribute(pos, i)).toArray();
  for (let t = 0; t < index.length; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]];
    const pts = ids.map(toFrame);
    if (pts.every((q) => Math.hypot(q[0], q[1]) > radius) || pts.some((q) => Math.abs(q[2]) > 0.15)) continue;
    tris.push({
      p: pts,
      n: ids.map((i) => [nrm.getX(i), nrm.getY(i), nrm.getZ(i)]),
      uv: ids.map((i) => [uv.getX(i), uv.getY(i)]),
    });
  }
  return tris;
}

/**
 * Look straight down the eye frame's -z at each pixel of the eye image and
 * record what the face shows there: colour, depth (frame z) and the smooth
 * vertex normal. Bangs hang 1.3 cm or more in front of the face, so the
 * DEEPEST front-facing surface near the frame plane is taken; that is the
 * skin under the hair, not the hair.
 */
function captureEye(geometry: Geometry, tex: Pixels, frame: THREE.Object3D) {
  const W = Math.round(PATCH.w * PATCH.px);
  const H = Math.round(PATCH.h * PATCH.px);
  const tris = frameTriangles(geometry, frame, Math.hypot(PATCH.w, PATCH.h) / 2 + 0.02);
  // Bucket the triangles on a coarse grid of the frame plane.
  const CELL = 0.005;
  const buckets = new Map<string, typeof tris>();
  for (const tri of tris) {
    const xs = tri.p.map((q) => q[0]);
    const ys = tri.p.map((q) => q[1]);
    for (let bx = Math.floor(Math.min(...xs) / CELL); bx <= Math.floor(Math.max(...xs) / CELL); bx++) {
      for (let by = Math.floor(Math.min(...ys) / CELL); by <= Math.floor(Math.max(...ys) / CELL); by++) {
        const k = `${bx},${by}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k)!.push(tri);
      }
    }
  }
  const color = new Uint8ClampedArray(W * H * 3);
  const depth = new Float32Array(W * H).fill(NaN);
  const normal = new Float32Array(W * H * 3);
  const c = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = -PATCH.w / 2 + (i + 0.5) / PATCH.px;
      const y = PATCH.h / 2 - (j + 0.5) / PATCH.px;
      const list = buckets.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
      if (!list) continue;
      let best = null;
      for (const tri of list) {
        const [a, b, d] = tri.p;
        // Barycentric coordinates in the frame's x/y plane. Front-facing for
        // a ray along -z means counter-clockwise seen from +z (det > 0).
        const det = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1]);
        if (det <= 1e-12) continue;
        const l1 = ((b[1] - d[1]) * (x - d[0]) + (d[0] - b[0]) * (y - d[1])) / det;
        const l2 = ((d[1] - a[1]) * (x - d[0]) + (a[0] - d[0]) * (y - d[1])) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const z = l1 * a[2] + l2 * b[2] + l3 * d[2];
        if (z > 0.05 || z < -0.08) continue;
        if (!best || z < best.z) best = { tri, z, l: [l1, l2, l3] };
      }
      if (!best) continue;
      const { tri, z, l } = best;
      const u = l[0] * tri.uv[0][0] + l[1] * tri.uv[1][0] + l[2] * tri.uv[2][0];
      const v = l[0] * tri.uv[0][1] + l[1] * tri.uv[1][1] + l[2] * tri.uv[2][1];
      sample(tex, u, v, c);
      const o = j * W + i;
      color.set(c, o * 3);
      depth[o] = z;
      for (let k = 0; k < 3; k++) normal[o * 3 + k] = l[0] * tri.n[0][k] + l[1] * tri.n[1][k] + l[2] * tri.n[2][k];
    }
  }
  return { W, H, color, depth, normal };
}

/** Flood fill from seeds over pixels where `ok(o)` holds (4-neighbour). */
function flood(W: number, H: number, seeds: number[], ok: (n: number) => boolean | number) {
  const out = new Uint8Array(W * H);
  const stack = seeds.filter((o) => ok(o));
  for (const o of stack) out[o] = 1;
  while (stack.length) {
    const o = stack.pop()!;
    const i = o % W;
    for (const n of [i > 0 ? o - 1 : -1, i < W - 1 ? o + 1 : -1, o - W, o + W]) {
      if (n >= 0 && n < W * H && !out[n] && ok(n)) {
        out[n] = 1;
        stack.push(n);
      }
    }
  }
  return out;
}

function convexHull(points: number[][]) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let k = pts.length - 1; k >= 0; k--) {
    const p = pts[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Signed distance (pixels, negative inside) to a convex polygon. */
function polygonDistance(poly: number[][], x: number, y: number) {
  let inside = true;
  let dmin = Infinity;
  for (let k = 0; k < poly.length; k++) {
    const [ax, ay] = poly[k];
    const [bx, by] = poly[(k + 1) % poly.length];
    const ex = bx - ax;
    const ey = by - ay;
    if (ex * (y - ay) - ey * (x - ax) < 0) inside = false;
    const t = Math.min(Math.max(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0), 1);
    dmin = Math.min(dmin, Math.hypot(x - ax - t * ex, y - ay - t * ey));
  }
  return inside ? -dmin : dmin;
}

/**
 * Find the painted eye in the eye image: the whites, the iris, and the eye
 * opening (the convex hull of both). Returns per-pixel masks and the opening
 * polygon in pixels.
 */
function findPaintedEye(img: EyeImage) {
  const { W, H, color, depth } = img;
  const px = (o: number) => [color[o * 3], color[o * 3 + 1], color[o * 3 + 2]];
  const has = (o: number) => !Number.isNaN(depth[o]);
  const near = (o: number, rx: number, ry: number) => Math.abs((o % W) - W / 2) < rx * PATCH.px && Math.abs(Math.floor(o / W) - H / 2) < ry * PATCH.px;

  // Whites: near-white pixels in large patches. The highlight on the iris is
  // white too, but small and round.
  const white = new Uint8Array(W * H);
  for (let o = 0; o < W * H; o++) white[o] = has(o) && isWhite(px(o)) && near(o, 0.07, 0.045) ? 1 : 0;
  const comp = new Int32Array(W * H).fill(-1);
  const sizes = [];
  for (let o = 0; o < W * H; o++) {
    if (!white[o] || comp[o] >= 0) continue;
    const id = sizes.length;
    const filled = flood(W, H, [o], (n) => white[n] && comp[n] < 0);
    let n = 0;
    for (let q = 0; q < W * H; q++) if (filled[q]) { comp[q] = id; n++; }
    sizes.push(n);
  }
  // Keep a patch if it is large, or a crescent (the white wrapping the iris
  // on the nose side); drop the small round highlight.
  const big = Math.max(0, ...sizes);
  const boxes = sizes.map(() => [Infinity, -Infinity, Infinity, -Infinity]);
  for (let o = 0; o < W * H; o++) {
    if (comp[o] < 0) continue;
    const bx = boxes[comp[o]];
    const i = o % W;
    const j = Math.floor(o / W);
    bx[0] = Math.min(bx[0], i); bx[1] = Math.max(bx[1], i); bx[2] = Math.min(bx[2], j); bx[3] = Math.max(bx[3], j);
  }
  const keep = sizes.map((n, k) => {
    const [i0, i1, j0, j1] = boxes[k];
    const fill = n / ((i1 - i0 + 1) * (j1 - j0 + 1)); // a disc fills ~0.78 of its box, a crescent ~0.2
    return n >= big * 0.25 || (n >= big * 0.03 && fill < 0.6);
  });
  const sclera = new Uint8Array(W * H);
  for (let o = 0; o < W * H; o++) sclera[o] = comp[o] >= 0 && keep[comp[o]] ? 1 : 0;

  // Lids. Upper: scanning down each column, the lid edge is where Meshy's
  // near-black lash line ends. The dark top of the iris under it is only a
  // little lighter (red + green about 40 against 25 in the lash line), so a
  // run of three lighter rows marks the edge. Lower: the lowest white or
  // light iris pixel in the column. Each edge is then fitted with a parabola,
  // dropping points more than 4 px off, which removes the JPEG noise and the
  // columns where the scan hit the iris outline.
  const rg = (o: number) => color[o * 3] + color[o * 3 + 1];
  const cols = [];
  for (let i = 0; i < W; i++) if (sclera.some((v, o) => v && o % W === i)) cols.push(i);
  const iMinS = cols[0];
  const iMaxS = cols[cols.length - 1];
  const tops = [];
  const bottoms = [];
  for (let i = iMinS; i <= iMaxS; i++) {
    let j = 0;
    while (j < H && (!has(j * W + i) || rg(j * W + i) >= 33)) j++; // skin above the lash line
    while (j < H - 3 && !(rg(j * W + i) >= 33 && rg((j + 1) * W + i) >= 33 && rg((j + 2) * W + i) >= 33)) j++;
    if (j < H - 3 && j > 0) tops.push([i, j]);
    for (let k = H - 1; k > 0; k--) {
      const o = k * W + i;
      if (has(o) && (sclera[o] || (rg(o) > 120 && !isSkin(px(o))))) { bottoms.push([i, k]); break; }
    }
  }
  const robust = (points: number[][]) => {
    let f = fitParabola(points);
    for (let pass = 0; pass < 3; pass++) {
      const kept = points.filter(([i, j]) => Math.abs(f(i) - j) < 4);
      if (kept.length < 10) break;
      f = fitParabola(kept);
    }
    return f;
  };
  const upper = robust(tops);
  const lower = robust(bottoms);
  const iMin = iMinS;
  const iMax = iMaxS;

  // Opening: between the lids and the outer ends of the whites, wherever the
  // painting is not skin. Iris: the opening minus the whites.
  // Every white pixel belongs to the opening, including the few the lower
  // parabola cuts off at the corners.
  const pts = [];
  for (let o = 0; o < W * H; o++) if (sclera[o]) pts.push([o % W, Math.floor(o / W)]);
  const iris = new Uint8Array(W * H);
  for (let i = iMin; i <= iMax; i++) {
    for (let j = Math.max(0, Math.ceil(upper(i))); j <= Math.min(H - 1, Math.floor(lower(i))); j++) {
      const o = j * W + i;
      if (!has(o)) continue;
      if (!sclera[o] && !isSkin(px(o))) {
        iris[o] = 1;
        pts.push([i, j]);
      }
    }
  }
  const opening = convexHull(pts);
  return { sclera, iris, opening };
}

/** Least-squares parabola j = a i^2 + b i + c through [i, j] points. */
function fitParabola(points: number[][]) {
  // Normal equations on centred i for stability.
  const m = points.reduce((s, [i]) => s + i, 0) / points.length;
  const S = Array.from({ length: 5 }, () => 0);
  const T = [0, 0, 0];
  for (const [i0, j] of points) {
    const i = i0 - m;
    let p = 1;
    for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * j; p *= i; }
  }
  const A = [[S[4], S[3], S[2]], [S[3], S[2], S[1]], [S[2], S[1], S[0]]];
  const rhs = [T[2], T[1], T[0]];
  const det3 = (M: number[][]) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det3(A);
  const solve = (col: number) => det3(A.map((row, r) => row.map((v, c) => (c === col ? rhs[r] : v)))) / D;
  const [a, b, c] = [solve(0), solve(1), solve(2)];
  return (i: number) => a * (i - m) ** 2 + b * (i - m) + c;
}

/** A grid over a rectangle of the eye frame, positioned by `place(x, y)`. */
function frameGrid(x0: number, x1: number, y0: number, y1: number, cell: number, place: Surface) {
  const nx = Math.max(2, Math.ceil((x1 - x0) / cell));
  const ny = Math.max(2, Math.ceil((y1 - y0) / cell));
  const pos = [];
  const nrm = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const y = y0 + ((y1 - y0) * j) / ny;
      const { p, n } = place(x, y);
      pos.push(...p);
      nrm.push(...n);
      uv.push((x + PATCH.w / 2) / PATCH.w, (y + PATCH.h / 2) / PATCH.h);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** An RGBA canvas texture the size of the eye image, filled by `pixel(i, j)`. */
function layerTexture(img: EyeImage, name: string, pixel: (i: number, j: number) => number[] | null) {
  const c = document.createElement('canvas');
  c.width = img.W;
  c.height = img.H;
  const g = c.getContext('2d')!;
  const data = g.createImageData(img.W, img.H);
  for (let j = 0; j < img.H; j++) {
    for (let i = 0; i < img.W; i++) {
      const rgba = pixel(i, j);
      // Canvas stores premultiplied alpha, so a fully transparent pixel loses
      // its colour and filtering would blend black into the edge. "Hidden"
      // pixels are therefore stored at alpha 10/255 (below alphaTest 0.5)
      // so their colour survives.
      if (rgba) data.data.set(rgba[3] === 0 ? [rgba[0], rgba[1], rgba[2], 10] : rgba, (j * img.W + i) * 4);
    }
  }
  g.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.name = name;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // flipY stays true: canvas row 0 is the top of the patch, v = 1.
  return tex;
}

/**
 * Measure one painted eye and fit its eyeball sphere. Pure measurement: no
 * scene objects are created, so the skeleton can be built from the result.
 */
export function measureEye(side: 'L' | 'R', geometry: Geometry, tex: Pixels) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const deepestFront = (x: number, y: number) => {
    ray.set(new THREE.Vector3(x, y, 0.6), new THREE.Vector3(0, 0, -1));
    const hits = ray.intersectObject(mesh).filter((h) => h.face!.normal.z > 0 && h.point.z > 0.05);
    return hits[hits.length - 1];
  };
  // ---- Eye frame at the painted iris ------------------------------------------
  const [gx, gy] = IRIS_GUESS[side];
  const centre = deepestFront(gx, gy).point;
  // Average face normal over a 4 cm square around the iris.
  const zAxis = new THREE.Vector3();
  for (let dx = -0.02; dx <= 0.0201; dx += 0.01) {
    for (let dy = -0.02; dy <= 0.0201; dy += 0.01) {
      const h = deepestFront(gx + dx, gy + dy);
      if (h) zAxis.add(h.face!.normal);
    }
  }
  zAxis.normalize();
  const xAxis = new THREE.Vector3(0, 1, 0).cross(zAxis).normalize();
  const yAxis = zAxis.clone().cross(xAxis);
  const frame = new THREE.Object3D();
  frame.position.copy(centre);
  frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  frame.updateMatrixWorld(true);

  // ---- The painted eye --------------------------------------------------------
  const img = captureEye(geometry, tex, frame);
  const found = findPaintedEye(img);
  const { W, H, depth } = img;
  const toM = (i: number, j: number) => [-PATCH.w / 2 + (i + 0.5) / PATCH.px, PATCH.h / 2 - (j + 0.5) / PATCH.px];
  const dist = (i: number, j: number) => polygonDistance(found.opening, i, j); // pixels, negative inside
  const xs = found.opening.map(([i, j]) => toM(i, j)[0]);
  const ys = found.opening.map(([i, j]) => toM(i, j)[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const ocx = (box.x0 + box.x1) / 2;
  const ocy = (box.y0 + box.y1) / 2;

  // ---- Iris sphere --------------------------------------------------------------
  // Centred behind the iris. The radius is the one that best follows the face
  // across the iris and the strip it can slide into; the sphere then sits
  // between DEPTH.irisMin and DEPTH.irisMax under the face.
  // The iris spans the gap between the two whites. Measured row by row over
  // the middle half of the opening (the median gap), because the plain
  // "not white, not skin" mask also catches lash-line pixels along the lids.
  const gaps = [];
  for (let j = 0; j < H; j++) {
    const [, y] = toM(0, j);
    if (y < box.y0 + (box.y1 - box.y0) * 0.25 || y > box.y1 - (box.y1 - box.y0) * 0.25) continue;
    let lastWhite = -1;
    let best = null;
    for (let i = 0; i < W; i++) {
      if (!found.sclera[j * W + i]) continue;
      if (lastWhite >= 0 && i - lastWhite > 1 && (!best || i - lastWhite > best[1] - best[0])) best = [lastWhite + 1, i - 1];
      lastWhite = i;
    }
    if (best) gaps.push(best);
  }
  const median = (list: number[]) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const ix0 = toM(median(gaps.map((g) => g[0])), 0)[0];
  const ix1 = toM(median(gaps.map((g) => g[1])), 0)[0];
  const icx = (ix0 + ix1) / 2;
  const icy = (box.y0 + box.y1) / 2;
  const ib = { x0: ix0, x1: ix1, y0: box.y0 - IRIS_EXT, y1: box.y1 + IRIS_EXT };
  // Fit over the visible part (inside the opening, across the iris and the
  // 5 mm it can slide either way); then lift so that nowhere in the whole
  // iris area, including the parts under the lids, does it rise above
  // DEPTH.irisMax under the face.
  const visible = [];
  const all = [];
  for (let j = 0; j < H; j += 2) {
    for (let i = 0; i < W; i += 2) {
      const [x, y] = toM(i, j);
      const d = depth[j * W + i];
      if (Number.isNaN(d) || x < ib.x0 - 0.005 || x > ib.x1 + 0.005 || y < ib.y0 || y > ib.y1) continue;
      all.push([x, y, d]);
      if (dist(i, j) < 0) visible.push([x, y, d]);
    }
  }
  let fit: { R: number; spread: number; cap: (p: number[]) => number } | undefined;
  for (let R = 0.03; R <= 0.4; R += 0.005) {
    const cap = ([x, y]: number[]) => Math.sqrt(Math.max(R * R - (x - icx) ** 2 - (y - icy) ** 2, 0)) - R;
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of visible) {
      const e = cap(q) - q[2];
      lo = Math.min(lo, e);
      hi = Math.max(hi, e);
    }
    if (!fit || hi - lo < fit.spread) fit = { R, spread: hi - lo, cap };
  }
  if (!fit) throw new Error('Eye fitting failed');
  const hi = Math.max(...all.map((q) => fit.cap(q) - q[2]));
  // Highest point of the sphere DEPTH.irisMax under the face.
  const lift = DEPTH.irisMax - hi;
  const pivotF = new THREE.Vector3(icx, icy, lift - fit.R);
  return {
    cutTris: [] as number[][][], side, frame, xAxis, zAxis, img, ...found, dist, toM, box, ocx, ocy, irisBox: ib, irisSpan: { x0: ix0, x1: ix1 },
    R: fit.R, spreadMm: fit.spread * 1000, pivotF, pivot: frame.localToWorld(pivotF.clone()),
  };
}

/**
 * Remove the face triangles that overlap the eye opening, so the inset eye
 * shows through. Only triangles lying on the captured face surface are
 * candidates (bangs in front and the back of the head are left alone). A
 * triangle is cut if any of 28 points spread over it falls inside the
 * opening grown by 0.5 mm.
 */
function cutOpening(geometry: Geometry, m: Eye) {
  const { frame, img, dist } = m;
  m.cutTris = [];
  const pos = geometry.attributes.position;
  const index = geometry.index!.array;
  const keep = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const toPx = (x: number, y: number) => [(x + PATCH.w / 2) * PATCH.px - 0.5, (PATCH.h / 2 - y) * PATCH.px - 0.5];
  let removed = 0;
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) frame.worldToLocal(v[k].fromBufferAttribute(pos, index[t + k]));
    let cut = false;
    const c = v[0].clone().add(v[1]).add(v[2]).divideScalar(3);
    const [ci, cj] = toPx(c.x, c.y).map(Math.round);
    const onFace = ci >= 0 && cj >= 0 && ci < img.W && cj < img.H && Math.abs(img.depth[cj * img.W + ci] - c.z) < 0.003;
    if (onFace) {
      for (let a = 0; a <= 6 && !cut; a++) {
        for (let b = 0; a + b <= 6 && !cut; b++) {
          const w0 = a / 6;
          const w1 = b / 6;
          const x = v[0].x * w0 + v[1].x * w1 + v[2].x * (1 - w0 - w1);
          const y = v[0].y * w0 + v[1].y * w1 + v[2].y * (1 - w0 - w1);
          const [pi, pj] = toPx(x, y);
          if (dist(pi, pj) < 0.0005 * PATCH.px) cut = true;
        }
      }
    }
    if (cut) {
      removed++;
      m.cutTris.push(v.map((q) => [q.x, q.y]));
    } else keep.push(index[t], index[t + 1], index[t + 2]);
  }
  geometry.setIndex(keep);
  return removed;
}

/** Build the four eye layers for a measured eye and attach them to the rig. */
function buildEye(m: Eye, byName: Rig['byName'], world: Rig['world'], materials: Materials) {
  const { side, frame, img, sclera, iris, dist, toM, box, ocy, R, pivotF, pivot, irisBox } = m;
  const { W, H, color, depth } = img;
  const toPx = (x: number, y: number) => [(x + PATCH.w / 2) * PATCH.px - 0.5, (PATCH.h / 2 - y) * PATCH.px - 0.5];
  const pixelIndex = (x: number, y: number) => {
    const [fi, fj] = toPx(x, y);
    return Math.min(Math.max(Math.round(fj), 0), H - 1) * W + Math.min(Math.max(Math.round(fi), 0), W - 1);
  };
  const toWorld = (x: number, y: number, z: number) => frame.localToWorld(new THREE.Vector3(x, y, z));
  // Face depth under (x, y); outside the captured face, the nearest edge value.
  const faceZ = (x: number, y: number) => {
    const d = depth[pixelIndex(x, y)];
    return Number.isNaN(d) ? 0 : d;
  };
  const faceNormal = (x: number, y: number, out: V) => {
    const o = pixelIndex(x, y);
    out.set(img.normal[o * 3], img.normal[o * 3 + 1], img.normal[o * 3 + 2]);
    if (out.lengthSq() < 0.5) out.copy(m.zAxis);
    return out.normalize();
  };

  // ---- Textures ---------------------------------------------------------------
  const at = (i: number, j: number) => {
    const o = j * W + i;
    return [color[o * 3], color[o * 3 + 1], color[o * 3 + 2]];
  };
  const avg = (test: (i: number, j: number) => boolean | number) => {
    const s = [0, 0, 0];
    let n = 0;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        if (test(i, j)) { const c = at(i, j); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n++; }
      }
    }
    return n ? s.map((v) => Math.round(v / n)) : null;
  };
  // The lid's skin: the light skin 8 to 18 mm above the opening, over its
  // middle (skipping the painted crease line and the bangs' shadow).
  const midX = (box.x0 + box.x1) / 2;
  const skinTone = avg((i, j) => {
    const [x, y] = toM(i, j);
    const d = dist(i, j);
    const c = at(i, j);
    return y > box.y1 - 0.005 && d > 0.008 * PATCH.px && d < 0.018 * PATCH.px && Math.abs(x - midX) < 0.03 && isSkin(c) && lum(c) > 175;
  }) ?? [236, 190, 165];
  const whiteTone = avg((i, j) => sclera[j * W + i]) ?? [245, 243, 240];
  const lashTone = [32, 20, 18];

  // Sclera: the painted whites where they are; across the iris, the whites of
  // the same row blended left to right; past the opening, the average white.
  const SCLERA_PX = SCLERA_GROW * PATCH.px;
  const rowWhite = new Map<number, number[]>();
  const scleraTex = layerTexture(img, `sclera${side}`, (i, j) => {
    const d = dist(i, j);
    if (d > SCLERA_PX) return [...whiteTone, 0];
    if (d > 0) return [...whiteTone, 255];
    if (sclera[j * W + i]) return [...at(i, j), 255];
    if (!rowWhite.has(j)) {
      const hits = [];
      for (let k = 0; k < W; k++) if (sclera[j * W + k]) hits.push(k);
      rowWhite.set(j, hits);
    }
    let left = null;
    let right = null;
    for (const k of rowWhite.get(j)!) {
      if (k < i) left = k;
      else if (right === null) right = k;
    }
    if (left !== null && right !== null) {
      const t = (i - left) / (right - left);
      const a = at(left, j);
      const b = at(right, j);
      return [0, 1, 2].map((k) => Math.round(a[k] * (1 - t) + b[k] * t)).concat(255);
    }
    return [...whiteTone, 255];
  });

  // Iris: the painted iris inside the opening, continued IRIS_EXT up and
  // down past the lids with its own edge colours, so a turned eye never
  // shows a cut edge where the iris used to meet the lid.
  const EXT = Math.round(IRIS_EXT * PATCH.px);
  const irisPx = (i: number, j: number) => dist(i, j) < 0 && !sclera[j * W + i] && (iris[j * W + i] || dist(i, j) < -2);
  const colTop = new Map<number, number>();
  const colBottom = new Map<number, number>();
  for (let i = 0; i < W; i++) {
    let top = -1;
    let bottom = -1;
    for (let j = 0; j < H; j++) {
      if (irisPx(i, j)) {
        if (top < 0) top = j;
        bottom = j;
      }
    }
    if (top < 0) continue;
    // Only columns where the iris reaches the lid continue past it.
    if (dist(i, top - 3) > 0) colTop.set(i, top);
    if (dist(i, bottom + 3) > 0) colBottom.set(i, bottom);
  }
  const irisTex = layerTexture(img, `iris${side}`, (i, j) => {
    if (irisPx(i, j)) return [...at(i, j), 255];
    const top = colTop.get(i);
    if (top !== undefined && j < top && j >= top - EXT) return [...at(i, Math.min(top + 4, H - 1)), 255];
    const bottom = colBottom.get(i);
    if (bottom !== undefined && j > bottom && j <= bottom + EXT) return [...at(i, Math.max(bottom - 4, 0)), 255];
    return [...at(i, j), 0];
  });

  // Lid: skin over the opening plus 1.5 mm, with a lash line along its lower
  // edge so the closed eye reads as a closed eye.
  const LID_GROW = 0.0015 * PATCH.px;
  // The closed-eye line runs along the lower lid: the bottom 1.3 mm of the
  // opening in each column (the mask covers everything outside it). The
  // skin darkens a little toward the top, where the lid tucks under the
  // upper lash line.
  const lowest = new Map<number, number>();
  for (let i = 0; i < W; i++) {
    for (let j = H - 1; j >= 0; j--) if (dist(i, j) < 0) { lowest.set(i, j); break; }
  }
  const LINE = 0.0013 * PATCH.px;
  const lidTex = layerTexture(img, `lid${side}`, (i, j) => {
    const d = dist(i, j);
    if (d > LID_GROW) return [...skinTone, 0];
    const [, y] = toM(i, j);
    const low = lowest.get(i);
    if (y < ocy && low !== undefined && j > low - LINE) return [...lashTone, 255];
    const t = Math.min(Math.max((y - box.y0) / (box.y1 - box.y0), 0), 1);
    return [...skinTone.map((c) => Math.round(c * (1 - 0.07 * t))), 255];
  });

  // Mask: the face around the eye with the opening cut out (1 px inside the
  // painted outline). Its outer border is an ellipse (no straight edge to
  // catch the eye), widened to cover every face triangle that was cut: some
  // of Meshy's triangles beside the nose are 3 cm long.
  const inTri = (x: number, y: number, [a, b, c]: number[][]) => {
    const s1 = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const s2 = (c[0] - b[0]) * (y - b[1]) - (c[1] - b[1]) * (x - b[0]);
    const s3 = (a[0] - c[0]) * (y - c[1]) - (a[1] - c[1]) * (x - c[0]);
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  };
  // The hole is the painted eye itself (the whites, and the iris between
  // them), not the whole convex opening: at the corners the opening takes in
  // the tips of the lash line, and a white showing there looks wrong.
  const { x0: ix0, x1: ix1 } = m.irisSpan;
  const hole = (i: number, j: number) => {
    // Up to 1.5 px outside the opening: the whites reach its edge, and a
    // last ring of painted white would show around the closed lid.
    if (dist(i, j) >= 1.5) return false;
    const [x] = toM(i, j);
    if (x >= ix0 && x <= ix1) return true;
    // 3 px around the whites, which takes in their soft grey edge pixels
    // (otherwise a light rim shows around the closed lid).
    for (let dj = -3; dj <= 3; dj++) {
      for (let di = -3; di <= 3; di++) if (sclera[(j + dj) * W + i + di]) return true;
    }
    return false;
  };
  const MARGIN = 0.002;
  const overCut = (x: number, y: number) => m.cutTris.some((t) => [[0, 0], [MARGIN, 0], [-MARGIN, 0], [0, MARGIN], [0, -MARGIN]]
    .some(([dx, dy]) => inTri(x + dx, y + dy, t)));
  const maskTex = layerTexture(img, `eyeMask${side}`, (i, j) => {
    if (Number.isNaN(depth[j * W + i])) return null;
    const [x, y] = toM(i, j);
    const outside = hole(i, j) || ((x / (PATCH.w / 2)) ** 2 + (y / (PATCH.h / 2)) ** 2 > 0.6 && !overCut(x, y));
    // Transparent pixels keep their colour: texture filtering blends
    // neighbours, and black there would draw a dark line along the edge.
    return [...at(i, j), outside ? 0 : 255];
  });

  // ---- Geometry -----------------------------------------------------------------
  const head = byName.head;
  const eyeBone = byName[`eye${side}`];
  const headWorld = world.head;
  const CELL = 0.0025;
  const n = new THREE.Vector3();
  const onFace = (offset: number, origin: V) => (x: number, y: number) => ({
    p: toWorld(x, y, faceZ(x, y) + offset).sub(origin).toArray(),
    n: faceNormal(x, y, n).toArray(),
  });
  const grown = (g: number) => ({ x0: box.x0 - g, x1: box.x1 + g, y0: box.y0 - g, y1: box.y1 + g });

  // The white follows the face DEPTH.sclera under it, and always stays
  // 0.8 mm under the iris sphere (the painted eye is a dent, so the sphere
  // sinks deeper than that in places). The sphere maps onto itself when the
  // bone turns, so the iris never meets the white.
  const irisZ = (x: number, y: number) => pivotF.z + Math.sqrt(Math.max(R * R - (x - pivotF.x) ** 2 - (y - pivotF.y) ** 2, 0));
  const sb = grown(SCLERA_GROW + 0.001);
  const scleraMesh = new THREE.Mesh(
    frameGrid(sb.x0, sb.x1, sb.y0, sb.y1, CELL, (x, y) => ({
      p: toWorld(x, y, Math.min(faceZ(x, y) + DEPTH.sclera, irisZ(x, y) - 0.0008)).sub(headWorld).toArray(),
      n: faceNormal(x, y, n).toArray(),
    })),
    materials.sclera(scleraTex),
  );
  scleraMesh.name = `sclera${side}`;
  head.add(scleraMesh);

  // Iris: on its sphere around the eye bone.
  const irisMesh = new THREE.Mesh(
    frameGrid(irisBox.x0 - 0.002, irisBox.x1 + 0.002, irisBox.y0, irisBox.y1, CELL, (x, y) => {
      const p = toWorld(x, y, irisZ(x, y));
      return { p: p.clone().sub(pivot).toArray(), n: p.sub(pivot).normalize().toArray() };
    }),
    materials.iris(irisTex),
  );
  irisMesh.name = `iris${side}`;
  eyeBone.add(irisMesh);

  // Lid: built closed (on the face, just under it); morph target 0 holds the
  // closed shape and the base shape is open: every vertex moved up its
  // column to the upper lid line, where the mask's lash line hides it.
  const lb = grown(0.002);
  const lidGeo = frameGrid(lb.x0, lb.x1, lb.y0, lb.y1, CELL, onFace(DEPTH.lid, headWorld));
  const closedPos = lidGeo.attributes.position.clone();
  const openPos = lidGeo.attributes.position;
  const uv = lidGeo.attributes.uv;
  const topOf = (x: number) => {
    // Highest point of the opening (plus 1 mm) in this column.
    let top = lb.y0;
    for (let y = lb.y1; y > lb.y0; y -= 0.0005) {
      const [pi, pj] = toPx(x, y);
      if (dist(pi, pj) < 0.0015 * PATCH.px) { top = y; break; }
    }
    return top;
  };
  for (let k = 0; k < openPos.count; k++) {
    const x = uv.getX(k) * PATCH.w - PATCH.w / 2;
    const top = topOf(x);
    const p = toWorld(x, top, faceZ(x, top) + DEPTH.lid).sub(headWorld);
    openPos.setXYZ(k, p.x, p.y, p.z);
  }
  lidGeo.morphAttributes.position = [closedPos];
  lidGeo.morphTargetsRelative = false;
  const lidMesh = new THREE.Mesh(lidGeo, materials.lid(lidTex));
  lidMesh.name = `lid${side}`;
  lidMesh.updateMorphTargets();
  lidMesh.morphTargetInfluences![0] = 0;
  head.add(lidMesh);

  // Mask: on the face, with the face's own normals so its edge does not show.
  const maskMesh = new THREE.Mesh(
    frameGrid(-PATCH.w / 2, PATCH.w / 2, -PATCH.h / 2, PATCH.h / 2, CELL, onFace(DEPTH.mask, headWorld)),
    materials.mask(maskTex),
  );
  maskMesh.name = `eyeMask${side}`;
  head.add(maskMesh);

  return {
    lid: lidMesh,
    report: {
      irisSphereRadiusM: Number(R.toFixed(3)),
      irisFitSpreadMm: Number(m.spreadMm.toFixed(1)),
      openingCm: [Number(((box.x1 - box.x0) * 100).toFixed(1)), Number(((box.y1 - box.y0) * 100).toFixed(1))],
      irisPixels: iris.reduce((a, b) => a + b, 0),
      scleraPixels: sclera.reduce((a, b) => a + b, 0),
      pivot: pivot.toArray().map((v) => Number(v.toFixed(4))),
    },
  };
}

// ==============================================================================
// Build
// ==============================================================================

/**
 * Load the prepared mesh, rig it and add the eyes. Returns
 * { group, mesh, bones, byName, lids, eyeReport, region }.
 */
export async function buildCharacter() {
  const gltf = await new GLTFLoader().loadAsync(baseUrl);
  let source!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) source = o; });
  const geometry = source.geometry;
  const bodyMap = source.material.map;
  if (!bodyMap) throw new Error('Missing body texture');
  const tex = readTexture(bodyMap);
  const region = regionsByPosition(geometry, tex);

  if (!SEPARATE_EYES) {
    // Option B: painted eyes, no eye geometry, no lids.
    const { root, bones, byName, world } = createBones(PAINTED_EYE_PIVOTS);
    return finish({ geometry, region, tex, bones, world, root, byName, bodyMap, lids: {}, eyeReport: { eyes: 'painted (option B)' } });
  }

  // Option A (off): the eye pivots come from the painted eyes, so measure
  // first, then build the skeleton with those pivots, then attach the eye
  // layers.
  const measured = { L: measureEye('L', geometry, tex), R: measureEye('R', geometry, tex) };
  const cut = { L: cutOpening(geometry, measured.L), R: cutOpening(geometry, measured.R) };
  const { root, bones, byName, world } = createBones({ eyeL: measured.L.pivot.toArray(), eyeR: measured.R.pivot.toArray() });
  const materials = {
    sclera: (map: THREE.Texture) => new THREE.MeshStandardMaterial({ name: 'sclera', map, roughness: 0.45, metalness: 0, alphaTest: 0.5 }),
    iris: (map: THREE.Texture) => new THREE.MeshStandardMaterial({ name: 'iris', map, roughness: 0.4, metalness: 0, alphaTest: 0.5 }),
    lid: (map: THREE.Texture) => new THREE.MeshStandardMaterial({ name: 'lid', map, roughness: 0.85, metalness: 0, alphaTest: 0.5 }),
    mask: (map: THREE.Texture) => new THREE.MeshStandardMaterial({ name: 'eyeMask', map, roughness: 0.85, metalness: 0, alphaTest: 0.5 }),
  };
  const lids: Record<string, THREE.Mesh> = {};
  const eyeReport: Record<string, unknown> = {};
  for (const side of ['L', 'R'] as const) {
    const eye = buildEye(measured[side], byName, world, materials);
    lids[side] = eye.lid;
    eyeReport[side] = { ...eye.report, facetsCut: cut[side] };
  }
  return finish({ geometry, region, tex, bones, world, root, byName, bodyMap, lids, eyeReport });
}

/** Skin, bind and wrap the body; shared by both eye options. */
function finish({ geometry, region, tex, bones, world, root, byName, bodyMap, lids, eyeReport }: Rig & {
  geometry: Geometry; region: Uint8Array; tex: Pixels; bodyMap: THREE.Texture;
  lids: Record<string, THREE.Mesh>; eyeReport: Record<string, unknown>;
}) {
  computeSkinWeights(geometry, region, bones, world);
  const armSeams = freeArms(geometry, bones);
  const hands = replaceFists(geometry, region, tex, bones, world);
  // Double-sided, so thin folds and the inside of sleeves show cloth, not
  // the background.
  const material = new THREE.MeshStandardMaterial({ name: 'body', map: bodyMap, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  // The exporter re-encodes textures; JPEG keeps the photo-like atlas small.
  bodyMap.userData.mimeType = 'image/jpeg';
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'body';
  mesh.add(root);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false; // the sit clip moves the body well outside its bind-pose bounds

  const group = new THREE.Group();
  group.name = 'pattaraporn';
  group.add(mesh);
  return { group, mesh, bones, byName, lids, eyeReport: { ...eyeReport, armSeamTrianglesRemoved: armSeams, hands }, region };
}
