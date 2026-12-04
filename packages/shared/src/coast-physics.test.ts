import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { onLand, shoreEdges, type BlockLayout } from './world/block';

beforeAll(() => initPhysics());

describe('polygon ground collider', () => {
  it('keeps a concave water notch open while retaining rectangular ground nearby', () => {
    const layout: BlockLayout = {
      bounds: { west: 500, east: 550, north: -200, south: -180 },
      lands: [
        { name: 'test coast', kind: 'land', west: 500, east: 520, north: -200, south: -180, terrainHeight: () => 1, terrainCutouts: [{ vertices: [
          { x: 502, z: -198, edge: 'limestone' }, { x: 506, z: -198, edge: 'limestone' },
          { x: 506, z: -194, edge: 'limestone' }, { x: 502, z: -194, edge: 'limestone' },
        ] }], coast: { vertices: [
          { x: 500, z: -200, edge: 'sand' }, { x: 520, z: -200, edge: 'limestone' },
          { x: 520, z: -180, edge: 'limestone' }, { x: 512, z: -180, edge: 'mangrove' },
          { x: 512, z: -195, edge: 'mangrove' }, { x: 508, z: -195, edge: 'sand' },
          { x: 508, z: -180, edge: 'sand' }, { x: 500, z: -180, edge: 'sand' },
        ] } },
        { name: 'old rectangle', kind: 'land', west: 540, east: 550, north: -200, south: -190 },
      ],
      roads: [], buildings: [], spawn: { x: 505, z: -190, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
    };
    const physics = new PhysicsWorld(layout);
    try {
      expect(shoreEdges([layout.lands[0]!])).toEqual([]);
      expect(onLand(layout, 510, -185)).toBe(false);
      const dry = physics.surfaceRay(505, 4, -190, 0, -1, 0, 6);
      expect(dry?.ny).toBeGreaterThan(0.7);
      expect(dry?.t).toBeLessThan(4);
      expect(physics.surfaceRay(510, 4, -185, 0, -1, 0, 6)).toBeNull();
      expect(physics.surfaceRay(504, 4, -196, 0, -1, 0, 6)).toBeNull();
      expect(physics.surfaceRay(545, 4, -195, 0, -1, 0, 6)?.t).toBeCloseTo(4, 1);
    } finally {
      physics.dispose();
    }
  });
});
