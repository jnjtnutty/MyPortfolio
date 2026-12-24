# Character: Pattaraporn (SB-12)

A stylized chibi figure for the portfolio hero, and her husky. Both are the
founder's own Meshy models (`me.glb` and `dog.glb`); the skeletons, the
human's separate eyes and all animations were added in three.js. They are
designed figures, not realistic likenesses.

The site does not exist yet, so this folder stands alone: source, preview page
and the exported files.

## Credit and licence (must appear on the published site)

Both models were made with [Meshy](https://www.meshy.ai). Keep this credit
on the published site until the founder decides otherwise:

> 3D characters based on models generated with Meshy (meshy.ai), CC BY 4.0. Modified.

Why (checked on Meshy's pages, terms "Last Updated: December 4, 2026"):

- Free plan output is licensed under **CC BY 4.0** "as long as the free plan
  customer provides appropriate credit to Meshy" (terms of use, section 3.2;
  pricing page: "commercial use with attribution").
- Paid plans (Starter and up) are "Private & Customer owned" and need no
  credit.
- Meshy's pages do not say whether upgrading changes the licence of models
  made earlier, so a model made on the Free plan is treated as CC BY 4.0.
- The human's shape (task `chibi_figure_model`, 2026-12-24 09:33 UTC) was
  made before the founder's Starter plan began (the account's monthly cycle
  started 10:28 UTC that day), so the credit applies at least to her. The
  dog (task `chibi_husky_3d`, 10:36 UTC) appears to have been made after.
- The founder says both models were made on the Starter plan, which needs no
  credit. Keeping the line is harmless; dropping it is the founder's call.
  `me_starter_plan.glb` (the founder's second download) is byte-identical to
  `me.glb`, so it is the same model.

| Made by Meshy | Built here (this folder) |
| --- | --- |
| Human: body, hair, cap, clothes, bag, hands and shoes as one textured mesh (2048 px texture) | Reduction from 2.07 M to 85 k triangles (45 k on the face and front of the head, 40 k on the rest), scale to 1.20 m, the cap's logos removed (raised front logo flattened, painted logos filled with the cap's own black), the 22-bone skeleton and skin weights, separate eyes and blinking lids, the `idle`, `wave` and `sit` clips, export and compression |
| Dog: the husky in a hoodie, one textured mesh (1.85 M triangles) | Reduction to 30 k triangles, scale to 0.50 m, texture to 1024 px, Meshy's 5.4 MB of per-face metadata removed, a 14-bone skeleton and skin weights, the `idle`, `sit` and `follow` clips (`src/dog.js`) |

## Files the site uses

| File | What it is |
| --- | --- |
| `public/pattaraporn.glb` | The rigged, animated human (3.31 MB, quantized, 1024 px JPEG texture) |
| `public/dog.glb` | The rigged, animated dog, separate so it can be placed and animated on its own (1.13 MB). 0.50 m tall, paws at y = 0, facing +Z |
| `public/pattaraporn-still.png` | Transparent still for first paint and reduced motion |
| `src/limits.js` | Safe look angles for mouse-follow and `applyLook()` |

Shading is plain smooth `MeshStandardMaterial` with Meshy's texture. There is
no toon material and no ink outline.

**Scale.** The human is 1.20 m to the top of her cap, the dog 0.50 m to its
ear tips (42 %). A real husky is about 0.75 m to the ear tips next to a
1.6 m adult (47 %); 0.50 m keeps it clearly smaller, as the founder asked.
Rebuild with another height: `npm run prepare-dog -- <dog.glb> 0.56`.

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

