import * as THREE from 'three/webgpu';
import { deepSeabedY, SHELF_BOUNDS } from '@game/shared';

/**
 * Distances out from the plateau's edge (m) where the deep seabed has a ring of vertices: close together down the
 * drop-off's wall, far apart out on the gentle slope past it, and out past any point a swimmer or boat can reach.
 */
export const DEEP_RINGS: readonly number[] = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 56, 64, 76, 95, 125, 170, 240, 330, 450, 650, 1000];
/** Segments round each of the plateau's corners (a ring is the plateau's rectangle grown by its distance, rounded). */
const CORNER_SEGMENTS = 8;

/**
 * The seabed past the plateau's edge (shared deepSeabedY): concentric rounded rings round the plateau, each at the
 * depth the drop-off has that far out. The depth depends only on the distance out, so the long straight sides need no
 * vertices between the corners: about 1.5k triangles for the whole open sea. Faces up; its inner ring meets the
 * plateau's flat floor at the edge.
 */
export function deepBedGeometry(rings: readonly number[] = DEEP_RINGS): THREE.BufferGeometry {
  const { west, east, north, south } = SHELF_BOUNDS;
  // Corner centres in order round the rectangle, with the angle each corner's arc starts at (x right, z south).
  const corners: [number, number, number][] = [
    [east, north, -Math.PI / 2],
    [east, south, 0],
    [west, south, Math.PI / 2],
    [west, north, Math.PI],
  ];
  const per = corners.length * (CORNER_SEGMENTS + 1);
  const positions: number[] = [];
  for (const o of rings) {
    for (const [cx, cz, a0] of corners) {
      for (let s = 0; s <= CORNER_SEGMENTS; s++) {
        const a = a0 + (s / CORNER_SEGMENTS) * (Math.PI / 2);
        const x = cx + Math.cos(a) * o;
        const z = cz + Math.sin(a) * o;
        positions.push(x, deepSeabedY(x, z), z);
      }
    }
  }
  const index: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < per; i++) {
      const a = r * per + i;
      const b = r * per + ((i + 1) % per);
      const c = a + per;
      const d = b + per;
      // The rings run east side north to south, then the south side east to west...: these wind facing up.
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
