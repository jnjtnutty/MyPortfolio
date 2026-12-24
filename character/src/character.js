// ==============================================================================
// Pattaraporn — the founder's Meshy chibi model, rigged in three.js
// ==============================================================================
//
// Who made what:
//   - Meshy (founder's task ca3fbb89-…, "chibi_figure_model") made the body
//     shape: head, hair, cap, clothes, hands and shoes, as one surface.
//   - The founder then had Meshy texture the same model; that texture gives
//     the colours. scripts/prepare-mesh.mjs worked out the body regions and
//     eye sockets from the source picture, and scripts/apply-texture.mjs moved
//     them onto the reduced textured mesh, flattened the cap logo and
//     repainted the cap navy (src/assets/chibi-textured.glb).
//   - This file builds everything else in code: the skeleton and skin
//     weights, and separate eyes that can follow the pointer and blink.
//
// Shading is smooth MeshStandardMaterial with the Meshy texture, no outline, as
// the founder asked. Meshy free-plan output is CC BY 4.0: see README.md.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBones } from './rig.js';
import baseUrl from './assets/chibi-textured.glb?url';

// Region numbers stored in the `_label` attribute by prepare-mesh.mjs.
const REGION = { skin: 0, hair: 1, cap: 2, top: 3, pants: 4, light: 5, shoe: 6, lip: 7 };

// ==============================================================================
// Eyes
// ==============================================================================
//
// Meshy's eyes are shallow dents in the face. They are replaced by:
//
//   - an opening cut out of the face mesh around each eye;
//   - the white of the eye (on the head), a thin shell just under the face;
//   - an iris (on the eye bone): a small disc on a large sphere centred on
//     the bone, so turning the bone slides the iris across the white;
//   - a mask (on the head) laid onto the face surface 0.7 mm above it: a copy
//     of the face texture underneath it, with an almond opening and the lash
//     line drawn on. It hides the jagged edge of the cut and never moves;
//   - a lid (on the head) between eyeball and mask, the shape of the opening.
//     It is squashed up under the upper lash line when open and stretched
//     down over the eye to blink (its y scale).
//
// Each eye has its own frame, turned outward by EYE_YAW to follow the curve
// of the face. In that frame +x is toward the ear, +y up, +z out of the face.
// Sizes come from the source picture: the eye opening is about 10.5 x 7.5 cm
// and the iris about 6 cm across, its centre nearer the nose than the
// opening's centre.

const EYE_RADIUS = 0.15; // eye centre to face: large, so the iris moves nearly flat along it
const EYE_RECESS = 0.003; // eye centre is EYE_RADIUS + this behind the face surface
const EYE_YAW = 0.37; // radians outward
const OPENING = { cx: 0.016, cy: 0.003, hw: 0.052, hh: 0.037 }; // relative to the iris centre
const CUT_GROW = 0.006; // the hole in the face is this much larger than the opening
const IRIS_R = 0.029;
const LID_OPEN = 0.02; // lid y scale when open: a sliver under the lash line
const LID_CLOSED = 1;

export const EYE_COLORS = {
  sclera: '#f6f0ec',
  irisDark: '#2a1a15',
  iris: '#5b3d31',
  irisLight: '#8d6b57',
  pupil: '#1d1311',
  lash: '#1b1311',
  skin: '#eab8a2', // replaced by the texture's average face colour at load
};

/**
 * A rectangular grid in the eye frame's x/y plane, w x h, with UVs mapping
 * the rectangle to 0..1 so canvas textures can be drawn in meters. `depth`
 * gives each point its z. `mirror` flips x for the right eye while keeping
 * the texture's inner/outer sides.
 */
