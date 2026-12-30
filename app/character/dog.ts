// ==============================================================================
// The husky in the hero (SB-15)
// ==============================================================================
//
// Direction B (SB-22): "the husky chases your cursor and sits when you stop".
// The dog is the playful host, she is the calm one. Called from canvas.tsx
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
// SB-27 adds the "naughty husky" zoomies, between 2 and 3 above. Asked for
// by canvas.tsx (after 4 s without input in the hero), they
// play as one short routine of three husky behaviours:
//   a. Play bow: chest down, paws forward, head up at the visitor, tail
//      going fast. The invitation to play.
//   b. Zoomies: sprints in a loop round her (behind her and back in front),
//      leaning into the bend, then skids, turns on the spot and goes round
//      the other way. On a screen too narrow to get round her it shuttles
//      back and forth in front of her instead, skidding at each end.
//   c. Sudden stop and stare: skids to a halt facing the visitor, tilts its
//      head at the cursor, then dashes back to its spot and sits.
// Any mouse move ends the routine at once (canvas.tsx decides): the speed,
// depth and facing it has are handed to steps 4 and 5, which ease them back,
// so nothing snaps. Scroll travel, reduced motion and petting never mix with
// it. It is all code on the existing bones and clips: `follow` played fast
// is the sprint, the poses are offsets added after the mixer.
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
  // Fading out when her scroll travel starts (lambda: about 0.3 s).
  fadeOut: 12,
};

// ---- Zoomies (SB-27) -------------------------------------------------------------
// Distances in metres, times in seconds. She stands at x = herX, z = 0.
export const ZOOM = {
  sprint: 1.5, // m/s, 2.5 times the waddle: frantic little legs
  // How quickly the velocity turns toward where it wants to go. Lower while
  // the wanted direction is behind it, so reversing takes a visible skid
  // (about 0.35 s and 0.2 m of sliding) instead of a pivot.
  steer: 4.5,
  brake: 2.6,
  lead: 0.7, // radians ahead on the loop the dog aims for: smooth bends
  // The loop round her. Centred on her, a little behind, so the front pass
  // stays on the visible floor (the bottom of the picture is at about
  // z = 0.30 for the paws) and the back pass clears her heels.
  loopZ: -0.05,
  loopRz: 0.27,
  loopRxMax: 0.6,
  loopRxMin: 0.34, // narrower than this cannot get round her: shuttle instead
  shuttleZ: 0.22, // the shuttle runs here, just in front of her feet
  keepOut: 0.27, // never closer than this to her centre (her body + the dog)
  zMin: -0.34,
  zMax: 0.24,
  // The routine: one loop, skid and reverse, three quarters back, stop.
  loops: 1, // first leg, in full turns
  backLoops: 0.75, // second leg, then stop when it next comes round to the front
  shuttles: 3, // runs across, in shuttle mode
  bow: 0.9, // play-bow length
  stare: 0.9, // stop-and-stare length
  maxTime: 12, // a safety cut-off: never longer than this, whatever happens
};

// ---- Gait (SB-27 review) -------------------------------------------------------
// The founder: "the dog runs around but his legs don't move". The `follow`
// clip swings the legs only ±0.45 rad at a fixed 0.6 s, and the legs are
// short (hip 0.065 m, foot 0.02 m), so the feet moved about ±2 cm while the
// dog covered up to 1.5 m/s: it read as sliding. The legs are now driven in
// code instead, with a stride rate that follows the ground speed, so the
// feet keep up with the floor: a quick toddler walk when slow, a big frantic
// run in the zoomies, and back to standing (or the `sit` clip) when it stops.
// `follow` is no longer played (it would add its own small swing on top).
export const GAIT = {
  leg: 0.045, // hip to foot (m), straight down
  footFwd: 0.01, // ...and the foot joint is this far in front of the hip
  // Ground covered per full cycle (two steps). With legs this short, a
  // stride that really matched the floor would need over 8 steps a second at
  // the sprint; the rate is capped and the swing made bigger instead.
  stride: 0.17,
  minHz: 1.6, // cycles a second: never slower than this while stepping
  maxHz: 4.2, // ...nor faster (faster flickers at 60 fps)
  walkAmp: 0.8, // leg swing (radians each way) when walking
  runAmp: 1.15, // ...and at the zoomie sprint
  toeLift: 0.8, // the swinging foot's toes come up (radians)
  // The hips roll up on the side of the swinging leg, lifting that foot off
  // the floor (there are no knees to bend). hipHalf is the leg's distance
  // from the body's centre line.
  lift: 0.22,
  hipHalf: 0.045,
  armAmp: 1.1, // arms swing opposite the legs, this much of the leg swing
  bounce: 0.008, // body rises this much (m) as the legs pass under it, at speed
  lambda: 10, // how quickly the steps start and stop
};

