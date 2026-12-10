import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { BAY_BOUNDS, beachProfile, carGround, onLandOrWall, seabedY, WATER_LEVEL } from '../water';
import { CITY } from './city';
import { insideLand, polygonDistance, signedArea, type BlockLayout } from '../index';
import { AIRPORT_BRIDGE, AIRPORT_ISLAND, AIRPORT_ORIGIN, AIRPORT_RUNWAY, AIRPORT_SPUR_X, ISLA_LARGA, ISLA_OUTLINE, ISLA_WEST_SHORE, ISLA_ROADS, CROSSING_Z } from './isla-larga';

beforeAll(() => initPhysics());

const world = (): BlockLayout => ({
  bounds: { west: ISLA_LARGA.west, east: ISLA_LARGA.east, north: ISLA_LARGA.north, south: ISLA_LARGA.south },
  lands: [ISLA_LARGA],
  roads: [],
  sidewalk: 3,
  buildings: [],
  spawn: { x: 4700, z: 0, yaw: 0 },
  vehicles: [],
  lamps: [],
});

describe('Isla Larga', () => {
  it('has an irregular coast where the drawing put it, shortened 0.75 mi west', () => {
    expect(signedArea(ISLA_OUTLINE)).toBeGreaterThan(0);
    expect(ISLA_OUTLINE.length).toBeGreaterThan(120);
    expect(ISLA_LARGA.west).toBeGreaterThan(4570);
    expect(ISLA_LARGA.west).toBeLessThan(4600);
    expect(ISLA_LARGA.east).toBeGreaterThan(4820);
    expect(ISLA_LARGA.east).toBeLessThan(4870);
    // The highway's landfall is on the shore.
    expect(Math.abs(polygonDistance(ISLA_OUTLINE, ISLA_WEST_SHORE, CROSSING_Z))).toBeLessThan(8);
    // Not a box: its bounds' corners are all at sea.
    for (const [x, z] of [[ISLA_LARGA.west, ISLA_LARGA.north], [ISLA_LARGA.east, ISLA_LARGA.north], [ISLA_LARGA.west, ISLA_LARGA.south], [ISLA_LARGA.east, ISLA_LARGA.south]] as const) {
      expect(insideLand(ISLA_LARGA, x, z)).toBe(false);
      expect(onLandOrWall([ISLA_LARGA], x, z, 0)).toBe(false);
    }
  });

  it('stands at street level inside its coast and shelves out as a beach all round, in water.ts and in the collider alike', () => {
    const physics = new PhysicsWorld(world());
    const lands = [ISLA_LARGA];
    expect(carGround(lands, 4700, 0).y).toBe(0);
    let id = 1;
    // Out from the coast along each outline normal: the beach's profile, and the heightfield under a dropped walker matches.
    for (let k = 0; k < ISLA_OUTLINE.length; k += 9) {
      const [ax, az] = ISLA_OUTLINE[k]!;
      const [bx, bz] = ISLA_OUTLINE[(k + 1) % ISLA_OUTLINE.length]!;
      const len = Math.hypot(bx - ax, bz - az);
      // Outward normal of a counter-clockwise outline (in x/z with z south): right of the edge direction.
      const [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
      for (const o of [-20, 3, 8, 14]) {
        const [x, z] = [(ax + bx) / 2 + nx * o, (az + bz) / 2 + nz * o];
        const want = o < 0 ? 0 : beachProfile(Math.max(0, polygonDistance(ISLA_OUTLINE, x, z)));
        expect(o < 0 ? carGround(lands, x, z).y : seabedY(lands, x, z)).toBeCloseTo(want, 6);
        physics.addCharacter(id, x, 4, z);
        const drop = physics.groundBelow(id, 30)!;
        expect(Math.abs(4 - drop - want), `${k} ${o}`).toBeLessThan(0.35);
        physics.removeCharacter(id++);
      }
    }
    // Far out, the deep sea.
    expect(WATER_LEVEL - seabedY(lands, 4400, 0)).toBeGreaterThan(30);
  });

  it('lays its first streets inside its coast, with a sidewalk of ground beside them', () => {
    for (const r of ISLA_ROADS)
      for (let t = r.from; t <= r.to; t += 2)
        for (const side of [-1, 1]) {
          const off = r.at + side * (r.width / 2 + 3);
          const [x, z] = r.axis === 'ns' ? [off, t] : [t, off];
          // The boulevard's west end reaches the shore where the highway lands.
          if (r.axis === 'ew' && t < ISLA_WEST_SHORE + 12) continue;
          expect(insideLand(ISLA_LARGA, x, z), `${r.axis} ${r.at} ${t}`).toBe(true);
        }
  });
});

describe('the cruise channel under the high bridge', () => {
  it('is at least 15 m deep at reserved low water (a metre under the water level) across its whole 200 m, from the bay wall to the bay wall', () => {
    for (let x = 2400; x <= 2600; x += 10) {
      for (let z = BAY_BOUNDS.north; z <= BAY_BOUNDS.south; z += 10) {
        expect(WATER_LEVEL - 1 - seabedY(CITY.lands, x, z), `x ${x} z ${z}`).toBeGreaterThanOrEqual(15);
      }
    }
  });
});

describe('the airport origin', () => {
  it('places the island, runway, drawbridge and spur from one point, where they have always stood', () => {
    expect(AIRPORT_ORIGIN).toEqual({ x: 160, z: 240 });
    expect(AIRPORT_ISLAND).toMatchObject({ west: 160, east: 750, north: 240, south: 445 });
    expect(AIRPORT_RUNWAY).toEqual({ z: 342, west: 185, east: 725, width: 45 });
    expect(AIRPORT_BRIDGE).toMatchObject({ west: 670, east: 690, north: 150, south: 240 });
    expect(AIRPORT_SPUR_X).toBe(680);
  });
});
