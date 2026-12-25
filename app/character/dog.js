// ==============================================================================
// The husky in the hero (SB-15)
// ==============================================================================
//
// Direction B (SB-22): "the husky chases your cursor and sits when you stop".
// The dog is the playful host, she is the calm one. Called from canvas.js
// once per frame, after the human's controller, because the dog keeps out
// of her way and needs to know where she is.
//
// What the dog does, in order of priority:
//   1. Reduced motion: sits still at its spot beside her. Nothing loops.
//   2. SB-14 travel (scroll from Hero to Info): trots in place beside her
//      while she runs, and sits when she sits at Info, "the two of them sit
//      together". It never chases during travel.
//   3. Petting (8 s without input, decided by the human controller): trots
//      to the spot she asks for, sits facing her and looks up.
//   4. Mouse in the hero: walks along the floor toward the cursor, never
//      through her, and sits once it has arrived and the mouse has been
//      still for one second (acceptance 1 and 2).
//   5. Otherwise: goes back to its spot beside her and sits.
//
// The model and its clips come from character/ (SB-12): `follow` is a
// waddle in place (this file moves the dog), `sit` drops onto its bottom,
// `idle` breathes, tilts the head and wags the tail on top of either.

import * as THREE from 'three';

const { damp, clamp } = THREE.MathUtils;

export const DOG = {
  // Depth in front of her (m). She stands at z = 0; the dog walks a little
  // in front so it reads as beside her rather than behind.
  z: 0.12,
  // Walking round her: extra depth when passing in front of her body, so
  // it never walks through her legs.
  aroundDepth: 0.2,
  aroundWidth: 0.42,
  // Never stop closer than this to her centre. Closer than her trousers
  // (0.25 m) plus the dog (0.15 m) on purpose: at that distance it is
  // already pushed forward by `aroundDepth`, so it sits in front of her
  // hip instead of in it, and it still has room to get to her far side on
  // a 1440 px screen (0.34 m left it stuck on one side).
  keepOut: 0.24,
  // Its own spot beside her when nothing else is going on: on her left
  // (screen right), where it also fits the 3:4 still frame at Info.
  homeOffset: 0.31,
  // Keep the whole dog on screen: half its width (0.15 m), its ears and tail
  // when turned, and a margin. 0.2 let an ear touch the canvas edge.
  edge: 0.27,
  speed: 0.6, // m/s at full waddle; the clip matches it at timeScale 1
  accel: 5,
  start: 0.08, // set off when the goal is this far
  stop: 0.02, // ...and stop this close
  stillToSit: 1.0, // seconds the mouse must rest before it sits (acceptance 2)
  sitTime: 0.8, // length of the `sit` clip
  // Head turns toward the cursor, inside these limits (radians).
  look: { yaw: 0.5, pitch: 0.3, lambda: 5 },
  // Turning: most of the way to the side while walking.
  faceWalk: 0.85 * (Math.PI / 2),
  turn: 7,
};

