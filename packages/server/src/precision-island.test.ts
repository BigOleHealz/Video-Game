import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, CITY_WITH_BASE, initPhysics, isPrecisionLand, MAINLAND, parsePrecisionIslands, PRECISION_DISTANCES, PRECISION_X, precisionIsland, PRECISION_STAIR_RISE, PRECISION_STAIR_STEPS, withMiamiTestBlock } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * The precision gate's test island (#1645, shared/world/precision-island.ts) is a local measurement aid: it must never
 * stand in a shipped room. Rooms get it only through the `precisionIslands` option, which the server sets only from
 * PRECISION_ISLAND (main.ts).
 */
describe('the precision test island', () => {
  it('is in no shipped layout', () => {
    for (const layout of [CITY_WITH_BASE, CITY, MAINLAND, withMiamiTestBlock(CITY_WITH_BASE)]) {
      expect(layout.lands.some(isPrecisionLand)).toBe(false);
      expect(layout.buildings.some((b) => b.id.startsWith('precision-test'))).toBe(false);
    }
  });

  // One room per test: three in one test timed out on main's CI (2026-12-12).
  it('is built by no room without the switch', () => {
    const plain = new Room(CITY_WITH_BASE, { mode: 'free' });
    expect(plain.sim.layout.lands.some(isPrecisionLand)).toBe(false);
    expect(plain.sim.layout).toBe(CITY_WITH_BASE);
    plain.dispose();
  });

  // On the one-block MAINLAND: any layout the island is added to misses the per-process caches test-warmup fills for the
  // shipped layouts, and the whole city built cold took 25 s on a CI runner.
  it('is built by a room that has the switch', () => {
    const at = parsePrecisionIslands('-20000');
    const room = new Room(MAINLAND, { mode: 'free', precisionIslands: at });
    const island = precisionIsland(PRECISION_X, -20000);
    expect(room.sim.layout.lands.filter(isPrecisionLand).map((l) => l.name)).toEqual([island.land.name]);
    // No core building moves: the island's goes after every other.
    expect(room.sim.layout.buildings.slice(0, MAINLAND.buildings.length).map((b) => b.id)).toEqual(MAINLAND.buildings.map((b) => b.id));
    // Its stair stands (the landing's top under the foot of a ray from above).
    const hit = room.sim.physics.surfaceRay(island.spots.landing.x, 5, island.spots.landing.z, 0, -1, 0, 10);
    expect(5 - hit!.t).toBeCloseTo(PRECISION_STAIR_STEPS * PRECISION_STAIR_RISE, 3);
    room.dispose();
  });

  it('reads the switch: unset or empty is none, "all" the gate distances, else world z values', () => {
    expect(parsePrecisionIslands(undefined)).toEqual([]);
    expect(parsePrecisionIslands(' ')).toEqual([]);
    expect(parsePrecisionIslands('all').map((p) => p.z)).toEqual([...PRECISION_DISTANCES]);
    expect(parsePrecisionIslands('0, -27500')).toEqual([{ x: PRECISION_X, z: 0 }, { x: PRECISION_X, z: -27500 }]);
    expect(() => parsePrecisionIslands('far')).toThrow();
  });
});
