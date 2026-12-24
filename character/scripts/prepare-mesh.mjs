// ==============================================================================
// Prepare the founder's Meshy model for rigging
// ==============================================================================
//
//   npm run prepare-mesh -- <meshy-model.glb> <source-picture.png>
//
// Input: the founder's existing Meshy model `chibi_figure_model` (task
// ca3fbb89-…, 2.07 M triangles, no texture) and the picture it was made from
// (image-to-image task e26b01e8-…). Both stay OUTSIDE the repository, and
// the result, build/chibi-labels.glb, is a build product that
// apply-texture.mjs reads (nothing from this step is committed).
//
// What this does, in order:
//   1. Reduce the mesh to about 45k triangles (meshoptimizer).
//   2. Put it in character space: meters, feet at y = 0, centred, facing +Z,
//      1.20 m tall.
//   3. Flatten the embossed "NY" logo on the cap front, so the cap is plain.
//   4. Colour it. The model has no texture, so the colours come from the
//      source picture: each front-visible vertex is projected onto the
//      picture and given a REGION (skin, hair, cap, top, ...). Regions that
//      the picture cannot see (the back, under the arms) are filled by
//      spreading the nearest region across the mesh surface. Each region is
//      then painted one flat colour sampled from the picture, except the cap,
//      which is plain navy as the founder asked. Flat regions plus smooth
//      shading also drop the logos and the baked lighting in the picture.
//   5. Find the two eye sockets, so the browser side can put separate,
//      movable eyes in them (Meshy's eyes are part of the face surface).
//
// The region of each vertex is kept in a `_LABEL` attribute: the rig uses it
// to decide, for example, that hair follows the head. export-page.js drops
// it from the shipped GLB.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [meshyPath, picturePath] = process.argv.slice(2);
if (!meshyPath || !picturePath) {
  console.error('usage: node scripts/prepare-mesh.mjs <meshy-model.glb> <source-picture.png>');
  process.exit(1);
}
const OUT = path.join(root, 'build/chibi-labels.glb');

const TARGET_TRIANGLES = 45000;
const HEIGHT = 1.2; // meters, feet to cap top

// ==============================================================================
// 1. Load and reduce
// ==============================================================================

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const src = await io.read(meshyPath);
const srcPrim = src.getRoot().listMeshes()[0].listPrimitives()[0];
const srcTriangles = srcPrim.getIndices().getCount() / 3;
await MeshoptSimplifier.ready;
await src.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: TARGET_TRIANGLES / srcTriangles, error: 0.001 }),
);
const prim = src.getRoot().listMeshes()[0].listPrimitives()[0];
const pos = Float32Array.from(prim.getAttribute('POSITION').getArray());
const index = Uint32Array.from(prim.getIndices().getArray());
const V = pos.length / 3;
const T = index.length / 3;

// ==============================================================================
// 2. Character space
// ==============================================================================

{
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < V; i++) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], pos[i * 3 + k]);
    max[k] = Math.max(max[k], pos[i * 3 + k]);
  }
  const s = HEIGHT / (max[1] - min[1]);
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  for (let i = 0; i < V; i++) {
    pos[i * 3] = (pos[i * 3] - cx) * s;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - min[1]) * s;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - cz) * s;
  }
}

// ==============================================================================
// Picture <-> model mapping
// ==============================================================================
//
// The model was generated from this front picture, so an orthographic front
// projection lines them up once the figure's bounding box in the picture
// (non-white pixels) is matched to the model's height. Measured on the
// 1024 px picture: figure from x 326..689, y 105..967.

