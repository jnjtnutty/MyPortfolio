// Copy the shipped character model into public/ before `next dev` and
// `next build` (SB-11). character/public/ stays the single source; the copy
// in public/character/ is generated and git-ignored.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('public/character', { recursive: true });
copyFileSync('character/public/pattaraporn.glb', 'public/character/pattaraporn.glb');
