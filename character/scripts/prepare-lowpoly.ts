// ==============================================================================
// Prepare the founder's low-poly model (me_lowpolygon.glb) for rigging
// ==============================================================================
//
//   npm run prepare-lowpoly -- <me_lowpolygon.glb>
//
// The founder supplied this model on SB-23 as one textured mesh: 10,000
// triangles, one 2048 px PNG texture (4.3 MB), no skeleton, no clips, centred
// on the origin (feet at y = -0.95) and 1.90 units tall. It already faces +Z.
//
// This step puts it on the contract's scale, removes the cap logos and makes
// the texture smaller; otherwise the shape and the texture's look are kept
// exactly as Meshy made them (the founder asked to keep the new model's look):
//
//   1. Scale so the top of the cap is 1.20 m, then move the feet to y = 0.
//      x and z stay as they are: the model is already centred.
//   2. Drop the TANGENT attribute. There is no normal map, so nothing reads it.
//   3. Remove the cap logos (the founder's choice, SB-23): repaint them and
//      flatten the raised front logo.
//   4. Re-encode the texture as a 2048 px JPEG. The full resolution is kept
//      HERE because src/character.ts crops the painted eyes from it for the
//      separate eye parts; the shipped file gets a 1024 px copy for the body.
//
// Output: src/assets/lowpoly-base.glb, which src/character.ts rigs. The
// original download stays OUTSIDE the repository.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [src] = process.argv.slice(2);
if (!src) {
  console.error('usage: npm run prepare-lowpoly -- <me_lowpolygon.glb>');
  process.exit(1);
}
const HEIGHT = 1.2;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const meshes = doc.getRoot().listMeshes();
if (meshes.length !== 1 || meshes[0].listPrimitives().length !== 1) {
  throw new Error('expected one mesh with one primitive (the SB-23 model)');
}
const prim = meshes[0].listPrimitives()[0];

// ---- 1. Scale and feet at y = 0 ------------------------------------------------
const pos = prim.getAttribute('POSITION')!;
const v = [0, 0, 0];
let minY = Infinity;
let maxY = -Infinity;
for (let i = 0; i < pos.getCount(); i++) {
  pos.getElement(i, v);
  minY = Math.min(minY, v[1]);
  maxY = Math.max(maxY, v[1]);
}
const scale = HEIGHT / (maxY - minY);
for (let i = 0; i < pos.getCount(); i++) {
  pos.getElement(i, v);
  pos.setElement(i, [v[0] * scale, (v[1] - minY) * scale, v[2] * scale]);
}
// Normals are unit vectors; a uniform scale leaves them valid.

// ---- 2. No tangents --------------------------------------------------------------
const tangent = prim.getAttribute('TANGENT')!;
if (tangent) {
  prim.setAttribute('TANGENT', null);
  tangent.dispose();
}

// ---- 3. Cap logos off --------------------------------------------------------------
// The founder asked (SB-23) for the cap's logos to be removed, as on the
// earlier model: the white "NY" on the front and the small New Era flag on the
// side. Both are painted into the texture only (the cap's surface is smooth),
// so this is a texture edit:
//
//   a. Rasterize, in texture space, every triangle that lies wholly above
//      CAP_Y. That is the cap: the hair under it starts lower.
//   b. Seeds are logo-coloured texels inside those triangles: light and
//      grey-white (the logos are white or light grey, the cap near black,
//      the hair brown and therefore saturated).
//   c. Grow from the seeds through every connected logo-coloured texel. The
//      letter islands in Meshy's atlas run a little past the triangles that
//      the test in (a) finds, and a texel outside the cap triangles is only
//      reached if it touches a logo texel, so the white shoes, bag and
//      necklace (far away in the atlas) are left alone.
//   d. Widen by LOGO_PAD texels to take the logo's soft edge, and fill the
//      area from the cap texels around it (see the fill below).
const CAP_Y = 0.93;
const LOGO_PAD = 3;
const isLogoColour = (r: number, g: number, b: number) => (r + g + b) / 3 > 70 && Math.max(r, g, b) - Math.min(r, g, b) < 40;

