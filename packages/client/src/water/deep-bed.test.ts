import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { deepSeabedY, outsideShelf, WALL_SHAPED_TO } from '@game/shared';
import { DEEP_RINGS, deepBedGeometry } from './deep-bed';

describe('deep seabed', () => {
  it('follows the shared drop-off, faces up, meets the reef wall and stays cheap', () => {
    const g = deepBedGeometry();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const normal = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getY(i)).toBeCloseTo(deepSeabedY(pos.getX(i), pos.getZ(i)), 3);
      expect(normal.getY(i)).toBeGreaterThan(0);
    }
    // Its inner ring is the reef wall's outer edge; its outer ring is far past the sea's walls.
    expect(outsideShelf(pos.getX(0), pos.getZ(0))).toBeCloseTo(WALL_SHAPED_TO, 6);
    expect(DEEP_RINGS.at(-1)).toBeGreaterThanOrEqual(1000);
    expect(g.index!.count / 3).toBeLessThan(2000);
    g.dispose();
  });
});
