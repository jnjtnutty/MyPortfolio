// ==============================================================================
// Look limits for the mouse-follow layer (SB-11)
// ==============================================================================
//
// Radians, as offsets on top of whatever the current clip sets. Yaw turns
// left/right (+ = toward the character's left, the viewer's right), pitch
// nods (+ = look down). These are the ranges the clipping renders on SB-12
// were checked at; going past them can push the long hair into the shoulders
// or (with separate eyes) slide the iris past the white of the eye.
//
// Order of influence (eyes lead, then head, then shoulders) is SB-11's job.

export const LOOK_LIMITS = {
  // Zero: the founder chose Meshy's painted eyes (SB-23, option B), so the
  // eyeL / eyeR bones carry no geometry and turning them shows nothing. The
  // head and chest still follow the pointer. (With option A's separate eyes
  // this was { yaw: 0.08, pitch: 0.06 }.)
  eyes: { yaw: 0, pitch: 0 },
  head: { yaw: 0.5, pitch: 0.28 },
  chest: { yaw: 0.15, pitch: 0.06 },
};

/**
 * Apply a look offset to the bones after mixer.update(). `look` holds
 * { yaw, pitch } per part, already clamped and damped by the caller. Kept
 * here so the render script and SB-11 rotate the same way.
 */
type Rotation = { yaw?: number; pitch?: number };
export function applyLook(byName: Record<string, import('three').Bone>, look: Partial<Record<keyof typeof LOOK_LIMITS, Rotation>>) {
  const add = (bone: import('three').Bone, { yaw = 0, pitch = 0 }: Rotation) => {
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
