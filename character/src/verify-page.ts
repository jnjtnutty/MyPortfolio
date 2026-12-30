// ==============================================================================
// Verify page: load the shipped GLB into an empty scene and report what it holds
// ==============================================================================
//
// Acceptance check 2 on SB-12: every fixed bone name and the idle, wave and
// sit clips must be present after export AND compression. This page uses only
// the stock GLTFLoader, as Bam's page will, with no toon pass and no helpers
// from this folder.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

async function verify() {
  const gltf = await new GLTFLoader().loadAsync('/pattaraporn.glb');
  const scene = new THREE.Scene();
  scene.add(gltf.scene);
  const bones: string[] = [];
  const meshes: { name: string; skinned: boolean; triangles: number; morphTargets: string[]; attributes: string[] }[] = [];
  const materials = new Set<string>();
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Bone) bones.push(o.name);
    if (o instanceof THREE.Mesh) {
      meshes.push({
        name: o.name,
        skinned: o instanceof THREE.SkinnedMesh,
        triangles: o.geometry.index.count / 3,
        morphTargets: Object.keys(o.morphTargetDictionary || {}),
        attributes: Object.keys(o.geometry.attributes),
      });
      materials.add(`${o.material.type} "${o.material.name}" vertexColors=${o.material.vertexColors}`);
    }
  });
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = box.getSize(new THREE.Vector3());
  return {
    bones,
    clips: gltf.animations.map((c) => ({
      name: c.name,
      duration: Number(c.duration.toFixed(3)),
      tracks: c.tracks.length,
    })),
    meshes,
    materials: [...materials],
    heightMeters: Number(size.y.toFixed(3)),
    minY: Number(box.min.y.toFixed(3)),
  };
}
declare global { interface Window { verify: typeof verify; verifyReady: boolean } }
window.verify = verify;
window.verifyReady = true;