function eyeGrid(w, h, depth, { mirror = false, x0 = -w / 2, y0 = -h / 2, segments = 24 } = {}) {
  const pos = [];
  const uv = [];
  const idx = [];
  const nx = segments;
  const ny = Math.max(4, Math.round(segments * (h / w)));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + (w * i) / nx;
      const y = y0 + (h * j) / ny;
      pos.push(mirror ? -x : x, y, depth(x, y));
      uv.push(i / nx, j / ny);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      if (mirror) idx.push(a, d, b, a, c, d);
      else idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const sphereDepth = (r) => (x, y) => Math.sqrt(Math.max(r * r - x * x - y * y, 0));

/** A canvas texture drawn in meters over a w x h patch (origin at the centre, +y up). */
function patchTexture(w, h, px, draw) {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((px * h) / w);
  const g = c.getContext('2d');
  const s = c.width / w;
  g.translate(c.width / 2, c.height / 2);
  g.scale(s, -s);
  draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // flipY stays at its default (true): the canvas is drawn +y up, and
  // flipping puts the canvas bottom at v = 0, the patch's lowest y.
  tex.anisotropy = 4;
  return tex;
}

// White of the eye: a static shell on the head, conformed to the face,
// cut to the opening (plus a margin) by vertex alpha.
const SCLERA = { w: 0.15, h: 0.11 };

// Iris: a small disc on the eye bone with a darker rim, a lighter lower
// half, the pupil and two highlights; transparent outside the iris circle.
const IRIS_PATCH = 2 * IRIS_R + 0.004;
function irisTexture() {
  return patchTexture(IRIS_PATCH, IRIS_PATCH, 256, (g) => {
    const grad = g.createRadialGradient(0, -0.008, 0.004, 0, 0, IRIS_R);
    grad.addColorStop(0, EYE_COLORS.irisLight);
    grad.addColorStop(0.55, EYE_COLORS.iris);
    grad.addColorStop(0.85, EYE_COLORS.irisDark);
    grad.addColorStop(1, EYE_COLORS.irisDark);
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(0, 0, IRIS_R * 0.92, IRIS_R, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = EYE_COLORS.pupil;
    g.beginPath();
    g.ellipse(0, 0.002, 0.0095, 0.0125, 0, 0, Math.PI * 2);
    g.fill();
    // Highlights sit toward the upper outer side, as in the picture.
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0.009, 0.012, 0.0055, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 0.6;
    g.beginPath();
    g.arc(-0.01, -0.012, 0.0022, 0, Math.PI * 2);
    g.fill();
  });
}

// Mask: skin with the almond opening (transparent, cut by alphaTest) and the
// lash line.
const MASK = { w: 0.24, h: 0.13 }; // wide enough to pass the outer lash flick
function openingPath(g) {
  const { cx, cy, hw, hh } = OPENING;
  const inner = [cx - hw, cy - 0.004];
  const outer = [cx + hw, cy + 0.008];
  g.beginPath();
  g.moveTo(...inner);
  // Upper lid: rises quickly from the inner corner, flatter toward the outer.
  g.bezierCurveTo(cx - hw * 0.7, cy + hh, cx + hw * 0.55, cy + hh + 0.004, ...outer);
  // Lower lid: a softer, shallower curve.
  g.bezierCurveTo(cx + hw * 0.65, cy - hh * 0.95, cx - hw * 0.6, cy - hh, ...inner);
  g.closePath();
}
// The skin under the lashes is copied from the body texture: `skinAt(x, y)`
// returns the face's texture colour [r, g, b] (0..255) at that point of the
// eye frame, or null off the face. It is sampled on a coarse grid (one ray
// per sample) and scaled up smoothly; the face texture itself is only about
// 600 px per metre, so a finer grid would add nothing.
const MASK_SKIN_PX = 160;
function maskTexture(skinAt) {
  const sw = MASK_SKIN_PX;
  const sh = Math.round((sw * MASK.h) / MASK.w);
  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sg = small.getContext('2d');
  const data = sg.createImageData(sw, sh);
  // Canvas pixels are sRGB, so read the hex directly (THREE.Color would linearize it).
  const fallback = [1, 3, 5].map((o) => parseInt(EYE_COLORS.skin.slice(o, o + 2), 16));
  // Meshy painted its own eyes (whites and lashes) a little larger than the
  // opening, so near the opening only skin-looking samples are kept: warm,
  // mid-bright and clearly redder than blue. The rest are refilled from the
  // skin around them, a sample per pass, so no painted white or lash
  // shows around the new eye.
  const cells = new Array(sw * sh);
  const isSkinLike = ([r, g, b]) => {
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return l > 0.45 && l < 0.93 && r - b > 30 && r >= g;
  };
  for (let j = 0; j < sh; j++) {
    for (let i = 0; i < sw; i++) {
      const x = -MASK.w / 2 + ((i + 0.5) / sw) * MASK.w;
      const y = MASK.h / 2 - ((j + 0.5) / sh) * MASK.h; // canvas rows run down, +y is up
      const c = skinAt(x, y);
      const nearEye = ((x - OPENING.cx) / (OPENING.hw + 0.025)) ** 2 + ((y - OPENING.cy) / (OPENING.hh + 0.02)) ** 2 < 1;
      cells[j * sw + i] = c && (!nearEye || isSkinLike(c)) ? c : null;
    }
  }
  const refilled = [];
  for (let pass = 0; pass < 40; pass++) {
    const fill = [];
    for (let k = 0; k < cells.length; k++) {
      if (cells[k]) continue;
      const i = k % sw, j = (k - i) / sw;
      const sum = [0, 0, 0];
      let n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj;
        const c = ii >= 0 && jj >= 0 && ii < sw && jj < sh ? cells[jj * sw + ii] : null;
        if (c) { sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; n++; }
      }
      if (n) fill.push([k, sum.map((v) => v / n)]);
    }
    if (!fill.length) break;
    for (const [k, c] of fill) { cells[k] = c; refilled.push(k); }
  }
  // The fill spreads along rows and columns, which leaves streaks; a few
  // blur passes over just the refilled samples even them out.
  for (let pass = 0; pass < 4; pass++) {
    const out = cells.slice();
    for (const k of refilled) {
      const i = k % sw, j = (k - i) / sw;
      const sum = [0, 0, 0];
      let n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        const c = ii >= 0 && jj >= 0 && ii < sw && jj < sh ? cells[jj * sw + ii] : null;
        if (c) { sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; n++; }
      }
      if (n) out[k] = sum.map((v) => v / n);
    }
    for (const k of refilled) cells[k] = out[k];
  }
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k] ?? fallback;
    data.data.set([c[0], c[1], c[2], 255], k * 4);
  }
  sg.putImageData(data, 0, 0);
  return patchTexture(MASK.w, MASK.h, 512, (g) => {
    // Undo the metre transform just to stretch the skin layer over the canvas.
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(small, 0, 0, g.canvas.width, g.canvas.height);
    g.restore();
    const { cx, cy, hw, hh } = OPENING;
    // Upper lash line: thick, with a flick past the outer corner.
    g.strokeStyle = EYE_COLORS.lash;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 0.0065;
    g.beginPath();
    g.moveTo(cx - hw - 0.002, cy - 0.002);
    g.bezierCurveTo(cx - hw * 0.7, cy + hh + 0.002, cx + hw * 0.55, cy + hh + 0.006, cx + hw + 0.002, cy + 0.01);
    g.lineTo(cx + hw + 0.012, cy + 0.02);
    g.stroke();
    // Thin, softer lower lash line along the outer third of the opening's
    // lower edge (the same curve as openingPath, sampled from the outer corner).
    g.strokeStyle = '#4a342d';
    g.lineWidth = 0.0013;
    g.beginPath();
    const p0 = [cx + hw, cy + 0.008];
    const p1 = [cx + hw * 0.65, cy - hh * 0.95];
    const p2 = [cx - hw * 0.6, cy - hh];
    const p3 = [cx - hw, cy - 0.004];
    for (let t = 0; t <= 0.4; t += 0.02) {
      const u = 1 - t;
      const bx = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
      const by = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
      if (t === 0) g.moveTo(bx, by - 0.0006);
      else g.lineTo(bx, by - 0.0006);
    }
    g.stroke();
    // Cut the opening.
    g.globalCompositeOperation = 'destination-out';
    openingPath(g);
    g.fill();
  });
}

