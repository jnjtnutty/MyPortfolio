// Copy the shipped character models into public/ before `next dev` and
// `next build` (SB-11; the dog since SB-15). character/public/ stays the
// single source; the copies in public/character/ are generated and
// git-ignored.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('public/character', { recursive: true });
for (const file of ['pattaraporn.glb', 'dog.glb']) {
  copyFileSync(`character/public/${file}`, `public/character/${file}`);
}
