// ==============================================================================
// Vinyl-toy look: 3-step toon shading + inverted-hull ink outline
// ==============================================================================
//
// glTF cannot carry toon materials, so the GLB ships a plain
// MeshStandardMaterial with vertex colours, and this pass swaps it after
// loading. Anyone using the GLB (SB-11, Bam's page) should call applyToon()
// once after load, and call the returned update() after mixer.update() each
// frame so the outline blinks with the face.
//
// Approved direction B: toon material with a 3-step ramp, inverted-hull
// outline, no reflections and no shadow maps.

import * as THREE from 'three';
import { PALETTE } from './palette.js';

const OUTLINE_WIDTH = 0.0055; // metres, measured in the character's own space

function threeStepRamp() {
  // Shadow, mid, lit. Nearest filtering keeps the steps crisp.
  const data = new Uint8Array([140, 140, 140, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Average the normals of vertices that share a position, so the hull
 * expands without cracks at hard edges (cap brim, cuffs).
 */
function smoothNormals(geometry) {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const sums = new Map();
  const key = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const s = sums.get(k) || new THREE.Vector3();
    s.add(n.fromBufferAttribute(nor, i).normalize());
    sums.set(k, s);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(key(i)).clone().normalize();
    out.set([s.x, s.y, s.z], i * 3);
  }
  geometry.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

function outlineMaterial(widthInMeshUnits) {
  const m = new THREE.MeshBasicMaterial({ color: PALETTE.ink, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: widthInMeshUnits };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 outlineNormal;\nuniform float outlineWidth;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + outlineNormal * outlineWidth;');
  };
  return m;
}

/**
 * Swap materials on every mesh under `root` and add outlines.
 * Returns { update(), dispose() }.
 */
export function applyToon(root, { outline = true } = {}) {
  const ramp = threeStepRamp();
  const pairs = [];
  const created = [ramp];
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });

  for (const mesh of meshes) {
    const old = mesh.material;
    mesh.material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp, name: 'toon' });
    created.push(mesh.material);
    old.dispose();
    if (!outline) continue;

    smoothNormals(mesh.geometry);
    // Convert the outline width from metres into the mesh's own units (the
    // compressed GLB rescales positions when it quantizes them).
    const scale = new THREE.Vector3().setFromMatrixScale(mesh.isSkinnedMesh ? mesh.bindMatrix : mesh.matrixWorld);
    const mat = outlineMaterial(OUTLINE_WIDTH / scale.x);
    created.push(mat);
    let hull;
    if (mesh.isSkinnedMesh) {
      hull = new THREE.SkinnedMesh(mesh.geometry, mat);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
    } else {
      hull = new THREE.Mesh(mesh.geometry, mat);
    }
    hull.name = `${mesh.name}_outline`;
    hull.frustumCulled = mesh.frustumCulled;
    hull.position.copy(mesh.position);
    hull.quaternion.copy(mesh.quaternion);
    hull.scale.copy(mesh.scale);
    if (mesh.morphTargetInfluences) {
      hull.morphTargetInfluences = mesh.morphTargetInfluences.slice();
      hull.morphTargetDictionary = mesh.morphTargetDictionary;
    }
    mesh.parent.add(hull);
    pairs.push([mesh, hull]);
  }

  return {
    update() {
      for (const [mesh, hull] of pairs) {
        if (mesh.morphTargetInfluences) hull.morphTargetInfluences[0] = mesh.morphTargetInfluences[0];
      }
    },
    dispose() {
      for (const [, hull] of pairs) hull.removeFromParent();
      created.forEach((c) => c.dispose());
    },
  };
}