/** World <-> eye-frame helpers for one side. Frame origin is the eye centre. */
function eyeFrame(centre, side) {
  const sign = side === 'L' ? 1 : -1;
  const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sign * EYE_YAW);
  const inv = rot.clone().invert();
  return {
    sign,
    rot,
    /** World point -> frame coordinates with +x toward the ear on both sides. */
    toLocal(p) {
      const v = p.clone().sub(centre).applyQuaternion(inv);
      v.x *= sign;
      return v;
    },
    /** Frame (x toward the ear) -> world point. */
    toWorld(x, y, z) {
      return new THREE.Vector3(x * sign, y, z).applyQuaternion(rot).add(centre);
    },
  };
}

const insideCut = (x, y) => ((x - OPENING.cx) / (OPENING.hw + CUT_GROW)) ** 2 + ((y - OPENING.cy) / (OPENING.hh + CUT_GROW)) ** 2 < 1;

/**
 * Cut the eye openings out of the face and build the eye parts. `faceZ(side,
 * x, y)` gives the face surface depth in that eye's frame. Mutates the body
 * geometry's index.
 */
function buildEyes(byName, world, geometry, centres, lidMaterial, bodyMap) {
  const frames = { L: eyeFrame(centres.L, 'L'), R: eyeFrame(centres.R, 'R') };

  // ---- Face depth in each eye frame, by casting rays at the face -------------
  // Face triangles = triangles near the eyes with at least two skin corners.
  // Bang strands in front of the face are hair and do not count; triangles
  // along the hairline do, so the mask also covers the cut there.
  const pos = geometry.attributes.position;
  const label = geometry.attributes._label;
  const index = geometry.index.array;
  const isSkin = (v) => Math.round(label.getX(v)) === REGION.skin;
  const isFaceTri = (vs) => vs.filter(isSkin).length >= 2
    && vs.every((v) => pos.getY(v) > 0.74 && pos.getY(v) < 0.96 && pos.getZ(v) > 0);
  const faceTris = [];
  const faceUVs = [];
  const uvAttr = geometry.attributes.uv;
  for (let t = 0; t < index.length; t += 3) {
    const vs = [index[t], index[t + 1], index[t + 2]];
    if (!isFaceTri(vs)) continue;
    for (const v of vs) {
      faceTris.push(pos.getX(v), pos.getY(v), pos.getZ(v));
      faceUVs.push(uvAttr.getX(v), uvAttr.getY(v));
    }
  }
  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.Float32BufferAttribute(faceTris, 3));
  faceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(faceUVs, 2));
  const face = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  face.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const faceHit = (side, x, y) => {
    const f = frames[side];
    const from = f.toWorld(x, y, 0.5);
    const dir = f.toWorld(0, 0, -1).sub(f.toWorld(0, 0, 0)).normalize();
    ray.set(from, dir);
    return ray.intersectObject(face, false)[0] ?? null;
  };
  const faceZ = (side, x, y) => {
    const hit = faceHit(side, x, y);
    return hit ? frames[side].toLocal(hit.point).z : null;
  };
  // Body texture pixels, for copying the face colour onto the masks. glTF
  // UVs have v = 0 at the top of the image (the loader sets flipY = false).
  const bodyImage = bodyMap.image;
  const pixels = (() => {
    const c = document.createElement('canvas');
    c.width = bodyImage.width;
    c.height = bodyImage.height;
    const g = c.getContext('2d');
    g.drawImage(bodyImage, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  })();
  const skinAt = (side) => (x, y) => {
    const hit = faceHit(side, x, y);
    if (!hit) return null;
    const px = Math.min(pixels.width - 1, Math.max(0, Math.floor(hit.uv.x * pixels.width)));
    const py = Math.min(pixels.height - 1, Math.max(0, Math.floor(hit.uv.y * pixels.height)));
    const o = (py * pixels.width + px) * 4;
    return [pixels.data[o], pixels.data[o + 1], pixels.data[o + 2]];
  };

  // ---- Cut the openings --------------------------------------------------------
  // Only face triangles are cut, so the mask (laid on those same triangles)
  // always covers the edge of the hole.
  const keep = [];
  const local = new THREE.Vector3();
  for (let t = 0; t < index.length; t += 3) {
    let cut = false;
    const vs = [index[t], index[t + 1], index[t + 2]];
    for (let k = 0; k < 3 && !cut && isFaceTri(vs); k++) {
      const v = vs[k];
      local.fromBufferAttribute(pos, v);
      for (const side of ['L', 'R']) {
        const l = frames[side].toLocal(local);
        if (l.z > EYE_RADIUS * 0.8 && insideCut(l.x, l.y)) cut = true;
      }
    }
    if (!cut) keep.push(index[t], index[t + 1], index[t + 2]);
  }
  geometry.setIndex(keep);

  // ---- Eye parts ---------------------------------------------------------------
  const scleraMat = new THREE.MeshStandardMaterial({
    name: 'sclera', color: EYE_COLORS.sclera, vertexColors: true, roughness: 0.35, metalness: 0, alphaTest: 0.5,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    name: 'iris', map: irisTexture(), roughness: 0.3, metalness: 0, alphaTest: 0.5,
  });
  const lids = {};
  for (const side of ['L', 'R']) {
    const mirror = side === 'R';
    const yaw = frames[side].sign * EYE_YAW;

    // Iris: a disc on a sphere centred on the eye bone, so turning the bone
    // slides it along that same sphere. Its radius is the largest for which
    // the sphere stays 0.5 mm under the face everywhere the iris can reach
    // at the gaze limits (src/limits.js), so it can never poke out.
    let irisR = EYE_RADIUS + 0.01;
    for (let x = -0.05; x <= 0.05; x += 0.004) {
      for (let y = -0.045; y <= 0.045; y += 0.004) {
        if ((x / 0.05) ** 2 + (y / 0.045) ** 2 > 1) continue;
        const f = faceZ(side, x, y);
        if (f !== null) irisR = Math.min(irisR, Math.hypot(f - 0.0005, x, y));
      }
    }
    const irisSphere = sphereDepth(irisR);
    const iris = new THREE.Mesh(eyeGrid(IRIS_PATCH, IRIS_PATCH, irisSphere, { mirror, segments: 12 }), irisMat);
    iris.name = `iris${side}`;
    iris.rotation.y = yaw;
    byName[`eye${side}`].add(iris);

    // The white of the eye stays on the head: 1.5 mm under the face and
    // 0.8 mm under the iris sphere. Cut to the opening plus 1 cm, and to the
    // face, so it never shows past the cheek or through gaps between strands.
    const scleraDepth = (x, y) => {
      const f = faceZ(side, x, y); // depth() gets frame x (toward the ear), not the mirrored position
      const under = irisSphere(x, y) - 0.0008;
      return f === null ? under - 0.01 : Math.min(f - 0.0015, under);
    };
    const scleraGeo = eyeGrid(SCLERA.w, SCLERA.h, scleraDepth, { mirror, x0: OPENING.cx - SCLERA.w / 2, segments: 30 });
    const sp = scleraGeo.attributes.position;
    const scleraAlpha = [];
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i) * (mirror ? -1 : 1);
      const y = sp.getY(i);
      const near = ((x - OPENING.cx) / (OPENING.hw + 0.01)) ** 2 + ((y - OPENING.cy) / (OPENING.hh + 0.01)) ** 2 < 1;
      scleraAlpha.push(1, 1, 1, near && faceZ(side, x, y) !== null ? 1 : 0);
    }
    scleraGeo.setAttribute('color', new THREE.Float32BufferAttribute(scleraAlpha, 4));
    const sclera = new THREE.Mesh(scleraGeo, scleraMat);
    sclera.name = `sclera${side}`;

    // Mask and lid hang off the head at the same centre, so gaze never moves them.
    const socket = new THREE.Object3D();
    socket.name = `eyeSocket${side}`;
    socket.position.copy(world[`eye${side}`]).sub(world.head);
    socket.rotation.y = yaw;
    byName.head.add(socket);
    socket.add(sclera);

    // The mask follows the face: each grid point is dropped onto the skin
    // along the eye's axis and lifted 0.7 mm. Points that miss the skin (under
    // the hair at the outer edge) take the depth of the nearest point that hit
    // and are made transparent below.
    const maskGeo = eyeGrid(MASK.w, MASK.h, () => 0, { mirror, segments: 40 });
    const mp = maskGeo.attributes.position;
    const hits = [];
    for (let i = 0; i < mp.count; i++) {
      const x = mp.getX(i) * (mirror ? -1 : 1);
      const z = faceZ(side, x, mp.getY(i));
      hits.push(z);
    }
    for (let i = 0; i < mp.count; i++) {
      let z = hits[i];
      if (z === null) {
        let best = Infinity;
        for (let j = 0; j < mp.count; j++) {
          if (hits[j] === null) continue;
          const d = (mp.getX(i) - mp.getX(j)) ** 2 + (mp.getY(i) - mp.getY(j)) ** 2;
          if (d < best) { best = d; z = hits[j] - 0.003; }
        }
      } else {
        z += 0.0007;
      }
      mp.setZ(i, z);
    }
    maskGeo.computeVertexNormals();
    // Where the ray missed the skin, the mask would hang in front of the
    // hair: make it fully transparent there (vertex alpha, cut by alphaTest).
    const maskAlpha = [];
    for (let i = 0; i < mp.count; i++) maskAlpha.push(1, 1, 1, hits[i] === null ? 0 : 1);
    maskGeo.setAttribute('color', new THREE.Float32BufferAttribute(maskAlpha, 4));
    // One mask material per eye: each copies the skin around its own eye.
    const maskMat = new THREE.MeshStandardMaterial({
      name: `eyeMask${side}`, map: maskTexture(skinAt(side)), vertexColors: true, roughness: 0.7, metalness: 0, alphaTest: 0.5,
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.name = `eyeMask${side}`;
    socket.add(mask);

    // Lid: covers the opening's bounding box, hung from a pivot 3 mm above
    // the opening's top so that, squashed (open), it hides under the lash
    // line. Its depth is the deepest face point in its column minus 1 mm, so
    // at any squash it stays under the mask, but never below the eyeball.
    // A dark lash band runs along its lower edge (vertex colours).
    const lidTop = OPENING.cy + OPENING.hh + 0.003;
    const lidBottom = OPENING.cy - OPENING.hh - 0.004;
    const lidX0 = OPENING.cx - OPENING.hw - 0.004;
    const lidW = 2 * OPENING.hw + 0.008;
    const columnMin = (x) => {
      let m = Infinity;
      for (let y = lidBottom; y <= lidTop; y += 0.004) {
        const z = faceZ(side, x, y);
        if (z !== null) m = Math.min(m, z);
      }
      return m;
    };
    // Closed, the lid must cover the iris wherever it is; it must also stay
    // under the mask (just above the face) at any squash.
    const lidDepth = (x, y) => {
      const m = columnMin(x);
      return Math.min(m + 0.0003, Math.max(m - 0.0006, irisSphere(x, y + lidTop) + 0.0006));
    };
    const lidGeo = eyeGrid(lidW, lidTop - lidBottom, lidDepth, { mirror, x0: lidX0, y0: lidBottom - lidTop, segments: 20 });
    const lidColors = [];
    const skin = new THREE.Color(EYE_COLORS.skin);
    const lash = new THREE.Color(EYE_COLORS.lash);
    const lp = lidGeo.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const c = lp.getY(i) < lidBottom - lidTop + 0.005 ? lash : skin;
      lidColors.push(c.r, c.g, c.b);
    }
    lidGeo.setAttribute('color', new THREE.Float32BufferAttribute(lidColors, 3));
    const lid = new THREE.Mesh(lidGeo, lidMaterial);
    lid.name = `lid${side}`;
    lid.position.y = lidTop;
    lid.scale.y = LID_OPEN;
    socket.add(lid);
    lids[side] = lid;
  }
  faceGeo.dispose();
  return lids;
}

