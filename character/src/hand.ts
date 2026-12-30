type V = THREE.Vector3;
type Frame = ReturnType<typeof handFrame>;
export type World = Record<string, V>;
export type Joint = [string, string | null, THREE.Vector3Tuple];

// ==============================================================================
// Open hands with finger bones (SB-24)
// ==============================================================================
//
// Meshy modelled the hands as closed fists, joined into the one body mesh.
// The founder asked (SB-23, SB-11) for open hands that close around the
// cursor, with both hands. A fist cannot open, so character.ts cuts Meshy's
// fists away and this file builds new hands in code:
//
//   wrist   a short oval tube that starts inside the sleeve cuff;
//   palm    a rounded box, a little narrower at the wrist;
//   fingers index, middle, ring and pinky, two segments each;
//   thumb   two segments, set forward and toward the palm.
//
// Each finger segment is a capsule whose round base sits exactly on its
// joint, so a bend turns the ball in its own socket and the joint never
// opens a gap. Segments are rigidly skinned to one bone each (a toy-like
// hand, as the threejs-character skill suggests for small rigid parts);
// palm and wrist follow `hand`.
//
// Bind pose is a RELAXED hand: fingers a little curled and spread, as a
// hand hangs when nobody thinks about it. The bones still have identity
// rest rotations (like the rest of the rig), so a clip or the page code
// opens or closes the hand by rotating each finger bone about its curl
// axis (positive = close toward the palm).
//
// The contract's 22 bone names do not change. The finger bones are extra:
// `thumb1L, thumb2L, index1L, index2L, middle1L, middle2L, ring1L, ring2L,
// pinky1L, pinky2L` and the same ending in R (1 = base segment, 2 = tip).
//
// All sizes are metres for the 1.20 m chibi. Meshy's fist was about 7.5 cm
// long and 8 cm deep; the open hand is a little longer (about 9 cm from
// wrist to middle fingertip), chunky in the same chibi way.

import * as THREE from 'three';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

/** Finger bone names for one side, in skeleton order: base before tip. */
export const fingerBoneNames = (s: string) => FINGERS.flatMap((f) => [`${f}1${s}`, `${f}2${s}`]);
export const FINGER_BONE_NAMES = [...fingerBoneNames('L'), ...fingerBoneNames('R')];

// ---- Layout --------------------------------------------------------------------
// In the hand's own frame: u runs from the wrist toward the fingertips, v
// toward the thumb (forward, +Z), w toward the palm (inward, toward her
// body). base: where the finger starts, [u, v, w]. len: base and tip
// segment. rest: the relaxed curl of base and tip segment. spread: turned
// toward the thumb side (+) or away (-). All radians.
// The figures below are for a hand of normal chibi size; SCALE makes the
// whole hand larger and FINGER_THICK the fingers stubbier, to match the
// chunky Meshy body (tuned on close-up renders).
const SCALE = 1.15;
const FINGER_THICK = 1.15;
const sc = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v * SCALE]));
const PALM = sc({ length: 0.052, width: 0.05, thick: 0.029, centerV: 0.003 });
// The wrist tube must stay inside the palm where they overlap, or it shows
// as a ledge on the back of the hand.
const WRIST = sc({ from: -0.026, to: 0.01, rv: 0.018, rw: 0.0125 });
const LAYOUT = {
  index: { base: [0.047, 0.0165, 0.002], len: [0.018, 0.015], r: 0.0068, rest: [0.16, 0.22], spread: 0.07 },
  middle: { base: [0.049, 0.0045, 0.002], len: [0.02, 0.016], r: 0.007, rest: [0.22, 0.28], spread: 0.0 },
  ring: { base: [0.047, -0.0075, 0.002], len: [0.018, 0.015], r: 0.0066, rest: [0.27, 0.32], spread: -0.06 },
  pinky: { base: [0.042, -0.0185, 0.002], len: [0.014, 0.012], r: 0.006, rest: [0.32, 0.36], spread: -0.13 },
  // The thumb leaves the palm near the wrist, forward and toward the palm.
  thumb: { base: [0.013, 0.019, 0.008], dir: [0.72, 0.55, 0.42], len: [0.016, 0.015], r: 0.0075, rest: [0.1, 0.18], spread: 0 },
};

// How far a hand opens (grip -1) or closes (grip +1) from the relaxed bind
// pose, as extra curl per segment in radians. Shared by the clips
// (src/animations.ts) and the page's catch (app/character/controller.ts),
// so a clip and the code close the hand the same way.
// TODO: spread the fingers when the hand opens (a second axis per finger).
// Opening only straightens them today; the fan stays as in the bind pose.
export const GRIP = {
  open: { base: -0.22, tip: -0.28, thumbBase: -0.2, thumbTip: -0.15 },
  // Cupped, not a fist: the two hands close round the cursor and it stays
  // visible between them.
  close: { base: 0.85, tip: 0.8, thumbBase: 0.5, thumbTip: 0.4 },
};

