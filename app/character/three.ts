// Import the root build directly to avoid resolving the Turbopack alias again.
import { Timer } from '../../node_modules/three/build/three.module.js';
export * from '../../node_modules/three/build/three.module.js';

// Fiber 9 constructs Clock internally and writes elapsedTime in manual mode.
// Remove this adapter once Fiber uses Timer directly.
export class Clock {
  #timer = new Timer();
  running = false;
  elapsedTime = 0;
  startTime = 0;
  oldTime = 0;

  autoStart;

  constructor(autoStart = true) {
    this.autoStart = autoStart;
  }

  start() {
    this.#timer.reset();
    this.startTime = this.oldTime = performance.now();
    this.elapsedTime = 0;
    this.running = true;
  }

  stop() {
    this.getDelta();
    this.running = false;
    this.autoStart = false;
  }

  getDelta() {
    if (!this.running) {
      if (this.autoStart) this.start();
      return 0;
    }
    this.oldTime = performance.now();
    this.#timer.update(this.oldTime);
    const delta = this.#timer.getDelta();
    this.elapsedTime += delta;
    return delta;
  }

  getElapsedTime() {
    this.getDelta();
    return this.elapsedTime;
  }
}
