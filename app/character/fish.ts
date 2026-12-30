// ==============================================================================
// Silver balloon fish in the hero (SB-15)
// ==============================================================================
//
// Two or three foil balloons shaped like puffer fish float around
// Pattaraporn. They drift slowly on their own, and when the pointer comes
// near one it floats away from it, then drifts back once the pointer has
// gone (acceptance 3).
//
// Everything is built here in code; there is no model file. Direction B
// (SB-22) rules out real-time reflections, so the "mirror" foil is a matcap:
// a small canvas painted like a chrome ball (husky-blue sky above, the
// page's cream below), looked up by the surface normal. One instanced mesh
// draws every body and one more every pair of eyes: two draw calls for the
// whole shoal, plus one for the strings.
//
// Motion is a damped spring per fish: each one is pulled toward a slowly
// wandering home spot and pushed away from the pointer. Because the spring
// is soft (about 3 s to settle) the fish read as light balloons rather than
// as objects on rails. All forces are time-based, so 60 and 120 Hz look the
// same.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { clamp, damp } = THREE.MathUtils;

// ---- Where the fish live -----------------------------------------------------------
// Homes in metres, in the hero camera's world (her feet at the origin, the
// camera 2.95 m in front, see FRAMING in controller.ts). x is a share of the
// visible half-width, so narrow screens pull the fish in instead of losing
// them off the edge. All behind her (z < 0) and away from her face, so a
// fish never hides it. `face` is the way each fish looks: they face each
// other, the "mirrored" pair from the brief.
const HOMES = [
  { x: -0.78, y: 1.02, z: -0.25, size: 1.0, face: 1, phase: 0.0 },
  { x: 0.8, y: 0.86, z: -0.4, size: 0.82, face: -1, phase: 2.1 },
  { x: 0.55, y: 1.24, z: -0.6, size: 0.68, face: -1, phase: 4.4 },
];

const DRIFT = {
  // Slow wander around home: amplitude (m) and a period of about 7-11 s.
  amp: [0.05, 0.035],
  speed: [0.6, 0.83],
  bob: 0.012, // extra small bob, like a balloon in moving air
  spring: 0.9, // pull toward home (1/s^2); low = floaty
  drag: 1.5, // velocity damping (1/s)
};

// The pointer pushes a fish away inside this radius (m, measured in the
// fish's own depth plane). The push grows toward the centre; at full
// strength a fish ends up about 0.3 m from a pointer resting on its home.
const FLEE = { radius: 0.3, strength: 3.2 };

// They also keep off her face: a softer push away from her head (its
// centre, measured across the screen like the pointer), so a fish never
// parks behind her cap when she runs toward it.
const AVOID = { radius: 0.42, strength: 2.4 };

// Margins that keep a whole fish (body, tail, string) on screen.
const EDGE = { side: 0.12, top: 0.12, bottom: 0.45 };

// ==============================================================================
// Shapes
// ==============================================================================
//
// A fish, about 0.15 m long at size 1, facing +x: a round body, short
// spikes on its back and sides (a puffer), a fan tail and pouting lips.
// Eyes are a separate geometry so they can be dark.

function bodyGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); parts.push(g); };

  const body = new THREE.SphereGeometry(0.065, 22, 16);
  body.scale(1.05, 0.95, 0.88);
  add(body);

  // Spikes: small cones standing on the body along its normal, on a
  // golden-angle spiral, skipping the belly (the string hangs from it) and
  // the face (eyes and lips).
  for (let i = 0; i < 26; i++) {
    const y = 1 - (i + 0.5) * (2 / 26);
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const n = new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
    if (n.y < -0.55 || n.x > 0.55) continue;
    const spike = new THREE.ConeGeometry(0.007, 0.02, 6);
    spike.translate(0, 0.064 + 0.006, 0);
    spike.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
    spike.scale(1.05, 0.95, 0.88);
    add(spike);
  }

  // Tail: a flat four-sided fan behind the body.
  const tail = new THREE.ConeGeometry(0.04, 0.05, 4, 1);
  tail.rotateZ(-Math.PI / 2); // point the tip at the body (+x)
  tail.scale(1, 1, 0.28);
  tail.translate(-0.088, 0, 0);
  add(tail);

  // No side fins: small flat fins read as loose shards on the turnaround
  // renders, and at hero size they were not visible anyway.

  // Lips: a little ring at the front.
  const lips = new THREE.TorusGeometry(0.011, 0.005, 6, 14);
  lips.rotateY(Math.PI / 2);
  lips.translate(0.067, -0.008, 0);
  add(lips);

  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

function eyeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.0115, 10, 8);
    eye.deleteAttribute('uv');
    eye.translate(0.04, 0.02, side * 0.043);
    parts.push(eye.toNonIndexed());
  }
  return mergeGeometries(parts);
}

/**
 * The chrome look without reflections: a sphere painted on a canvas, as a
 * chrome ball would look in this room. Top: husky-blue sky; a hard horizon
 * line; below: the cream floor; a bright highlight at the upper left.
 */
function chromeMatcap(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = size / 2;
  g.beginPath();
  g.arc(r, r, r, 0, Math.PI * 2);
  g.clip();
  const sky = g.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, '#f2f6fb');
  sky.addColorStop(0.3, '#a9c9e6');
  sky.addColorStop(0.5, '#5d6f86');
  sky.addColorStop(0.53, '#3a4352');
  sky.addColorStop(0.62, '#c9c2b6');
  sky.addColorStop(0.85, '#f6efe3');
  sky.addColorStop(1, '#8d8a85');
  g.fillStyle = sky;
  g.fillRect(0, 0, size, size);
  // Darker rim, so the outline reads against the cream page.
  const rim = g.createRadialGradient(r, r, r * 0.62, r, r, r);
  rim.addColorStop(0, 'rgba(23,33,58,0)');
  rim.addColorStop(1, 'rgba(23,33,58,0.55)');
  g.fillStyle = rim;
  g.fillRect(0, 0, size, size);
  const hi = g.createRadialGradient(r * 0.62, r * 0.55, 0, r * 0.62, r * 0.55, r * 0.32);
  hi.addColorStop(0, 'rgba(255,255,255,1)');
  hi.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hi;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ==============================================================================
// The shoal
// ==============================================================================

const STRING_POINTS = 6; // per string, so 5 segments

export class BalloonFish {
  reducedMotion;
  group;
  time;
  matcap;
  bodyGeo;
  eyeGeo;
  bodyMat;
  eyeMat;
  bodies;
  eyes;
  stringGeo;
  stringPos;
  strings;
  fish;
  tmp;