const pic = await sharp(picturePath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const PW = pic.info.width;
const PH = pic.info.height;
const FIG = { top: 105, bottom: 967, cx: (326 + 689) / 2 };
const pxPerM = (FIG.bottom - FIG.top) / HEIGHT;
const toPx = (x, y) => [FIG.cx + x * pxPerM, FIG.bottom - y * pxPerM];
const toModel = (px, py) => [(px - FIG.cx) / pxPerM, (FIG.bottom - py) / pxPerM];

// ==============================================================================
// Normals, adjacency and a front depth buffer
// ==============================================================================

function computeNormals() {
  const n = new Float32Array(V * 3);
  for (let t = 0; t < T; t++) {
    const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; // area-weighted
    for (const v of [a, b, c]) { n[v * 3] += nx; n[v * 3 + 1] += ny; n[v * 3 + 2] += nz; }
  }
  for (let i = 0; i < V; i++) {
    const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1;
    n[i * 3] /= l; n[i * 3 + 1] /= l; n[i * 3 + 2] /= l;
  }
  return n;
}

const neighbors = Array.from({ length: V }, () => new Set());
for (let t = 0; t < T; t++) {
  const tri = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
  for (let k = 0; k < 3; k++) { neighbors[tri[k]].add(tri[(k + 1) % 3]); neighbors[tri[k]].add(tri[(k + 2) % 3]); }
}

/** Rasterise the mesh along -Z onto the picture grid, keeping the front-most z. */
function frontDepth() {
  const depth = new Float32Array(PW * PH).fill(-Infinity);
  for (let t = 0; t < T; t++) {
    const p = [0, 1, 2].map((k) => {
      const v = index[t * 3 + k];
      const [px, py] = toPx(pos[v * 3], pos[v * 3 + 1]);
      return [px, py, pos[v * 3 + 2]];
    });
    const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0])));
    const x1 = Math.min(PW - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1])));
    const y1 = Math.min(PH - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])));
    const det = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]);
    if (Math.abs(det) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w0 = ((p[1][1] - p[2][1]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (y - p[2][1])) / det;
      const w1 = ((p[2][1] - p[0][1]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (y - p[2][1])) / det;
      const w2 = 1 - w0 - w1;
      if (w0 < -0.01 || w1 < -0.01 || w2 < -0.01) continue;
      const z = w0 * p[0][2] + w1 * p[1][2] + w2 * p[2][2];
      const i = y * PW + x;
      if (z > depth[i]) depth[i] = z;
    }
  }
  return depth;
}

// Max over a 3x3 block, so sub-pixel misses do not count as hidden.
const depthAt = (depth, px, py) => {
  let best = -Infinity;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = Math.round(px) + dx, y = Math.round(py) + dy;
    if (x >= 0 && y >= 0 && x < PW && y < PH) best = Math.max(best, depth[y * PW + x]);
  }
  return best;
};

// ==============================================================================
// 3. Flatten the embossed cap logo
// ==============================================================================
//
// The "NY" logo is raised geometry on the cap front, not just colour. The
// cap front faces +Z there, so its plain surface is fitted as a quadratic
// height field z = f(x, y) from a ring of cap vertices around the logo, and
// every front vertex inside the logo box is pressed down onto it.
//
// TODO: the small flag logo on the cap's left side (about 2 cm) is only
// painted navy, not flattened; it is a faint bump at this size.

{
  const depth = frontDepth();
  const [lx0, ly1] = toModel(452, 182); // logo box in picture pixels -> model
  const [lx1, ly0] = toModel(564, 104);
  const pad = 0.025;
  const inBox = (x, y, m) => x > lx0 - m && x < lx1 + m && y > ly1 - m && y < ly0 + m;
  const isFront = (i) => pos[i * 3 + 2] >= depthAt(depth, ...toPx(pos[i * 3], pos[i * 3 + 1])) - 0.012;

  // Least squares for z = a + bx + cy + dx^2 + exy + fy^2 over the ring.
  const rows = [];
  for (let i = 0; i < V; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    // The ring skips everything below the box: the brim sticks out there and
    // would tilt the fit.
    if (inBox(x, y, pad) && !inBox(x, y, 0.004) && y > ly1 && isFront(i)) rows.push([[1, x, y, x * x, x * y, y * y], pos[i * 3 + 2]]);
  }
  const n = 6;
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (const [r, z] of rows) for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) A[a][b] += r[a] * r[b];
    A[a][n] += r[a] * z;
  }
  for (let c = 0; c < n; c++) { // Gauss-Jordan with partial pivoting
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const coef = A.map((row, i) => row[n] / row[i]);
  const f = (x, y) => coef[0] + coef[1] * x + coef[2] * y + coef[3] * x * x + coef[4] * x * y + coef[5] * y * y;

  let moved = 0;
  for (let i = 0; i < V; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    if (inBox(x, y, 0.004) && pos[i * 3 + 2] > f(x, y) - 0.02) { pos[i * 3 + 2] = f(x, y); moved++; }
  }
  // A few smoothing passes on the pressed patch even out the collapsed letter walls.
  const patch = [];
  for (let i = 0; i < V; i++) if (inBox(pos[i * 3], pos[i * 3 + 1], 0.006) && Math.abs(pos[i * 3 + 2] - f(pos[i * 3], pos[i * 3 + 1])) < 0.004) patch.push(i);
  for (let it = 0; it < 10; it++) for (const i of patch) {
    let sx = 0, sy = 0, c = 0;
    for (const j of neighbors[i]) { sx += pos[j * 3]; sy += pos[j * 3 + 1]; c++; }
    pos[i * 3] = 0.5 * pos[i * 3] + 0.5 * sx / c;
    pos[i * 3 + 1] = 0.5 * pos[i * 3 + 1] + 0.5 * sy / c;
    pos[i * 3 + 2] = f(pos[i * 3], pos[i * 3 + 1]);
  }
  console.log(`logo: fitted on ${rows.length} ring vertices, pressed ${moved}, smoothed ${patch.length}`);
}

