// ==============================================================================
// Pattaraporn — stylized character built in code
// ==============================================================================
//
// This is a designed vinyl-toy figure, not a realistic likeness. Likeness
// comes from what the photos show clearly: long dark-brown layered hair that
// falls past the shoulders with face-framing strands, a soft rounded face,
// an oversized heather-grey zip hoodie over a black top, loose black
// trousers and light sneakers. The navy cap is from approved direction B
// (plain, no logo, per Ada's brief on SB-12).
//
// How the mesh is organised
// -------------------------
// The whole figure is ONE SkinnedMesh with ONE material that uses vertex
// colours. That gives one draw call for the body (plus one for the ink
// outline in the preview) and exports cleanly to glTF.
//
// Most parts are "rigid": every vertex is weighted 100% to one bone, which
// behaves exactly like parenting a toy part to a bone. Only two areas blend
// between bones, because they must bend smoothly:
//   - the hoodie torso, between hips, spine and chest;
//   - the long hair, between head and chest, so the hair below the jaw stays
//     on the back and shoulders when the head turns instead of swinging
//     through the hoodie.
//
// Blinking is a morph target called "blink" (the skill forbids scaling the
// head). At weight 1 each eye squashes into a short dark line. Separate
// eyelid meshes were tried first, but the ink outline drew rings around them.
//
// Intentionally omitted: ears (covered by hair in every photo), the nose, fingers, pocket seams, the cross-body strap seen in two
// photos and any logo. See README "Known limits".

import * as THREE from 'three';
import { createBones } from './rig.js';
import { PALETTE } from './palette.js';

// ------------------------------------------------------------------------------
// Head shape
// ------------------------------------------------------------------------------
// The head is an ellipsoid in head-bone space whose lower half narrows into
// a soft chin. Face parts are placed with headSurface() so they sit on the
// same surface the head mesh uses.

const HEAD_CENTER = new THREE.Vector3(0, 0.15, 0);
const HEAD_R = new THREE.Vector3(0.165, 0.185, 0.165);
const CHIN_TAPER_X = 0.18;
const CHIN_TAPER_Z = 0.06;

function taper(yLocal) {
  // yLocal is relative to HEAD_CENTER. 0 above the equator, up to 1 at chin.
  const t = yLocal < 0 ? Math.min(1, -yLocal / HEAD_R.y) : 0;
  return { x: 1 - CHIN_TAPER_X * t, z: 1 - CHIN_TAPER_Z * t };
}

function headGeometry() {
  const g = new THREE.SphereGeometry(1, 40, 28);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) * HEAD_R.y;
    const k = taper(y);
    p.setXYZ(i, p.getX(i) * HEAD_R.x * k.x, y, p.getZ(i) * HEAD_R.z * k.z);
  }
  g.translate(HEAD_CENTER.x, HEAD_CENTER.y, HEAD_CENTER.z);
  g.computeVertexNormals();
  return g;
}

/**
 * Matrix that places a part on the front of the head at (x, y) in head-bone
 * space, `out` metres above the surface, with the part's +Z along the
 * surface normal and its +Y kept roughly upright.
 */
function headSurface(x, y, out = 0) {
  const yl = y - HEAD_CENTER.y;
  const k = taper(yl);
  const rx = HEAD_R.x * k.x;
  const rz = HEAD_R.z * k.z;
  const s = 1 - (x / rx) ** 2 - (yl / HEAD_R.y) ** 2;
  const z = rz * Math.sqrt(Math.max(0, s));
  const normal = new THREE.Vector3(x / rx ** 2, yl / HEAD_R.y ** 2, z / rz ** 2).normalize();
  const xAxis = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
  const yAxis = normal.clone().cross(xAxis);
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, normal);
  m.setPosition(new THREE.Vector3(x, y, z).addScaledVector(normal, out));
  return m;
}

// ------------------------------------------------------------------------------
// Small geometry helpers
// ------------------------------------------------------------------------------

const ellipsoid = (rx, ry, rz, w = 20, h = 14) =>
  new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);

const lathe = (profile, segments = 28) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

const capsule = (r, len, radial = 16) => new THREE.CapsuleGeometry(r, len, 6, radial);

const at = (g, x, y, z) => g.translate(x, y, z);

