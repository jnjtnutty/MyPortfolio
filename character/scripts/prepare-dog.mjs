// ==============================================================================
// Prepare the founder's dog model (dog.glb) as its own web file
// ==============================================================================
//
//   npm run prepare-dog -- <dog.glb> [height-in-metres]
//
// The founder supplied the dog as a textured mesh (1.85 M triangles, 2048 px
// texture, no skeleton, no animation, ~65 MB). The site needs it separate
// from the human so it can be placed and animated on its own (SB-15), so
// this only makes it web-sized and puts it on the same scale as the human:
//
//   1. Reduce to about 30k triangles, keeping its UVs.
//   2. Metres, paws at y = 0, centred on x/z, and scaled so its highest point
//      (ear tips) is HEIGHT. The human figure is 1.20 m to the top of her
//      cap; a husky is about 0.55 m at the shoulder and about 0.75 m to the
//      ear tips next to a 1.6 m adult, so 0.75/1.6 x 1.20 m = 0.56 m keeps
//      the real-world ratio. The founder asked for it to be clearly smaller
//      than her, so the default is 0.5 m.
//   3. Texture to 1024 px JPEG.
//
// Output: src/assets/dog-base.glb, which src/dog.js rigs and animates;
// `npm run export` then writes public/dog.glb. The original stays OUTSIDE
// the repository.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [dogPath, heightArg] = process.argv.slice(2);
if (!dogPath) {
  console.error('usage: node scripts/prepare-dog.mjs <dog.glb> [height-in-metres]');
  process.exit(1);
}
const HEIGHT = Number(heightArg ?? 0.5);
const TARGET_TRIANGLES = 30000;
const OUT = path.join(root, 'src/assets/dog-base.glb');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(dogPath);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const srcTriangles = prim.getIndices().getCount() / 3;
await MeshoptSimplifier.ready;
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: TARGET_TRIANGLES / srcTriangles, error: 0.001 }),
);

// Character space: scale the vertices themselves, so the file needs no node
// transform and Bam can place it with a plain position.
const posAttr = prim.getAttribute('POSITION');
const pos = posAttr.getArray().slice();
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
  min[k] = Math.min(min[k], pos[i + k]);
  max[k] = Math.max(max[k], pos[i + k]);
}
const s = HEIGHT / (max[1] - min[1]);
for (let i = 0; i < pos.length; i += 3) {
  pos[i] = (pos[i] - (min[0] + max[0]) / 2) * s;
  pos[i + 1] = (pos[i + 1] - min[1]) * s;
  pos[i + 2] = (pos[i + 2] - (min[2] + max[2]) / 2) * s;
}
posAttr.setArray(pos);
doc.getRoot().listNodes()[0].setName('dog');
// The source mesh carries Meshy's per-face metadata in `extras` (parts,
// face_material, ...): about 5.4 MB of JSON the web page never uses, and it
// would no longer match the reduced faces anyway.
doc.getRoot().listMeshes()[0].setName('dog').setExtras({});

const material = prim.getMaterial().setName('dog').setRoughnessFactor(0.8).setMetallicFactor(0);
const tex = material.getBaseColorTexture();
const jpeg = await sharp(Buffer.from(tex.getImage())).resize(1024, 1024, { kernel: 'lanczos3' }).jpeg({ quality: 85, chromaSubsampling: '4:4:4' }).toBuffer();
tex.setImage(new Uint8Array(jpeg)).setMimeType('image/jpeg');

// Unquantized: src/dog.js skins these vertices in the browser, and
// scripts/export.mjs quantizes the final rigged file.
await doc.transform(dedup(), prune());
await io.write(OUT, doc);

const tris = prim.getIndices().getCount() / 3;
const size = [(max[0] - min[0]) * s, HEIGHT, (max[2] - min[2]) * s];
console.log(`triangles ${srcTriangles} -> ${tris}; size x ${size[0].toFixed(3)} y ${size[1].toFixed(3)} z ${size[2].toFixed(3)} m`);
console.log(`texture 1024 px JPEG ${(jpeg.length / 1024).toFixed(0)} KB; wrote ${path.relative(root, OUT)}`);