async function removeCapLogos(png: Buffer) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const uv = prim.getAttribute('TEXCOORD_0')!;
  const idx = prim.getIndices()!.getArray()!;
  const cap = new Uint8Array(W * H);
  const p = [0, 0, 0];
  const t = [0, 0];
  for (let f = 0; f < idx.length; f += 3) {
    const tri = [];
    let low = Infinity;
    for (let k = 0; k < 3; k++) {
      pos.getElement(idx[f + k], p);
      uv.getElement(idx[f + k], t);
      low = Math.min(low, p[1]);
      tri.push([t[0] * W, t[1] * H]);
    }
    if (low < CAP_Y) continue;
    const [a, b, c] = tri;
    const area = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (area === 0) continue;
    const xs = tri.map((q) => q[0]);
    const ys = tri.map((q) => q[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.ceil(Math.max(...xs))); x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / area;
        const l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / area;
        if (l1 >= -0.02 && l2 >= -0.02 && 1 - l1 - l2 >= -0.02) cap[y * W + x] = 1;
      }
    }
  }

  // b + c: seed and grow (4-connected flood fill).
  const logo = new Uint8Array(W * H);
  const stack: number[] = [];
  const logoAt = (i: number) => isLogoColour(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
  for (let i = 0; i < W * H; i++) if (cap[i] && logoAt(i)) { logo[i] = 1; stack.push(i); }
  const seeds = stack.length;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
      if (j >= 0 && j < W * H && !logo[j] && logoAt(j)) { logo[j] = 1; stack.push(j); }
    }
  }

  // d: pad, then fill with the cap's median colour.
  const fill = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!logo[i]) continue;
    const x = i % W;
    const y = (i / W) | 0;
    for (let dy = -LOGO_PAD; dy <= LOGO_PAD; dy++) {
      for (let dx = -LOGO_PAD; dx <= LOGO_PAD; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H) fill[Y * W + X] = 1;
      }
    }
  }
  // Fill from the outside in ("onion peel"): each pass gives every masked
  // texel that touches known texels their average, so the fill takes the
  // cap's local shade and fabric tone. One flat colour was tried first and
  // left a darker "NY" ghost where the cap's painted shading is lighter.
  //   Only cap texels can feed the fill: Meshy's atlas packs skin and hair
  //   islands right next to the letters, and taking them in left skin-coloured
  //   patches on the cap. A source is a cap texel outside the logo area that
  //   is cap-dark, or a texel this fill has already set. Texels no source
  //   ever reaches (none, in this model) take the median dark cap colour.
  const source = new Uint8Array(W * H);
  const dark: number[][] = [[], [], []];
  for (let i = 0; i < W * H; i++) {
    if (cap[i] && !fill[i] && data[i * 3] + data[i * 3 + 1] + data[i * 3 + 2] < 150) {
      source[i] = 1;
      for (let k = 0; k < 3; k++) dark[k].push(data[i * 3 + k]);
    }
  }
  const black = dark.map((ch) => ch.sort((u, v) => u - v)[ch.length >> 1]);
  let painted = 0;
  let front = [];
  for (let i = 0; i < W * H; i++) if (fill[i]) front.push(i);
  painted = front.length;
  while (front.length) {
    const next = [];
    const done: [number, number[]][] = [];
    for (const i of front) {
      const x = i % W;
      const sum = [0, 0, 0];
      let n = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W, x > 0 ? i - W - 1 : -1, x < W - 1 ? i - W + 1 : -1, x > 0 ? i + W - 1 : -1, x < W - 1 ? i + W + 1 : -1]) {
        if (j < 0 || j >= W * H || !source[j]) continue;
        for (let k = 0; k < 3; k++) sum[k] += data[j * 3 + k];
        n++;
      }
      if (n) done.push([i, sum.map((v) => Math.round(v / n))]);
      else next.push(i);
    }
    if (!done.length) break; // an island with no known texel around it
    for (const [i, rgb] of done) {
      for (let k = 0; k < 3; k++) data[i * 3 + k] = rgb[k];
      fill[i] = 0;
      source[i] = 1;
    }
    front = next;
  }
  for (const i of front) for (let k = 0; k < 3; k++) data[i * 3 + k] = black[k];
  console.log(`cap logos: ${front.length} texels unreachable, set to rgb(${black.join(',')})`);
  console.log(`cap logos: ${seeds} seed texels, ${painted} texels repainted`);
  return sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

// ---- 3b. Flatten the raised front logo ---------------------------------------------
// Meshy also MODELLED the "NY" as a relief standing up to about 1 cm off the
// cap (seen in a render with a flat grey texture), so after the repaint its
// shape still showed as an embossed ghost. Two simpler fits were tried and
// dropped: a quadric per logo patch (the letter triangles form dozens of
// tiny patches with too few cap vertices around each) and one sphere over
// the front panel (the panel is not spherical enough to tell relief from cap).
//
// What works is to smooth the relief away while the cap around it stays put:
//
//   - The region is the front panel around the letters: cap vertices inside
//     LOGO_BOX whose normal is not turned backwards. The letters' side walls
//     face sideways, so the filter must let them in (with a forward-only
//     filter they stayed fixed and left jagged spikes); the cap's inner
//     lining faces backwards and stays out. The letters (x within ±0.05 m, y 1.09 to
//     1.18 m) sit well inside it, so the fixed border is plain cap.
//   - Seam copies of a vertex (same place, other UV island) are welded for
//     this step so the surface cannot tear, and moved together.
//   - Taubin smoothing (a shrink step lambda, then an inflate step mu, for
//     TAUBIN_PASSES passes) irons out the letters without flattening the
//     cap's curve the way plain averaging does.
//   - Normals in and around the region are recomputed from the new faces,
//     so the lighting does not show the letters either.
//
// The New Era flag on the side is only painted, so it needs no change here.
const LOGO_BOX = { x: [-0.07, 0.07], y: [1.075, 1.19], zMin: 0.04, facing: -0.3 };
const TAUBIN_PASSES = 60;
const [LAMBDA, MU] = [0.5, -0.53];