  constructor({ reducedMotion, count = 3 }: { reducedMotion: boolean; count?: number }) {
    this.reducedMotion = reducedMotion;
    this.group = new THREE.Group();
    this.group.name = 'balloon-fish';
    this.time = 0;

    this.matcap = chromeMatcap();
    this.bodyGeo = bodyGeometry();
    this.eyeGeo = eyeGeometry();
    this.bodyMat = new THREE.MeshMatcapMaterial({ matcap: this.matcap });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: '#17213a' });
    this.bodies = new THREE.InstancedMesh(this.bodyGeo, this.bodyMat, count);
    this.eyes = new THREE.InstancedMesh(this.eyeGeo, this.eyeMat, count);
    // The fish move far from where the instanced mesh's bounds were made.
    this.bodies.frustumCulled = this.eyes.frustumCulled = false;
    this.group.add(this.bodies, this.eyes);

    // Strings: thin grey lines hanging from each belly, the free end lagging
    // behind the fish so it trails when it moves.
    this.stringGeo = new THREE.BufferGeometry();
    this.stringPos = new Float32Array(count * (STRING_POINTS - 1) * 2 * 3);
    this.stringGeo.setAttribute('position', new THREE.BufferAttribute(this.stringPos, 3));
    this.strings = new THREE.LineSegments(this.stringGeo, new THREE.LineBasicMaterial({ color: '#8b93a3' }));
    this.strings.frustumCulled = false;
    this.group.add(this.strings);

    this.fish = HOMES.slice(0, count).map((h) => ({
      ...h,
      pos: new THREE.Vector3(h.x, h.y, h.z),
      vel: new THREE.Vector3(),
      home: new THREE.Vector3(),
      end: new THREE.Vector3(h.x, h.y - 0.3, h.z), // free end of the string
      yaw: restYaw(h.face),
      placed: false, // put at home on the first frame, when the camera is known
      fleeing: 0, // 0..1, how hard the pointer is pushing it right now
    }));

    this.tmp = {
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      hit: new THREE.Vector3(),
      push: new THREE.Vector3(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      s: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
    };
  }

  /**
   * @param {number} dt seconds
   * @param {THREE.PerspectiveCamera} camera
   * @param {{ ray: THREE.Ray | null, travel: number, head: THREE.Vector3 | null }} input
   *   ray: the pointer's ray when a pointer is over the hero, else null.
   *   head: the centre of her head in world space, to keep clear of.
   *   travel: SB-14's scroll progress, 0 in the hero, 1 at Info. The fish
   *   float up and out of the picture as she leaves, and come back with her.
   */
  update(dt: number, camera: THREE.PerspectiveCamera, { ray, travel, head = null }: { ray: THREE.Ray | null; travel: number; head?: THREE.Vector3 | null }) {
    this.time += dt;
    const { tmp } = this;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const camZ = camera.position.z;
    const camY = camera.position.y;
    const t = this.time;

    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];

      // Visible area at this fish's depth.
      const depth = camZ - f.z;
      const halfH = tanHalf * depth;
      const halfW = halfH * camera.aspect;
      const maxX = halfW - EDGE.side * f.size;
      const top = camY + halfH - EDGE.top;
      const bottom = camY - halfH + EDGE.bottom;
      const restX = clamp(f.x * halfW, -maxX, maxX);
      const restY = clamp(f.y, bottom, top);

      // Home: a share of the width, a slow wander around it, and lifted out
      // of the top of the picture while she travels to Info.
      f.home.set(
        restX + DRIFT.amp[0] * Math.sin(t * DRIFT.speed[0] * 0.5 + f.phase),
        restY + DRIFT.amp[1] * Math.sin(t * DRIFT.speed[1] * 0.5 + f.phase * 1.7)
          + DRIFT.bob * Math.sin(t * 1.3 + f.phase) + travel * 2.2,
        f.z,
      );
      if (!f.placed) {
        f.pos.copy(f.home);
        f.end.set(f.pos.x, f.pos.y - 0.32 * f.size, f.z);
        f.placed = true;
      }

      if (this.reducedMotion) {
        // Reduced motion: no drifting at all. Each fish rests at its home
        // spot, without the wander, and is not drawn away from the hero.
        f.pos.set(restX, restY, f.z);
        f.vel.set(0, 0, 0);
        f.fleeing = 0;
      } else {
        // Spring toward home...
        tmp.push.subVectors(f.home, f.pos).multiplyScalar(DRIFT.spring);
        // ...pushed away from the pointer, measured in the fish's own depth
        // plane so near and far fish react where the cursor appears to be.
        let flee = 0;
        if (ray && travel === 0) {
          tmp.plane.constant = -f.z;
          if (ray.intersectPlane(tmp.plane, tmp.hit)) {
            tmp.a.subVectors(f.pos, tmp.hit);
            tmp.a.z = 0;
            const d = tmp.a.length();
            if (d < FLEE.radius) {
              flee = (1 - d / FLEE.radius) ** 2;
              // A pointer exactly on the fish: push it up and away from the
              // way it faces, rather than not at all.
              if (d < 1e-3) tmp.a.set(-f.face, 0.5, 0);
              tmp.push.addScaledVector(tmp.a.normalize(), FLEE.strength * flee);
            }
          }
        }
        if (head) {
          // Compare where the two appear on screen: scale her head's x by
          // the depth difference to the camera.
          const k = (camZ - f.z) / (camZ - head.z);
          tmp.a.set(f.pos.x - head.x * k, f.pos.y - head.y, 0);
          const d = tmp.a.length();
          if (d < AVOID.radius) {
            if (d < 1e-3) tmp.a.set(f.face, 0.3, 0);
            tmp.push.addScaledVector(tmp.a.normalize(), AVOID.strength * (1 - d / AVOID.radius) ** 2);
          }
        }
        f.fleeing = damp(f.fleeing, flee, 6, dt);
        f.vel.addScaledVector(tmp.push, dt);
        f.vel.multiplyScalar(Math.exp(-DRIFT.drag * dt));
        f.pos.addScaledVector(f.vel, dt);
        // Stay inside the picture, except when travel lifts the home out of
        // it on purpose.
        if (travel === 0) {
          if (Math.abs(f.pos.x) > maxX) { f.pos.x = Math.sign(f.pos.x) * maxX; f.vel.x *= -0.3; }
          if (f.pos.y > top) { f.pos.y = top; f.vel.y *= -0.3; }
          if (f.pos.y < bottom) { f.pos.y = bottom; f.vel.y *= -0.3; }
        }
      }

      // Face: toward the way it is moving when it moves sideways with some
      // speed, otherwise back to its own three-quarter view.
      const wantYaw = Math.abs(f.vel.x) > 0.06
        ? (f.vel.x > 0 ? -0.3 : Math.PI + 0.3)
        : restYaw(f.face);
      if (!this.reducedMotion) f.yaw = dampAngle(f.yaw, wantYaw, 2.5, dt);
      // Nose up when rising (a roll about its own z, so it works facing
      // either way).
      const tilt = this.reducedMotion ? 0 : clamp(f.vel.y * 1.5, -0.35, 0.35) + 0.06 * Math.sin(t * 1.1 + f.phase);
      tmp.q.setFromEuler(tmp.e.set(0, f.yaw, tilt, 'YXZ'));
      tmp.s.setScalar(f.size);
      tmp.m.compose(f.pos, tmp.q, tmp.s);
      this.bodies.setMatrixAt(i, tmp.m);
      this.eyes.setMatrixAt(i, tmp.m);

      // String: from the belly down, its free end lagging (damped toward a
      // point 0.32 m below), drawn as a gentle curve.
      tmp.a.set(0, -0.062 * f.size, 0).applyQuaternion(tmp.q).add(f.pos);
      tmp.b.set(f.pos.x, f.pos.y - 0.32 * f.size, f.pos.z);
      if (this.reducedMotion) f.end.copy(tmp.b);
      else {
        f.end.x = damp(f.end.x, tmp.b.x, 2.2, dt);
        f.end.y = damp(f.end.y, tmp.b.y, 2.2, dt);
        f.end.z = tmp.b.z;
      }
      let k = i * (STRING_POINTS - 1) * 6;
      let px = tmp.a.x, py = tmp.a.y;
      const pz = tmp.a.z;
      const cy = (tmp.a.y + f.end.y) / 2;
      for (let j = 1; j < STRING_POINTS; j++) {
        const u = j / (STRING_POINTS - 1);
        // Quadratic curve: straight down from the belly first, then toward
        // the lagging end, plus a slow sway.
        const sway = this.reducedMotion ? 0 : 0.012 * Math.sin(t * 1.7 + f.phase + u * 3) * u;
        const x = (1 - u) * (1 - u) * tmp.a.x + 2 * (1 - u) * u * tmp.a.x + u * u * f.end.x + sway;
        const y = (1 - u) * (1 - u) * tmp.a.y + 2 * (1 - u) * u * cy + u * u * f.end.y;
        this.stringPos.set([px, py, pz, x, y, pz], k);
        k += 6;
        px = x; py = y;
      }
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.eyes.instanceMatrix.needsUpdate = true;
    this.stringGeo.attributes.position.needsUpdate = true;
    // Reduced motion: they rest in the hero, and are not shown at Info.
    this.group.visible = !(this.reducedMotion && travel > 0);
  }

  dispose() {
    this.bodyGeo.dispose();
    this.eyeGeo.dispose();
    this.stringGeo.dispose();
    this.bodyMat.dispose();
    this.eyeMat.dispose();
    this.strings.material.dispose();
    this.matcap.dispose();
    this.bodies.dispose();
    this.eyes.dispose();
  }
}

// At rest each fish turns a little toward the camera: yaw 0 faces +x, so
// a fish facing right shows its face at -0.45 and one facing left at pi + 0.45
// (a positive yaw would turn +x away from the camera, toward -z).
const restYaw = (face: number) => (face > 0 ? -0.45 : Math.PI + 0.45);

/** Damp an angle the short way round. */
function dampAngle(a: number, b: number, lambda: number, dt: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * (1 - Math.exp(-lambda * dt));
}
