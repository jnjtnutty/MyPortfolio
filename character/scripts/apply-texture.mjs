// ==============================================================================
// Move the rig-ready mesh onto the founder's TEXTURED Meshy model
// ==============================================================================
//
//   npm run apply-texture -- <meshy-textured.glb> [labels.glb]
//   CAP=texture npm run apply-texture -- ...   (keep Meshy's cap exactly)
//
// The founder later textured the same Meshy model (same 2.07 M triangle
// shape, plus a 2048 px colour atlas) and asked to use that version. The
// texture replaces the flat region colours that prepare-mesh.mjs painted from
// the source picture, but the rig still needs everything else prepare-mesh
// worked out: which region each vertex belongs to (hair follows the head,
// sleeves follow the arms) and where the eye sockets are.
//
// So the pipeline is now two steps:
//   1. prepare-mesh.mjs  untextured model + picture -> build/chibi-labels.glb
//   2. this script       textured model + labels    -> src/assets/chibi-textured.glb
//
// What this does, in order:
//   1. Reduce the textured mesh, keeping its UVs, with the face much denser
//      than the rest (the founder found the evenly reduced face looked
//      weird: at 45k triangles overall the face had about 6.5k, too few to
//      carry the texture without smearing the mouth, nose and cheeks).
//      UV seams split vertices, so the same point can appear several times;
//      shape edits and normals below work on "points" (unique positions) and
//      are copied to every split copy, so the seams cannot crack open.
//   2. Put it in character space exactly as prepare-mesh does (1.20 m tall,
//      feet at y = 0, centred, facing +Z).
//   3. Copy each vertex's region from the nearest vertex of labels.glb. Both
//      meshes come from the same Meshy shape, so they overlap to within the
//      reduction error (a few millimetres).
//   4. Cap (the founder chose the texture's own black cap). CAP=plain, the
//      default, keeps that black but removes the "NY" logo: the raised
//      letters are flattened and logo-bright strokes are painted with the
//      cap's own black. CAP=texture leaves Meshy's cap, logo included,
//      exactly as it is.
//   6. Shrink the texture to 1024 px and store it as JPEG.
//
// Both inputs stay OUTSIDE the repository: the Meshy download is the
// founder's original, and labels.glb is a build product (build/ is ignored).

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [texturedPath, labelsArg] = process.argv.slice(2);
if (!texturedPath) {
  console.error('usage: node scripts/apply-texture.mjs <meshy-textured.glb> [labels.glb]');
  process.exit(1);
}
const labelsPath = labelsArg ?? path.join(root, 'build/chibi-labels.glb');
const OUT = path.join(root, 'src/assets/chibi-textured.glb');

// Triangle budget. FACE = the front of the head (y 0.62..0.98 m, z > 0):
// face down to the chin, bangs, brows and the front of the cap's underside.
// The rest (body, clothes, back of the head) gets the same number again.
// How strongly the reduction keeps texture coordinates in place. Positions are
// normalised to the mesh size by meshoptimizer but UVs are not, and a face
// triangle spans only ~0.002 of the texture, so a weak weight let the painted
// face swim and seams open into light blotches.
const UV_WEIGHT = Number(process.env.UV_WEIGHT ?? 8);
const FACE_TRIANGLES = 45000;
const BODY_TRIANGLES = 40000;
const inFace = (y, z) => y > 0.62 && y < 0.98 && z > 0;
const TEXTURE_SIZE = 1024;
const CAP_MODE = process.env.CAP ?? 'plain';
if (!['plain', 'texture'].includes(CAP_MODE)) throw new Error(`CAP must be plain or texture, not ${CAP_MODE}`);

