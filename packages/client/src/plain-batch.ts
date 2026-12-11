import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute } from 'three/tsl';

/** One flat-coloured surface of a {@link plainBatch}: its geometries and the plain material they would have had. */
export interface PlainSurface {
  geometries: readonly THREE.BufferGeometry[];
  color: THREE.ColorRepresentation;
  roughness: number;
  metalness?: number;
}

/**
 * Untextured dressing in many flat colours (a fuel station's white cabinets, red crowns and dark displays) as one draw:
 * the surfaces' geometries merged, each vertex carrying its surface's colour and its roughness and metalness, read by one
 * standard material. The look is the same as a plain material per surface, a draw each. The geometries are consumed
 * (disposed); the mesh's geometry and material are the caller's to dispose.
 */
export function plainBatch(surfaces: readonly PlainSurface[], side: THREE.Side = THREE.FrontSide): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  for (const s of surfaces) {
    c.set(s.color);
    for (const g of s.geometries) {
      // Only what the material reads, so every part merges (some carry tangents or a second uv, some don't).
      const flat = g.index ? g.toNonIndexed() : g.clone();
      for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
      if (!flat.getAttribute('normal')) flat.computeVertexNormals();
      const n = flat.getAttribute('position').count;
      const colour = new Float32Array(n * 3);
      const surface = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        colour[i * 3] = c.r;
        colour[i * 3 + 1] = c.g;
        colour[i * 3 + 2] = c.b;
        surface[i * 2] = s.roughness;
        surface[i * 2 + 1] = s.metalness ?? 0;
      }
      flat.setAttribute('color', new THREE.BufferAttribute(colour, 3));
      flat.setAttribute('surface', new THREE.BufferAttribute(surface, 2));
      flat.morphAttributes = {};
      parts.push(flat);
      g.dispose();
    }
  }
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side });
  const surface = attribute('surface', 'vec2');
  material.roughnessNode = surface.x;
  material.metalnessNode = surface.y;
  return new THREE.Mesh(merged, material);
}
