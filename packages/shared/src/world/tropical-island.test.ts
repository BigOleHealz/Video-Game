import { describe, expect, it } from 'vitest';
import { localIslandProblems, placeTropicalIsland, type TropicalIslandPlan } from './tropical-island';

const local: TropicalIslandPlan = {
  land: {
    name: 'local key', kind: 'land', west: 0, east: 10, north: 0, south: 10,
    coast: { vertices: [
      { x: 0, z: 0, edge: 'sand' }, { x: 10, z: 0, edge: 'limestone' },
      { x: 10, z: 10, edge: 'limestone' }, { x: 0, z: 10, edge: 'sand' },
    ] },
    terrainHeight: (x, z) => Math.min(x, 10 - x, z, 10 - z) * 0.05,
    terrainCutouts: [{ vertices: [
      { x: 3, z: 3, edge: 'limestone' }, { x: 4, z: 3, edge: 'limestone' },
      { x: 4, z: 4, edge: 'limestone' }, { x: 3, z: 4, edge: 'limestone' },
    ] }],
    interiorCollision: [{ positions: new Float32Array([3, 0, 3, 4, 0, 3, 3, 0, 4]), indices: new Uint32Array([0, 2, 1]) }],
  },
  apronReach: 45,
  landing: { approach: [{ x: 5, z: 60 }, { x: 5, z: 25 }], turn: { x: 5, z: 30 }, exit: { x: 5, z: 9 } },
  walkRoute: [{ x: 2, z: 2 }, { x: 8, z: 2 }, { x: 8, z: 8 }, { x: 2, z: 8 }, { x: 2, z: 2 }],
  pois: [{ id: 'local-view', label: 'View', kind: 'viewpoint', x: 5, z: 5 }],
};

describe('local island contract', () => {
  it('moves every geometry and query together without mutating its local source', () => {
    expect(localIslandProblems(local)).toEqual([]);
    const world = placeTropicalIsland(local, 1400, -400);
    expect(world.land.west).toBe(1400);
    expect(world.land.coast!.vertices[0]).toMatchObject({ x: 1400, z: -400 });
    expect(world.land.terrainCutouts![0]!.vertices[0]).toMatchObject({ x: 1403, z: -397 });
    expect(Array.from(world.land.interiorCollision![0]!.positions)).toEqual([1403, 0, -397, 1404, 0, -397, 1403, 0, -396]);
    expect(world.land.terrainHeight!(1405, -395)).toBe(local.land.terrainHeight!(5, 5));
    expect(world.landing.exit).toEqual({ x: 1405, z: -391 });
    expect(world.walkRoute[0]).toEqual({ x: 1402, z: -398 });
    expect(world.pois[0]).toMatchObject({ x: 1405, z: -395 });
    expect(local.land.coast!.vertices[0]).toMatchObject({ x: 0, z: 0 });
    expect(localIslandProblems(world)).toEqual([]);
  });

  it('reports an unsafe route and an incompatible terrain edge', () => {
    expect(localIslandProblems({ ...local, walkRoute: [{ x: 2, z: 2 }, { x: 11, z: 2 }] })).toContainEqual(expect.stringContaining('safe dry inset'));
    expect(localIslandProblems({ ...local, walkRoute: [{ x: 2, z: 2 }, { x: 5, z: 5 }] })).toContain('surface walking route crosses a cave cutout');
    expect(localIslandProblems({ ...local, land: { ...local.land, terrainHeight: () => 1 } })).toContain('terrain height must reach sea level at the coast');
  });
});