const normal = computeNormals();
const depth = frontDepth();

// ==============================================================================
// 4. Regions and colours
// ==============================================================================
//
// Regions, in the order their numbers are stored in _LABEL. The colours are
// sampled from the source picture (sRGB hex) over flat, evenly lit patches,
// except CAP, which is plain navy as the founder asked.

const REGIONS = ['skin', 'hair', 'cap', 'top', 'pants', 'light', 'shoe', 'lip'];
const R = Object.fromEntries(REGIONS.map((r, i) => [r, i]));
const COLORS = {
  skin: '#eab69a', // cheek and hands, lit side
  hair: '#2f231e', // dark brown
  cap: '#1f2b4d', // plain navy, no logos
  top: '#1f1d1e', // black long-sleeve top
  pants: '#47403c', // charcoal cargo trousers
  light: '#ddd4cd', // bag, drawstrings, shoe soles and toe caps
  shoe: '#2b2727', // black shoe panels
  lip: '#c27264', // softened from the picture's darker lip shadow
};

// Classify one picture pixel. The rules split dark regions by place as well
// as colour, because hair, cap, top and trousers are all near-black.
const EYES_PX = [[452, 362], [571, 360]]; // iris centres, picture-left (character's right) first
const EYE_SHAPES_PX = [[437, 358], [579, 358]];
const brimY = (x) => 245 + ((x - 500) / 150) ** 2 * 25; // lower edge of the cap brim
function isSkin(x, y) {
  const i = (y * PW + x) * 3;
  const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2];
  return r > 165 && r - b > 25 && g > 105 && r - g < 75;
}
function classify(px, py) {
  const x = Math.round(px), y = Math.round(py);
  if (x < 0 || y < 0 || x >= PW || y >= PH) return -1;
  const i = (y * PW + x) * 3;
  const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2];
  const lum = (r + g + b) / 3, warm = r - b;
  if (lum > 238) return -1; // background
  // Painted eyes, lashes included, are replaced by separate eye meshes; the
  // face under them is skin. Eye shapes measured on the picture: 76 x 55 px,
  // centred at (437, 358) and (579, 358), plus the lash wing.
  if (EYE_SHAPES_PX.some(([ex, ey]) => ((x - ex) / 48) ** 2 + ((y - ey) / 37) ** 2 < 1)) return R.skin;
  if (isSkin(x, y)) {
    // Thin bang strands cross the forehead. A projection a pixel or two off
    // would paint them skin, so over the forehead a pixel counts as skin only
    // if its whole 7 x 7 neighbourhood is skin.
    if (y > 235 && y < 335) {
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (!isSkin(x + dx, y + dy)) return R.hair;
    }
    return R.skin;
  }
  // The cross-body bag is off-white with grey shading; only its black strap
  // and buckle are dark.
  if (x > 380 && x < 458 && y > 635 && y < 728 && lum > 100) return R.light;
  if (r > 120 && r - g > 55) return R.lip;
  if (y < brimY(x)) return R.cap; // includes both logos, which become navy
  // Light parts exist only in known places. Elsewhere a light pixel is the
  // soft edge of the figure against the white background: leave it unknown.
  if (lum > 140) {
    const bag = x > 375 && x < 465 && y > 625 && y < 730;
    const cords = x > 470 && x < 540 && y > 670 && y < 725;
    return bag || cords || y > 880 ? R.light : -1;
  }
  if (y > 895) return R.shoe;
  if (y > 668 && x > 385 && x < 640) return R.pants;
  if (y < 480) return R.hair; // brows and hair beside the face
  return warm >= 7 ? R.hair : R.top;
}