// ==============================================================================
// Skin weights
// ==============================================================================
//
// Each bone is a capsule (segment + radius). A vertex is weighted to the
// capsules it is nearest to, measured in radii, among the bones its region
// allows: trousers never follow an arm, the bag never follows a hand, and
// hair and cap follow the head. Long hair below the chin blends from head to
// chest, so the ends do not swing through the shoulders when the head turns.

function capsules(world) {
  const v = (name) => world[name];
  const offset = (name, dx, dy, dz) => world[name].clone().add(new THREE.Vector3(dx, dy, dz));
  const list = [
    ['head', v('head'), offset('head', 0, 0.42, 0), 0.22],
    ['neck', v('neck'), v('head'), 0.06],
    ['chest', v('chest'), v('neck'), 0.14],
    ['spine', v('spine'), v('chest'), 0.14],
    ['hips', v('hips'), v('spine'), 0.15],
  ];
  for (const s of ['L', 'R']) {
    list.push(
      [`shoulder${s}`, v(`shoulder${s}`), v(`upperArm${s}`), 0.06],
      [`upperArm${s}`, v(`upperArm${s}`), v(`lowerArm${s}`), 0.045],
      [`lowerArm${s}`, v(`lowerArm${s}`), v(`hand${s}`), 0.042],
      [`hand${s}`, v(`hand${s}`), offset(`hand${s}`, 0, -0.07, 0), 0.045],
      [`upperLeg${s}`, v(`upperLeg${s}`), v(`lowerLeg${s}`), 0.085],
      [`lowerLeg${s}`, v(`lowerLeg${s}`), v(`foot${s}`), 0.075],
      [`foot${s}`, v(`foot${s}`), offset(`foot${s}`, 0, -0.06, 0.08), 0.07],
    );
  }
  return list.map(([name, a, b, r]) => ({ name, a, b, r }));
}

