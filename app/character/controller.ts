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
//      toward the pointer and stops when it is within an arm's reach at her
//      side. The `run` clip runs in place; the distance is covered here by
//      moving the wrapper group.
//   3. Look: chest, head (and eyes, when the model has movable eyes) turn
//      toward the pointer, each with more delay than the one before.
//   4. Catch (SB-24): standing near the pointer, she reaches for it with open
//      hands and closes them on it. Pointer at her side: the arm on that side
//      (as in the SB-11 demo). Pointer over the middle of her body: both
//      arms, one hand each side of it. When it moves away the hands open and
//      relax.
//   5. Pet (SB-15): after 8 s without any input she turns to the husky,
//      crouches (feet kept on the floor) and strokes its head with the hand
//      on its side. Any input brings her straight back to steps 2-4.
//
// Steps 3 to 5 are offsets added AFTER the mixer, otherwise the clip would
// overwrite them. All smoothing is time-based (`damp`), so it moves at the
// same speed at 60 and 120 Hz.

import * as THREE from 'three';
import { LOOK_LIMITS } from '../../character/src/limits';
import { FINGER_CURL_AXES } from '../../character/src/rig';
import { fingerBoneNames, gripAngle } from '../../character/src/hand';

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
// limits in character/src/limits.ts (checked for hair clipping on SB-12/23).
const CHEST_SHARE = 0.3;

// Back to looking forward this long after the pointer leaves (acceptance 3).
const LEAVE_DELAY = 1.0;

// Chase. The chibi's legs are short: about 0.25 m a step, two steps per
// 0.6 s loop, so 0.85 m/s matches the clip at timeScale 1.
const RUN = {
  maxSpeed: 0.85,
  accel: 6, // lambda for the speed
  start: 0.12, // start running when the goal is this far away (m)
  stop: 0.03, // ...and stop this close
  // Chasing: stop with the pointer this far to her side, inside one arm's
  // reach, so she can catch it one-handed (the founder on SB-24: "use one
  // hand like the first demo"). She sets off again once it is 0.28 m away.
  arrive: 0.16,
  // Keep her inside the frame: the cap brim sticks out on her right and a
  // reaching arm adds 0.2 m on either side. Measured on the 1440 px renders.
  margin: 0.45,
  faceRun: 0.85 * (Math.PI / 2), // turn most of the way to the side while running
  turn: 8, // lambda for turning
};

// Catch (SB-24). The arms are short (shoulder to palm about 0.25 m), so
// "near" is generous: she starts reaching for a pointer up to half a metre
// from the shoulder (one hand) or from between the shoulders (both hands),
// and her hands close only when they actually get to it.
const REACH = {
  radius: 0.5, // start reaching within this distance (m)
  // Both hands when the pointer is within `centre` of the middle of her
  // body (about half her chest's width on screen); one hand once it is
  // further than centre + `centreHysteresis` to a side. In between she keeps
  // what she was doing, so the choice does not flicker.
  centre: 0.07,
  centreHysteresis: 0.03,
  lambda: 5, // how quickly the arms go out and come back
  // Both hands: the cursor sits between the palms, each hand this far to
  // its side of it, and this far in front of her body (the pointer plane at
  // z = 0.06 is inside the torso, and hands there would sink into her chest).
  halfGap: 0.045,
  minFront: 0.17,
  // Never aim both hands higher than about her chin. Straight up is almost
  // a half-turn from the hanging arm, and blending into or out of it swung
  // both arms out sideways (seen in the first catch video).
  maxHeight: 0.72,
  // One hand, at her side: the palm goes onto the cursor itself, only a
  // little in front of the body, and may reach up beside her head, as the
  // SB-11 arm did.
  oneFront: 0.08,
  oneMaxHeight: 1.05,
  // The palm's centre, measured along the hand from the wrist joint.
  palm: 0.045,
  // Close when every reaching palm is this close to its aim point; let go
  // when one is further than `release` (hysteresis, so it does not flicker).
  catch: 0.05,
  release: 0.08,
};
// Grip from -1 (fingers straight) through 0 (relaxed) to 1 (cupped round the
// cursor). Closing is quick, a snatch; opening is slower, so letting go
// never snaps.
const GRIP = { reaching: -1, caught: 1, close: 8, open: 4 };