// ==============================================================================
// 1. Load and reduce, keeping UVs
// ==============================================================================

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const src = await io.read(texturedPath);
const srcPrim = src.getRoot().listMeshes()[0].listPrimitives()[0];
const atlas = srcPrim.getMaterial().getBaseColorTexture();
if (!atlas) throw new Error('the textured model has no base colour texture');
await MeshoptSimplifier.ready;
await src.transform(weld());
const prim = src.getRoot().listMeshes()[0].listPrimitives()[0];
let pos, uv, index;
{
  const fullPos = prim.getAttribute('POSITION').getArray();
  const fullUV = prim.getAttribute('TEXCOORD_0').getArray();
  const fullIndex = Uint32Array.from(prim.getIndices().getArray());
  const n = fullPos.length / 3;

  // Classify each source triangle by its centre in character space (the
  // same mapping as section 2, computed here from the full mesh's bounds).
  let minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minY = Math.min(minY, fullPos[i * 3 + 1]); maxY = Math.max(maxY, fullPos[i * 3 + 1]);
    minZ = Math.min(minZ, fullPos[i * 3 + 2]); maxZ = Math.max(maxZ, fullPos[i * 3 + 2]);
  }
  const sc = 1.2 / (maxY - minY), cz = (minZ + maxZ) / 2;
  const faceTris = [], bodyTris = [];
  const usedBy = new Uint8Array(n); // bit 1 = face, bit 2 = body
  for (let t = 0; t < fullIndex.length; t += 3) {
    const a = fullIndex[t], b = fullIndex[t + 1], c = fullIndex[t + 2];
    const y = ((fullPos[a * 3 + 1] + fullPos[b * 3 + 1] + fullPos[c * 3 + 1]) / 3 - minY) * sc;
    const z = ((fullPos[a * 3 + 2] + fullPos[b * 3 + 2] + fullPos[c * 3 + 2]) / 3 - cz) * sc;
    const face = inFace(y, z);
    (face ? faceTris : bodyTris).push(a, b, c);
    for (const v of [a, b, c]) usedBy[v] |= face ? 1 : 2;
  }
  // The two parts are reduced separately at different densities. Vertices on
  // the line between them are locked, so both sides keep exactly the same
  // edge and the mesh stays closed there.
  const lock = new Uint8Array(n);
  for (let i = 0; i < n; i++) lock[i] = usedBy[i] === 3 ? 1 : 0;
  const reduce = (tris, target) => {
    const idx = Uint32Array.from(tris);
    // UVs count toward the error, so texture detail is kept along with shape.
    const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, fullPos, 3, fullUV, 2, [UV_WEIGHT, UV_WEIGHT], lock, target * 3, 0.05, []);
    return out;
  };
  const faceOut = reduce(faceTris, FACE_TRIANGLES);
  const bodyOut = reduce(bodyTris, BODY_TRIANGLES);
  console.log(`reduce: face ${faceTris.length / 3} -> ${faceOut.length / 3}, body ${bodyTris.length / 3} -> ${bodyOut.length / 3}`);

  // Keep only the vertices still used, in first-use order.
  const remap = new Int32Array(n).fill(-1);
  const keptPos = [], keptUV = [], keptIndex = [];
  for (const v of [...faceOut, ...bodyOut]) {
    if (remap[v] < 0) {
      remap[v] = keptPos.length / 3;
      keptPos.push(fullPos[v * 3], fullPos[v * 3 + 1], fullPos[v * 3 + 2]);
      keptUV.push(fullUV[v * 2], fullUV[v * 2 + 1]);
    }
    keptIndex.push(remap[v]);
  }
  pos = Float32Array.from(keptPos);
  uv = Float32Array.from(keptUV);
  index = Uint32Array.from(keptIndex);
}
const V = pos.length / 3;
const T = index.length / 3;

// ==============================================================================
// 2. Character space (same rule as prepare-mesh.mjs)
// ==============================================================================

{
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < V; i++) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], pos[i * 3 + k]);
    max[k] = Math.max(max[k], pos[i * 3 + k]);
  }
  const height = 1.2;
  const s = height / (max[1] - min[1]);
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  for (let i = 0; i < V; i++) {
    pos[i * 3] = (pos[i * 3] - cx) * s;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - min[1]) * s;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - cz) * s;
  }
}

// Points: one id per unique position, so UV-seam copies move together.
const pointOf = new Int32Array(V);
const points = []; // point id -> first vertex
{
  const seen = new Map();
  for (let i = 0; i < V; i++) {
    const key = `${pos[i * 3].toFixed(6)},${pos[i * 3 + 1].toFixed(6)},${pos[i * 3 + 2].toFixed(6)}`;
    let p = seen.get(key);
    if (p === undefined) { p = points.length; points.push(i); seen.set(key, p); }
    pointOf[i] = p;
  }
}
const P = points.length;
const copiesOf = Array.from({ length: P }, () => []);
for (let i = 0; i < V; i++) copiesOf[pointOf[i]].push(i);
const px = (p) => pos[points[p] * 3], py = (p) => pos[points[p] * 3 + 1], pz = (p) => pos[points[p] * 3 + 2];
const setPoint = (p, x, y, z) => { for (const i of copiesOf[p]) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; } };