const TORSO = ['hips', 'spine', 'chest', 'neck'];
const ARM = ['shoulder', 'upperArm', 'lowerArm', 'hand'];
const LEG = ['upperLeg', 'lowerLeg', 'foot'];

// Below the armpit the arms hang against the body. Measured on the source
// picture, the gap between the side of the top and the inside of the sleeve
// is at |x| = 0.125 m from the hem up to the armpit (0.53 m): outside that
// line is arm, inside is body.
const ARM_SPLIT_X = 0.125;
const ARMPIT_Y = 0.53;

function allowedBones(region, x, y) {
  const side = (parts, s) => parts.map((p) => p + s);
  const arms = [...(x > 0.08 ? side(ARM, 'L') : []), ...(x < -0.08 ? side(ARM, 'R') : [])];
  if ((region === REGION.top || region === REGION.skin) && y < ARMPIT_Y && y > 0.25) {
    return Math.abs(x) > ARM_SPLIT_X ? arms : TORSO;
  }
  const legs = [...(x > -0.03 ? side(LEG, 'L') : []), ...(x < 0.03 ? side(LEG, 'R') : [])];
  switch (region) {
    case REGION.pants: return ['hips', 'spine', ...legs];
    case REGION.shoe: return legs;
    case REGION.light: return y < 0.12 ? legs : ['hips', 'spine', ...legs]; // soles, bag, cords
    case REGION.top: return y < 0.25 ? ['hips', ...legs] : [...TORSO, ...arms]; // below 0.25 m: the straps on the trousers
    default: // skin: neck and hands (fists hang to 0.25 m)
      return y < 0.25 ? arms : [...TORSO, 'head', ...arms];
  }
}

