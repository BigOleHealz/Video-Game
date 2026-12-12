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

  // One room per test: three in one test ran past the 20 s timeout on CI (main, 2026-12-12).
  it('is built by no free-roam room unless the switch is set', () => {
    const plain = new Room(CITY_WITH_BASE, { mode: 'free' });
    expect(plain.sim.layout.lands.some(isPrecisionLand)).toBe(false);
    plain.dispose();
  });

  it('is built by no zombie room unless the switch is set', () => {
    const zombies = new Room(CITY_WITH_BASE, { mode: 'zombies' });
    expect(zombies.sim.layout.lands.some(isPrecisionLand)).toBe(false);
    zombies.dispose();
  });

  it('is built by a room that has the switch, after every core building, with its stair standing', () => {
    const at = parsePrecisionIslands('-20000');
    const room = new Room(CITY_WITH_BASE, { mode: 'free', precisionIslands: at });
    const island = precisionIsland(PRECISION_X, -20000);
    expect(room.sim.layout.lands.filter(isPrecisionLand).map((l) => l.name)).toEqual([island.land.name]);
    // No core building moves: the island's goes after every other.
    expect(room.sim.layout.buildings.slice(0, CITY_WITH_BASE.buildings.length).map((b) => b.id)).toEqual(CITY_WITH_BASE.buildings.map((b) => b.id));
    // Its stair stands (the landing's top under the foot of a ray from above).
    const hit = room.sim.physics.surfaceRay(island.spots.landing.x, 5, island.spots.landing.z, 0, -1, 0, 10);
    expect(5 - hit!.t).toBeCloseTo(PRECISION_STAIR_STEPS * PRECISION_STAIR_RISE, 3);
    room.dispose();
    // A room with an island 20 km out took ~15 s to build on a dev box (the plain rooms under 1 s; cause not traced), so it
    // gets the long timeout the other room-building tests use (isla-life, cruiser-parked-car).
  }, 60_000);

  it('reads the switch: unset or empty is none, "all" the gate distances, else world z values', () => {
    expect(parsePrecisionIslands(undefined)).toEqual([]);
    expect(parsePrecisionIslands(' ')).toEqual([]);
    expect(parsePrecisionIslands('all').map((p) => p.z)).toEqual([...PRECISION_DISTANCES]);
    expect(parsePrecisionIslands('0, -27500')).toEqual([{ x: PRECISION_X, z: 0 }, { x: PRECISION_X, z: -27500 }]);
    expect(() => parsePrecisionIslands('far')).toThrow();
  });
});
