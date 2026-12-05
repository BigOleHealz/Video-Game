import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import type { BlockLayout } from './block';
import { coastLandingIssues } from './coast-landing';
import { sampleCoast } from './coast-polygon';
import { coastRouteStats } from './coast-route';
import { localIslandProblems, placeTropicalIsland } from './tropical-island';
import { TURTLE_COAST, TURTLE_ROCKS_LOCAL, TURTLE_SNORKEL, TURTLE_TIDE_POOLS, turtleTerrainHeight } from './turtle-rocks';
import { seabedY, WATER_LEVEL } from '../water';

beforeAll(() => initPhysics());

describe('Turtle Rocks local island', () => {
  it('has two unequal low lobes, a dry saddle and a verified walk circuit', () => {
    expect(localIslandProblems(TURTLE_ROCKS_LOCAL)).toEqual([]);
    const land = TURTLE_ROCKS_LOCAL.land;
    expect(land.east - land.west).toBeGreaterThanOrEqual(120);
    expect(land.south - land.north).toBeGreaterThanOrEqual(160);
    expect(turtleTerrainHeight(0, -3)).toBeGreaterThan(0.45);
    expect(-sampleCoast(TURTLE_COAST, 0, -3).distance).toBeGreaterThan(8);
    expect(turtleTerrainHeight(12, -48)).toBeGreaterThan(turtleTerrainHeight(4, 44));
    const route = coastRouteStats(TURTLE_COAST, turtleTerrainHeight, TURTLE_ROCKS_LOCAL.walkRoute);
    expect(route.length).toBeGreaterThanOrEqual(100);
    expect(route.length).toBeLessThanOrEqual(160);
    expect(route.minInland).toBeGreaterThan(1.1);
    expect(route.maxGrade).toBeLessThanOrEqual(0.2);
    expect(route.maxHeight).toBeLessThan(4);
  });

  it('has a clear 12 m by 40 m boat approach and sand exit', () => {
    expect(coastLandingIssues(TURTLE_ROCKS_LOCAL.land, [TURTLE_ROCKS_LOCAL.land], TURTLE_ROCKS_LOCAL.landing)).toEqual([]);
  });

  it('makes visible pool depressions shallow and physically present in terrain', () => {
    for (const pool of TURTLE_TIDE_POOLS) {
      const bottom = turtleTerrainHeight(pool.x, pool.z);
      const rim = turtleTerrainHeight(pool.x + pool.rx, pool.z);
      expect(sampleCoast(TURTLE_COAST, pool.x, pool.z).distance).toBeLessThan(-5);
      expect(rim - bottom).toBeGreaterThan(0.12);
      expect(rim - bottom).toBeLessThan(0.5);
      expect(bottom).toBeGreaterThan(0.05);
    }
  });

  it('keeps every pool open in the actual 4 m visual and Rapier ground mesh', () => {
    const layout: BlockLayout = {
      bounds: TURTLE_ROCKS_LOCAL.land,
      lands: [TURTLE_ROCKS_LOCAL.land],
      roads: [], buildings: [], vehicles: [], lamps: [], sidewalk: 2,
      spawn: { x: 0, z: 0, yaw: 0 },
    };
    const physics = new PhysicsWorld(layout);
    const floor = (x: number, z: number): number => {
      const hit = physics.surfaceRay(x, 6, z, 0, -1, 0, 10);
      expect(hit?.ny).toBeGreaterThan(0.5);
      return 6 - hit!.t;
    };
    try {
      for (const pool of TURTLE_TIDE_POOLS) {
        const bottom = floor(pool.x, pool.z);
        const rim = [
          floor(pool.x + pool.rx, pool.z), floor(pool.x - pool.rx, pool.z),
          floor(pool.x, pool.z + pool.rz), floor(pool.x, pool.z - pool.rz),
        ];
        const waterY = turtleTerrainHeight(pool.x, pool.z) + pool.depth * 0.55;
        expect(Math.min(...rim) - bottom, `pool at ${pool.x},${pool.z} collider depth`).toBeGreaterThanOrEqual(0.12);
        expect(waterY - bottom, `pool at ${pool.x},${pool.z} visible water`).toBeGreaterThan(0.05);
        expect(Math.min(...rim) - waterY, `pool at ${pool.x},${pool.z} wet rim`).toBeGreaterThan(0.01);
      }
    } finally {
      physics.dispose();
    }
  });

  it('keeps the west snorkel patch in the local apron with a water return to the landing', () => {
    const { center, radius, returnRoute } = TURTLE_SNORKEL;
    for (let i = 0; i < 24; i++) {
      const a = (2 * Math.PI * i) / 24;
      const x = center.x + radius * Math.cos(a);
      const z = center.z + radius * Math.sin(a);
      const d = sampleCoast(TURTLE_COAST, x, z).distance;
      expect(d).toBeGreaterThan(5);
      expect(d).toBeLessThan(TURTLE_ROCKS_LOCAL.apronReach - 2);
      expect(WATER_LEVEL - seabedY([TURTLE_ROCKS_LOCAL.land], x, z)).toBeGreaterThan(1.5);
    }
    expect(returnRoute.at(-1)).toEqual(TURTLE_ROCKS_LOCAL.landing.exit);
    for (const p of returnRoute.slice(0, -1)) expect(sampleCoast(TURTLE_COAST, p.x, p.z).distance).toBeGreaterThan(0);
  });

  it('moves all shared geometry together when the bridge survey permits placement', () => {
    const placed = placeTropicalIsland(TURTLE_ROCKS_LOCAL, 2700, -270);
    expect(localIslandProblems(placed)).toEqual([]);
    expect(placed.land.terrainHeight!(2700, -273)).toBeCloseTo(turtleTerrainHeight(0, -3));
    expect(placed.walkRoute[0]).toEqual({ x: 2644, z: -241 });
  });
});