function computeSkinWeights(geometry, bones, world) {
  const caps = capsules(world);
  const capByName = Object.fromEntries(caps.map((c) => [c.name, c]));
  const boneIndex = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const pos = geometry.attributes.position;
  const label = geometry.attributes._label;
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  const p = new THREE.Vector3();
  const seg = new THREE.Line3();
  const closest = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const region = Math.round(label.getX(i));
    let weights;

    if (region === REGION.hair || region === REGION.cap || region === REGION.lip || (region === REGION.skin && p.y > 0.66)) {
      // Head parts. Hair below the chin hands over to the chest.
      const t = THREE.MathUtils.clamp((p.y - 0.5) / 0.18, 0, 1);
      weights = t >= 1 ? [['head', 1]] : [['head', t], ['chest', 1 - t]];
    } else {
      const scored = allowedBones(region, p.x, p.y).map((name) => {
        const c = capByName[name];
        seg.set(c.a, c.b).closestPointToPoint(p, true, closest);
        return [name, Math.max(closest.distanceTo(p) / c.r, 0.05)];
      }).sort((a, b) => a[1] - b[1]).slice(0, 3);
      // Inverse-distance falloff, steep so joints blend only near the joint.
      // The wide cargo trousers get a softer blend between hips and thighs,
      // so sitting bends them instead of folding them at the hip line.
      const power = region === REGION.pants ? 3 : 6;
      weights = scored.map(([name, s]) => [name, s ** -power]);
    }

    let total = weights.reduce((a, [, w]) => a + w, 0);
    weights = weights.map(([n, w]) => [n, w / total]).filter(([, w]) => w > 0.04);
    total = weights.reduce((a, [, w]) => a + w, 0);
    weights.forEach(([name, w], k) => {
      skinIndex[i * 4 + k] = boneIndex[name];
      skinWeight[i * 4 + k] = w / total;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
}

// ==============================================================================
// Free the hands
// ==============================================================================
//
// Meshy fused the hands and forearms to the trousers and the bag wherever
// they touched. Those bridging triangles stretch into long ribbons when the
// hands move (wave, sit), so below 0.48 m (the elbow) a triangle whose corners disagree
// about following an arm (one mostly arm, another mostly not) is removed.
// The gaps face the body and are hidden in the rest pose. Higher up, the
// inside of the upper arm stays joined to the side of the body: removing
// those triangles left visible notches at rest, so the wave raises the arm
// mostly forward to keep that underarm stretch small.

const HAND_FREE_Y = 0.48;

function freeHands(geometry, bones) {
  const armBones = new Set(bones.map((b, i) => (/^(upperArm|lowerArm|hand)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const idx = geometry.attributes.skinIndex;
  const wgt = geometry.attributes.skinWeight;
  const pos = geometry.attributes.position;
  const armWeight = (v) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (armBones.has(idx.getComponent(v, k))) w += wgt.getComponent(v, k);
    return w;
  };
  const index = geometry.index.array;
  const keep = [];
  for (let t = 0; t < index.length; t += 3) {
    const vs = [index[t], index[t + 1], index[t + 2]];
    const ws = vs.map(armWeight);
    const top = Math.max(...vs.map((v) => pos.getY(v)));
    if (top < HAND_FREE_Y && Math.max(...ws) > 0.7 && Math.min(...ws) < 0.3) continue;
    keep.push(...vs);
  }
  geometry.setIndex(keep);
}

// ==============================================================================
// Build
// ==============================================================================

/**
 * Load the prepared mesh, rig it and add the eyes. Returns
 * { group, mesh, bones, byName, lids }. The region attribute `_label` is
 * still on mesh.geometry; export-page.js removes it before export.
 */
export async function buildCharacter() {
  const gltf = await new GLTFLoader().loadAsync(baseUrl);
  let source;
  gltf.scene.traverse((o) => { if (o.isMesh) source = o; });
  const geometry = source.geometry;
  const { eyeSockets, skinColor } = gltf.scene.userData;
  if (skinColor) EYE_COLORS.skin = skinColor; // lids and mask fallback match the textured face
  const bodyMap = source.material.map;

  // Eye centres: the iris centres found on the picture, made symmetric,
  // then pushed back along the outward-turned eye axis by the shell radius
  // plus the recess.
  const ex = (eyeSockets.eyeL[0] - eyeSockets.eyeR[0]) / 2;
  const ey = (eyeSockets.eyeL[1] + eyeSockets.eyeR[1]) / 2;
  const ez = (eyeSockets.eyeL[2] + eyeSockets.eyeR[2]) / 2 - EYE_RECESS;
  const back = EYE_RADIUS;
  const eyeCentre = (sx) => [sx * (ex - back * Math.sin(EYE_YAW)), ey, ez - back * Math.cos(EYE_YAW)];

  const { root, bones, byName, world } = createBones({ eyeL: eyeCentre(1), eyeR: eyeCentre(-1) });

  computeSkinWeights(geometry, bones, world);
  freeHands(geometry, bones);
  // Double-sided, so the gaps left by freeHands() and any thin fold show
  // cloth, not the background.
  const material = new THREE.MeshStandardMaterial({ name: 'body', map: bodyMap, roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
  // The exporter re-encodes textures; JPEG keeps the photo-like atlas small.
  bodyMap.userData.mimeType = 'image/jpeg';
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'body';
  mesh.add(root);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false; // the sit clip moves the body well outside its bind-pose bounds

  const lidMaterial = new THREE.MeshStandardMaterial({ name: 'lid', vertexColors: true, roughness: 0.7, metalness: 0 });
  const lids = buildEyes(byName, world, geometry, { L: world.eyeL, R: world.eyeR }, lidMaterial, bodyMap);

  const group = new THREE.Group();
  group.name = 'pattaraporn';
  group.add(mesh);
  return { group, mesh, bones, byName, lids };
}

export const LID_SCALE = { open: LID_OPEN, closed: LID_CLOSED };
