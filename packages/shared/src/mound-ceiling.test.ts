import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { CITY } from './world/city';
import { CASA_CEILING, CASA_UPPER } from './estates/casa-luma';

beforeAll(() => initPhysics());

/** How high someone stands at (x, z) under Casa Luma's ground-floor ceiling: a ray down from just under it. */
const standAt = (sim: Simulation, x: number, z: number): number => {
  const from = CASA_CEILING - 0.2;
  const hit = sim.physics.raycast(x, from, z, 0, -1, 0, from + 1);
  return hit ? from - hit.t : 0;
};

describe('the rubble mound under a standing ceiling', () => {
  it("Casa Luma's upper level blown out over an intact ground floor leaves no heap in the rooms below", () => {
    const sim = new Simulation(CITY);
    const d = sim.destruction;
    const b = d.buildings.find((x) => x.id === 'estate-casa-luma')!;
    const upper: number[] = [];
    const ceiling: number[] = [];
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = d.chunks[id]!;
      if (c.storey >= 1 && c.y - c.hy > CASA_CEILING) upper.push(id);
      else if (c.kind === 'slab' && Math.abs(c.y - c.hy - CASA_CEILING) < 0.05 && c.x > CASA_UPPER.west) ceiling.push(id);
    }
    sim.breakChunks(upper);
    // Everything up there is down (the walls, the roof), but the ground floor's ceiling still stands...
    expect(upper.every((id) => !d.isAlive(id))).toBe(true);
    expect(ceiling.some((id) => d.isAlive(id))).toBe(true);
    // ...so nobody in the stair hall or the great room is lifted off the floor (it was a 0.6 m hill through every room,
    // drawn nowhere: players stood on it in mid-air).
    expect(d.mound(b)).toBeNull();
    expect(standAt(sim, -34, -402)).toBeLessThan(0.1);
    expect(standAt(sim, -44, -401)).toBeLessThan(0.1);
    // Bring the ceiling over the hall down too and the heap lies there, on the floor under the open sky.
    sim.breakChunks(ceiling);
    const m = d.mound(b);
    expect(m).not.toBeNull();
    expect(m!.x + m!.hx).toBeGreaterThan(CASA_UPPER.west);
  });
});