**Eyes and blink:** Meshy painted the eyes into the face texture; they are
cut out and replaced. Each eye is separate geometry: a white `sclera`, an
`iris` parented to bone `eyeL` / `eyeR` (rotate the bone to look), an
`eyeMask` (a copy of the face texture around the eye, with Meshy's painted
lashes and outline), and a lid on nodes `lidL` / `lidR`. Each eye's opening is
fitted to Meshy's painted eye (`fitOpening` in `src/character.js`). Blink is the
lid's `scale.y`, from 0.02 (open) to 1 (closed); the clips already animate it.
After quantization the lid geometry sits in a child node named `mesh_*`;
animate the `lidL` / `lidR` parents, not the child.

**Dog bones:** `root, hips, spine, chest, head, legL, footL, legR, footR,
armL, pawL, armR, pawR, tail` (its left is +X).

**Dog clips** (the founder: it sits beside her in the hero and follows her
while the visitor scrolls)

| Clip | Length | Loop | Notes |
| --- | --- | --- | --- |
| `sit` | 0.8 s | once, clamp | Drops onto its bottom, legs forward. For the hero. |
| `follow` | 0.6 s | repeat | Waddle in place; the page moves the dog along its path. Cross-fade from `sit` when scrolling starts. |
| `idle` | 3.0 s | repeat | Breathing, head tilt, tail wag. Only chest, head and tail, so play it together with `sit` or `follow`. |

**Size and orientation:** 1.20 m tall including the cap, in metres, feet at
y = 0, facing +Z. 92,728 triangles in 10 draw calls.

**Look limits** (radians, offsets added after `mixer.update()`):

| Part | Yaw | Pitch |
| --- | --- | --- |
| eyes | ±0.14 | ±0.10 |
| head | ±0.50 | ±0.28 |
| chest | ±0.15 | ±0.06 |

## Commands

```sh
npm install
# Only when the Meshy sources change. All inputs live OUTSIDE the repo.
npm run prepare-mesh -- <untextured-meshy.glb> <source-picture.png>  # -> build/chibi-labels.glb
npm run apply-texture -- <me.glb>                                    # -> src/assets/chibi-textured.glb
npm run prepare-dog -- <dog.glb> [height]                           # -> src/assets/dog-base.glb
npm run export   # build in headless Chrome, compress -> public/pattaraporn.glb
npm run verify   # load the GLB in an empty scene: bones, clips, size <= 5 MB
npm run render   # review renders -> renders/ (not committed) + the still image
npm run dev      # preview page with clip buttons and a turntable
```

`prepare-mesh` works out body regions (hair, cap, skin, ...) and the eye
sockets from the source picture; `apply-texture` copies them onto the reduced
textured mesh and writes `src/assets/chibi-textured.glb`. The rest of the
pipeline reads only that file, so the Meshy downloads and the picture are
never needed in the repository.

## Known limits

- The cap is Meshy's own black (the founder's choice), with its logos
  removed by default. Close up it is clean; at small sizes (the whole figure
  about 500 px tall) a faint outline of the front letters can show, because
  the letters' tiny texture islands sit next to hair islands and blend at low
  mip levels. TODO: re-bake the cap into its own UV area if this matters. `CAP=texture npm run apply-texture -- <me.glb>` keeps the
  logos exactly as Meshy made them.
- The eye openings are fitted to Meshy's painted eyes; the edge of the white
  is slightly jagged close up, and a hairline of pale pixels can show at the
  corners when the lids are closed.
- A few faint light specks remain on the cheeks (texture seams after the
  reduction), visible only in close-ups.
- Hands are the fists Meshy made; the wave is with a closed hand.
- The underarm stretches a little at the top of the wave, and the trousers
  fold sharply at the hips in `sit`.
- The dog's rig is simple (14 bones, weights by height and side). In `sit`
  a hoodie drawstring stretches a little at the paw, and the fur under the
  legs bunches when seen from the side.
- Not tested on a real phone. Frame rate (60 fps) was measured only in
  headless Chrome on an Apple M3 Pro.

## Reference pictures

The founder's photos and the Meshy source picture were used only as visual
reference and are **not** in this repository. `.gitignore` blocks `.jpg`,
`.jpeg` and a `ref/` folder as a guard.