/**
 * A strand of hair: a flattened tube along a smooth curve whose radius
 * tapers to a point at the tip. `outward` picks the thin direction (the
 * strand lies flat against whatever is behind it).
 */
function strand(points, { width, thickness, outward, segments = 24, radial = 10 }) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const out = new THREE.Vector3(...outward).normalize();
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const c = curve.getPointAt(u);
    const t = curve.getTangentAt(u);
    const side = new THREE.Vector3().crossVectors(t, out).normalize();
    const flat = new THREE.Vector3().crossVectors(side, t).normalize();
    // Full width for most of the length, then taper into a soft point.
    const taperK = u < 0.65 ? 1 : Math.cos(((u - 0.65) / 0.35) * Math.PI * 0.5);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const v = c.clone()
        .addScaledVector(side, Math.cos(a) * width * taperK)
        .addScaledVector(flat, Math.sin(a) * thickness * Math.max(taperK, 0.15));
      positions.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = a + radial;
      const d = b + radial;
      indices.push(a, c, b, b, c, d);
    }
  }
  // Close the top end (hidden in the hair) with a fan so the hull is sealed.
  const top = positions.length / 3;
  const c0 = curve.getPointAt(0);
  positions.push(c0.x, c0.y, c0.z);
  for (let j = 0; j < radial; j++) indices.push(top, j, (j + 1) % radial);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * The long back hair: a thick "U" shell swept down from the crown, open at
 * the front so the face and throat stay clear. Each ring is an arc around
 * the back from -A to +A radians (0 = straight back), with an outer and an
 * inner surface `t` apart. The last ring gets a wavy edge for layered tips.
 */
function backHair(rings, { samples = 30, wave = 0 } = {}) {
  const positions = [];
  const indices = [];
  const loop = samples * 2; // outer arc then inner arc, as one closed loop
  rings.forEach((ring, ri) => {
    const isLast = ri === rings.length - 1;
    const point = (a, inset) => {
      const y = ring.y + (isLast ? wave * Math.sin(a * 7) : 0);
      return [
        (ring.rx - inset) * Math.sin(a),
        y,
        ring.cz - (ring.rz - inset) * Math.cos(a),
      ];
    };
    for (let s = 0; s < samples; s++) {
      const a = -ring.A + (2 * ring.A * s) / (samples - 1);
      positions.push(...point(a, 0));
    }
    for (let s = samples - 1; s >= 0; s--) {
      const a = -ring.A + (2 * ring.A * s) / (samples - 1);
      positions.push(...point(a, ring.t));
    }
  });
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < loop; j++) {
      const a = r * loop + j;
      const b = r * loop + ((j + 1) % loop);
      const c = a + loop;
      const d = b + loop;
      indices.push(a, b, c, b, d, c);
    }
  }
  // Seal top and bottom rings with strips between outer[s] and inner[s].
  const capRing = (r, flip) => {
    const base = r * loop;
    for (let s = 0; s < samples - 1; s++) {
      const o0 = base + s;
      const o1 = base + s + 1;
      const i0 = base + loop - 1 - s;
      const i1 = base + loop - 2 - s;
      if (flip) indices.push(o0, i0, o1, o1, i0, i1);
      else indices.push(o0, o1, i0, o1, i1, i0);
    }
  };
  capRing(0, false);
  capRing(rings.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Drop triangles whose centroid matches `cut`. Used to open the face. */
function removeTriangles(geometry, cut) {
  const g = geometry.index ? geometry : geometry; // always indexed here
  const p = g.attributes.position;
  const src = g.index.array;
  const kept = [];
  const c = new THREE.Vector3();
  for (let i = 0; i < src.length; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      c.x += p.getX(src[i + k]) / 3;
      c.y += p.getY(src[i + k]) / 3;
      c.z += p.getZ(src[i + k]) / 3;
    }
    if (!cut(c)) kept.push(src[i], src[i + 1], src[i + 2]);
  }
  g.setIndex(kept);
  return g;
}

// ------------------------------------------------------------------------------
// Assembler: collects parts and merges them into one skinned geometry
// ------------------------------------------------------------------------------

