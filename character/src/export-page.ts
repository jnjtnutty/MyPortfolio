declare global {
  interface Window {
    exportCharacter: () => Promise<string>;
    exportDog: () => Promise<string>;
    exportReady: boolean;
    eyeReport: Awaited<ReturnType<typeof buildCharacter>>['eyeReport'];
  }
}

// ==============================================================================
// Export page: build the character and hand back a binary GLB
// ==============================================================================
//
// GLTFExporter needs browser APIs (Blob, FileReader), so the export runs in
// a page. scripts/export.ts opens this page in headless Chrome and calls
// window.exportCharacter(), which returns the GLB as base64.

import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter } from './character';
import { buildClips } from './animations';
import { buildDog } from './dog';

async function toBase64(group: import('three').Group, clips: import('three').AnimationClip[]) {
  const glb = await new GLTFExporter().parseAsync(group, { binary: true, animations: clips, onlyVisible: false, maxTextureSize: 1024 });
  if (!(glb instanceof ArrayBuffer)) throw new Error('Expected a binary GLB');
  const bytes = new Uint8Array(glb);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

window.exportCharacter = async () => {
  const { group, byName, lids, eyeReport } = await buildCharacter();
  window.eyeReport = eyeReport;
  return toBase64(group, buildClips(byName, lids));
};

// The dog is its own file so the page can place and animate it separately.
window.exportDog = async () => {
  const { group, clips } = await buildDog();
  return toBase64(group, clips);
};
window.exportReady = true;
