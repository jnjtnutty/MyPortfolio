import type { CharacterController } from '../../app/character/controller';
import type { DogController } from '../../app/character/dog';
import type { BalloonFish } from '../../app/character/fish';
import type { WebGLRenderer } from 'three';

// Puppeteer loads the portfolio with ?debug-character and waits for the live canvas.
declare global {
  interface Window {
    __heroCharacter: CharacterController & { __update: CharacterController['update'] };
    __heroExtras: {
      get(): { dog: DogController; fish: BalloonFish; level: number; renderer: WebGLRenderer };
      setLevel(level: number): void;
    };
  }
}
