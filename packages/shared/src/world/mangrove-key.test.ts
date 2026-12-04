import { describe, expect, it } from 'vitest';
import { coastApronY } from './coast-apron';
import { coastLandingIssues } from './coast-landing';
import { coastRouteStats } from './coast-route';
import { sampleCoast } from './coast-polygon';
import { localIslandProblems, placeTropicalIsland } from './tropical-island';
import { MANGROVE_KEY_COAST, MANGROVE_KEY_LOCAL, MANGROVE_KEY_WADE } from './mangrove-key';

describe('Mangrove Key local plan', () => {
  it('has a dry, gently graded ridge loop of the planned length', () => {
    expect(localIslandProblems(MANGROVE_KEY_LOCAL)).toEqual([]);
    const route = coastRouteStats(MANGROVE_KEY_COAST, MANGROVE_KEY_LOCAL.land.terrainHeight!, MANGROVE_KEY_LOCAL.walkRoute);
    expect(route.length).toBeGreaterThanOrEqual(250);
    expect(route.length).toBeLessThanOrEqual(350);
    expect(route.minInland).toBeGreaterThan(4);
    expect(route.maxGrade).toBeLessThanOrEqual(0.2);
    expect(route.maxHeight).toBeLessThanOrEqual(4);
  });

  it('keeps two flooded notches and a broad, dry neck between them', () => {
    expect(sampleCoast(MANGROVE_KEY_COAST, 171, 103).distance).toBeGreaterThan(0);
    expect(sampleCoast(MANGROVE_KEY_COAST, 188, 202).distance).toBeGreaterThan(0);
    const neck = sampleCoast(MANGROVE_KEY_COAST, 180, 145);
    expect(neck.distance).toBeLessThan(-12);
    expect(MANGROVE_KEY_LOCAL.land.terrainHeight!(180, 145)).toBeGreaterThan(0.5);
  });

  it('offers an optional shallow wade with a dry return', () => {
    const wet = MANGROVE_KEY_WADE[2]!;
    const dry = MANGROVE_KEY_WADE[0]!;
    expect(sampleCoast(MANGROVE_KEY_COAST, wet.x, wet.z).distance).toBeGreaterThan(0);
    expect(sampleCoast(MANGROVE_KEY_COAST, dry.x, dry.z).distance).toBeLessThan(-4);
    expect(MANGROVE_KEY_WADE.at(-1)).toEqual(dry);
    const bed = coastApronY(MANGROVE_KEY_COAST, wet.x, wet.z, -0.9, -9.9, MANGROVE_KEY_LOCAL.apronReach)!;
    expect(-0.9 - bed).toBeGreaterThan(0.2);
    expect(-0.9 - bed).toBeLessThan(1.3);
  });

  it('keeps the southwest landing clear and relocates the whole plan together', () => {
    expect(coastLandingIssues(MANGROVE_KEY_LOCAL.land, [MANGROVE_KEY_LOCAL.land], MANGROVE_KEY_LOCAL.landing)).toEqual([]);
    const placed = placeTropicalIsland(MANGROVE_KEY_LOCAL, 2130, -510);
    expect(localIslandProblems(placed)).toEqual([]);
    expect(placed.land.coast!.vertices[0]).toMatchObject({ x: 2148, z: -405 });
    expect(placed.landing.exit).toEqual({ x: 2183, z: -287 });
    expect(placed.walkRoute[0]).toEqual(placed.landing.exit);
  });
});
