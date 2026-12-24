// ==============================================================================
// Look limits for the mouse-follow layer (SB-11)
// ==============================================================================
//
// Radians, as offsets on top of whatever the current clip sets. Yaw turns
// left/right (+ = toward the character's left, the viewer's right), pitch
// nods (+ = look down). These are the ranges the clipping renders on SB-12
// were checked at; going past them can push the long hair into the shoulders
// or slide the iris past the white of the eye.
//
// Order of influence (eyes lead, then head, then shoulders) is SB-11's job.

export const LOOK_LIMITS = {
  // The eyeball shell is 15 cm in radius, so 0.14 rad slides the iris 2.1 cm,
  // inside the 2.4 cm of eyeball kept around the opening (character.js).
  eyes: { yaw: 0.14, pitch: 0.1 },
  head: { yaw: 0.5, pitch: 0.28 },
  chest: { yaw: 0.15, pitch: 0.06 },
};

/**
 * Apply a look offset to the bones after mixer.update(). `look` holds
 * { yaw, pitch } per part, already clamped and damped by the caller. Kept
 * here so the render script and SB-11 rotate the same way.
 */
export function applyLook(byName, look) {
  const add = (bone, { yaw = 0, pitch = 0 }) => {
    bone.rotateY(yaw);
    bone.rotateX(pitch);
  };
  if (look.chest) add(byName.chest, look.chest);
  if (look.head) add(byName.head, look.head);
  if (look.eyes) {
    add(byName.eyeL, look.eyes);
    add(byName.eyeR, look.eyes);
  }
}