/** Curl angle of one finger bone for a grip from -1 (open) to 1 (closed). */
export function gripAngle(boneName: string, grip: number) {
  const thumb = boneName.startsWith('thumb');
  const tip = /2[LR]$/.test(boneName);
  const key = thumb ? (tip ? 'thumbTip' : 'thumbBase') : (tip ? 'tip' : 'base');
  return grip >= 0 ? grip * GRIP.close[key] : -grip * GRIP.open[key];
}

/**
 * The hand's frame for one side, from the wrist (hand joint) and elbow
 * (lowerArm joint) positions in the bind pose. World-space unit vectors
 * { u, v, w, curl, spread }: `curl` turns a finger toward the palm,
 * `spread` turns it toward the thumb side.
 */
export function handFrame(side: string, wrist: V, elbow: V) {
  const sg = side === 'L' ? 1 : -1;
  // Meshy's fist hung almost straight down below the wrist, though the
  // forearm slants outward; lean the hand most of the way to vertical.
  const arm = wrist.clone().sub(elbow).normalize();
  const u = arm.lerp(new THREE.Vector3(0, -1, 0), 0.6).normalize();
  const z = new THREE.Vector3(0, 0, 1);
  const v = z.sub(u.clone().multiplyScalar(u.dot(z))).normalize();
  const w = new THREE.Vector3().crossVectors(v, u).multiplyScalar(-sg);
  return {
    u, v, w,
    curl: new THREE.Vector3().crossVectors(u, w).normalize(),
    spread: new THREE.Vector3().crossVectors(u, v).normalize(),
  };
}

const local = (F: Frame, wrist: V, [pu, pv, pw]: number[]) => wrist.clone()
  .addScaledVector(F.u, pu).addScaledVector(F.v, pv).addScaledVector(F.w, pw);

/**
 * Joints and segments of every finger on one side, in world space at the
 * bind pose: { name, curlAxis, joints: [base, middle], tip,
 * segments: [[from, to, radius], [from, to, radius]] } per finger.
 */
export function fingerLayout(side: string, wrist: V, elbow: V) {
  const F = handFrame(side, wrist, elbow);
  return FINGERS.map((name) => {
    const raw = LAYOUT[name];
    const L = {
      ...raw,
      base: raw.base.map((x) => x * SCALE),
      len: raw.len.map((x) => x * SCALE),
      r: raw.r * SCALE * FINGER_THICK,
    };
    const base = local(F, wrist, L.base);
    let dir;
    let curlAxis;
    if ('dir' in L) {
      const [du, dv, dw] = L.dir;
      dir = F.u.clone().multiplyScalar(du).addScaledVector(F.v, dv).addScaledVector(F.w, dw).normalize();
      // The thumb closes across the palm, toward the little finger.
      const across = F.w.clone().sub(F.v).normalize();
      curlAxis = new THREE.Vector3().crossVectors(dir, across).normalize();
    } else {
      dir = F.u.clone().applyAxisAngle(F.spread, L.spread);
      curlAxis = F.curl.clone();
    }
    const d0 = dir.clone().applyAxisAngle(curlAxis, L.rest[0]);
    const mid = base.clone().addScaledVector(d0, L.len[0]);
    const d1 = dir.clone().applyAxisAngle(curlAxis, L.rest[0] + L.rest[1]);
    const tip = mid.clone().addScaledVector(d1, L.len[1]);
    return { name, curlAxis, joints: [base, mid], tip, segments: [[base, mid, L.r], [mid, tip, L.r * 0.92]] as [V, V, number][] };
  });
}

/** [name, parent, worldPos] for createBones(), both sides. */
export function fingerJoints(world: World) {
  const out: Joint[] = [];
  for (const s of ['L', 'R']) {
    for (const f of fingerLayout(s, world[`hand${s}`], world[`lowerArm${s}`])) {
      out.push([`${f.name}1${s}`, `hand${s}`, f.joints[0].toArray()]);
      out.push([`${f.name}2${s}`, `${f.name}1${s}`, f.joints[1].toArray()]);
    }
  }
  return out;
}

/**
 * Curl axis per finger bone, in the bone's own space (the rig has identity
 * rest rotations, so that is the bind-pose world axis): { thumb1L: Vector3, ... }.
 * Both segments of a finger share their finger's axis.
 */
export function curlAxes(world: World) {
  const out: World = {};
  for (const s of ['L', 'R']) {
    for (const f of fingerLayout(s, world[`hand${s}`], world[`lowerArm${s}`])) {
      out[`${f.name}1${s}`] = f.curlAxis;
      out[`${f.name}2${s}`] = f.curlAxis;
    }
  }
  return out;
}

// ---- Geometry ------------------------------------------------------------------