// ==============================================================================
// 3. Regions from labels.glb (nearest vertex)
// ==============================================================================

const labelsDoc = await io.read(labelsPath);
const lPrim = labelsDoc.getRoot().listMeshes()[0].listPrimitives()[0];
const lPos = lPrim.getAttribute('POSITION').getArray();
const lLabel = lPrim.getAttribute('_LABEL').getArray();
const lExtras = labelsDoc.getRoot().listScenes()[0].getExtras();
const REGIONS = lExtras.regions;
const R = Object.fromEntries(REGIONS.map((r, i) => [r, i]));

// A 1 cm grid makes the nearest-vertex search cheap.
const CELL = 0.01;
const grid = new Map();
for (let j = 0; j < lPos.length / 3; j++) {
  const k = `${Math.floor(lPos[j * 3] / CELL)},${Math.floor(lPos[j * 3 + 1] / CELL)},${Math.floor(lPos[j * 3 + 2] / CELL)}`;
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(j);
}
const label = new Float32Array(V);
let farthest = 0;
for (let p = 0; p < P; p++) {
  const x = px(p), y = py(p), z = pz(p);
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
  let best = -1, bestD = Infinity;
  // Widen the search until something is found, then look one ring further.
  for (let r = 1, stop = 6; r <= stop; r++) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
      for (const j of grid.get(`${cx + a},${cy + b},${cz + c}`) ?? []) {
        const d = (lPos[j * 3] - x) ** 2 + (lPos[j * 3 + 1] - y) ** 2 + (lPos[j * 3 + 2] - z) ** 2;
        if (d < bestD) { bestD = d; best = j; }
      }
    }
    if (best >= 0 && stop === 6) stop = r + 1;
  }
  farthest = Math.max(farthest, Math.sqrt(bestD));
  for (const i of copiesOf[p]) label[i] = lLabel[best];
}

// ==============================================================================
// 4. Flatten the raised cap logo
// ==============================================================================
//
// labels.glb already has the logo pressed flat (prepare-mesh fitted the cap
// front there with a few hundred ring vertices). At the reduced density of
// this mesh too few points surround the logo for a good fit of its own, so
// instead every front point inside the logo box is moved to the closest
// point of labels.glb's flattened surface. The logo box is in model metres
// (measured on the source picture as pixels 452..564 x 104..182).

// Points snapped below keep the flattened surface's own smooth normal: the
// normals recomputed from this mesh's triangles would show their facets as
// a faint ghost of the letters.
const snappedNormal = new Map();
const LOGO = { x0: -0.0773, x1: 0.0787, y0: 1.0928, y1: 1.2014 };
const inLogo = (x, y, z, m) => z > 0.05 && x > LOGO.x0 - m && x < LOGO.x1 + m && y > LOGO.y0 - m && y < LOGO.y1 + m;
if (CAP_MODE === 'plain') {
  // Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5).
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const madd = (a, b, t) => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
  function closest(p, a, b, c) {
    const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
    const d1 = dot(ab, ap), d2 = dot(ac, ap);
    if (d1 <= 0 && d2 <= 0) return a;
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) return b;
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) return madd(a, ab, d1 / (d1 - d3));
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
    if (d6 >= 0 && d5 <= d6) return c;
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) return madd(a, ac, d2 / (d2 - d6));
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return madd(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    const denom = 1 / (va + vb + vc);
    return madd(madd(a, ab, vb * denom), ac, vc * denom);
  }
  const lIndex = lPrim.getIndices().getArray();
  const lNormal = lPrim.getAttribute('NORMAL').getArray();
  const lp = (j) => [lPos[j * 3], lPos[j * 3 + 1], lPos[j * 3 + 2]];
  const ln = (j) => [lNormal[j * 3], lNormal[j * 3 + 1], lNormal[j * 3 + 2]];
  const candidates = [];
  for (let t = 0; t < lIndex.length; t += 3) {
    const ids = [lIndex[t], lIndex[t + 1], lIndex[t + 2]];
    const tri = ids.map(lp);
    if (tri.every((v) => inLogo(v[0], v[1], v[2], 0.03))) candidates.push([...tri, ids]);
  }
  let moved = 0, maxMove = 0;
  for (let p = 0; p < P; p++) {
    if (!inLogo(px(p), py(p), pz(p), 0.006)) continue;
    const q = [px(p), py(p), pz(p)];
    let best = null, bestD = Infinity, bestTri = null;
    for (const cand of candidates) {
      const cpt = closest(q, cand[0], cand[1], cand[2]);
      const d = dot(sub(cpt, q), sub(cpt, q));
      if (d < bestD) { bestD = d; best = cpt; bestTri = cand; }
    }
    if (!best) continue;
    setPoint(p, ...best);
    // Normal: the triangle's vertex normals, weighted by closeness.
    const nrm = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const w = 1 / (Math.sqrt(dot(sub(bestTri[k], best), sub(bestTri[k], best))) + 1e-5);
      const nk = ln(bestTri[3][k]);
      for (let c = 0; c < 3; c++) nrm[c] += w * nk[c];
    }
    const l = Math.hypot(...nrm);
    snappedNormal.set(p, nrm.map((v) => v / l));
    moved++;
    maxMove = Math.max(maxMove, Math.sqrt(bestD));
  }
  console.log(`logo: ${moved} points snapped onto the flattened surface (${candidates.length} triangles), largest move ${(maxMove * 1000).toFixed(1)} mm`);
}

