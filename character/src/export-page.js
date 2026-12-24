// ==============================================================================
// Export page: build the character and hand back a binary GLB
// ==============================================================================
//
// GLTFExporter needs browser APIs (Blob, FileReader), so the export runs in
// a page. scripts/export.mjs opens this page in headless Chrome and calls
// window.exportCharacter(), which returns the GLB as base64.

import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter } from './character.js';
import { buildClips } from './animations.js';
import { buildDog } from './dog.js';

async function toBase64(group, clips) {
  const glb = await new GLTFExporter().parseAsync(group, { binary: true, animations: clips, onlyVisible: false, maxTextureSize: 1024 });
  const bytes = new Uint8Array(glb);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

window.exportCharacter = async () => {
  const { group, mesh, byName } = await buildCharacter();
  // The region labels were only needed for skin weights; do not ship them.
  mesh.geometry.deleteAttribute('_label');
  return toBase64(group, buildClips(byName));
};

// The dog is its own file so the page can place and animate it separately.
window.exportDog = async () => {
  const { group, clips } = await buildDog();
  return toBase64(group, clips);
};
window.exportReady = true;
