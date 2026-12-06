import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { walkInRoomAt } from './walk-in';
import { CITY } from './world/city';

beforeAll(async () => {
  await initPhysics();
});

describe('walkInRoomAt (the camera indoors)', () => {
  it('finds the storey someone stands in, and its ceiling', () => {
    const sim = new Simulation(CITY);
    const plans = sim.destruction.buildings.map((b) => b.plan);
    const deco = sim.destruction.buildings.find((b) => b.id === 'deco-w1')!.plan;
    const [g, first] = deco.levels;
    // A point on the street floor in the corner away from the stairwell's opening.
    const { inner } = deco;
    const h = deco.stairwell!.hole;
    const x = (h.x0 + h.x1) / 2 > (inner.x0 + inner.x1) / 2 ? inner.x0 + 1 : inner.x1 - 1;
    const z = (h.z0 + h.z1) / 2 > (inner.z0 + inner.z1) / 2 ? inner.z0 + 1 : inner.z1 - 1;
    expect(walkInRoomAt(plans, x, z, 0)?.ceiling).toBe(g!.ceiling);
    expect(walkInRoomAt(plans, x, z, first!.floor)?.ceiling).toBe(first!.ceiling);
    // Above the roof and out in the street there is no room.
    expect(walkInRoomAt(plans, x, z, deco.storeys.roof + 1)).toBeNull();
    expect(walkInRoomAt(plans, deco.building.x + deco.building.w, z, 0)).toBeNull();
  });

  it('lets the camera rise up the stairwell under its opening', () => {
    const sim = new Simulation(CITY);
    const plans = sim.destruction.buildings.map((b) => b.plan);
    const deco = sim.destruction.buildings.find((b) => b.id === 'deco-w1')!.plan;
    const h = deco.stairwell!.hole;
    expect(walkInRoomAt(plans, (h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2, 0)?.ceiling).toBe(deco.levels[1]!.ceiling);
  });

  it("lets the camera up a tower's top flight into its roof bulkhead", () => {
    const sim = new Simulation(CITY);
    const plans = sim.destruction.buildings.map((b) => b.plan);
    const tower = sim.destruction.buildings.find((b) => b.id === 'tower-c2')!.plan;
    const w = tower.stairwell!;
    const top = tower.levels[tower.levels.length - 1]!;
    const [hx, hz] = [(w.hole.x0 + w.hole.x1) / 2, (w.hole.z0 + w.hole.z1) / 2];
    expect(walkInRoomAt(plans, hx, hz, top.floor)?.ceiling).toBe(w.bulkheadTop);
    // On the roof, inside the bulkhead, and out on the open roof.
    const [lx, lz] = [(w.landing.x0 + w.landing.x1) / 2, (w.landing.z0 + w.landing.z1) / 2];
    expect(walkInRoomAt(plans, lx, lz, tower.storeys.roof)?.ceiling).toBe(w.bulkheadTop);
    const { inner } = tower;
    const ox = lx > (inner.x0 + inner.x1) / 2 ? inner.x0 + 1 : inner.x1 - 1;
    expect(walkInRoomAt(plans, ox, lz, tower.storeys.roof)).toBeNull();
  });
});

describe('Physics.sphereCast', () => {
  it('stops a camera ball short of a walk-in wall, and passes through open air', () => {
    const sim = new Simulation(CITY);
    const b = sim.destruction.buildings.find((x) => x.id === 'house-1')!;
    const f = b.footprint;
    // From the middle of the house's west room towards the west wall, at head height.
    const west = b.plan.rooms.filter((r) => r.storey === 0).reduce((a, r) => (r.x0 < a.x0 ? r : a));
    const x = (west.x0 + west.x1) / 2;
    const toWall = x - b.plan.inner.x0;
    // A metre in from the room's north end: clear of the front door in the middle of the west front.
    const z = west.z0 + 1;
    const t = sim.physics.sphereCast(x, 1.5, z, -1, 0, 0, 20, 0.2);
    expect(t).toBeLessThan(toWall);
    expect(t).toBeGreaterThan(toWall - 1);
    // Straight up from the street, nothing.
    expect(sim.physics.sphereCast(f.x + f.w, 1.5, f.z, 0, 1, 0, 3, 0.2)).toBe(3);
  });
});