export class DogController {
  /**
   * @param {THREE.Group} model the loaded dog.glb scene
   * @param {THREE.AnimationClip[]} clips idle, sit, follow
   * @param {{ reducedMotion: boolean, startX: number }} options
   *   startX: where it appears. Off to the side, so it trots in instead of
   *   popping up after the still image has been swapped for the 3D.
   */
  constructor(model, clips, { reducedMotion, startX }) {
    this.reducedMotion = reducedMotion;
    this.group = new THREE.Group();
    this.group.name = 'dog';
    this.group.add(model);

    this.bones = {};
    model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isMesh) o.frustumCulled = false; // `sit` moves the body below its bind bounds
    });

    this.mixer = new THREE.AnimationMixer(model);
    const find = (name) => clips.find((c) => c.name === name);
    this.idle = this.mixer.clipAction(find('idle'));
    this.walk = this.mixer.clipAction(find('follow'));
    this.sit = this.mixer.clipAction(find('sit'));
    this.sit.setLoop(THREE.LoopOnce, 1);
    this.sit.clampWhenFinished = true;
    for (const a of [this.idle, this.walk, this.sit]) { a.play(); a.setEffectiveWeight(0); }
    this.sit.paused = true; // its time is set by hand: 0 = standing, end = seated

    this.x = reducedMotion ? DOG.homeOffset : startX;
    // True while it trots in from off screen; after that it never leaves
    // the visible floor.
    this.entering = !reducedMotion;
    this.zNow = DOG.z;
    this.speed = 0;
    this.walking = false;
    this.walkWeight = 0;
    this.seated = reducedMotion ? 1 : 0; // 0 standing .. 1 seated
    this.yaw = -0.35; // turned a little toward her
    this.look = { yaw: 0, pitch: 0 };
    this.mode = 'home';
    // What the mixer last wrote to the head, so the look offset below can be
    // undone before the next mixer update (as in controller.js, step 1: the
    // mixer does not rewrite a held key, so offsets would pile up).
    this.headMixQ = this.bones.head.quaternion.clone();
    this.tmp = { a: new THREE.Vector3(), h: new THREE.Vector3(), plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -DOG.z), hit: new THREE.Vector3() };
  }

  /** Visible half-width of the floor at the dog's depth, minus its size. */
  area(camera) {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - DOG.z);
    return Math.max(0, halfH * camera.aspect - DOG.edge);
  }

  /** True once it sits on the spot it was asked to go to for petting. */
  get readyToBePetted() {
    // She starts to crouch while it is still settling, so the petting
    // follows on from its sitting down without a pause.
    return this.mode === 'pet' && !this.walking && Math.abs(this.speed) < 0.05 && this.seated > 0.6;
  }

  /** World position of the top of its head, for her hand. */
  headTop(target) {
    this.bones.head.getWorldPosition(target);
    // The head bone is the neck pivot (0.195 m); the top of the head is
    // about 0.25 m above it.
    return target.set(target.x, target.y + 0.245, target.z);
  }

  /**
   * @param {number} dt
   * @param {THREE.PerspectiveCamera} camera
   * @param {object} s
   *   human: the CharacterController (x, chaseEnabled, petting, ...)
   *   ray: pointer ray when a MOUSE is in the hero and following is allowed, else null
   *   stillFor: seconds since the pointer last moved
   *   travel: { progress, sit, moving, direction } from SB-14
   */
  update(dt, camera, { human, ray, stillFor, travel }) {
    const area = this.area(camera);
    const herX = human.x;
    let goal;
    let wantSit;
    let faceYaw = null;
    let lookAt = null;

    if (this.reducedMotion) {
      // 1. Still, seated at its spot (clamped to the screen).
      this.mode = 'still';
      this.x = clamp(herX + DOG.homeOffset, -area, area);
      this.speed = 0;
      goal = this.x;
      wantSit = 1;
    } else if (travel.progress > 0) {
      // 2. Travel. She walks home to x = 0 and runs in place while the page
      // moves the picture; the dog does the same beside her.
      this.mode = 'travel';
      goal = clamp(herX + DOG.homeOffset, -area, area);
      wantSit = travel.sit > 0 ? 1 : 0;
      if (travel.moving) faceYaw = travel.direction * 0.6;
    } else if (human.petting) {
      // 3. Petting: go to the spot she asks for, sit, face her, look up.
      this.mode = 'pet';
      goal = clamp(herX + human.petSide * human.petGap, -area, area);
      wantSit = Math.abs(goal - this.x) < DOG.start ? 1 : 0;
      faceYaw = -human.petSide * 0.55; // its face turned toward her
      lookAt = human.bones.head.getWorldPosition(this.tmp.a);
    } else if (ray && ray.intersectPlane(this.tmp.plane, this.tmp.hit)) {
      // 4. Follow the cursor along the floor, but stop beside her, never in
      // her, on the side the cursor is on.
      this.mode = 'follow';
      const p = this.tmp.hit;
      let g = clamp(p.x, -area, area);
      if (Math.abs(g - herX) < DOG.keepOut) {
        const side = Math.sign(p.x - herX) || Math.sign(this.x - herX) || 1;
        g = herX + side * DOG.keepOut;
        // No room on that side of her (she is near the edge): the other side.
        if (Math.abs(g) > area) g = herX - side * DOG.keepOut;
        g = clamp(g, -area, area);
      }
      goal = g;
      const arrived = !this.walking && Math.abs(goal - this.x) < DOG.start;
      wantSit = arrived && stillFor >= DOG.stillToSit ? 1 : 0;
      lookAt = p;
    } else {
      // 5. Back to its spot beside her, then sit.
      this.mode = 'home';
      goal = clamp(herX + DOG.homeOffset, -area, area);
      wantSit = Math.abs(goal - this.x) < DOG.start ? 1 : 0;
    }

    // ---- Walk -------------------------------------------------------------------
    // It must stand up before it walks off, so it waits while still seated.
    const gap = goal - this.x;
    if (!this.reducedMotion) {
      if (!this.walking && Math.abs(gap) > DOG.start && this.seated < 0.05) this.walking = true;
      if (this.walking && Math.abs(gap) < DOG.stop) this.walking = false;
      if (Math.abs(gap) > DOG.start) wantSit = 0;
      const want = this.walking ? Math.sign(gap) * Math.min(DOG.speed, Math.abs(gap) * 4) : 0;
      this.speed = damp(this.speed, want, DOG.accel, dt);
      this.x += this.speed * dt;
      if (this.entering && Math.abs(this.x) <= area) this.entering = false;
      // Easing in can overshoot a goal at the edge by a few centimetres.
      if (!this.entering) this.x = clamp(this.x, -area, area);
    }

    // Seated amount follows the clip's own speed, up or down.
    const step = dt / DOG.sitTime;
    this.seated = clamp(this.seated + (wantSit ? step : -step * 1.4), 0, 1);

    // Around her: a little further in front while it passes her body.
    const near = Math.max(0, 1 - Math.abs(this.x - herX) / DOG.aroundWidth);
    this.zNow = damp(this.zNow, DOG.z + DOG.aroundDepth * near * near * (3 - 2 * near), 8, dt);
    this.group.position.set(this.x, 0, this.zNow);

    // ---- Facing -----------------------------------------------------------------
    const speedShare = Math.min(1, Math.abs(this.speed) / DOG.speed);
    const travelMoving = this.mode === 'travel' && travel.moving;
    this.walkWeight = damp(this.walkWeight, travelMoving || this.walking ? Math.max(0.4, speedShare) : 0, 10, dt);
    if (this.reducedMotion) this.walkWeight = 0;
    let wantYaw;
    if (Math.abs(this.speed) > 0.05) wantYaw = Math.sign(this.speed) * DOG.faceWalk;
    else if (faceYaw !== null) wantYaw = faceYaw;
    // At rest: turned a little toward her, so the two read as a pair.
    else wantYaw = this.x > herX ? -0.35 : 0.35;
    if (!this.reducedMotion) this.yaw = damp(this.yaw, wantYaw, DOG.turn, dt);
    this.group.rotation.y = this.yaw;

    // ---- Clips ------------------------------------------------------------------
    // `sit` and `follow` both own the hips and legs, so only one plays at a
    // time; `idle` (chest, head, tail) always runs on top, faster while she
    // pets it (a happy tail).
    this.sit.time = this.seated * this.sit.getClip().duration;
    this.sit.setEffectiveWeight(this.seated > 0 ? 1 : 0);
    this.walk.setEffectiveWeight(this.seated > 0 ? 0 : this.walkWeight);
    this.walk.timeScale = travelMoving ? clamp(Math.abs(travel.velocity) / 900, 0.6, 1.4) : Math.max(0.6, speedShare);
    this.idle.setEffectiveWeight(this.reducedMotion ? 0 : 1);
    this.idle.timeScale = this.mode === 'pet' && this.seated > 0.9 ? 2 : 1;
    this.bones.head.quaternion.copy(this.headMixQ);
    this.mixer.update(this.reducedMotion ? 0 : dt);
    this.headMixQ.copy(this.bones.head.quaternion);

    // ---- Look -------------------------------------------------------------------
    // Head toward the cursor (or up at her while petted), as an offset after
    // the mixer.
    let yaw = 0;
    let pitch = 0;
    if (lookAt && !this.reducedMotion) {
      this.group.updateMatrixWorld(true);
      const head = this.bones.head.getWorldPosition(this.tmp.h);
      yaw = clamp(Math.atan2(lookAt.x - head.x, 0.6) - this.yaw, -DOG.look.yaw, DOG.look.yaw);
      pitch = clamp(Math.atan2(head.y + 0.12 - lookAt.y, 0.6), -DOG.look.pitch, DOG.look.pitch);
    }
    this.look.yaw = damp(this.look.yaw, yaw, DOG.look.lambda, dt);
    this.look.pitch = damp(this.look.pitch, pitch, DOG.look.lambda, dt);
    this.bones.head.rotateY(this.look.yaw);
    this.bones.head.rotateX(this.look.pitch);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
