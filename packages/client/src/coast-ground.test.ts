import { describe, expect, it } from 'vitest';
import { buildCoastMesh, PALM_CAY, type Land } from '@game/shared';
import { coastGround } from './coast-ground';

describe('polygon ground rendering', () => {
  it('keeps a cave island silhouette coarse until walking range', () => {
    const far = coastGround(PALM_CAY.land, 20);
    try {
      expect(far.getIndex()!.count / 3).toBeLessThan(5000);
    } finally {
      far.dispose();
    }
  });
  it('uses the same terrain vertices and indices as the collider, with a 1 cm visual offset', () => {
    const land: Land = {
      name: 'concave coast', kind: 'land', west: 0, east: 20, north: 0, south: 20,
      terrainHeight: (x, z) => Math.min(x, z) * 0.12,
      terrainCutouts: [{ vertices: [
        { x: 2, z: 6, edge: 'limestone' }, { x: 5, z: 6, edge: 'limestone' },
        { x: 5, z: 9, edge: 'limestone' }, { x: 2, z: 9, edge: 'limestone' },
      ] }],
      coast: { vertices: [
        { x: 0, z: 0, edge: 'sand' }, { x: 20, z: 0, edge: 'sand' },
        { x: 20, z: 20, edge: 'limestone' }, { x: 12, z: 20, edge: 'limestone' },
        { x: 12, z: 5, edge: 'sand' }, { x: 8, z: 5, edge: 'sand' },
        { x: 8, z: 20, edge: 'sand' }, { x: 0, z: 20, edge: 'sand' },
      ] },
    };
    const collision = buildCoastMesh(land.coast!, land.terrainHeight!, 4, land.terrainCutouts);
    const visual = coastGround(land);
    try {
      const pos = visual.getAttribute('position');
      const uv = visual.getAttribute('uv');
      expect(pos.count).toBe(collision.positions.length / 3);
      expect(Array.from(visual.getIndex()!.array)).toEqual(Array.from(collision.indices));
      for (let i = 0; i < pos.count; i++) {
        expect(pos.getX(i)).toBe(collision.positions[i * 3]);
        expect(pos.getY(i)).toBeCloseTo(collision.positions[i * 3 + 1]! + 0.01, 5);
        expect(pos.getZ(i)).toBe(collision.positions[i * 3 + 2]);
        expect(uv.getX(i)).toBe(pos.getX(i));
        expect(uv.getY(i)).toBe(-pos.getZ(i));
      }
    } finally {
      visual.dispose();
    }
  });
});