// Smooth normals per point (area weighted), shared by all seam copies so the
// shading does not show the UV seams.
const normal = new Float32Array(V * 3);
{
  const sum = new Float64Array(P * 3);
  for (let t = 0; t < T; t++) {
    const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    const e1 = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]);
    const e2 = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    for (const v of [a, b, c]) { const p = pointOf[v]; sum[p * 3] += nx; sum[p * 3 + 1] += ny; sum[p * 3 + 2] += nz; }
  }
  for (let i = 0; i < V; i++) {
    const p = pointOf[i];
    if (snappedNormal.has(p)) { normal.set(snappedNormal.get(p), i * 3); continue; }
    const l = Math.hypot(sum[p * 3], sum[p * 3 + 1], sum[p * 3 + 2]) || 1;
    normal.set([sum[p * 3] / l, sum[p * 3 + 1] / l, sum[p * 3 + 2] / l], i * 3);
  }
}

// ==============================================================================
// 5. Paint the logos out of the black cap (CAP=plain)
// ==============================================================================
//
// The cap's texture is a neutral near-black with soft fabric shading. Logos
// are bright strokes on it. Every cap triangle is visited in UV space (grown
// by 1.5 px so no edge line survives); any pixel clearly brighter than the
// cap's average, and every pixel of the front logo patch, takes the cap's
// average black. Everything else, including its seams and shading, stays
// as Meshy painted it.
//
// History: the founder first asked for a plain navy cap, which this step
// used to paint; they later chose the texture's own black cap instead.

const img = await sharp(Buffer.from(atlas.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = img.info.width, H = img.info.height;
const rgba = img.data;
const lum = (o) => (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;

// capMask: 1 = cap, 2 = front logo patch.
/** Call `visit(x, y)` for every pixel of triangle t's UV footprint grown by `grow` px. */
function rasterize(t, grow, visit) {
  const tri = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
  const q = tri.map((v) => [uv[v * 2] * W, uv[v * 2 + 1] * H]);
  const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
  if (Math.abs(area) < 1e-9) return;
  const sgn = Math.sign(area);
  const x0 = Math.max(0, Math.floor(Math.min(...q.map((c) => c[0])) - grow));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(...q.map((c) => c[0])) + grow));
  const y0 = Math.max(0, Math.floor(Math.min(...q.map((c) => c[1])) - grow));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(...q.map((c) => c[1])) + grow));
  // A pixel is inside the grown triangle when it is no more than `grow`
  // outside every edge (signed distance to each edge line).
  const edges = [0, 1, 2].map((k) => {
    const [ax, ay] = q[k], [bx, by] = q[(k + 1) % 3];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    return [ax, ay, (bx - ax) / len, (by - ay) / len];
  });
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    let inside = true;
    for (const [ax, ay, dx, dy] of edges) {
      if (sgn * (dx * (cy - ay) - dy * (cx - ax)) < -grow) { inside = false; break; }
    }
    if (inside) visit(x, y);
  }
}

