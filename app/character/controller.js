// ==============================================================================
// Hero character controller (SB-11)
// ==============================================================================
//
// Plain three.js, no React: the hero component owns the canvas and calls
// `update()` once per frame. Everything that moves the figure lives here so
// the behaviour reads top to bottom:
//
//   1. Reset every bone to its rest pose, then let the clips (idle, run,
//      wave) write their keys with `mixer.update()`.
//   2. Chase: in the hero, with a mouse, the figure runs along the floor
//      toward the pointer and stops under it. The `run` clip runs in place;
//      the distance is covered here by moving the wrapper group.
//   3. Look: chest, head (and eyes, when the model has movable eyes) turn
//      toward the pointer, each with more delay than the one before.
//   4. Reach: standing near the pointer, the arm on that side stretches out
//      toward it and the hand curls when it gets there ("catch").
//
// Steps 3 and 4 are offsets added AFTER the mixer, otherwise the clip would
// overwrite them. All smoothing is time-based (`damp`), so it moves at the
// same speed at 60 and 120 Hz.

import * as THREE from 'three';
import { LOOK_LIMITS } from '../../character/src/limits.js';

const { damp, clamp } = THREE.MathUtils;

// ---- Framing -------------------------------------------------------------------
// The still image (character/public/pattaraporn-still.png) is rendered from
// the preview's `hero` view: 26° vertical field of view, 2.95 m away, 0.06 rad
// above, 0.12 of a half-turn to the side, aimed at 0.6 m. Here the camera
// stands straight in front and the FIGURE is turned instead. That gives the
// same picture while keeping "left/right on screen" equal to world x, the
// axis she runs along. Matching it exactly is what makes the swap from the
// still image to 3D invisible.
export const FRAMING = {
  fov: 26,
  distance: 2.95,
  elevation: 0.06,
  target: 0.6,
  homeYaw: -Math.PI * 0.12,
  stillAspect: 900 / 1200,
};

// ---- Tuning ------------------------------------------------------------------------
// Delays from the card: eyes about 0.1 s, head 0.25 s, shoulders 0.5 s. With
// exponential damping a time constant of T seconds is lambda = 1 / T.
const LAMBDA = { eyes: 10, head: 4, chest: 2 };

// Angles are worked out as if the pointer sat 0.9 m in front of her face.
// Smaller makes her swing her head for tiny pointer moves; larger makes her
// barely react.
const LOOK_DEPTH = 0.9;

// The chest takes a share of the turn and the head the rest, both inside the
// limits in character/src/limits.js (checked for hair clipping on SB-12/23).
const CHEST_SHARE = 0.3;

// Back to looking forward this long after the pointer leaves (acceptance 3).
const LEAVE_DELAY = 1.0;

// Chase. The chibi's legs are short: about 0.25 m a step, two steps per
// 0.6 s loop, so 0.85 m/s matches the clip at timeScale 1.
const RUN = {
  maxSpeed: 0.85,
  accel: 6, // lambda for the speed
  start: 0.12, // start running when the pointer is this far away (m)
  stop: 0.03, // ...and stop this close
  // Keep her inside the frame: the cap brim sticks out on her right and a
  // reaching arm adds 0.2 m on either side. Measured on the 1440 px renders.
  margin: 0.45,
  faceRun: 0.85 * (Math.PI / 2), // turn most of the way to the side while running
  turn: 8, // lambda for turning
};

// Reach: the arm is only about 0.2 m long, so "near" is generous; she
// stretches toward a pointer up to half a metre from her shoulder.
const REACH = { radius: 0.5, catch: 0.09, lambda: 6 };

// Touch with no finger down: a slow look-around between these angles.
const WANDER = { yaw: 0.35, pitch: 0.1, speed: 0.45 };