function flattenLogoRelief() {
  const idx = prim.getIndices()!.getArray()!;
  const nrm = prim.getAttribute('NORMAL')!;
  const count = pos.getCount();
  const P = Array.from({ length: count }, (_, i) => pos.getElement(i, [0, 0, 0]));

  // Weld by position (0.01 mm grid).
  const keyOf = (p: number[]) => p.map((v) => Math.round(v * 1e5)).join(',');
  const weld = new Map<string, number>();
  const id = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const k = keyOf(P[i]);
    if (!weld.has(k)) weld.set(k, weld.size);
    id[i] = weld.get(k)!;
  }
  const W = weld.size;
  const copies = Array.from({ length: W }, (): number[] => []);
  for (let i = 0; i < count; i++) copies[id[i]].push(i);
  const nbr = Array.from({ length: W }, () => new Set<number>());
  for (let f = 0; f < idx.length; f += 3) {
    const t = [id[idx[f]], id[idx[f + 1]], id[idx[f + 2]]];
    for (let k = 0; k < 3; k++) { nbr[t[k]].add(t[(k + 1) % 3]); nbr[t[k]].add(t[(k + 2) % 3]); }
  }

  const X = Array.from({ length: W }, (_, w) => [...P[copies[w][0]]]);
  const n0 = [0, 0, 0];
  const inRegion = new Uint8Array(W);
  for (let w = 0; w < W; w++) {
    const p = X[w];
    nrm.getElement(copies[w][0], n0);
    if (p[0] > LOGO_BOX.x[0] && p[0] < LOGO_BOX.x[1] && p[1] > LOGO_BOX.y[0] && p[1] < LOGO_BOX.y[1]
      && p[2] > LOGO_BOX.zMin && n0[2] > LOGO_BOX.facing) inRegion[w] = 1;
  }
  const region = [...inRegion.keys()].filter((w) => inRegion[w]);
  const before = region.map((w) => [...X[w]]);

  const step = (factor: number) => {
    const next = region.map((w) => {
      const m = [0, 0, 0];
      for (const j of nbr[w]) for (let k = 0; k < 3; k++) m[k] += X[j][k] / nbr[w].size;
      return X[w].map((v, k) => v + factor * (m[k] - v));
    });
    region.forEach((w, r) => { X[w] = next[r]; });
  };
  for (let pass = 0; pass < TAUBIN_PASSES; pass++) { step(LAMBDA); step(MU); }

  let moved = 0;
  region.forEach((w, r) => {
    moved = Math.max(moved, Math.hypot(X[w][0] - before[r][0], X[w][1] - before[r][1], X[w][2] - before[r][2]));
    for (const i of copies[w]) pos.setElement(i, X[w]);
  });

  // Area-weighted normals for the region and its border.
  const touched = new Set(region);
  for (const w of region) for (const j of nbr[w]) touched.add(j);
  const acc = new Map([...touched].map((w) => [w, [0, 0, 0]]));
  for (let f = 0; f < idx.length; f += 3) {
    const t = [id[idx[f]], id[idx[f + 1]], id[idx[f + 2]]];
    if (!t.some((w) => acc.has(w))) continue;
    const [a, b, c] = t.map((w) => X[w]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const w of t) if (acc.has(w)) for (let k = 0; k < 3; k++) acc.get(w)![k] += fn[k];
  }
  for (const [w, v] of acc) {
    const l = Math.hypot(...v) || 1;
    for (const i of copies[w]) nrm.setElement(i, v.map((x) => x / l));
  }
  console.log(`logo relief: ${region.length} vertices smoothed, max move ${(moved * 1000).toFixed(1)} mm`);
}

// ---- 4. Texture to JPEG ------------------------------------------------------------
for (const tex of doc.getRoot().listTextures()) {
  const clean = await removeCapLogos(Buffer.from(tex.getImage()!));
  flattenLogoRelief();
  const jpeg = await sharp(clean).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
  tex.setImage(new Uint8Array(jpeg)).setMimeType('image/jpeg').setURI('');
}

// Every node sits at the origin with no transform in the source; reset anyway
// so the baked positions are the only transform.
for (const node of doc.getRoot().listNodes()) node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
await doc.transform(prune());

const out = path.join(root, 'src/assets/lowpoly-base.glb');
await io.write(out, doc);
console.log(`scale ${scale.toFixed(5)}, height ${HEIGHT} m, triangles ${prim.getIndices()!.getCount() / 3} -> ${path.relative(root, out)}`);
