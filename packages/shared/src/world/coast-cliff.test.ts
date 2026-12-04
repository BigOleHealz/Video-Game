import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { nearestShore } from '../water';
import type { BlockLayout, Land } from './block';
import { coastCliffPanels } from './coast-cliff';

const island: Land = {
  name: 'cave cliff', kind: 'land', west: 0, east: 20, north: 0, south: 20,
  coast: { vertices: [
    { x: 0, z: 0, edge: 'sand' }, { x: 20, z: 0, edge: 'limestone' },
    { x: 20, z: 20, edge: 'limestone' }, { x: 0, z: 20, edge: 'sand' },
  ] },
  coastMouths: [{ edgeIndex: 1, from: 0.3, to: 0.7, bottomY: -2, topY: 1 }],
};

beforeAll(() => initPhysics());

describe('limestone coast mouths', () => {
  it('leaves the opening at walking and swimming height while retaining cliff collision below', () => {
    const east = coastCliffPanels(island, -10).filter((p) => p.x0 === 20 && p.x1 === 20);
    expect(east).toHaveLength(3);
    expect(east.find((p) => p.z0 === 6)?.z1).toBe(14);
    expect(east.find((p) => p.z0 === 6)?.topY).toBe(-2);
    const layout: BlockLayout = {
      bounds: { west: -5, east: 25, north: -5, south: 25 }, lands: [island],
      roads: [], buildings: [], spawn: { x: 5, z: 5, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
    };
    const physics = new PhysicsWorld(layout);
    try {
      expect(physics.surfaceRay(22, -1, 10, -1, 0, 0, 5)).toBeNull();
      expect(physics.surfaceRay(22, -1, 2, -1, 0, 0, 5)).not.toBeNull();
      expect(physics.surfaceRay(22, -3, 10, -1, 0, 0, 5)).not.toBeNull();
      expect(nearestShore([island], 20.5, 10, 2)).toBeNull();
      expect(nearestShore([island], 20.5, 2, 2)?.distance).toBeCloseTo(0.5);
    } finally {
      physics.dispose();
    }
  });

  it('rejects a mouth on a sandy edge', () => {
    expect(() => coastCliffPanels({ ...island, coastMouths: [{ edgeIndex: 0, from: 0.2, to: 0.8, bottomY: -1, topY: 1 }] }, -10)).toThrow('limestone');
  });
});
