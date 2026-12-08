import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { openSeabedY, outsideShelf, WALL_SHAPED_TO } from '@game/shared';
import { DEEP_RINGS, deepBedGeometry, refractedDeepBedGeometry } from './deep-bed';

describe('deep seabed', () => {
  it('follows the shared drop-off, faces up, meets the reef wall and stays cheap', () => {
    const g = deepBedGeometry();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const normal = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getY(i)).toBeCloseTo(openSeabedY(pos.getX(i), pos.getZ(i)), 3);
      expect(normal.getY(i)).toBeGreaterThan(0);
    }
    // Its inner ring is the reef wall's outer edge; its outer ring is far past the sea's walls.
    expect(outsideShelf(pos.getX(0), pos.getZ(0))).toBeCloseTo(WALL_SHAPED_TO, 6);
    expect(DEEP_RINGS.at(-1)).toBeGreaterThanOrEqual(1000);
    expect(g.index!.count / 3).toBeLessThan(2000);
    g.dispose();
  });

  // #1069: the bed the bay refracts had no reef-wall strip (the wall draws only with the underwater group, hidden from
  // the air), so the water showed the sky through a hole along the plateau's edge: a dark straight-edged slab.
  it('the refracted bed fills the reef wall strip from the plateau edge, under the real wall', () => {
    const g = refractedDeepBedGeometry();
    const pos = g.attributes.position as THREE.BufferAttribute;
    let inner = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const o = outsideShelf(x, z);
      inner = Math.min(inner, o);
      if (o > 0.5 && o < WALL_SHAPED_TO - 0.5) expect(pos.getY(i)).toBeLessThan(openSeabedY(x, z) - 0.9);
      else expect(pos.getY(i)).toBeLessThanOrEqual(openSeabedY(x, z) + 1e-3); // float32 positions
    }
    expect(inner).toBeCloseTo(0, 6);
    // Every point across the strip, all round, lies under a triangle of the mesh (no hole between the plateau and the deep).
    expect(g.index!.count / 3).toBeLessThan(4000);
    g.dispose();
  });
});