const label = new Int8Array(V).fill(-1);
for (let i = 0; i < V; i++) {
  if (normal[i * 3 + 2] < 0.2) continue; // grazing or back-facing: unreliable
  const [px, py] = toPx(pos[i * 3], pos[i * 3 + 1]);
  if (pos[i * 3 + 2] < depthAt(depth, px, py) - 0.004) continue; // hidden behind something
  label[i] = classify(px, py);
}

const seen = label.map((l) => l >= 0); // labelled straight from the picture

// Majority filter on the mesh removes single-vertex speckles.
for (let it = 0; it < 2; it++) {
  const next = Int8Array.from(label);
  for (let i = 0; i < V; i++) {
    if (label[i] < 0) continue;
    const count = new Map();
    for (const j of neighbors[i]) if (label[j] >= 0) count.set(label[j], (count.get(label[j]) || 0) + 1);
    let best = label[i], bestN = count.get(label[i]) || 0;
    for (const [l, c] of count) if (c > bestN + 1) { best = l; bestN = c; }
    next[i] = best;
  }
  label.set(next);
}

// Geometric overrides for parts the front picture cannot settle.
for (let i = 0; i < V; i++) {
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  // The brim's shadow falls on the bangs and the hair beside the face, and
  // reads as "cap" in the picture. The brim root is at 1.0 m at the front
  // and the bangs come out from under it up to 1.045 m over the forehead.
  const overForehead = Math.abs(x) < 0.13 && z > 0.03 && z < 0.19;
  if (label[i] === R.cap && (y < 0.965 || (overForehead && y < 1.045))) label[i] = R.hair;
  // The brim (sticking out past the forehead) is cap even where its shadowed
  // edge reads as hair in the picture.
  if (label[i] === R.hair && y > 0.99 && z > 0.185) label[i] = R.cap;
  // Beside the forehead the hair stops under the cap band at about 1.0 m.
  if (label[i] === R.hair && y > 1.0 && Math.abs(x) >= 0.12 && z > 0) label[i] = R.cap;
  if (label[i] < 0) {
    if (y > 1.05) label[i] = R.cap; // crown: nothing but cap up here
    else if (y > 0.975 && z > 0.19) label[i] = R.cap; // underside of the brim
    // Seeds for the hair hanging down the back, safely below the cap rim.
    else if (normal[i * 3 + 2] < -0.1 && y > 0.6 && y < 0.85 && Math.abs(x) < 0.2) label[i] = R.hair;
  }
  // Shoes: the picture's black-and-white panels project as blotches at this
  // size, so they are simplified to a light sole (bottom 3 cm) and a black
  // upper. TODO: add the white toe cap and side stripe if the founder wants them.
  if (y < 0.1 && (label[i] === R.light || label[i] === R.shoe)) label[i] = y < 0.03 ? R.light : R.shoe;
  if (y < 0.012) label[i] = R.light;
}