const capMask = new Uint8Array(W * H);
const P_ = (v, k) => pos[v * 3 + k];
for (let t = 0; t < T; t++) {
  const tri = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
  const capCorners = tri.filter((v) => label[v] === R.cap).length;
  // Every triangle in the logo box counts as logo, whatever its label: the
  // letters' outline triangles were labelled hair or trim by the nearest-
  // vertex match, kept their warm texture and showed the letters faintly.
  const inLogoBox = tri.every((v) => inLogo(P_(v, 0), P_(v, 1), P_(v, 2), 0));
  if (capCorners < 2 && !inLogoBox) continue;
  const mark = inLogoBox ? 2 : 1;
  rasterize(t, 1.5, (x, y) => {
    const i = y * W + x;
    capMask[i] = Math.max(capMask[i], mark);
  });
}
// The cap's average colour, from its dark neutral pixels only (the hair
// along its edge is warm brown, the logo bright).
const neutral = (o) => Math.max(rgba[o], rgba[o + 1], rgba[o + 2]) - Math.min(rgba[o], rgba[o + 1], rgba[o + 2]) <= 12;
const capSum = [0, 0, 0];
let capPixels = 0;
for (let i = 0; i < W * H; i++) {
  if (capMask[i] !== 1 || !neutral(i * 4) || lum(i * 4) > 0.1) continue;
  for (let c = 0; c < 3; c++) capSum[c] += rgba[i * 4 + c];
  capPixels++;
}
const capRGB = capSum.map((v) => Math.round(v / Math.max(capPixels, 1)));
const capMean = (0.2126 * capRGB[0] + 0.7152 * capRGB[1] + 0.0722 * capRGB[2]) / 255;
let logoPixels = 0;
if (CAP_MODE === 'plain') {
  for (let i = 0; i < W * H; i++) {
    if (!capMask[i]) continue;
    const o = i * 4;
    // Bright, neutral strokes are logo; bright warm ones are hair crossing
    // the cap's edge and stay.
    const logo = capMask[i] === 2 || (lum(o) > capMean + 0.05 && neutral(o));
    if (!logo) continue;
    for (let c = 0; c < 3; c++) rgba[o + c] = capRGB[c];
    logoPixels++;
  }
}

// Gutters: the pixels between UV islands that no triangle uses still hold
// Meshy's original colours (it pads each island outward). Shrinking the
// texture and mip-mapping blend those into the island edges, which brought
// the old logo back as faint outlines on the cap's many tiny islands. So
// every unused pixel is refilled from the used pixels next to it, growing
// outward a pixel per pass.
// Pixels of Meshy padding kept around each island (at 2048 px); see below.
const KEEP_PADDING = Number(process.env.KEEP_PADDING ?? 4);
let gutterFilled = 0;
{
  const used = new Uint8Array(W * H);
  for (let t = 0; t < T; t++) rasterize(t, 0.5, (x, y) => { used[y * W + x] = 1; });
  // Rasterising by pixel centres misses thin slivers and the edges of the
  // face's many small islands, and refilling those pulled colours from
  // unrelated neighbouring islands (light specks across the cheeks). Meshy's
  // own padding right next to an island is that island's colour, so keep a
  // few pixels of it and refill only the far gutters, where the logo ghosts
  // came from.
  const nearCap = (x, y) => {
    for (let dy = -KEEP_PADDING; dy <= KEEP_PADDING; dy++) for (let dx = -KEEP_PADDING; dx <= KEEP_PADDING; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && capMask[yy * W + xx]) return true;
    }
    return false;
  };
  for (let grow = 0; grow < KEEP_PADDING; grow++) {
    const edge = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (used[i]) continue;
      // Not around the cap: its padding still holds the old logo.
      if (CAP_MODE === 'plain' && nearCap(x, y)) continue;
      if ((x > 0 && used[i - 1] === 1) || (x < W - 1 && used[i + 1] === 1) ||
          (y > 0 && used[i - W] === 1) || (y < H - 1 && used[i + W] === 1)) edge.push(i);
    }
    for (const i of edge) used[i] = 1;
  }
  // Pixels within 24 px of the cap (plain mode only), grown 4-connected.
  let capNear = null;
  if (CAP_MODE === 'plain') {
    capNear = Uint8Array.from(capMask, (m) => (m ? 1 : 0));
    for (let grow = 0; grow < 24; grow++) {
      const edge = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!capNear[i] && (capNear[i - 1] || capNear[i + 1] || capNear[i - W] || capNear[i + W])) edge.push(i);
      }
      for (const i of edge) capNear[i] = 1;
    }
  }
  for (let pass = 0; pass < 16; pass++) {
    const next = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (used[y * W + x]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !used[yy * W + xx]) continue;
        const o = (yy * W + xx) * 4;
        r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; n++;
      }
      // Around the cap, the gutter takes the plain cap colour outright: the
      // logo's letter islands are tiny, and averaging their neighbours left
      // a warm outline of the letters once the texture was mip-mapped.
      if (n && capNear && capNear[y * W + x]) next.push([y * W + x, ...capRGB]);
      else if (n) next.push([y * W + x, r / n, g / n, b / n]);
    }
    for (const [i, r, g, b] of next) {
      rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b;
      used[i] = 1;
    }
    gutterFilled += next.length;
  }
}