// Pet (SB-15). The dog (app/character/dog.ts) sits `gap` to her side, a
// little in front; she turns `yaw` toward it, lowers her hips `drop` metres
// with the knees going forward, leans in, and strokes the top of its head
// with the near hand, back and forth along the way it faces.
const PET = {
  after: 8, // seconds without input (the card)
  gap: 0.3,
  yaw: 0.6,
  drop: 0.085, // her legs are 0.28 m from hip to ankle; this bends the knees about 70 degrees
  lean: 0.2, // forward, spine (the chest takes half again)
  roll: 0.1, // sideways toward the dog
  in: 2.2, // lambda for crouching down (about 1 s)
  out: 5, // ...and for getting up when the visitor comes back
  strokeHz: 0.9,
  strokeAmp: 0.03, // m along the dog's head
  palmLift: 0.012, // the palm's thickness above the fur
  grip: -0.45, // fingers flat-ish while stroking
};

// Touch with no finger down: a slow look-around between these angles.
const WANDER = { yaw: 0.35, pitch: 0.1, speed: 0.45 };

export class CharacterController {
  reducedMotion;
  group;
  bones: Record<string, THREE.Bone>;
  boneList;
  mixer;
  idle;
  wave;
  sit;
  sitProgress;
  travelVelocity;
  run;
  pointer;
  chaseEnabled;
  time;
  x;
  speed;
  running;
  runWeight;
  waveWeight;
  yaw;
  look;
  reach;
  hands;
  caught;
  grip;
  aimLocal;
  fingers: Record<string, { bone: THREE.Bone; name: string; axis: THREE.Vector3 }[]>;
  halfWidth;
  dog: import('./dog').DogController | null;
  idleFor;
  petting;
  petSide;
  petGap;
  petWeight;
  tmp;
  camera!: THREE.PerspectiveCamera;

