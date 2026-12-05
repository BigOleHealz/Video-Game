import { describe, expect, it } from 'vitest';
import { buildCoastMesh } from './coast-mesh';
import { coastLandingIssues } from './coast-landing';
import { coastRouteStats } from './coast-route';
import { localIslandProblems, placeTropicalIsland } from './tropical-island';
import { sampleCoast } from './coast-polygon';
import { PALM_CAY, palmCayHeight } from './palm-cay';

describe('Palm Cay local plan', () => {
  it('has a valid irregular coast, a gentle 400–550 m loop and a safe cove landing', () => {
    expect(localIslandProblems(PALM_CAY)).toEqual([]);
    const route = coastRouteStats(PALM_CAY.land.coast!, palmCayHeight, PALM_CAY.walkRoute);
    expect(route.length).toBeGreaterThanOrEqual(400);
    expect(route.length).toBeLessThanOrEqual(550);
    expect(route.minInland).toBeGreaterThanOrEqual(1.1);
    expect(route.maxGrade).toBeLessThanOrEqual(0.2);
    expect(coastLandingIssues(PALM_CAY.land, [PALM_CAY.land], PALM_CAY.landing)).toEqual([]);
    expect(sampleCoast(PALM_CAY.land.coast!, 102, 175).distance).toBeGreaterThan(0);
    expect(sampleCoast(PALM_CAY.land.coast!, 145, 175).distance).toBeLessThan(0);
    for (let i = 1; i < PALM_CAY.walkRoute.length; i++) {
      const a = PALM_CAY.walkRoute[i - 1]!;
      const b = PALM_CAY.walkRoute[i]!;
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
      for (let j = 0; j <= steps; j++) {
        const x = a.x + (b.x - a.x) * j / steps;
        const z = a.z + (b.z - a.z) * j / steps;
        for (const opening of PALM_CAY.land.terrainCutouts!)
          expect(sampleCoast(opening, x, z).distance, `surface walk crosses cave opening at ${x},${z}`).toBeGreaterThan(1.1);
      }
    }
  });

  it('cuts the top ground at the two entrances, skylight and sea-air opening', () => {
    const ground = buildCoastMesh(PALM_CAY.land.coast!, palmCayHeight, 4, PALM_CAY.land.terrainCutouts);
    expect(ground.triangles).toBeGreaterThan(1000);
    expect(ground.triangles).toBeLessThan(45_000);
    for (const opening of PALM_CAY.land.terrainCutouts!) {
      const mid = {
        x: opening.vertices.reduce((v, p) => v + p.x, 0) / opening.vertices.length,
        z: opening.vertices.reduce((v, p) => v + p.z, 0) / opening.vertices.length,
      };
      for (let i = 0; i < ground.indices.length; i += 3) {
        const a = ground.indices[i]! * 3;
        const b = ground.indices[i + 1]! * 3;
        const c = ground.indices[i + 2]! * 3;
        const x = (ground.positions[a]! + ground.positions[b]! + ground.positions[c]!) / 3;
        const z = (ground.positions[a + 2]! + ground.positions[b + 2]! + ground.positions[c + 2]!) / 3;
        expect(sampleCoast(opening, x, z).distance).toBeGreaterThan(0);
      }
      expect(sampleCoast(PALM_CAY.land.coast!, mid.x, mid.z).distance).toBeLessThan(0);
    }
  });

  it('moves cave collision and all arrival/map anchors by the same final offset', () => {
    const placed = placeTropicalIsland(PALM_CAY, 1400, -500);
    expect(localIslandProblems(placed)).toEqual([]);
    expect(placed.land.interiorCollision![0]!.positions[0]).toBeCloseTo(PALM_CAY.land.interiorCollision![0]!.positions[0]! + 1400);
    expect(placed.land.interiorCollision![0]!.positions[2]).toBeCloseTo(PALM_CAY.land.interiorCollision![0]!.positions[2]! - 500);
    expect(placed.landing.exit).toEqual({ x: 1528, z: -325 });
    expect(placed.cache).toEqual({ ...PALM_CAY.cache, x: PALM_CAY.cache!.x + 1400, z: PALM_CAY.cache!.z - 500 });
  });
});