export class CharacterController {
  /**
   * @param {THREE.Group} model  the loaded glTF scene
   * @param {THREE.AnimationClip[]} clips  idle, wave, sit, run from the GLB
   * @param {{ reducedMotion: boolean }} options
   */
  constructor(model, clips, { reducedMotion }) {
    this.reducedMotion = reducedMotion;

    // The wrapper is what runs and turns; the model inside keeps its own root.
    this.group = new THREE.Group();
    this.group.rotation.y = FRAMING.homeYaw;
    this.group.add(model);

    this.bones = {};
    model.traverse((o) => {
      if (o.isBone) {
        this.bones[o.name] = o;
        o.userData.restP = o.position.clone();
        o.userData.restQ = o.quaternion.clone();
        // What the mixer last wrote (see update(), step 1). Starts at rest.
        o.userData.mixP = o.position.clone();
        o.userData.mixQ = o.quaternion.clone();
      }
    });
    this.boneList = Object.values(this.bones);

    // ---- Clips -------------------------------------------------------------
    // Weights are set by hand every frame instead of using crossFadeTo, so the
    // three layers (idle / run / wave) mix freely without a fade being cut off
    // halfway when the visitor changes their mind.
    this.mixer = new THREE.AnimationMixer(model);
    const find = (name) => clips.find((c) => c.name === name);
    this.idle = this.mixer.clipAction(find('idle'));
    this.wave = this.mixer.clipAction(find('wave'));
    const runClip = find('run');
    this.run = runClip ? this.mixer.clipAction(runClip) : null;
    this.wave.setLoop(THREE.LoopOnce, 1);
    this.wave.clampWhenFinished = true;
    for (const a of [this.idle, this.run]) if (a) { a.play(); a.setEffectiveWeight(0); }

    // ---- State ---------------------------------------------------------------
    this.pointer = {
      ndc: new THREE.Vector2(), // position over the canvas, -1..1 (can be outside)
      active: false, // a mouse is over the window, or a finger is down
      inHero: false, // ...and it is inside the hero section
      leftAt: -Infinity, // when it left (seconds, controller clock)
      touch: false, // the last pointer was a finger
    };
    this.chaseEnabled = true; // SB-14 switches this off during scroll animations
    this.time = 0;
    this.x = 0;
    this.speed = 0;
    this.running = false;
    this.runWeight = 0;
    this.waveWeight = 0;
    this.yaw = FRAMING.homeYaw;
    this.look = { eyes: { yaw: 0, pitch: 0 }, head: { yaw: 0, pitch: 0 }, chest: { yaw: 0, pitch: 0 } };
    this.reach = { L: 0, R: 0 };
    this.curl = { L: 0, R: 0 };
    this.halfWidth = 0.6; // updated from the camera each frame

    // Scratch objects, so the frame loop allocates nothing.
    this.tmp = {
      ray: new THREE.Raycaster(),
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.06), // z = 0.06 m
      hit: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      qp: new THREE.Quaternion(),
    };
  }

  // ---- Inputs ------------------------------------------------------------------------

  /** Pointer position over the canvas in normalised device coordinates. */
  setPointer(ndcX, ndcY, { inHero, touch }) {
    this.pointer.ndc.set(ndcX, ndcY);
    this.pointer.active = true;
    this.pointer.inHero = inHero;
    this.pointer.touch = touch;
  }

  /** The mouse left the window, or the finger lifted. */
  pointerLeft() {
    if (!this.pointer.active) return;
    this.pointer.active = false;
    this.pointer.leftAt = this.time;
  }

  /**
   * Wave once. Returns false (and does nothing) while a wave is already
   * playing, so pressing "Say hi" quickly never stacks gestures (acceptance 4).
   */
  sayHi() {
    if (this.wave.isRunning()) return false;
    this.wave.reset().play();
    return true;
  }

  // ---- Frame ----------------------------------------------------------------------------

  update(dt, camera) {
    this.time += dt;
    const p = this.pointer;
    const { tmp } = this;

    // 1. Undo last frame's look and reach offsets, then run the clips.
    //    Restore the pose the MIXER wrote last frame, not the rest pose:
    //    the mixer only writes a bone when its keyed value changes, so on a
    //    held key (the raised arm in the middle of `wave`) it would not write
    //    again, and a bone reset to rest would stay at rest. Without any
    //    restore, the offsets (rotateY/rotateX) would pile up frame after frame.
    for (const bone of this.boneList) {
      bone.position.copy(bone.userData.mixP);
      bone.quaternion.copy(bone.userData.mixQ);
    }

    // Visible half-width of the floor, for the chase area.
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * FRAMING.distance;
    this.halfWidth = halfH * camera.aspect;

    // Where the pointer is in the world: on a vertical plane just in front of
    // her chest (z = 0.06 m). Close to the body, so a reaching arm stretches
    // out sideways in the plane of the screen; a plane further forward made
    // the arm point at the camera and read as a raised fist.
    tmp.ray.setFromCamera(p.ndc, camera);
    const hasPoint = tmp.ray.ray.intersectPlane(tmp.plane, tmp.hit) !== null;
    const P = tmp.hit;

    const recentlyLeft = this.time - p.leftAt < LEAVE_DELAY;
    const tracking = !this.reducedMotion && hasPoint && (p.active || recentlyLeft);

    // 2. Chase. Only with a mouse inside the hero; never with reduced motion,
    //    while SB-14 has it switched off, or during a wave.
    const waving = this.wave.isRunning();
    const chase = tracking && p.active && p.inHero && !p.touch && this.chaseEnabled && !waving;
    const area = Math.max(0, this.halfWidth - RUN.margin);
    // Without a chase she walks back home, except with reduced motion, where
    // nothing moves at all.
    const goal = chase ? clamp(P.x, -area, area) : (this.reducedMotion ? this.x : 0);
    const gap = goal - this.x;
    if (!this.running && Math.abs(gap) > RUN.start && !waving && !this.reducedMotion) this.running = true;
    if (this.running && (Math.abs(gap) < RUN.stop || waving)) this.running = false;
    // Ease off as she arrives so she does not overshoot.
    const wantSpeed = this.running ? Math.sign(gap) * Math.min(RUN.maxSpeed, Math.abs(gap) * 4) : 0;
    this.speed = damp(this.speed, wantSpeed, RUN.accel, dt);
    this.x += this.speed * dt;
    this.group.position.x = this.x;

    const speedShare = Math.min(1, Math.abs(this.speed) / RUN.maxSpeed);
    this.runWeight = this.run ? damp(this.runWeight, this.running ? Math.max(0.35, speedShare) : 0, 10, dt) : 0;
    // Turn from the home angle toward the way she runs (+x faces +pi/2).
    const turnShare = Math.min(1, this.runWeight * 1.6);
    const faceYaw = FRAMING.homeYaw + (Math.sign(this.speed) * RUN.faceRun - FRAMING.homeYaw) * turnShare;
    this.yaw = damp(this.yaw, faceYaw, RUN.turn, dt);
    this.group.rotation.y = this.yaw;

    // Clip weights: the wave fades in over 0.25 s and out over its last 0.3 s.
    if (waving) {
      const t = this.wave.time;
      const len = this.wave.getClip().duration;
      this.waveWeight = clamp(Math.min(t / 0.25, (len - t) / 0.3), 0, 1);
    } else this.waveWeight = 0;
    const base = 1 - this.waveWeight;
    // Reduced motion: a still pose with no idle loop. A wave the visitor asks
    // for with "Say hi" still plays, because they started it.
    this.idle.setEffectiveWeight(this.reducedMotion ? 0 : base * (1 - this.runWeight));
    if (this.run) {
      this.run.setEffectiveWeight(base * this.runWeight);
      this.run.timeScale = Math.max(0.6, speedShare);
    }
    this.wave.setEffectiveWeight(this.waveWeight);
    this.mixer.update(dt);
    for (const bone of this.boneList) {
      bone.userData.mixP.copy(bone.position);
      bone.userData.mixQ.copy(bone.quaternion);
    }

    // 3. Look. Targets in the figure's own frame: the world direction to the
    //    pointer minus the way her body faces.
    let yaw = 0;
    let pitch = 0;
    if (tracking) {
      this.bones.head.getWorldPosition(tmp.a);
      yaw = Math.atan2(P.x - tmp.a.x, LOOK_DEPTH) - this.yaw;
      pitch = Math.atan2(tmp.a.y - P.y, LOOK_DEPTH);
    } else if (!this.reducedMotion && p.touch) {
      // Touch with no finger down: a slow look-around so she still feels
      // alive, centred on the visitor rather than on her turned body.
      const t = this.time * WANDER.speed;
      yaw = -FRAMING.homeYaw * 0.5 + WANDER.yaw * Math.sin(t) * Math.sin(t * 0.37 + 1);
      pitch = WANDER.pitch * Math.sin(t * 0.61);
    }
    const L = LOOK_LIMITS;
    const chestYaw = clamp(yaw * CHEST_SHARE, -L.chest.yaw, L.chest.yaw);
    const chestPitch = clamp(pitch * CHEST_SHARE, -L.chest.pitch, L.chest.pitch);
    const targets = {
      chest: { yaw: chestYaw, pitch: chestPitch },
      head: {
        yaw: clamp(yaw - chestYaw, -L.head.yaw, L.head.yaw),
        pitch: clamp(pitch - chestPitch, -L.head.pitch, L.head.pitch),
      },
      eyes: { yaw: clamp(yaw, -L.eyes.yaw, L.eyes.yaw), pitch: clamp(pitch, -L.eyes.pitch, L.eyes.pitch) },
    };
    // While running the body already turns toward the pointer; keep the head
    // mostly forward so it does not twist over the shoulder. During a wave
    // she turns half as far, so the waving hand stays in view.
    const lookShare = (1 - 0.7 * this.runWeight) * (1 - 0.5 * this.waveWeight);
    for (const part of ['eyes', 'head', 'chest']) {
      this.look[part].yaw = damp(this.look[part].yaw, targets[part].yaw * lookShare, LAMBDA[part], dt);
      this.look[part].pitch = damp(this.look[part].pitch, targets[part].pitch * lookShare, LAMBDA[part], dt);
    }
    const add = (bone, { yaw: y, pitch: x }) => { bone.rotateY(y); bone.rotateX(x); };
    add(this.bones.chest, this.look.chest);
    add(this.bones.head, this.look.head);
    // The eye limits are 0 with the painted eyes (SB-23), so this does nothing
    // today; it starts working if separate eyes come back.
    add(this.bones.eyeL, this.look.eyes);
    add(this.bones.eyeR, this.look.eyes);

    // 4. Reach: the arm on the pointer's side, only when standing, never
    //    during a wave (the right arm is busy and the left would look odd).
    this.group.updateMatrixWorld(true);
    const side = P.x > this.x ? 'L' : 'R';
    for (const s of ['L', 'R']) {
      this.bones[`upperArm${s}`].getWorldPosition(tmp.a);
      const near = tracking && p.active && !p.touch && tmp.a.distanceTo(P) < REACH.radius;
      const want = near && s === side && !waving && this.runWeight < 0.15 ? 1 : 0;
      this.reach[s] = damp(this.reach[s], want, REACH.lambda, dt);
      if (this.reach[s] > 0.001) this.aimArm(s, P, this.reach[s], dt);
      else this.curl[s] = 0;
    }
  }

  /**
   * Point a straightened arm at P, blended by w. The rig's bones all have
   * identity rest rotations, so the upper arm's rest direction is simply the
   * direction to its elbow; turning that onto the direction to P (in the
   * shoulder's space) is the whole "IK". Two bones this short do not need more.
   */
  aimArm(s, P, w, dt) {
    const { a, b, q, qp } = this.tmp;
    const upper = this.bones[`upperArm${s}`];
    const lower = this.bones[`lowerArm${s}`];
    const hand = this.bones[`hand${s}`];

    upper.getWorldPosition(a);
    b.copy(P).sub(a).normalize();
    // Into the parent's space, and never backwards into her own body.
    upper.parent.getWorldQuaternion(qp);
    b.applyQuaternion(qp.invert());
    b.z = Math.max(b.z, 0.1);
    b.normalize();
    a.copy(lower.userData.restP).normalize();
    q.setFromUnitVectors(a, b);
    upper.quaternion.slerp(q, w);
    lower.quaternion.slerp(lower.userData.restQ, w);

    // Catch: once the hand is at the pointer, curl the wrist in.
    // TODO(SB-11 follow-up): open hands with finger bones that close on the
    // cursor, as the founder decided on SB-23. The Meshy model has fists,
    // so for now the catch is a wrist curl.
    upper.updateMatrixWorld(true);
    hand.getWorldPosition(a);
    const caught = a.distanceTo(P) < REACH.catch ? 1 : 0;
    this.curl[s] = damp(this.curl[s], caught * w, 10, dt);
    hand.rotateX(-0.6 * this.curl[s]);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