  /** Animate the loaded scene with the idle, wave, sit and optional run clips. */
  constructor(model: THREE.Object3D, clips: THREE.AnimationClip[], { reducedMotion }: { reducedMotion: boolean }) {
    this.reducedMotion = reducedMotion;

    // The wrapper is what runs and turns; the model inside keeps its own root.
    this.group = new THREE.Group();
    this.group.rotation.y = FRAMING.homeYaw;
    this.group.add(model);

    this.bones = {};
    model.traverse((o) => {
      if (o instanceof THREE.Bone) {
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
    const find = (name: string) => {
      const clip = clips.find((c) => c.name === name);
      if (!clip) throw new Error(`Missing animation clip: ${name}`);
      return clip;
    };
    this.idle = this.mixer.clipAction(find('idle'));
    this.wave = this.mixer.clipAction(find('wave'));
    this.sit = this.mixer.clipAction(find('sit'));
    this.sit.play().setEffectiveWeight(0);
    this.sit.paused = true;
    this.sit.setLoop(THREE.LoopOnce, 1);
    this.sit.clampWhenFinished = true;
    this.sitProgress = 0;
    this.travelVelocity = 0;
    const runClip = clips.find((clip) => clip.name === 'run');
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
    this.reach = { L: 0, R: 0 }; // how far each arm is out, 0..1
    this.hands = 'both'; // which hands catch: 'both', 'L' (her left, +x) or 'R'
    this.caught = false;
    this.grip = { L: 0, R: 0 };
    this.aimLocal = new THREE.Vector3(0, 0.45, 0.2); // where the hands aim, in her frame
    // Finger bones and their curl axes, per side. A model without finger
    // bones (the SB-23 file) simply gets no grip.
    this.fingers = {};
    for (const s of ['L', 'R'] as const) {
      this.fingers[s] = fingerBoneNames(s)
        .filter((name) => this.bones[name])
        .map((name) => ({ bone: this.bones[name], name, axis: new THREE.Vector3().fromArray(FINGER_CURL_AXES[name]) }));
    }
    this.halfWidth = 0.6; // updated from the camera each frame

    // Pet (SB-15). `dog` is the DogController, set by canvas.tsx once the dog
    // has loaded, and set back to null when a slow phone drops it.
    this.dog = null;
    this.idleFor = 0; // seconds since the last input
    this.petting = false;
    this.petSide = 1; // +1: the dog on her left (+x, screen right), -1 on her right
    this.petGap = PET.gap;
    this.petWeight = 0; // 0 standing .. 1 crouched with the hand on the dog

    // Scratch objects, so the frame loop allocates nothing.
    this.tmp = {
      ray: new THREE.Raycaster(),
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.06), // z = 0.06 m
      hit: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      c: new THREE.Vector3(),
      e: new THREE.Vector3(),
      h: new THREE.Vector3(),
      pole: new THREE.Vector3(),
      aim: { L: new THREE.Vector3(), R: new THREE.Vector3() },
      petAim: new THREE.Vector3(),
      feet: { L: { p: new THREE.Vector3(), q: new THREE.Quaternion() }, R: { p: new THREE.Vector3(), q: new THREE.Quaternion() } },
      n: new THREE.Vector3(),
      d: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      qp: new THREE.Quaternion(),
      qw: new THREE.Quaternion(),
    };
  }

  // ---- Inputs ------------------------------------------------------------------------

  /** Pointer position over the canvas in normalised device coordinates. */
  setPointer(ndcX: number, ndcY: number, { inHero, touch }: { inHero: boolean; touch: boolean }) {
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
   * The visitor did something: moved or pressed the pointer, a key, the
   * wheel, a scroll. Restarts the 8 s count and ends petting (acceptance 4).
   */
  noteInput() {
    this.idleFor = 0;
    this.petting = false;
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

  update(dt: number, camera: THREE.PerspectiveCamera) {
    this.time += dt;
    this.camera = camera; // read by scripts/hero-check.ts to aim the mouse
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
    const tracking = this.chaseEnabled && !this.reducedMotion && hasPoint && (p.active || recentlyLeft);

    // 2. Chase. Only with a mouse inside the hero; never with reduced motion,
    //    while SB-14 has it switched off, or during a wave.
    const waving = this.wave.isRunning();
    const area = Math.max(0, this.halfWidth - RUN.margin);

    // 5a. Pet: count the time without input, only in the hero, with the dog
    //     there, and never with reduced motion (no petting at all then).
    const canPet = !!this.dog && this.chaseEnabled && !this.reducedMotion && !waving;
    if (canPet) this.idleFor += dt;
    else { this.idleFor = 0; this.petting = false; }
    // SB-27: never start petting while the dog has the zoomies. The count
    // is held 1.5 s short of `after`, so once the dog is back and sitting
    // she pets it 1.5 s later, as if calming it down.
    if (this.dog?.zooming && !this.petting) this.idleFor = Math.min(this.idleFor, PET.after - 1.5);
    let petGoal = null;
    if (canPet && (this.petting || this.idleFor >= PET.after)) {
      // Which side: the side the dog is on, unless it would not fit on
      // screen there; then the other side. If neither fits from where she
      // stands, she steps over so that it does.
      const dogArea = this.dog!.area(camera);
      const range = (s: number) => [Math.max(-area, -dogArea - s * PET.gap), Math.min(area, dogArea - s * PET.gap)];
      if (!this.petting) {
        // Off centre, the dog goes on the side toward the middle: turned
        // toward it, her cap brim then points into the picture too, not off
        // its edge. Near the middle, the side the dog is already on.
        let s = Math.abs(this.x) > 0.05 ? -Math.sign(this.x) : Math.sign(this.dog!.x - this.x) || 1;
        const [lo, hi] = range(s);
        if (this.x < lo - 0.01 || this.x > hi + 0.01) s = -s;
        this.petSide = s;
        this.petting = true;
      }
      const [lo, hi] = range(this.petSide);
      petGoal = lo <= hi ? clamp(this.x, lo, hi) : 0;
    }
    const petting = this.petting;

    const chase = tracking && p.active && p.inHero && !p.touch && this.chaseEnabled && !waving && !petting;
    // Without a chase she walks back home, except with reduced motion, where
    // nothing moves at all.
    // Chasing, she runs to a spot one arm's reach (`arrive`) short of the
    // pointer, on the side she comes from, so it ends up at her side; a
    // pointer already that close needs no step at all.
    let goal;
    if (chase) {
      const d = P.x - this.x;
      const beside = clamp(P.x - Math.sign(d) * RUN.arrive, -area, area);
      goal = this.running || Math.abs(d) > RUN.arrive + RUN.start ? beside : this.x;
    } else if (petting) goal = petGoal!;
    else goal = this.reducedMotion ? this.x : 0;
    const gap = goal - this.x;
    if (!this.running && Math.abs(gap) > RUN.start && !waving && !this.reducedMotion) this.running = true;
    if (this.running && (Math.abs(gap) < RUN.stop || waving)) this.running = false;
    // Ease off as she arrives so she does not overshoot.
    const wantSpeed = this.running ? Math.sign(gap) * Math.min(RUN.maxSpeed, Math.abs(gap) * 4) : 0;
    this.speed = damp(this.speed, wantSpeed, RUN.accel, dt);
    this.x += this.speed * dt;
    this.group.position.x = this.x;

    const speedShare = Math.min(1, Math.abs(this.speed) / RUN.maxSpeed);
    this.runWeight = this.run ? damp(this.runWeight, this.travelVelocity ? 1 : this.running ? Math.max(0.35, speedShare) : 0, 10, dt) : 0;
    // Turn from the home angle toward the way she runs (+x faces +pi/2).
    const turnShare = Math.min(1, this.runWeight * 1.6);
    // Petting, she turns toward the dog instead of the camera.
    const standYaw = petting ? this.petSide * PET.yaw : FRAMING.homeYaw;
    const faceYaw = standYaw + (Math.sign(this.speed) * RUN.faceRun - standYaw) * turnShare;
    this.yaw = damp(this.yaw, this.travelVelocity ? Math.sign(this.travelVelocity) * Math.PI * 35 / 180 : faceYaw, RUN.turn, dt);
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
    this.sit.time = this.sitProgress * this.sit.getClip().duration;
    this.sit.setEffectiveWeight(Number(this.sitProgress > 0));
    this.idle.setEffectiveWeight(this.reducedMotion || this.sitProgress ? 0 : base * (1 - this.runWeight));
    if (this.run) {
      this.run.setEffectiveWeight(base * this.runWeight);
      this.run.timeScale = this.travelVelocity ? clamp(Math.abs(this.travelVelocity) / 900, 0.6, 1.4) : Math.max(0.6, speedShare);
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
    if (petting) {
      // Petting: at the dog's head, wherever the pointer is.
      this.dog!.headTop(tmp.petAim);
      this.bones.head.getWorldPosition(tmp.a);
      yaw = Math.atan2(tmp.petAim.x - tmp.a.x, Math.max(0.3, tmp.petAim.z - tmp.a.z)) - this.yaw;
      pitch = Math.atan2(tmp.a.y - tmp.petAim.y, 0.35);
    } else if (tracking) {
      this.bones.head.getWorldPosition(tmp.a);
      yaw = Math.atan2(P.x - tmp.a.x, LOOK_DEPTH) - this.yaw;
      pitch = Math.atan2(tmp.a.y - P.y, LOOK_DEPTH);
    } else if (this.chaseEnabled && !this.reducedMotion && p.touch) {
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
    for (const part of ['eyes', 'head', 'chest'] as const) {
      this.look[part].yaw = damp(this.look[part].yaw, targets[part].yaw * lookShare, LAMBDA[part], dt);
      this.look[part].pitch = damp(this.look[part].pitch, targets[part].pitch * lookShare, LAMBDA[part], dt);
    }
    const add = (bone: THREE.Bone, { yaw: y, pitch: x }: { yaw: number; pitch: number }) => { bone.rotateY(y); bone.rotateX(x); };
    add(this.bones.chest, this.look.chest);
    add(this.bones.head, this.look.head);
    // The eye limits are 0 with the painted eyes (SB-23), so this does nothing
    // today; it starts working if separate eyes come back.
    add(this.bones.eyeL, this.look.eyes);
    add(this.bones.eyeR, this.look.eyes);

    // 4. Catch, only when standing still in the hero with a mouse, never
    //    during a wave, with reduced motion (tracking is off), or while
    //    SB-14 has the chase switched off (scroll animations and `sit`).
    const canReach = tracking && p.active && p.inHero && !p.touch && this.chaseEnabled
      && !waving && !petting && this.runWeight < 0.15;

    // One hand or both: by how far the pointer is from the middle of her
    // body, across the screen.
    const dx = P.x - this.x;
    if (Math.abs(dx) < REACH.centre) this.hands = 'both';
    else if (Math.abs(dx) > REACH.centre + REACH.centreHysteresis) this.hands = dx > 0 ? 'L' : 'R';
    const both = this.hands === 'both';

    let near = false;
    if (canReach) {
      this.bones.upperArmL.getWorldPosition(tmp.a);
      this.bones.upperArmR.getWorldPosition(tmp.b);
      if (both) tmp.c.addVectors(tmp.a, tmp.b).multiplyScalar(0.5);
      else tmp.c.copy(this.hands === 'L' ? tmp.a : tmp.b);
      near = tmp.c.distanceTo(P) < REACH.radius;
    }
    const active = (s: string) => near && (both || this.hands === s);
    for (const s of ['L', 'R'] as const) this.reach[s] = damp(this.reach[s], active(s) ? 1 : 0, REACH.lambda, dt);

    // Aim point in her own frame, updated only while the pointer is near:
    // when it leaves, her hands come down from where they were rather than
    // following it away. In front of the body: when the pointer plane is too
    // close to her, slide the point along the camera ray (not straight
    // forward), so on screen it stays exactly under the cursor.
    if (near) {
      const t = this.aimLocal;
      const front = both ? REACH.minFront : REACH.oneFront;
      t.copy(P);
      this.group.worldToLocal(t);
      if (t.z < front) {
        tmp.e.copy(tmp.ray.ray.origin);
        this.group.worldToLocal(tmp.e); // camera, in her frame
        tmp.h.subVectors(t, tmp.e); // ray direction, in her frame
        t.copy(tmp.e).addScaledVector(tmp.h, (front - tmp.e.z) / tmp.h.z);
      }
      t.y = Math.min(t.y, both ? REACH.maxHeight : REACH.oneMaxHeight);
    }

    // Each arm that is out: both hands one each side of the cursor, a single
    // hand right on it.
    let worst = 0;
    let anyOut = false;
    for (const s of ['L', 'R'] as const) {
      if (this.reach[s] <= 0.001) continue;
      anyOut = true;
      tmp.aim[s].copy(this.aimLocal);
      if (both) tmp.aim[s].x += (s === 'L' ? 1 : -1) * REACH.halfGap;
      this.group.localToWorld(tmp.aim[s]);
      const off = this.reachArm(s, tmp.aim[s], this.reach[s]);
      if (active(s)) worst = Math.max(worst, this.reach[s] > 0.9 ? off : Infinity);
    }
    // Caught once every reaching palm is there; let go when one drifts off,
    // the pointer leaves, or she switches between one and two hands.
    const reaching = near && anyOut;
    if (!this.caught && reaching && worst < REACH.catch) this.caught = true;
    else if (this.caught && (!reaching || worst > REACH.release)) this.caught = false;

    // Fingers: open while reaching, closed when caught, relaxed otherwise
    // (and always relaxed on a hand that is not catching).
    const petHand = this.petSide > 0 ? 'L' : 'R';
    for (const s of ['L', 'R'] as const) {
      let want = active(s) ? (this.caught ? GRIP.caught : GRIP.reaching * this.reach[s]) : 0;
      if (s === petHand && this.petWeight > 0.001) want = PET.grip * this.petWeight;
      const g = this.grip[s];
      this.grip[s] = damp(g, want, want > g ? GRIP.close : GRIP.open, dt);
      if (Math.abs(this.grip[s]) < 0.001) continue;
      for (const f of this.fingers[s]) {
        f.bone.quaternion.multiply(tmp.q.setFromAxisAngle(f.axis, gripAngle(f.name, this.grip[s])));
      }
    }

    // 5b. Pet: crouch and stroke, once the dog sits where she asked and she
    //     has stopped walking. Getting up is quicker than going down, so
    //     the visitor's input is answered at once.
    const petReady = petting && this.dog?.readyToBePetted && !this.running && Math.abs(this.speed) < 0.05;
    this.petWeight = damp(this.petWeight, petReady ? 1 : 0, petReady ? PET.in : PET.out, dt);
    if (this.petWeight > 0.001 && this.dog) this.crouchAndPet(petHand);
  }

  /**
   * Step 5b. Lower the hips with both feet held where they were (two-bone
   * leg IK, knees forward), lean toward the dog, then put the near palm on
   * the top of its head (the same arm solver as the catch) and turn the
   * palm to face down. Blended by `petWeight` (smoothstep, so it eases in
   * and out of the pose).
   */
  crouchAndPet(s: string) {
    const { tmp } = this;
    const x = this.petWeight;
    const w = x * x * (3 - 2 * x);
    const b = this.bones;

    // Feet before the crouch: these stay put.
    for (const side of ['L', 'R'] as const) {
      b[`foot${side}`].getWorldPosition(tmp.feet[side].p);
      b[`foot${side}`].getWorldQuaternion(tmp.feet[side].q);
    }

    b.hips.position.y -= PET.drop * w;
    b.spine.rotateX(PET.lean * w);
    b.chest.rotateX(PET.lean * 0.5 * w);
    // rotateZ turns +y toward -x, so a dog on +x needs a negative roll.
    b.chest.rotateZ(-this.petSide * PET.roll * w);
    this.group.updateMatrixWorld(true);

    for (const side of ['L', 'R'] as const) {
      this.reachLeg(side, tmp.feet[side].p);
      // Keep the sole flat: give the foot back its old world rotation.
      const foot = b[`foot${side}`];
      foot.parent!.getWorldQuaternion(tmp.qp);
      foot.quaternion.copy(tmp.qp.invert().multiply(tmp.feet[side].q));
    }
    this.group.updateMatrixWorld(true);

    // The stroke: along the way the dog faces, from its brow to the back of
    // its head and back, lifting a little at the ends.
    const phase = Math.sin(this.time * Math.PI * 2 * PET.strokeHz);
    const dogYaw = this.dog!.yaw;
    this.dog!.headTop(tmp.petAim);
    tmp.petAim.x += Math.sin(dogYaw) * (PET.strokeAmp * phase - 0.01);
    tmp.petAim.z += Math.cos(dogYaw) * (PET.strokeAmp * phase - 0.01);
    tmp.petAim.y += PET.palmLift + 0.006 * phase * phase;
    this.reachArm(s, tmp.petAim, w);

    // Palm down. The palm faces her body in the bind pose (src/hand.ts: w
    // points inward), so in the hand's own frame its normal is -x on the
    // left hand and +x on the right. Twist the hand about the forearm until
    // that normal points at the floor.
    const hand = b[`hand${s}`];
    hand.updateMatrixWorld(true);
    b[`lowerArm${s}`].getWorldPosition(tmp.e);
    hand.getWorldPosition(tmp.h);
    const axis = tmp.c.subVectors(tmp.h, tmp.e).normalize();
    hand.getWorldQuaternion(tmp.q);
    const n = tmp.n.set(s === 'L' ? -1 : 1, 0, 0).applyQuaternion(tmp.q);
    const down = tmp.d.set(0, -1, 0);
    n.addScaledVector(axis, -n.dot(axis));
    down.addScaledVector(axis, -down.dot(axis));
    if (n.lengthSq() > 1e-6 && down.lengthSq() > 1e-6) this.turnBone(hand, n.normalize(), down.normalize(), w);
  }

  /** Two-bone leg IK: put the ankle on `aim`, knee forward and a little out. */
  reachLeg(s: string, aim: THREE.Vector3) {
    const { a, e, h, c, pole } = this.tmp;
    const upper = this.bones[`upperLeg${s}`];
    const lower = this.bones[`lowerLeg${s}`];
    const foot = this.bones[`foot${s}`];
    upper.getWorldPosition(a);
    lower.getWorldPosition(e);
    foot.getWorldPosition(h);
    const lenA = a.distanceTo(e);
    const lenB = e.distanceTo(h);
    const toAim = c.subVectors(aim, a);
    const dist = clamp(toAim.length(), Math.abs(lenA - lenB) + 0.005, (lenA + lenB) * 0.999);
    const dir = toAim.normalize();
    pole.set(s === 'L' ? 0.2 : -0.2, 0, 1).applyQuaternion(this.group.quaternion);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cosA = clamp((lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const kneeDir = pole.multiplyScalar(sinA).addScaledVector(dir, cosA);
    this.turnBone(upper, e.sub(a).normalize(), kneeDir, 1);
    upper.updateMatrixWorld(true);
    lower.getWorldPosition(e);
    foot.getWorldPosition(h);
    const goal = c.copy(aim).sub(e).normalize();
    this.turnBone(lower, h.sub(e).normalize(), goal, 1);
    lower.updateMatrixWorld(true);
  }

  /**
   * Two-bone reach: bend shoulder and elbow so the PALM (not the wrist)
   * lands on `aim`, blended by `w`. Law of cosines for the elbow angle; the
   * elbow points down and out, as when you hold something in front of you.
   * Each bone is turned by the world-space rotation that carries its
   * current direction onto the solved one, so its twist is kept.
   * Returns how far the palm still is from `aim` (metres), after blending.
   */
  reachArm(s: string, aim: THREE.Vector3, w: number) {
    const { a, e, h, c, pole } = this.tmp;
    const upper = this.bones[`upperArm${s}`];
    const lower = this.bones[`lowerArm${s}`];
    const hand = this.bones[`hand${s}`];

    upper.getWorldPosition(a);
    lower.getWorldPosition(e);
    hand.getWorldPosition(h);
    const lenA = a.distanceTo(e);
    const lenB = e.distanceTo(h) + REACH.palm;
    const toAim = c.subVectors(aim, a);
    const dist = THREE.MathUtils.clamp(toAim.length(), Math.abs(lenA - lenB) + 0.005, (lenA + lenB) * 0.999);
    const dir = toAim.normalize();

    // Pole: down, out to her side and a little back, in her own frame.
    pole.set((s === 'L' ? 0.6 : -0.6), -1, -0.3).applyQuaternion(this.group.quaternion);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cosA = THREE.MathUtils.clamp((lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);

    // Upper arm: current direction to the elbow -> solved elbow direction.
    const elbowDir = pole.multiplyScalar(sinA).addScaledVector(dir, cosA); // unit
    this.turnBone(upper, e.sub(a).normalize(), elbowDir, w);

    // Forearm: from the elbow where it now is, toward the aim point.
    upper.updateMatrixWorld(true);
    lower.getWorldPosition(e);
    hand.getWorldPosition(h);
    const goal = c.copy(aim).sub(e).normalize();
    this.turnBone(lower, h.sub(e).normalize(), goal, w);

    // Where the palm ended up: the wrist plus `palm` along the forearm.
    lower.updateMatrixWorld(true);
    lower.getWorldPosition(e);
    hand.getWorldPosition(h);
    const along = this.tmp.pole.subVectors(h, e).normalize();
    return h.addScaledVector(along, REACH.palm).distanceTo(aim);
  }

  /** Rotate `bone` so world direction `from` turns toward `to`, blended by w. */
  turnBone(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3, w: number) {
    const { q, qp, qw } = this.tmp;
    qw.setFromUnitVectors(from, to);
    bone.getWorldQuaternion(q);
    q.premultiply(qw); // the wanted world rotation
    bone.parent!.getWorldQuaternion(qp);
    q.premultiply(qp.invert()); // ...in the parent's space
    bone.quaternion.slerp(q, w);
  }
}