// Average face skin colour, for the eyelids (they are flat-coloured).
const skin = [0, 0, 0];
let skinCount = 0;
for (let i = 0; i < V; i++) {
  const y = pos[i * 3 + 1];
  if (label[i] !== R.skin || y < 0.76 || y > 0.9 || pos[i * 3 + 2] < 0.08) continue;
  const x = Math.min(W - 1, Math.floor(uv[i * 2] * W)), yy = Math.min(H - 1, Math.floor(uv[i * 2 + 1] * H));
  const o = (yy * W + x) * 4;
  if (lum(o) < 0.45) continue; // skip painted lashes and brows
  for (let c = 0; c < 3; c++) skin[c] += rgba[o + c];
  skinCount++;
}
const skinHex = '#' + skin.map((s) => Math.round(s / skinCount).toString(16).padStart(2, '0')).join('');

const jpeg = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
  .removeAlpha()
  .resize(TEXTURE_SIZE, TEXTURE_SIZE, { kernel: 'lanczos3' })
  .jpeg({ quality: 88, chromaSubsampling: '4:4:4' })
  .toBuffer();

// ==============================================================================
// Write src/assets/chibi-textured.glb
// ==============================================================================

const doc = new Document();
const buffer = doc.createBuffer();
const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const texture = doc.createTexture('body').setImage(new Uint8Array(jpeg)).setMimeType('image/jpeg');
const material = doc.createMaterial('body').setBaseColorTexture(texture).setRoughnessFactor(0.7).setMetallicFactor(0);
const outPrim = doc.createPrimitive()
  .setAttribute('POSITION', accessor('VEC3', pos))
  .setAttribute('NORMAL', accessor('VEC3', normal))
  .setAttribute('TEXCOORD_0', accessor('VEC2', uv))
  .setAttribute('_LABEL', accessor('SCALAR', label))
  .setIndices(accessor('SCALAR', index))
  .setMaterial(material);
const node = doc.createNode('body').setMesh(doc.createMesh('body').addPrimitive(outPrim));
doc.createScene('chibi').addChild(node).setExtras({ ...lExtras, skinColor: skinHex, textured: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await new NodeIO().write(OUT, doc);

const counts = REGIONS.map((r, k) => `${r} ${label.filter((l) => l === k).length}`).join(', ');
console.log(`triangles ${T}, vertices ${V}, points ${P}`);
console.log(`farthest label match ${(farthest * 1000).toFixed(1)} mm`);
console.log(`regions: ${counts}`);
console.log(`cap mode ${CAP_MODE}: cap colour rgb(${capRGB.join(', ')}), logo pixels painted ${logoPixels}; skin ${skinHex}`);
console.log(`gutter pixels refilled ${gutterFilled}`);
console.log(`texture ${TEXTURE_SIZE} px JPEG, ${(jpeg.length / 1024).toFixed(0)} KB`);
console.log(`wrote ${path.relative(root, OUT)}`);
