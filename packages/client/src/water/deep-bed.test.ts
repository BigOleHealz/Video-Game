import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { deepSeabedY, FLOOR_DEPTH, outsideShelf, WATER_LEVEL } from '@game/shared';
import { DEEP_RINGS, deepBedGeometry } from './deep-bed';

describe('deep seabed', () => {
  it('follows the shared drop-off, faces up, meets the plateau floor and stays cheap', () => {
    const g = deepBedGeometry();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const normal = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getY(i)).toBeCloseTo(deepSeabedY(pos.getX(i), pos.getZ(i)), 3);
      expect(normal.getY(i)).toBeGreaterThan(0);
    }
    // Its inner ring is the plateau's edge, at the bay floor's depth; its outer ring is far past the sea's walls.
    expect(outsideShelf(pos.getX(0), pos.getZ(0))).toBeCloseTo(0, 6);
    expect(pos.getY(0)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH, 4);
    expect(DEEP_RINGS.at(-1)).toBeGreaterThanOrEqual(1000);
    expect(g.index!.count / 3).toBeLessThan(2000);
    g.dispose();
  });
});