class Assembler {
  constructor(byName, bones) {
    this.byName = byName;
    this.boneIndex = new Map(bones.map((b, i) => [b.name, i]));
    this.parts = [];
  }

  /** Part built in a bone's local space, weighted 100% to that bone. */
  rigid(geometry, boneName, color, morphTarget = null) {
    const m = this.byName[boneName].matrixWorld;
    geometry.applyMatrix4(m);
    if (morphTarget) morphTarget.applyMatrix4(m);
    this.world(geometry, color, () => [[boneName, 1]], morphTarget);
  }

  /** Part built in world space; weightFn(position) -> [[bone, weight], ...]. */
  world(geometry, color, weightFn, morphTarget = null) {
    const g = geometry.index ? geometry : mergeIndex(geometry);
    if (!g.attributes.normal) g.computeVertexNormals();
    this.parts.push({ g, color: new THREE.Color(color), weightFn, morphTarget });
  }

  build() {
    let vertexCount = 0;
    let indexCount = 0;
    for (const { g } of this.parts) {
      vertexCount += g.attributes.position.count;
      indexCount += g.index.count;
    }
    const position = new Float32Array(vertexCount * 3);
    const normal = new Float32Array(vertexCount * 3);
    const color = new Float32Array(vertexCount * 3);
    const skinIndex = new Uint16Array(vertexCount * 4);
    const skinWeight = new Float32Array(vertexCount * 4);
    const blink = new Float32Array(vertexCount * 3);
    const index = new Uint32Array(indexCount);

    let v0 = 0;
    let i0 = 0;
    const tmp = new THREE.Vector3();
    for (const { g, color: c, weightFn, morphTarget } of this.parts) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const v = v0 + i;
        tmp.fromBufferAttribute(p, i);
        position.set([tmp.x, tmp.y, tmp.z], v * 3);
        normal.set([n.getX(i), n.getY(i), n.getZ(i)], v * 3);
        color.set([c.r, c.g, c.b], v * 3);
        const weights = weightFn(tmp);
        const total = weights.reduce((s, [, w]) => s + w, 0);
        weights.slice(0, 4).forEach(([bone, w], k) => {
          skinIndex[v * 4 + k] = this.boneIndex.get(bone);
          skinWeight[v * 4 + k] = w / total;
        });
        if (morphTarget) {
          const mp = morphTarget.attributes.position;
          blink.set([mp.getX(i) - tmp.x, mp.getY(i) - tmp.y, mp.getZ(i) - tmp.z], v * 3);
        }
      }
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) index[i0 + k] = idx[k] + v0;
      v0 += p.count;
      i0 += idx.length;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    const blinkAttr = new THREE.BufferAttribute(blink, 3);
    blinkAttr.name = 'blink';
    geometry.morphAttributes.position = [blinkAttr];
    geometry.morphTargetsRelative = true;
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function mergeIndex(g) {
  const count = g.attributes.position.count;
  g.setIndex([...Array(count).keys()]);
  return g;
}

// ------------------------------------------------------------------------------
// Skin weights for the blended areas
// ------------------------------------------------------------------------------

// Bone heights in the bind pose (world y).
const Y = { hips: 0.76, spine: 0.86, chest: 0.98 };

function torsoWeights(p) {
  if (p.y <= Y.hips) return [['hips', 1]];
  if (p.y <= Y.spine) {
    const t = (p.y - Y.hips) / (Y.spine - Y.hips);
    return [['hips', 1 - t], ['spine', t]];
  }
  if (p.y <= Y.chest) {
    const t = (p.y - Y.spine) / (Y.chest - Y.spine);
    return [['spine', 1 - t], ['chest', t]];
  }
  return [['chest', 1]];
}

// Hair above the jaw follows the head; hair below the collar stays on the
// chest. In between it blends, so turning the head twists the hair gently.
const HAIR_HEAD_Y = 1.22;
const HAIR_CHEST_Y = 1.1;
function hairWeights(p) {
  if (p.y >= HAIR_HEAD_Y) return [['head', 1]];
  if (p.y <= HAIR_CHEST_Y) return [['chest', 1]];
  const t = (p.y - HAIR_CHEST_Y) / (HAIR_HEAD_Y - HAIR_CHEST_Y);
  const s = t * t * (3 - 2 * t);
  return [['head', s], ['chest', 1 - s]];
}

