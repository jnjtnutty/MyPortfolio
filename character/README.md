# Character: Pattaraporn (SB-12)

A stylized chibi figure for the portfolio hero. The shape comes from the
founder's own Meshy model; the colours, skeleton, eyes and animations were
added in three.js. It is a designed figure, not a realistic likeness.

The site does not exist yet, so this folder stands alone: source, preview page
and the exported files.

## Credit and licence (must appear on the published site)

The body mesh is derived from **"chibi_figure_model" made with
[Meshy](https://www.meshy.ai)** on the Free plan, which licenses it under
**[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**. The published
site must show a credit such as:

> 3D character based on a model generated with Meshy (meshy.ai), CC BY 4.0. Modified.

| Made by Meshy | Built here (this folder) |
| --- | --- |
| Body, hair, cap, clothes, bag, hands and shoes as one untextured mesh | Reduction from 2.07 M to 45 k triangles, scale to 1.20 m, cap logo flattened, all colours (painted from the source picture; cap changed to plain navy), the 22-bone skeleton and skin weights, separate eyes and blinking lids, the `idle`, `wave` and `sit` clips, export and compression |

## Files the site uses

| File | What it is |
| --- | --- |
| `public/pattaraporn.glb` | The rigged, animated model (1.04 MB, quantized) |
| `public/pattaraporn-still.png` | Transparent still for first paint and reduced motion |
| `src/limits.js` | Safe look angles for mouse-follow and `applyLook()` |

Shading is plain smooth `MeshStandardMaterial` with vertex colours. There is
no toon material and no ink outline.

## Contract

**Bones** (the fixed `threejs-character` names):
`root, hips, spine, chest, neck, head, eyeL, eyeR, shoulderL, upperArmL,
lowerArmL, handL, shoulderR, upperArmR, lowerArmR, handR, upperLegL,
lowerLegL, footL, upperLegR, lowerLegR, footR`

**Clips**

| Clip | Length | Loop | Notes |
| --- | --- | --- | --- |
| `idle` | 4.0 s | repeat | Breathing, weight shift, head drift, blinks at 1.48 s and 3.28 s. Seamless. |
| `wave` | 2.2 s | once | Right hand. Ignore repeat triggers while it plays. |
| `sit` | 1.2 s | once, clamp | Ends seated on a seat about 0.21 m high. The seat is not included. |

**Eyes and blink:** each eye is separate geometry: a white `sclera`, an
`iris` parented to bone `eyeL` / `eyeR` (rotate the bone to look), an
`eyeMask` with the lashes, and a lid on nodes `lidL` / `lidR`. Blink is the
lid's `scale.y`, from 0.02 (open) to 1 (closed); the clips already animate it.
After quantization the lid geometry sits in a child node named `mesh_*`;
animate the `lidL` / `lidR` parents, not the child.

**Size and orientation:** 1.20 m tall including the cap, in metres, feet at
y = 0, facing +Z. 52,249 triangles in 10 draw calls (body 44,393).

**Look limits** (radians, offsets added after `mixer.update()`):

| Part | Yaw | Pitch |
| --- | --- | --- |
| eyes | ±0.14 | ±0.10 |
| head | ±0.50 | ±0.28 |
| chest | ±0.15 | ±0.06 |

## Commands

```sh
npm install
# Only when the Meshy source changes. Both inputs live OUTSIDE the repo.
npm run prepare-mesh -- <path/to/meshy.glb> <path/to/source-picture.png>
npm run export   # build in headless Chrome, compress -> public/pattaraporn.glb
npm run verify   # load the GLB in an empty scene: bones, clips, size <= 5 MB
npm run render   # review renders -> renders/ (not committed) + the still image
npm run dev      # preview page with clip buttons and a turntable
```

`prepare-mesh` writes `src/assets/chibi-base.glb`: the reduced, coloured mesh
with region labels and eye positions. The rest of the pipeline reads only that
file, so the original Meshy download and the source picture are never needed
in the repository.

## Known limits

- Shoes are simplified to a dark upper and a white sole; the picture's toe
  caps and stripes are not painted.
- The bag shows some grey blotches, and the colour boundaries between face and
  hair are slightly jagged at the cheeks.
- The cap's side flag logo is painted over in navy but its slight relief is
  still in the shape. A thin dark band runs along the cap rim.
- Hands are the fists Meshy made; the wave is with a closed hand.
- The underarm stretches a little at the top of the wave, and the trousers
  fold sharply at the hips in `sit`.
- The lower lash line is faint and the lips are a small coloured area.
- Not tested on a real phone. Frame rate (60 fps) was measured only in
  headless Chrome on an Apple M3 Pro.

## Reference pictures

The founder's photos and the Meshy source picture were used only as visual
reference and are **not** in this repository. `.gitignore` blocks `.jpg`,
`.jpeg` and a `ref/` folder as a guard.
