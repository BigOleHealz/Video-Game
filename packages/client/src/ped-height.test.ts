import { beforeAll, describe, expect, it } from 'vitest';
import { BRIDGE_RISE, bridgesOf, CAMP_PEOPLE, CITY, initPhysics, PhysicsWorld } from '@game/shared';
import { pedFloor } from './ped-height';

beforeAll(() => initPhysics());

describe('pedestrian heights on the client', () => {
  it('stand people on a raised bridge deck, not under it at street height', () => {
    const physics = new PhysicsWorld(CITY);
    const b = bridgesOf(CITY.lands)[0]!;
    // On the deck, clear of the ramps and the opening.
    const z = b.openNorth - 3;
    expect(pedFloor(physics, b.x, z)).toBeCloseTo(BRIDGE_RISE, 1);
    // And on the street off the bridge.
    expect(pedFloor(physics, 0, 0)).toBe(0);
    physics.dispose();
  });

  it("stand the camp's people on the ground under Cayo Pilar's highway, not on its deck", () => {
    const physics = new PhysicsWorld(CITY);
    expect(CAMP_PEOPLE.length).toBeGreaterThan(0);
    for (const p of CAMP_PEOPLE) {
      expect(physics.roadAt(p.x, p.z)).toBeGreaterThan(5);
      expect(pedFloor(physics, p.x, p.z)).toBeLessThan(1);
    }
    physics.dispose();
  });
});