// Spread labels to every unlabelled vertex: multi-source Dijkstra over mesh
// edges, so each hidden vertex takes the region nearest along the surface.
// Crossing a sharp crease costs much more than a smooth step, so a region
// stops at the edges the model itself draws: the cap rim, cuffs, hems.
{
  const dist = new Float64Array(V).fill(Infinity);
  const heap = []; // binary heap of [distance, vertex]
  const push = (d, v) => {
    heap.push([d, v]);
    let k = heap.length - 1;
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  const spread = (sources, out, maxDist = Infinity) => {
    dist.fill(Infinity);
    for (const i of sources) { dist[i] = 0; push(0, i); }
    while (heap.length) {
      const [d, v] = pop();
      if (d > dist[v] || d > maxDist) continue;
      for (const j of neighbors[v]) {
        const crease = 1 - (normal[v * 3] * normal[j * 3] + normal[v * 3 + 1] * normal[j * 3 + 1] + normal[v * 3 + 2] * normal[j * 3 + 2]);
        const e = Math.hypot(pos[v * 3] - pos[j * 3], pos[v * 3 + 1] - pos[j * 3 + 1], pos[v * 3 + 2] - pos[j * 3 + 2]) * (1 + 40 * crease);
        if (d + e < dist[j]) { dist[j] = d + e; out[j] = out[v]; push(d + e, j); }
      }
    }
  };
  // The light parts (bag, cords, soles) are small: they may only spread 2.5 cm
  // into what the picture cannot see, or the bag would creep round the waist.
  const known = [];
  const lightSeeds = [];
  for (let i = 0; i < V; i++) if (label[i] >= 0) (label[i] === R.light ? lightSeeds : known).push(i);
  const fill = Int8Array.from(label);
  spread(known, fill);
  const light = Int8Array.from(label);
  spread(lightSeeds, light, 0.025);
  for (let i = 0; i < V; i++) {
    if (label[i] >= 0) continue;
    label[i] = light[i] === R.light && dist[i] <= 0.025 ? R.light : fill[i];
    if (label[i] < 0) label[i] = R.skin; // islands with no labelled vertex
    const x = pos[i * 3], y = pos[i * 3 + 1];
    // The bag ends at 0.31 m; below it, down to the shoes, is trouser.
    if (label[i] === R.light && y > 0.12 && y < 0.31) label[i] = R.pants;
    // The fists end at the cuff (0.36 m); above that the arm is sleeve.
    if (label[i] === R.skin && y > 0.36 && y < 0.6 && Math.abs(x) > 0.15) label[i] = R.top;
  }
}

// Face skin must not spread onto the hair behind the cheeks: hair covers the
// ears in the picture, so anything unseen beside and above the cheeks is hair.
// Over the forehead, skin faces the viewer; a "skin" vertex there that faces
// sideways or down is on a bang strand.
for (let i = 0; i < V; i++) {
  if (label[i] !== R.skin) continue;
  const y = pos[i * 3 + 1];
  if (!seen[i] && y > 0.74 && Math.abs(pos[i * 3]) > 0.1) label[i] = R.hair;
  else if (y > 0.87 && Math.abs(pos[i * 3]) < 0.16 && normal[i * 3 + 2] < 0.75) label[i] = R.hair;
  else if (y > 0.74 && Math.abs(pos[i * 3]) > 0.17) label[i] = R.hair; // past the edge of the face
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linear = Object.fromEntries(Object.entries(COLORS).map(([k, hex]) => [k, [1, 3, 5].map((o) => srgbToLinear(parseInt(hex.slice(o, o + 2), 16) / 255))]));
const color = new Float32Array(V * 3);
for (let i = 0; i < V; i++) color.set(linear[REGIONS[label[i]]], i * 3);

// ==============================================================================
// 5. Eye sockets
// ==============================================================================
//
// Socket centre = picture eye centre projected onto the front surface.
const eyes = EYES_PX.map(([px, py]) => {
  const [x, y] = toModel(px, py);
  return [x, y, depthAt(depth, px, py)];
});
const eyeSockets = { eyeL: eyes[1], eyeR: eyes[0] }; // character's left eye is +X

// ==============================================================================
// Write build/chibi-labels.glb
// ==============================================================================

const doc = new Document();
const buffer = doc.createBuffer();
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const material = doc.createMaterial('body').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.7).setMetallicFactor(0);
const outPrim = doc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', pos))
  .setAttribute('NORMAL', acc('VEC3', normal))
  .setAttribute('COLOR_0', acc('VEC3', color))
  .setAttribute('_LABEL', acc('SCALAR', Float32Array.from(label)))
  .setIndices(acc('SCALAR', index))
  .setMaterial(material);
const node = doc.createNode('body').setMesh(doc.createMesh('body').addPrimitive(outPrim));
doc.createScene('chibi').addChild(node).setExtras({ eyeSockets, regions: REGIONS, colors: COLORS, height: HEIGHT });
await new NodeIO().write(OUT, doc);

const counts = REGIONS.map((r, k) => `${r} ${label.filter((l) => l === k).length}`).join(', ');
console.log(`triangles ${T}, vertices ${V}`);
console.log(`regions: ${counts}`);
console.log(`eye sockets: ${JSON.stringify(eyeSockets)}`);
console.log(`wrote ${path.relative(root, OUT)}`);
