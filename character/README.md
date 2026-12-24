# Character: Pattaraporn (SB-12)

A stylized, rigged 3D figure built in code with three.js, for the portfolio hero
in approved direction **B · Walkies**. It is a designed vinyl-toy figure, not a
realistic likeness. It is recognisable from the hair, the navy cap, the clothes
and the proportions, not from facial detail.

The site does not exist yet, so this folder stands alone: source, preview page
and the exported files.

## Files the site uses

| File | What it is |
| --- | --- |
| `public/pattaraporn.glb` | The rigged, animated model (about 0.6 MB, quantized) |
| `public/pattaraporn-still.png` | 900 × 1200 transparent still, three-quarter view, for first paint and reduced motion |
| `src/toon.js` | `applyToon(scene)`: swaps in the 3-step toon material and adds the ink outline after loading |
| `src/limits.js` | Safe look angles for mouse-follow (SB-11) and `applyLook()` |

glTF cannot store toon materials. The GLB holds one `MeshStandardMaterial` with
vertex colours, and `applyToon()` swaps it after loading. Call the `update()`
it returns after `mixer.update()` each frame, so the outline blinks too.

## Contract

**Bones** (the fixed `threejs-character` names):
`root, hips, spine, chest, neck, head, eyeL, eyeR, shoulderL, upperArmL,
lowerArmL, handL, shoulderR, upperArmR, lowerArmR, handR, upperLegL,
lowerLegL, footL, upperLegR, lowerLegR, footR`

**Clips**

| Clip | Length | Loop | Notes |
| --- | --- | --- | --- |
| `idle` | 4.0 s | repeat | Breathing, weight shift, head drift, two blinks. Seamless. |
| `wave` | 2.2 s | once | Right hand. Ignore repeat triggers while it plays. |
| `sit` | 1.2 s | once, clamp | Ends seated on a seat about 0.42 m high. The seat is not included. |

**Morph target:** `blink` on mesh `body` (0 = open, 1 = closed).

**Size and orientation:** 1.56 m tall including the cap, in metres, feet at
y = 0, facing +Z. One skinned mesh, one material, 20,272 triangles.

**Look limits** (radians, offsets added after `mixer.update()`):

| Part | Yaw | Pitch |
| --- | --- | --- |
| eyes | ±0.18 | ±0.12 |
| head | ±0.50 | ±0.28 |
| chest | ±0.15 | ±0.06 |

## Commands

```sh
npm install
npm run export   # build in headless Chrome, compress -> public/pattaraporn.glb
npm run verify   # load the GLB in an empty scene: bones, clips, size <= 5 MB
npm run render   # review renders -> renders/ (not committed) + the still image
npm run dev      # preview page with clip buttons and a turntable
```

## Known limits

- **Side profile is inferred.** None of the reference photos is a side view.
- Skin tone was lifted from a shaded photo, so it is the colour most likely to
  need tuning (`src/palette.js`).
- Left out on purpose: ears (hair covers them in every photo), nose, fingers,
  the cross-body strap seen in two photos, the black top under the zip, and
  any cap logo.
- The brows sit just under the brim and barely show from the front.
- In `sit`, the hoodie hem rests on the thighs as rigid parts. From the
  front it reads as cloth on the lap, but it is not simulated.
- Not tested on a real phone. Frame rate was measured only in headless Chrome
  on an Apple M3 Pro.

## Reference photos

The founder's photos were used only as visual reference and are **not** in
this repository. `.gitignore` blocks `.jpg`, `.jpeg` and a `ref/` folder
as a guard.
