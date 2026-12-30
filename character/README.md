# Character: Pattaraporn (SB-12, model replaced in SB-23, open hands in SB-24)

A stylized low-poly chibi figure for the portfolio hero, and her husky. Both
are the founder's own Meshy models (`me_lowpolygon.glb` and `dog.glb`); the
skeletons and all animations were added in three.js. They are designed figures, not realistic likenesses.

In SB-23 the human was replaced with the founder's new low-poly model. Its
look (face, hair, cap, clothes, texture) is Meshy's; nothing from the
earlier model was reused. The dog is unchanged.

In SB-24 Meshy's fists were replaced with open hands built in code, with
two-segment fingers and thumb on 20 extra bones, so she can catch the
cursor with both hands (the founder's request on SB-23 and SB-11).

## Who made what

The founder decided on SB-23 that the site shows **no Meshy credit line**.
Where the models come from is recorded here only so the next person knows
what was generated and what was built by hand.

| Made by Meshy | Built here (this folder) |
| --- | --- |
| Human: body, hair, cap (with its logos), clothes, bag and shoes as one textured mesh (10,000 triangles, 2048 px texture, eyes painted into the texture). Meshy's fists are cut out since SB-24 | Scale to 1.20 m with feet at y = 0, the cap's logos removed (the painted NY and New Era flag repainted with the cap's black, the raised NY smoothed into the cap), texture re-encoded to JPEG and reduced to 1024 px, the 22-bone skeleton and skin weights, the `idle`, `wave`, `sit` and `run` clips, export and compression. SB-24: the open hands (palm, wrist, fingers and thumb, 3,216 triangles in all, `src/hand.ts`), their 20 finger bones, and the finger poses in `wave` and `run` |
| Dog: the husky in a hoodie, one textured mesh (1.85 M triangles) | Reduction to 30 k triangles, scale to 0.50 m, texture to 1024 px, Meshy's 5.4 MB of per-face metadata removed, a 14-bone skeleton and skin weights, the `idle`, `sit` and `follow` clips (`src/dog.ts`) |

## Files the site uses

| File | What it is |
| --- | --- |
| `public/pattaraporn.glb` | The rigged, animated human (610,420 bytes, quantized; one mesh, one 1024 px JPEG texture) |
| `public/dog.glb` | The rigged, animated dog, separate so it can be placed and animated on its own (1.13 MB). 0.50 m tall, paws at y = 0, facing +Z |
| `public/pattaraporn-still.webp` | Transparent 900 x 1200 still for first paint and reduced motion |
| `public/pattaraporn-still.png` | Source of the WebP above, written by `npm run render`. Convert it again (WebP, quality 75) after each render |
| `src/limits.ts` | Safe look angles for mouse-follow and `applyLook()` |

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

**Finger bones** (SB-24, additions; the 22 names above are unchanged):
`thumb1L, thumb2L, index1L, index2L, middle1L, middle2L, ring1L, ring2L,
pinky1L, pinky2L` under `handL`, and the same ending in `R` under `handR`.
`1` is the base segment, `2` the tip (child of `1`). Like every bone in
this rig they have identity rest rotations; the bind pose is a relaxed hand,
a little curled. To open or close a hand, rotate each finger bone about its
curl axis (`FINGER_CURL_AXES` in `src/rig.ts`; positive closes toward the
palm) by `gripAngle(name, grip)` from `src/hand.ts`, where grip -1 is open
(fingers straight), 0 relaxed and 1 cupped. The clips and the page use the
same two functions.

**Clips**

| Clip | Length | Loop | Notes |
| --- | --- | --- | --- |
| `idle` | 4.0 s | repeat | Breathing, weight shift, head drift. Seamless. No blinks (painted eyes). |
| `wave` | 2.2 s | once | Right hand, open, palm turned to the visitor (SB-24). Ignore repeat triggers while it plays. |
| `sit` | 1.2 s | once, clamp | Ends seated on a seat about 0.21 m high. The seat is not included. |
| `run` | 0.6 s | repeat | SB-11. Running in place, two steps per loop, no root motion: the page moves and turns the figure. At timeScale 1 it matches 0.85 m/s. Hands loosely curled (SB-24). |

**Eyes: painted, no blink.** The founder chose (SB-23, option B) to keep
the eyes exactly as Meshy painted them into the face texture. They do not
move or blink. The bones `eyeL` / `eyeR` stay in the skeleton because the
contract names them, but nothing is attached to them, so rotating them shows
nothing; the eye limits are 0. The head and chest still follow the pointer.
There are no `lidL` / `lidR` meshes and no morph targets any more, so SB-11
code must not look for them.

The rebuilt-eye option (separate white, iris and morph-target lids) is still
in `src/character.ts`, switched off by `SEPARATE_EYES = false`.

**Dog bones:** `root, hips, spine, chest, head, legL, footL, legR, footR,
armL, pawL, armR, pawR, tail` (its left is +X).

**Dog clips** (the founder: it sits beside her in the hero and follows her
while the visitor scrolls)

| Clip | Length | Loop | Notes |
| --- | --- | --- | --- |
| `sit` | 0.8 s | once, clamp | Drops onto its bottom, legs forward. For the hero. |
| `follow` | 0.6 s | repeat | Waddle in place. Not played on the site since SB-27: the steps there are driven in code (`GAIT` in `app/character/dog.ts`). Kept in the file for other uses. |
| `idle` | 3.0 s | repeat | Breathing, head tilt, tail wag. Only chest, head and tail, so play it together with `sit` or `follow`. |

**Size and orientation:** 1.20 m tall including the cap, in metres, feet at
y = 0, facing +Z. 12,785 triangles in one mesh with one material (one draw
call for the figure; the hands share the body's texture through one
skin-coloured spot of it).

**Look limits** (radians, offsets added after `mixer.update()`):

| Part | Yaw | Pitch |
| --- | --- | --- |
| eyes | 0 | 0 |
| head | ±0.50 | ±0.28 |
| chest | ±0.15 | ±0.06 |

The eyes are 0 because they are painted (see above); the SB-12 model's
separate eyes used ±0.14 / ±0.10.

## Commands

```sh
npm install
# Only when the Meshy source changes. The download lives OUTSIDE the repo.
npm run prepare-lowpoly -- <me_lowpolygon.glb>   # -> src/assets/lowpoly-base.glb
npm run prepare-dog -- <dog.glb> [height]        # -> src/assets/dog-base.glb
npm run export                 # build in headless Chrome, compress -> public/*.glb
npm run export -- pattaraporn  # export only the human (leaves dog.glb alone)
npm run verify   # load the GLB in an empty scene: bones, clips, size < 5,000,000 bytes
npm run render   # review renders -> renders/ (not committed) + the still image
npm run dev      # preview page with clip buttons and a turntable
npm run hero-check  # SB-11: drive the built site (run `npm run build` at the repo root first)
npm run catch-check # SB-24: the two-handed catch on the built site, with a video -> renders/catch/
npm run extras-check # SB-15: dog, fish and petting on the built site, with a video -> renders/extras/
```

`prepare-lowpoly` scales the download to 1.20 m, puts the feet on y = 0,
removes the cap logos and re-encodes its texture; the rest of the pipeline reads only
`src/assets/lowpoly-base.glb`, so the Meshy download is never needed in the
repository.

## On the page (SB-11)

`app/character/controller.ts` (repository root) drives the figure in the
hero; `app/character/canvas.tsx` and `app/hero-character.tsx` are the React
glue. `npm run dev` / `npm run build` at the root copy `public/pattaraporn.glb`
from here to `public/character/` (git-ignored), so this folder stays the only
source of the model.

- **Follow:** chest, then head turn toward the pointer anywhere on the page
  (time constants 0.5 s and 0.25 s), inside the limits below. The eye layer
  exists but its limits are 0 (painted eyes).
- **Chase (hero only, mouse only):** she runs along the floor toward the
  pointer and stops when it is one arm's reach (0.16 m) to her side, within
  the visible width of the character frame minus 0.45 m on each side (about
  ±0.22 m at 1440 px wide, almost nothing at 768 px). She sets off again once
  it is 0.28 m away.
- **Catch (SB-24, hero only, mouse only):** standing still with the pointer
  within 0.5 m, she reaches for it with open fingers and closes her hand(s)
  on it when the palm gets there (within 5 cm):
  - pointer **at her side** (more than 0.10 m from the middle of her body,
    across the screen): the arm on that side, palm onto the cursor, as in
    the SB-11 demo;
  - pointer **over the middle of her body** (within 0.07 m): both arms, one
    hand each side of the cursor, in front of her body and no higher than
    her chin. In between she keeps what she was doing.
  When it moves away, the hands come down from where they were and the
  fingers open and relax (back to rest in about half a second). Off with
  reduced motion, on touch screens, while running, during a wave, and when
  `controller.chaseEnabled` is false. SB-14 sets that during its scroll
  animations and during `sit`.
- **Wave:** "Say hi" or a click on her. Presses during a wave are ignored.
- **Touch:** a finger held down is followed (look only, no chase); with no
  finger down she looks around slowly.
- **Reduced motion:** the still bind pose; nothing follows or loops. A wave
  the visitor asks for still plays.
- **Paused** while the hero is off screen.

## Husky, balloon fish and petting (SB-15)

Code only, in the repository root: `app/character/dog.ts`, `app/character/fish.ts`,
and step 5 of `app/character/controller.ts`. No model file changed: the dog is
`public/dog.glb` from SB-12 with its `idle`, `sit` and `follow` clips, the fish
are built in code, and the petting is a procedural pose on the human's
existing bones (no new clip). `scripts/copy-media.ts` now copies
`dog.glb` to `public/character/` as well.

- **Dog follows the cursor** (mouse in the hero only, like her chase): it
  walks along the floor 0.12 m in front of her, comes further forward when it
  passes her, and stops on the cursor's side of her, at least 0.24 m from
  her centre. If she stands near an edge and there is no room on that side,
  it stays on her other side. It never leaves the visible floor (half-width
  minus 0.27 m). It sits once it has arrived and the mouse has rested for
  1 s, and stands up before walking off again. Its head turns toward the
  cursor. On load it trots in from the right edge to its spot beside her.
- **Balloon fish:** three foil puffer fish behind her (one instanced mesh for
  the bodies, one for the eyes, one line set for the strings; a painted
  chrome matcap, no reflections). Each drifts on a soft spring around its
  home, floats away when the pointer comes within 0.30 m, drifts back once it
  goes, and keeps clear of her head. They float up out of the picture when
  she travels to Info, and come back with her.
- **Petting:** after 8 s without input (pointer, keys, wheel, scroll, touch)
  in the hero, she picks a side (toward the middle of the picture), the dog
  trots there and sits facing her, and she turns to it, crouches (hips
  0.085 m lower, two-bone leg IK keeps both feet on the floor), leans in and
  strokes the top of its head with the near hand, palm turned down. Any
  input ends it at once; she is back up in about 0.5 s.
- **SB-14 travel:** since the SB-27 review the dog stays in the hero: it
  fades out (about 0.3 s) as soon as her scroll travel starts and is not
  drawn or updated until she is back at the top; see SB-27 below. No
  following, petting or fleeing during travel or `sit`.
- **Reduced motion:** the dog sits still beside her and the fish hang still
  at home. No following, drifting or petting.
- **Slow devices:** after a 2 s warm-up the frame rate is measured in 2 s
  windows. A window under 45 fps removes the fish; the next one removes the
  dog. Nothing is put back during the visit, and nothing here touches her.
  `?extras=0|1|2` fixes the level for testing.
- `npm run extras-check` (after `npm run build` at the root) drives the built
  site through each acceptance criterion, with a clip, into `renders/extras/`.

## Naughty husky zoomies (SB-27)

Code only, in the repository root: `app/character/dog.ts` (`ZOOM`,
`startZoomies`, `stepZoomies`), the triggers in `app/character/canvas.tsx`
(`ZOOMIES`), and one line in `app/character/controller.ts` that holds the
petting until the dog is back. No model file changed and there is no new
clip: the steps are a gait driven in code on the leg, foot and arm bones
(see "Legs" below), and the poses are offsets on its existing bones after
the mixer.

- **When (the founder's choice on SB-27):** after 4 s without input in the
  hero, once per quiet spell; a click on the dog does not start it. Petting
  still comes at 8 s, but never during the run: she pets the dog 1.5 s
  after it is back.
- **What, in order (about 5 to 8 s):** stands up; **play bow** to the visitor
  (chest down, paws forward, head up, tail going fast); **zoomies**: one loop
  round her at 1.5 m/s (behind her and back in front), leaning into the bend,
  then a skid, a turn and three quarters of a loop the other way; **sudden
  stop** with a skid, a head tilt at the cursor, and a **dash** back to its
  spot, where it sits.
- **Where:** the hero only, on the visible floor (the same half-width as the
  following, minus the dog's size), from 0.34 m behind her to 0.24 m in front,
  and never closer than 0.27 m to her centre. If there is no room for a loop
  round her (the loop needs 0.34 m each side of her; at 768 px there is
  0.22 m, at 1440 px only when she stands near the middle), it **shuttles**
  back and forth in front of her three times instead, skidding at each end.
- **Ends:** a mouse move of more than 24 px. Its speed, depth and facing go to the ordinary following,
  which eases them back; a run cut short behind her goes round her, not
  through her. Scrolling (SB-14 travel) ends it too. A 12 s cut-off sends it
  home whatever happens.
- **Off:** reduced motion, while it
  trots in on load, while she pets it, during travel and at Info, and when
  the dog has been removed on a slow device.
- **Only in the hero (the founder's review):** the dog is shown only while
  her scroll travel has not started (`journey.progress === 0`). The cut-off
  is the start of her travel, not the hero leaving the screen: the dog is
  drawn in her canvas, which moves down the page with her, so until the
  hero left the screen it would ride along toward Info. On the way out it
  fades out where it is in about 0.3 s (any run ends; instantly with
  reduced motion); then it is hidden, and neither animated nor counted.
  Back at the top it reappears just off the right edge and trots in to its
  spot, as on load (with reduced motion it is simply there, seated). If the
  visitor comes back while it is still fading, it fades back in where it is.
  `DogController.present()` in `app/character/dog.ts`.
- `npm run zoomies-check` (after `npm run build` at the root) drives the
  built site through the acceptance criteria into `renders/zoomies/`.
- **Legs (the founder's review):** the `follow` clip only swung the legs
  ±0.45 rad at a fixed rate, which barely shows on legs this short, so the
  dog looked like it slid. It is no longer played. Instead `GAIT` in
  `app/character/dog.ts` swings the legs (±0.8 rad walking, up to ±1.15
  rad sprinting), rolls the hips up on the swinging leg's side and tips
  its toes up (there are no knees), swings the arms opposite, keeps the
  standing foot on the floor (within 3 mm, measured), and adds a waddle
  and, at speed, a bounce. The foot moves 6.4 cm fore and aft walking and
  8 cm sprinting, against 3.9 cm with the old clip (worked out from its
  ±0.45 rad, not measured). The step rate follows the ground speed (0.17 m per
  two steps, 1.6 to 4.2 cycles a second), in the zoomies, when following
  the cursor, walking home and during SB-14 travel. It fades back to the
  standing pose (or the `sit` clip) when the dog stops. Off with reduced
  motion.

## Known limits

- The cap's logos are removed (the founder's choice). Close up, at a
  glancing light, a very faint trace of the old NY outline can still be seen
  on the cap front.
- The eyes are painted, so they never blink or look at the pointer; only
  the head and chest follow it. Up close they are a little softer than in
  Meshy's download, because the whole texture ships at 1024 px instead of
  2048 px.
- The open hands are built in code, not by Meshy: they are smooth and
  evenly skin-coloured, without the painted shading of Meshy's texture, and
  the fingers do not spread apart beyond their fixed relaxed fan. Each
  finger segment is rigid (round joints, no skin creasing).
- When an arm swings forward (the catch, and already the `run` clip since
  SB-11), dark shards of the top show under the arm beside the bag strap.
  They are only visible from her side, not from the hero camera. Fixing them
  means reworking the body's arm skin weights; not done in SB-24.
- A few small flecks can show at the armpit at the top of the wave.
- In `sit` the trousers fold at the hip crease and a side strap of the
  trousers flaps outward.
- Skin weights are rule-based (by height and distance to the bones), not
  painted; the bag follows the hips and chest rigidly.
- SB-15: on narrow screens (768 px, phones) the dog's spot beside her
  overlaps her trouser leg; it sits in front of it, so nothing cuts through,
  but the two read as one group. While petting, her free hand just hangs.
  The petting hand is a rigid built hand, so it lies on the fur rather than
  sinking into it.
- SB-27: the legs are 4.5 cm long, so a stride that truly matched the floor
  at the 1.5 m/s sprint would need over 8 steps a second. The step rate is
  capped at 4.2 cycles a second and the swing made bigger instead, so at
  full sprint the feet still slide a little. There are no knees: the
  swinging foot only tips its toes up. On the front pass of the loop the dog runs across in front of
  her trouser legs. Behind her it is hidden by her body for a moment.
- Not tested on a real phone. Frame rate (60 fps) was measured only in
  headless Chrome on an Apple M3 Pro at 1280 x 800.

## Reference pictures

The founder's photos and the Meshy source picture were used only as visual
reference and are **not** in this repository. `.gitignore` blocks `.jpg`,
`.jpeg` and a `ref/` folder as a guard.