/** Angle in (-pi, pi]. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class DogController {
  reducedMotion;
  group;
  bones: Record<string, THREE.Bone>;
  boneList;
  mixer;
  idle;
  walk;
  sit;
  x;
  entering;
  zNow;
  speed;
  walking;
  walkWeight;
  gaitPhase;
  seated;
  yaw;
  look;
  mode;
  zoom: {
    phase: string; t: number; total: number; moved: number;
    dir: number; cx: number; rx: number; shuttle: boolean;
    leg: number; turned: number; prevTheta: number | null; runs: number;
  } | null;
  vx;
  vz;
  pose;
  poseTarget;
  yawRate;
  recovering;
  opacity;
  away;
  materials: THREE.Material[];
  tmp;

  /** Start off to the side so the dog trots in after the still image fades. */
  constructor(model: THREE.Object3D, clips: THREE.AnimationClip[], { reducedMotion, startX }: { reducedMotion: boolean; startX: number }) {
    this.reducedMotion = reducedMotion;
    this.group = new THREE.Group();
    this.group.name = 'dog';
    this.group.add(model);

    this.bones = {};
    model.traverse((o) => {
      if (o instanceof THREE.Bone) this.bones[o.name] = o;
      if (o instanceof THREE.Mesh) o.frustumCulled = false; // `sit` moves the body below its bind bounds
    });
    // What the mixer last wrote to each bone, so the offsets added after it
    // (the look, and the SB-27 poses) can be undone before the next mixer
    // update. As in controller.ts, step 1: the mixer does not rewrite a held
    // key, so without this the offsets would pile up frame after frame.
    this.boneList = Object.values(this.bones);
    for (const b of this.boneList) {
      b.userData.mixP = b.position.clone();
      b.userData.mixQ = b.quaternion.clone();
    }

    this.mixer = new THREE.AnimationMixer(model);
    const find = (name: string) => {
      const clip = clips.find((c) => c.name === name);
      if (!clip) throw new Error(`Missing animation clip: ${name}`);
      return clip;
    };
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
    this.walkWeight = 0; // 0 standing .. 1 stepping (the code gait below)
    this.gaitPhase = 0; // radians; one full turn is two steps
    this.seated = reducedMotion ? 1 : 0; // 0 standing .. 1 seated
    this.yaw = -0.35; // turned a little toward her
    this.look = { yaw: 0, pitch: 0 };
    this.mode = 'home';

    // SB-27 zoomies. `zoom` holds the routine while it runs (null otherwise);
    // vx / vz is the dog's velocity on the floor while it does. The pose
    // weights ease toward their targets every frame, zoomies or not, so a
    // routine cut short fades its poses out instead of dropping them.
    this.zoom = null;
    this.vx = 0;
    this.vz = 0;
    this.pose = { bow: 0, skid: 0, run: 0, lean: 0, tilt: 0 };
    this.poseTarget = { bow: 0, skid: 0, run: 0, tilt: 0 };
    this.yawRate = 0;
    // After zoomies, until it is back at its usual depth: it eases there
    // more slowly and keeps out of her, so a run cut short behind her goes
    // round her instead of through her.
    this.recovering = false;

    // Only in the hero (the founder, SB-27 review): when her scroll travel
    // starts the dog fades out, then is hidden and not updated at all.
    // Back in the hero it trots in from the edge, as on load. `opacity` is
    // the fade; `away` is true while fully hidden.
    this.opacity = 1;
    this.away = false;
    this.materials = [];
    model.traverse((o) => { if (o instanceof THREE.Mesh) this.materials.push(...[o.material].flat()); });

    this.tmp = {
      a: new THREE.Vector3(), h: new THREE.Vector3(), cursor: new THREE.Vector3(),
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -DOG.z),
    };
  }

  /** Visible half-width of the floor at the dog's depth, minus its size. */
  area(camera: THREE.PerspectiveCamera) {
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
  headTop(target: THREE.Vector3) {
    this.bones.head.getWorldPosition(target);
    // The head bone is the neck pivot (0.195 m); the top of the head is
    // about 0.25 m above it.
    return target.set(target.x, target.y + 0.245, target.z);
  }

  // ---- Only in the hero (SB-27 review) -------------------------------------------

  /**
   * Show or hide the dog. Called every frame before update(). Returns true
   * when the dog should be updated and drawn this frame, false while it is
   * fully away (no animation, no timers, nothing drawn).
   *
   * @param {boolean} inHero her scroll travel has not started (or is back at 0)
   */
  present(dt: number, inHero: boolean, camera: THREE.PerspectiveCamera) {
    if (!inHero) {
      // Leaving: the run ends, and it fades out where it is (instantly with
      // reduced motion: no fade animation).
      this.stopZoomies();
      this.opacity = this.reducedMotion ? 0 : damp(this.opacity, 0, DOG.fadeOut, dt);
      if (this.opacity < 0.02) {
        this.opacity = 0;
        this.away = true;
      }
    } else if (this.away) {
      // Back in the hero after it was fully hidden: start over as on load,
      // just off the right edge, trotting in to its spot beside her. With
      // reduced motion it is simply there, seated.
      this.away = false;
      this.opacity = 1;
      this.zoom = null;
      this.recovering = false;
      this.zNow = DOG.z;
      this.speed = 0;
      this.walking = false;
      this.walkWeight = 0;
      this.mode = 'home';
      if (this.reducedMotion) {
        this.seated = 1;
      } else {
        this.x = this.area(camera) + 0.45;
        this.entering = true;
        this.seated = 0;
        this.yaw = -DOG.faceWalk;
      }
    } else {
      // Came back while still fading out: fade back in where it is.
      this.opacity = this.reducedMotion ? 1 : damp(this.opacity, 1, DOG.fadeOut, dt);
      if (this.opacity > 0.98) this.opacity = 1;
    }
    // The material is only blended while it fades, so the dog draws as
    // before (opaque, no sorting) the rest of the time.
    for (const m of this.materials) {
      m.transparent = this.opacity < 1;
      m.opacity = this.opacity;
    }
    this.group.visible = !this.away;
    return !this.away;
  }

  // ---- Zoomies (SB-27) ------------------------------------------------------------

  /** True while the run-around routine plays. */
  get zooming() { return this.zoom !== null; }

  /**
   * Start the routine. Returns false, and does nothing, when it may not
   * play: reduced motion, the trot in from off screen, scroll travel,
   * petting, or a routine already running (it never stacks).
   */
  startZoomies() {
    if (this.reducedMotion || this.entering || this.zoom) return false;
    if (this.mode === 'travel' || this.mode === 'pet' || this.mode === 'still') return false;
    this.zoom = {
      phase: 'getUp', // getUp -> bow -> loop | shuttle -> stop -> stare -> dash
      t: 0, // time in this phase
      total: 0,
      moved: 0, // canvas.tsx: mouse travel (px) since it started
      dir: 1, cx: 0, rx: 0, shuttle: false,
      leg: 0, turned: 0, prevTheta: null, runs: 0,
    };
    this.vx = 0;
    this.vz = 0;
    this.recovering = false;
    return true;
  }

  /**
   * End the routine where it is. Its speed, depth and facing are handed to
   * the ordinary follow / home logic, which eases them back (acceptance 2:
   * no snapping).
   */
  stopZoomies() {
    if (!this.zoom) return;
    this.zoom = null;
    this.speed = this.vx;
    this.yaw = wrap(this.yaw);
    this.recovering = true;
    this.walking = true; // it is moving; the walk logic stops it if there is no gap
  }

  /**
   * Never through her: pushed out to `ZOOM.keepOut` from her centre, and the
   * part of its velocity heading into her removed.
   */
  keepOutOf(herX: number) {
    const dx = this.x - herX;
    const d = Math.hypot(dx, this.zNow);
    if (d >= ZOOM.keepOut) return;
    const nx = d > 1e-4 ? dx / d : 0;
    const nz = d > 1e-4 ? this.zNow / d : 1;
    this.x = herX + nx * ZOOM.keepOut;
    this.zNow = nz * ZOOM.keepOut;
    const inward = this.vx * nx + this.vz * nz;
    if (inward < 0) { this.vx -= inward * nx; this.vz -= inward * nz; }
  }

  /**
   * One frame of the routine: works out the velocity it wants and moves the
   * dog on the floor. Returns where to face and look, for the shared code
   * in update().
   */
  stepZoomies(dt: number, area: number, herX: number, cursor: THREE.Vector3 | null, camera: THREE.PerspectiveCamera) {
    const z = this.zoom!;
    z.t += dt;
    z.total += dt;
    const next = (phase: string) => { z.phase = phase; z.t = 0; };
    if (z.total > ZOOM.maxTime && z.phase !== 'dash') next('dash');

    // Facing the visitor: toward the cursor if there is one, else the camera.
    const lookAt = cursor ?? camera.position;
    const faceVisitor = clamp(Math.atan2(lookAt.x - this.x, 1.2), -0.5, 0.5);
    let wantX = 0;
    let wantZ = 0;
    let faceYaw = null;
    let look = null;
    let braking = false;

    switch (z.phase) {
      case 'getUp':
        // It sits most of the time: up on its feet first (the `sit` clip
        // backwards, as when it walks off).
        faceYaw = faceVisitor;
        if (this.seated < 0.05) next('bow');
        break;

      case 'bow':
        // a. Play bow, facing the visitor.
        faceYaw = faceVisitor;
        look = lookAt;
        if (z.t >= ZOOM.bow) {
          // Room to get round her? Both ends of the loop must stay on the
          // visible floor.
          z.cx = herX;
          z.rx = Math.min(ZOOM.loopRxMax, area - Math.abs(herX));
          z.shuttle = z.rx < ZOOM.loopRxMin;
          // Loop: set off along the front, toward her. Shuttle: away from
          // her first, to the edge on its own side.
          z.dir = Math.sign(this.x - herX) || 1;
          next(z.shuttle ? 'shuttle' : 'loop');
        }
        break;

      case 'loop': {
        // b. Round her on an ellipse: x = cx + rx cos(theta),
        // z = loopZ + rz sin(theta). Increasing theta from the +x end runs
        // along the front toward -x, then behind her. It aims `lead`
        // radians ahead of where it is, so it cuts each bend a little.
        const theta = Math.atan2((this.zNow - ZOOM.loopZ) / ZOOM.loopRz, (this.x - z.cx) / z.rx);
        if (z.prevTheta !== null) z.turned += wrap(theta - z.prevTheta) * z.dir;
        z.prevTheta = theta;
        const aim = theta + z.dir * ZOOM.lead;
        wantX = z.cx + z.rx * Math.cos(aim) - this.x;
        wantZ = ZOOM.loopZ + ZOOM.loopRz * Math.sin(aim) - this.zNow;
        if (z.leg === 0 && z.turned >= 2 * Math.PI * ZOOM.loops) {
          // Skid, turn and go back the other way.
          z.dir = -z.dir;
          z.leg = 1;
          z.turned = 0;
        } else if (z.leg === 1 && z.turned >= 2 * Math.PI * ZOOM.backLoops && Math.sin(theta) > 0.4) {
          next('stop'); // c. ...on the front pass, so it stops facing the visitor
        }
        break;
      }

      case 'shuttle': {
        // b'. Too narrow to get round her: back and forth in front of her,
        // between the edges of the floor, skidding at each end.
        const end = z.dir * area;
        wantX = end - this.x;
        wantZ = ZOOM.shuttleZ - this.zNow;
        if (Math.abs(wantX) < 0.06) {
          z.dir = -z.dir;
          z.runs += 1;
          if (z.runs >= ZOOM.shuttles) next('stop');
        }
        break;
      }

      case 'stop':
        // c. Sudden stop: no wanted velocity and the low `brake` rate, so
        // it slides to a halt. It turns to the visitor once it is slow.
        braking = true;
        if (Math.hypot(this.vx, this.vz) < 0.25) faceYaw = faceVisitor;
        if (Math.hypot(this.vx, this.vz) < 0.05) next('stare');
        break;

      case 'stare':
        faceYaw = faceVisitor;
        look = lookAt;
        if (z.t >= ZOOM.stare) next('dash');
        break;

      case 'dash': {
        // ...then dash back to its spot beside her, where the home logic
        // takes over and sits it down.
        const home = clamp(herX + DOG.homeOffset, -area, area);
        wantX = home - this.x;
        wantZ = DOG.z - this.zNow;
        if (Math.hypot(wantX, wantZ) < 0.04) {
          this.stopZoomies();
          return { faceYaw: null, look: null };
        }
        break;
      }
    }

    // ---- Move ------------------------------------------------------------------
    // Wanted velocity: full sprint toward the aim point, easing in over the
    // last quarter metre of the dash so it does not overshoot its spot.
    const dist = Math.hypot(wantX, wantZ);
    let speed = dist > 1e-4 ? ZOOM.sprint : 0;
    if (z.phase === 'dash') speed = Math.min(ZOOM.sprint, dist * 4);
    const ux = dist > 1e-4 ? wantX / dist : 0;
    const uz = dist > 1e-4 ? wantZ / dist : 0;
    // Wanted direction behind the way it is going: brake (the skid).
    const opposing = this.vx * ux + this.vz * uz < 0;
    const rate = braking || opposing ? ZOOM.brake : ZOOM.steer;
    this.vx = damp(this.vx, ux * speed, rate, dt);
    this.vz = damp(this.vz, uz * speed, rate, dt);
    this.x += this.vx * dt;
    this.zNow += this.vz * dt;

    this.keepOutOf(herX);
    // Never off the visible floor (acceptance 1). Hitting an edge stops the
    // velocity across it, like a wall.
    if (Math.abs(this.x) > area) { this.x = clamp(this.x, -area, area); this.vx = 0; }
    if (this.zNow < ZOOM.zMin || this.zNow > ZOOM.zMax) {
      this.zNow = clamp(this.zNow, ZOOM.zMin, ZOOM.zMax);
      this.vz = 0;
    }

    // ---- Pose targets ------------------------------------------------------------
    const v = Math.hypot(this.vx, this.vz);
    const p = this.poseTarget;
    p.bow = z.phase === 'bow' ? 1 : 0;
    p.tilt = z.phase === 'stare' ? 1 : 0;
    p.run = v > 0.3 ? Math.min(1, v / ZOOM.sprint) : 0;
    // Skid: sliding fast while braking or against the way it wants to go.
    p.skid = (braking || opposing) && v > 0.35 ? Math.min(1, v / 0.9) : 0;
    return { faceYaw, look };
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
  update(dt: number, camera: THREE.PerspectiveCamera, { human, ray, stillFor, travel }: {
    human: import('./controller').CharacterController; ray: THREE.Ray | null; stillFor: number; travel: { progress: number; sit: number; moving: boolean; direction: number; velocity: number };
  }) {
    const area = this.area(camera);
    const herX = human.x;
    let goal;
    let wantSit;
    let faceYaw = null;
    let lookAt = null;
    // Poses only the zoomies set; everything else lets them fade to 0.
    const target = this.poseTarget;
    target.bow = target.skid = target.run = target.tilt = 0;
    const cursor = ray && ray.intersectPlane(this.tmp.plane, this.tmp.cursor) ? this.tmp.cursor : null;

    if (this.reducedMotion) {
      // 1. Still, seated at its spot (clamped to the screen).
      this.mode = 'still';
      this.zoom = null;
      this.x = clamp(herX + DOG.homeOffset, -area, area);
      this.speed = 0;
      goal = this.x;
      wantSit = 1;
    } else if (travel.progress > 0) {
      // 2. Travel. She walks home to x = 0 and runs in place while the page
      // moves the picture; the dog does the same beside her. Scrolling ends
      // the zoomies (acceptance 3).
      this.stopZoomies();
      this.mode = 'travel';
      goal = clamp(herX + DOG.homeOffset, -area, area);
      wantSit = travel.sit > 0 ? 1 : 0;
      if (travel.moving) faceYaw = travel.direction * 0.6;
    } else if (this.zoom) {
      // 2b. Zoomies (SB-27). It moves itself; goal and sitting are only
      // read by the walk block, which is skipped.
      this.mode = 'zoom';
      const r = this.stepZoomies(dt, area, herX, cursor, camera);
      faceYaw = r.faceYaw;
      lookAt = r.look;
      goal = this.x;
      wantSit = 0;
    } else if (human.petting) {
      // 3. Petting: go to the spot she asks for, sit, face her, look up.
      this.mode = 'pet';
      goal = clamp(herX + human.petSide * human.petGap, -area, area);
      wantSit = Math.abs(goal - this.x) < DOG.start ? 1 : 0;
      faceYaw = -human.petSide * 0.55; // its face turned toward her
      lookAt = human.bones.head.getWorldPosition(this.tmp.a);
    } else if (cursor) {
      // 4. Follow the cursor along the floor, but stop beside her, never in
      // her, on the side the cursor is on.
      this.mode = 'follow';
      const p = cursor;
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
    const zooming = this.mode === 'zoom' && this.zoom !== null;

    // ---- Walk -------------------------------------------------------------------
    // It must stand up before it walks off, so it waits while still seated.
    // The zoomies move the dog themselves (stepZoomies).
    const gap = goal - this.x;
    if (!this.reducedMotion && !zooming) {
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

    // Around her: a little further in front while it passes her body. After
    // zoomies this also eases it back from wherever the run left it.
    if (!zooming) {
      const near = Math.max(0, 1 - Math.abs(this.x - herX) / DOG.aroundWidth);
      const wantZ = DOG.z + DOG.aroundDepth * near * near * (3 - 2 * near);
      this.zNow = damp(this.zNow, wantZ, this.recovering ? 3 : 8, dt);
      if (this.recovering) {
        this.keepOutOf(herX);
        this.x = clamp(this.x, -area, area);
        if (Math.abs(this.zNow - wantZ) < 0.01) this.recovering = false;
      }
    }
    this.group.position.set(this.x, 0, this.zNow);

    // ---- Facing -----------------------------------------------------------------
    const groundSpeed = zooming ? Math.hypot(this.vx, this.vz) : Math.abs(this.speed);
    const travelMoving = this.mode === 'travel' && travel.moving;
    const stepping = travelMoving || this.walking || (zooming && groundSpeed > 0.05);
    this.walkWeight = damp(this.walkWeight, stepping && this.seated === 0 ? 1 : 0, GAIT.lambda, dt);
    if (this.reducedMotion) this.walkWeight = 0;
    // The speed the legs show. In SB-14 travel the dog stays put and the
    // page moves the picture, so its pace comes from the scroll speed.
    const gaitSpeed = travelMoving ? DOG.speed * clamp(Math.abs(travel.velocity) / 900, 0.6, 1.4) : groundSpeed;
    const yawBefore = this.yaw;
    if (zooming) {
      // Zoomies: it faces the way it runs, all the way round, so it turns
      // by the shorter way.
      const want = groundSpeed > 0.25 ? Math.atan2(this.vx, this.vz) : faceYaw ?? this.yaw;
      this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-7 * dt));
    } else {
      let wantYaw;
      if (Math.abs(this.speed) > 0.05) wantYaw = Math.sign(this.speed) * DOG.faceWalk;
      else if (faceYaw !== null) wantYaw = faceYaw;
      // At rest: turned a little toward her, so the two read as a pair.
      else wantYaw = this.x > herX ? -0.35 : 0.35;
      if (!this.reducedMotion) this.yaw = damp(this.yaw, wantYaw, DOG.turn, dt);
    }
    this.group.rotation.y = this.yaw;
    this.yawRate = damp(this.yawRate, dt > 0 ? wrap(this.yaw - yawBefore) / dt : 0, 8, dt);

    // ---- Clips ------------------------------------------------------------------
    // `sit` owns the hips and legs while it sits; the steps are the code gait
    // below (`follow` stays at weight 0, see GAIT). `idle` (chest, head,
    // tail) always runs on top, faster while she pets it (a happy tail) and
    // much faster in the zoomies.
    this.sit.time = this.seated * this.sit.getClip().duration;
    this.sit.setEffectiveWeight(this.seated > 0 ? 1 : 0);
    this.walk.setEffectiveWeight(0);
    this.idle.setEffectiveWeight(this.reducedMotion ? 0 : 1);
    this.idle.timeScale = zooming ? 3 : this.mode === 'pet' && this.seated > 0.9 ? 2 : 1;
    for (const b of this.boneList) {
      b.position.copy(b.userData.mixP);
      b.quaternion.copy(b.userData.mixQ);
    }
    this.mixer.update(this.reducedMotion ? 0 : dt);
    for (const b of this.boneList) {
      b.userData.mixP.copy(b.position);
      b.userData.mixQ.copy(b.quaternion);
    }

    // ---- Gait: legs, arms and body while it moves --------------------------------
    // Phase advances with the ground covered (speed / stride), inside
    // minHz..maxHz, so the steps speed up and slow down with the dog. The
    // swing grows from a walk to a run. Every offset is scaled by
    // `walkWeight`, so the steps fade out to the standing pose when it stops.
    const w = this.walkWeight;
    if (w > 0.001) {
      const hz = clamp(gaitSpeed / GAIT.stride, GAIT.minHz, GAIT.maxHz);
      this.gaitPhase = (this.gaitPhase + 2 * Math.PI * hz * dt) % (2 * Math.PI);
      const runShare = clamp((gaitSpeed - DOG.speed) / (ZOOM.sprint - DOG.speed), 0, 1);
      const amp = (GAIT.walkAmp + (GAIT.runAmp - GAIT.walkAmp) * runShare) * w;
      const s = Math.sin(this.gaitPhase);
      const c = Math.cos(this.gaitPhase);
      const theta = amp * s; // left leg; the right is opposite
      const b = this.bones;
      // Negative X swings a leg forward (as in `sit`). The leg on its way
      // forward is the swinging one: its toes come up.
      b.legL.rotateX(theta);
      b.legR.rotateX(-theta);
      b.footL.rotateX(-GAIT.toeLift * w * Math.max(0, -c));
      b.footR.rotateX(-GAIT.toeLift * w * Math.max(0, c));
      b.armL.rotateX(-GAIT.armAmp * theta);
      b.armR.rotateX(GAIT.armAmp * theta);
      // Both legs are angled by |theta|, so the hips come down by the leg's
      // lost height and the feet stay on the floor; at speed the body
      // bounces up as the legs pass under it.
      // The roll lifts the swinging leg's side (the left while cos < 0;
      // rotateZ by a positive angle raises +x, its left) and would push the
      // standing foot into the floor, so the hips rise by that much too.
      const roll = -GAIT.lift * w * c;
      // The foot joint sits a little in front of the hip, so the leg swung
      // back reaches lower than the other (footFwd * sin theta): the hips
      // rise by that much, keeping its foot on the floor and not in it.
      b.hips.position.y += -GAIT.leg * (1 - Math.cos(theta)) + GAIT.footFwd * Math.abs(Math.sin(theta))
        + GAIT.hipHalf * Math.abs(Math.sin(roll))
        + GAIT.bounce * runShare * w * Math.abs(c);
      b.hips.rotateZ(roll);
      // The chest leans back over the standing foot, a toddler waddle.
      b.chest.rotateZ(-0.6 * roll);
    }

    // ---- Zoomie poses (SB-27) --------------------------------------------------
    // Offsets on top of the clips, each eased in and out (about 0.1 to
    // 0.2 s), so a pose never pops, also when the routine is cut short.
    const pose = this.pose;
    pose.bow = damp(pose.bow, target.bow, 8, dt);
    pose.skid = damp(pose.skid, target.skid, 12, dt);
    pose.run = damp(pose.run, target.run, 8, dt);
    pose.tilt = damp(pose.tilt, target.tilt, 6, dt);
    // Lean into the bend: turning toward its left (+yaw) tips it to its
    // left. rotateZ turns +y toward -x, so that is a negative roll.
    pose.lean = damp(pose.lean, zooming ? clamp(-this.yawRate * 0.1, -0.35, 0.35) * pose.run : 0, 8, dt);
    if (pose.bow + pose.skid + pose.run + pose.tilt + Math.abs(pose.lean) > 0.002) {
      const { bow, skid, run, lean, tilt } = pose;
      const b = this.bones;
      // The body pivots at the hips (0.07 m). Bow: tip forward, legs turned
      // back by the same amount so the feet stay under it on the floor.
      // Skid: lean back with the legs pushed out in front, braking.
      b.hips.rotateX(0.7 * bow - 0.35 * skid);
      b.hips.rotateZ(lean);
      // Rolling into the bend lowers the inner foot: the hips rise by that
      // much, so it stays on the floor (as for the gait's roll above).
      b.hips.position.y += GAIT.hipHalf * Math.abs(Math.sin(lean));
      b.legL.rotateX(-0.7 * bow - 0.3 * skid);
      b.legR.rotateX(-0.7 * bow - 0.3 * skid);
      // Sprint: chest forward into the run, arms swept back a little.
      b.chest.rotateX(0.25 * bow + 0.3 * run);
      // Bow: paws stretched forward and down. Skid: arms out for balance.
      b.armL.rotateX(-0.9 * bow + 0.3 * run);
      b.armR.rotateX(-0.9 * bow + 0.3 * run);
      b.armL.rotateZ(0.9 * skid);
      b.armR.rotateZ(-0.9 * skid);
      // Head: up at the visitor in the bow, level with the ground in the
      // sprint, a curious tilt while it stares.
      b.head.rotateX(-0.75 * bow - 0.3 * run);
      b.head.rotateZ(0.32 * tilt);
    }

    // ---- Look -------------------------------------------------------------------
    // Head toward the cursor (or up at her while petted, or at the visitor
    // in the zoomies' bow and stare), as an offset after the mixer.
    let yaw = 0;
    let pitch = 0;
    if (lookAt && !this.reducedMotion) {
      this.group.updateMatrixWorld(true);
      const head = this.bones.head.getWorldPosition(this.tmp.h);
      yaw = clamp(wrap(Math.atan2(lookAt.x - head.x, 0.6) - this.yaw), -DOG.look.yaw, DOG.look.yaw);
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
