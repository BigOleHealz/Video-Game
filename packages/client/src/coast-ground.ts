import * as THREE from 'three/webgpu';
import { buildCoastMesh, type CoastMesh, type Land } from '@game/shared';

/** The render surface uses the same triangles and height query as the Rapier ground collider. */
export function coastGround(l: Land, spacing = 4, prebuilt?: CoastMesh): THREE.BufferGeometry {
  if (!l.coast) throw new Error('coast ground needs a polygon');
  // Cave openings matter at walking range. The distant silhouette keeps its coarse coast instead of refining
  // tiny skylights to 1 m across the whole island.
  const mesh = prebuilt ?? buildCoastMesh(l.coast, l.terrainHeight ?? (() => 0), spacing, spacing <= 4 ? l.terrainCutouts : []);
  const positions = mesh.positions.slice();
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    positions[i * 3 + 1]! += 0.01;
    uvs[i * 2] = positions[i * 3]!;
    uvs[i * 2 + 1] = -positions[i * 3 + 2]!;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  g.computeVertexNormals();
  return g;
}