// ------------------------------------------------------------------------------
// Torso shape, shared by the hoodie and the parts that sit on its front
// ------------------------------------------------------------------------------

// [radius, y] for the oversized hoodie; depth is TORSO_DEPTH x radius.
const TORSO_PROFILE = [
  [0.168, 0.668], [0.182, 0.7], [0.18, 0.8], [0.17, 0.9], [0.165, 0.98],
  [0.16, 1.04], [0.14, 1.08], [0.1, 1.11], [0.055, 1.13], [0.0, 1.14],
];
const TORSO_DEPTH = 0.75;

function torsoRadius(y) {
  for (let i = 0; i < TORSO_PROFILE.length - 1; i++) {
    const [r0, y0] = TORSO_PROFILE[i];
    const [r1, y1] = TORSO_PROFILE[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}
const torsoFrontZ = (y) => torsoRadius(y) * TORSO_DEPTH;

// ==============================================================================
// Build
// ==============================================================================

export function buildCharacter() {
  const { root, bones, byName } = createBones();
  const A = new Assembler(byName, bones);
  const C = PALETTE;

  // ---- Head ------------------------------------------------------------------
  A.rigid(headGeometry(), 'head', C.skin);
  A.rigid(at(new THREE.CylinderGeometry(0.048, 0.05, 0.17, 16), 0, 0.03, 0), 'neck', C.skin);

  // No nose: on this vinyl-toy face a nose bump picked up an ink ring from
  // the outline pass and read as a smudge. Profile comes from cap and hair.

  // Mouth: a short, slightly upturned line — calm, closed smile as in the photos.
  {
    const arc = new THREE.TorusGeometry(0.03, 0.0035, 6, 16, Math.PI * 0.32);
    arc.rotateZ(Math.PI * 1.34); // centre the arc on the bottom so it curves up
    arc.translate(0, 0.03, 0);
    A.rigid(arc.applyMatrix4(headSurface(0, 0.055, 0.001)), 'head', C.lips);
  }

  // Brows: thin, gently arched, dark brown.
  for (const side of [1, -1]) {
    const brow = capsule(0.003, 0.03, 8).rotateZ(Math.PI / 2 + side * 0.12);
    A.rigid(brow.applyMatrix4(headSurface(side * 0.064, 0.168, 0.001)), 'head', C.hair);
  }

  // Eyes: dark vinyl-toy ovals with one highlight, on the eye bones so the
  // look-at layer can move them. Built on the head surface, then moved into
  // the eye bone's space.
  for (const [side, bone] of [[1, 'eyeL'], [-1, 'eyeR']]) {
    const onFace = headSurface(side * 0.062, 0.13, 0.004);
    // Eye bone is at (±0.062, 0.13, 0.06) in head space with no rotation.
    const toEye = new THREE.Matrix4().makeTranslation(-side * 0.062, -0.13, -0.06);
    const place = (g) => g.applyMatrix4(onFace).applyMatrix4(toEye);
    const eye = () => ellipsoid(0.021, 0.029, 0.008, 18, 12);
    const shine = () => at(ellipsoid(0.0065, 0.0075, 0.004, 10, 8), 0.007, 0.011, 0.006);
    // "blink" morph: the eye squashes into a short dark line a little below
    // its centre, and the highlight shrinks back inside the eye.
    A.rigid(place(eye()), bone, C.eye, place(eye().scale(1, 0.12, 1).translate(0, -0.008, 0)));
    A.rigid(place(shine()), bone, C.eyeHighlight, place(at(shine().scale(0.05, 0.05, 0.05), 0, -0.006, -0.006)));
  }


  // ---- Cap (navy, plain, no logo) --------------------------------------------
  {
    // Slightly deeper than a hemisphere so the band comes down to the brows.
    const crown = new THREE.SphereGeometry(1, 36, 13, 0, Math.PI * 2, 0, Math.PI * 0.56);
    crown.scale(0.19, 0.14, 0.197).translate(0, 0.229, -0.004);
    A.rigid(crown, 'head', C.cap);
    A.rigid(at(ellipsoid(0.014, 0.008, 0.014, 10, 6), 0, 0.367, -0.004), 'head', C.cap); // top button

    // Brim: a half-ellipse plate that starts inside the crown, arches down
    // strongly at the sides (that arch is what reads as "cap" from the
    // front) and tips down a little at the front without covering the eyes.
    const shape = new THREE.Shape();
    shape.moveTo(-0.155, 0);
    shape.absellipse(0, 0, 0.155, 0.2, Math.PI, 0, true);
    shape.lineTo(-0.155, 0);
    const brim = new THREE.ExtrudeGeometry(shape, {
      depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2, curveSegments: 28,
    });
    brim.rotateX(Math.PI / 2);
    const bp = brim.attributes.position;
    for (let i = 0; i < bp.count; i++) bp.setY(i, bp.getY(i) - 1.6 * bp.getX(i) ** 2);
    brim.computeVertexNormals();
    brim.rotateX(0.08).translate(0, 0.212, 0.095);
    A.rigid(brim, 'head', C.cap);
  }

  // ---- Hair ------------------------------------------------------------------
  // Hair under the cap: the upper part of a slightly larger head shell, with
  // the face cut out. Only the sides and back show below the cap.
  {
    const theta = Math.PI * 0.62;
    const shell = new THREE.SphereGeometry(1, 36, 18, 0, Math.PI * 2, 0, theta);
    shell.scale(HEAD_R.x * 1.07, HEAD_R.y * 1.05, HEAD_R.z * 1.08).translate(0, HEAD_CENTER.y + 0.005, -0.008);
    removeTriangles(shell, (c) => c.z > 0.03 && c.y < 0.3 && Math.abs(c.x) < 0.128);
    shell.computeVertexNormals();
    A.world(shell.translate(0, 1.18, 0), C.hair, () => [['head', 1]]);
  }

  // Long back hair, world space, blended head -> chest (see hairWeights).
  A.world(
    backHair(
      [
        { y: 1.42, cz: -0.01, rx: 0.176, rz: 0.18, A: Math.PI * 0.7, t: 0.045 },
        { y: 1.3, cz: -0.01, rx: 0.186, rz: 0.19, A: Math.PI * 0.66, t: 0.045 },
        { y: 1.2, cz: -0.025, rx: 0.178, rz: 0.175, A: Math.PI * 0.6, t: 0.04 },
        { y: 1.12, cz: -0.04, rx: 0.172, rz: 0.168, A: Math.PI * 0.45, t: 0.035 },
        { y: 1.04, cz: -0.04, rx: 0.176, rz: 0.172, A: Math.PI * 0.42, t: 0.035 },
        { y: 0.97, cz: -0.04, rx: 0.172, rz: 0.168, A: Math.PI * 0.36, t: 0.03 },
      ],
      { wave: 0.014 },
    ),
    C.hair,
    hairWeights,
  );

  // Face-framing strands: from the temples, past the cheeks, in front of the
  // shoulders, ending on the upper chest — the most recognisable hair shape
  // in the close front photo.
  for (const s of [1, -1]) {
    A.world(
      strand(
        [
          [s * 0.128, 1.42, 0.1],
          [s * 0.152, 1.3, 0.088],
          [s * 0.158, 1.19, 0.075],
          [s * 0.152, 1.09, 0.1],
          [s * 0.142, 0.99, 0.128],
        ],
        { width: 0.03, thickness: 0.012, outward: [s, 0, 0.6] },
      ),
      C.hair,
      hairWeights,
    );
    // A second, shorter layer behind it gives the layered look.
    A.world(
      strand(
        [
          [s * 0.15, 1.4, 0.06],
          [s * 0.172, 1.28, 0.045],
          [s * 0.172, 1.17, 0.035],
          [s * 0.165, 1.08, 0.04],
        ],
        { width: 0.032, thickness: 0.014, outward: [s, 0, 0.3] },
      ),
      C.hair,
      hairWeights,
    );
    // No bangs: under the brim they only showed as stray lines.
  }

  // ---- Hoodie ----------------------------------------------------------------
  {
    const torso = lathe(TORSO_PROFILE, 36).scale(1, 1, TORSO_DEPTH);
    A.world(torso, C.hoodie, torsoWeights);

    const hem = new THREE.TorusGeometry(0.174, 0.017, 8, 36).rotateX(Math.PI / 2).scale(1, 1, TORSO_DEPTH);
    A.world(at(hem, 0, 0.678, 0), C.hoodieRib, () => [['hips', 1]]);

    // Zip line up the centre front. The black top under the open zip was
    // tried as a patch at the neck but read as a dark blob, so it is left out.
    const zipPoints = [];
    for (let y = 0.67; y <= 1.09; y += 0.03) zipPoints.push(new THREE.Vector3(0, y, torsoFrontZ(y) + 0.002));
    const zip = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zipPoints), 16, 0.0045, 6);
    A.world(zip, C.zip, torsoWeights);

    // Hood, down: a soft roll around the back of the neck and a flat lump on
    // the upper back. Both sit inside the long hair.
    const arc = Math.PI * 1.0;
    const roll = new THREE.TorusGeometry(0.095, 0.036, 10, 28, arc);
    roll.rotateZ(-Math.PI / 2 - arc / 2).rotateX(Math.PI / 2).scale(1, 1, 0.85);
    A.world(at(roll, 0, 1.115, -0.012), C.hoodie, () => [['chest', 1]]);
    // Round off the two open ends of the roll.
    for (const a of [-Math.PI / 2 - arc / 2, -Math.PI / 2 + arc / 2]) {
      const end = ellipsoid(0.036, 0.036, 0.036, 12, 8);
      A.world(at(end, 0.095 * Math.cos(a), 1.115, 0.095 * Math.sin(a) * 0.85 - 0.012), C.hoodie, () => [['chest', 1]]);
    }
    A.world(at(ellipsoid(0.1, 0.075, 0.03), 0, 1.03, -0.122), C.hoodie, () => [['chest', 1]]);
  }

  // Sleeves and hands, per side.
  for (const s of ['L', 'R']) {
    A.rigid(at(ellipsoid(0.064, 0.064, 0.062), 0, -0.01, 0), `upperArm${s}`, C.hoodie);
    A.rigid(at(capsule(0.058, 0.17), 0, -0.12, 0), `upperArm${s}`, C.hoodie);
    A.rigid(at(capsule(0.054, 0.15), 0, -0.095, 0), `lowerArm${s}`, C.hoodie);
    A.rigid(at(new THREE.CylinderGeometry(0.043, 0.045, 0.032, 16), 0, -0.198, 0), `lowerArm${s}`, C.hoodieRib);
    A.rigid(at(ellipsoid(0.033, 0.05, 0.024), 0, -0.045, 0), `hand${s}`, C.skin);
    const thumb = ellipsoid(0.011, 0.022, 0.011, 10, 8).rotateX(-0.5);
    A.rigid(at(thumb, 0, -0.03, 0.024), `hand${s}`, C.skin);
  }

  // ---- Trousers and shoes ----------------------------------------------------
  A.rigid(at(ellipsoid(0.165, 0.1, 0.122), 0, -0.035, 0), 'hips', C.trousers);
  for (const s of ['L', 'R']) {
    A.rigid(at(capsule(0.09, 0.25), 0, -0.15, 0), `upperLeg${s}`, C.trousers);
    // Loose, wide leg that flares a little toward the ankle.
    A.rigid(
      lathe([[0, -0.29], [0.099, -0.29], [0.099, -0.27], [0.091, -0.15], [0.088, 0], [0.08, 0.035], [0, 0.035]], 24),
      `lowerLeg${s}`,
      C.trousers,
    );
    A.rigid(at(ellipsoid(0.052, 0.046, 0.104), 0, -0.035, 0.035), `foot${s}`, C.shoe);
    A.rigid(at(ellipsoid(0.057, 0.016, 0.112), 0, -0.064, 0.035), `foot${s}`, C.sole);
  }

  // ---- Assemble ----------------------------------------------------------------
  const geometry = A.build();
  const material = new THREE.MeshStandardMaterial({
    name: 'character',
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
  });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'body';
  mesh.morphTargetDictionary = { blink: 0 };
  mesh.morphTargetInfluences = [0];

  const group = new THREE.Group();
  group.name = 'Pattaraporn';
  group.add(root);
  group.add(mesh);
  group.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  return { group, mesh, bones, byName };
}