/** A capsule whose base sphere is centred on `a` and tip sphere on `b`. */
function segmentGeometry(a: V, b: V, r: number) {
  const len = a.distanceTo(b);
  const g = new THREE.CapsuleGeometry(r, len, 3, 8);
  g.translate(0, len / 2, 0); // base sphere centre at the origin
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

function flipWinding(g: THREE.BufferGeometry) {
  const idx = g.index!.array;
  for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  g.index!.needsUpdate = true;
}

/** Palm and wrist for one side, in world space. */
function palmGeometry(F: Frame, wrist: V) {
  // A superellipsoid: a sphere pushed out toward a box (exponent 0.45 per
  // axis), so the palm reads as a soft block with no hard edge anywhere.
  // Tapered 15 % toward the wrist and thinner toward the fingers.
  const palm = new THREE.SphereGeometry(1, 18, 14);
  const p = palm.attributes.position;
  const E = 0.45;
  const se = (x: number) => Math.sign(x) * Math.abs(x) ** E;
  for (let i = 0; i < p.count; i++) {
    const x = se(p.getX(i));
    const y = se(p.getY(i));
    const z = se(p.getZ(i));
    const t = (y + 1) / 2; // 0 at the wrist end, 1 at the knuckles
    const taper = 0.85 + 0.15 * THREE.MathUtils.smoothstep(t, 0, 0.6);
    const thin = 1 - 0.12 * t;
    p.setXYZ(i, x * (PALM.width / 2) * taper, y * (PALM.length / 2), z * (PALM.thick / 2) * thin);
  }
  palm.deleteAttribute('normal');
  palm.deleteAttribute('uv');
  palm.translate(PALM.centerV, PALM.length / 2, 0);
  // The sphere repeats its seam vertices; weld them so the palm shades smoothly.
  const welded = weld(palm);

  const tube = new THREE.CylinderGeometry(1, 1, WRIST.to - WRIST.from, 10, 1, true);
  tube.scale(WRIST.rv, 1, WRIST.rw);
  tube.translate(PALM.centerV, (WRIST.from + WRIST.to) / 2, 0);
  tube.deleteAttribute('normal');
  tube.deleteAttribute('uv');

  // Hand frame as a basis: x = v, y = u, z = w, origin at the wrist. The L
  // frame is a mirror image (left-handed), so its winding is flipped back.
  const m = new THREE.Matrix4().makeBasis(F.v, F.u, F.w).setPosition(wrist);
  const parts = [welded, tube];
  for (const g of parts) {
    g.applyMatrix4(m);
    if (m.determinant() < 0) flipWinding(g);
  }
  return parts;
}

/** Merge vertices at the same position (position-only geometry). */
function weld(g: THREE.BufferGeometry) {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.attributes.position;
  const map = new Map<string, number>();
  const verts = [];
  const index = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e6)},${Math.round(pos.getY(i) * 1e6)},${Math.round(pos.getZ(i) * 1e6)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = verts.length / 3;
      map.set(key, k);
      verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    index.push(k);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(index);
  return out;
}

/**
 * Both hands as plain arrays ready to append to the body geometry:
 * position, normal, uv, skinIndex, skinWeight and index (starting at 0).
 * Every vertex's UV is `skinUV`, one evenly skin-coloured spot of the body
 * texture, so the hands share the body's material and draw call. Skinning
 * is rigid: one bone per part. `boneIndex` maps bone names to skeleton indices.
 */
export function buildHands(world: World, boneIndex: Record<string, number>, skinUV: number[]) {
  const parts: [THREE.BufferGeometry, string][] = []; // [geometry, boneName]
  for (const s of ['L', 'R']) {
    const F = handFrame(s, world[`hand${s}`], world[`lowerArm${s}`]);
    for (const g of palmGeometry(F, world[`hand${s}`])) parts.push([g, `hand${s}`]);
    for (const f of fingerLayout(s, world[`hand${s}`], world[`lowerArm${s}`])) {
      f.segments.forEach(([a, b, r], k) => {
        const g = segmentGeometry(a, b, r);
        g.deleteAttribute('normal');
        g.deleteAttribute('uv');
        parts.push([weld(g), `${f.name}${k + 1}${s}`]);
      });
    }
  }

  // Smooth normals per part: each part is one round shape.
  let vCount = 0;
  let iCount = 0;
  for (const [g] of parts) {
    g.computeVertexNormals();
    vCount += g.attributes.position.count;
    iCount += g.index!.count;
  }
  const position = new Float32Array(vCount * 3);
  const normal = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const skinIndex = new Uint16Array(vCount * 4);
  const skinWeight = new Float32Array(vCount * 4);
  const index = new Uint32Array(iCount);
  let vo = 0;
  let io = 0;
  for (const [g, bone] of parts) {
    const n = g.attributes.position.count;
    position.set(g.attributes.position.array, vo * 3);
    normal.set(g.attributes.normal.array, vo * 3);
    for (let i = 0; i < n; i++) {
      uv[(vo + i) * 2] = skinUV[0];
      uv[(vo + i) * 2 + 1] = skinUV[1];
      skinIndex[(vo + i) * 4] = boneIndex[bone];
      skinWeight[(vo + i) * 4] = 1;
    }
    const gi = g.index!.array;
    for (let k = 0; k < gi.length; k++) index[io + k] = gi[k] + vo;
    vo += n;
    io += gi.length;
  }
  return { position, normal, uv, skinIndex, skinWeight, index, vertices: vCount, triangles: iCount / 3 };
}
