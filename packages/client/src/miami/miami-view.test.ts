import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, WATER_LEVEL } from '@game/shared';
import { miamiGround, miamiGroundBuild } from './miami-ground';
import { apronCells, LOW_SEA_BOX } from '../skyline-plan';
import { bedBuild, bedTiles } from './miami-view';

describe("real Miami's lazy view (docs/MIAMI-ISLAND.md, MI1)", () => {
  it('lays the bay bed under the water only, in a bounded number of triangles, in tiles culled on their own', () => {
    const tiles = bedTiles();
    let tris = 0;
    for (const g of tiles) {
      const pos = g.attributes.position!;
      for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeLessThanOrEqual(WATER_LEVEL - 0.6 + 1e-6);
      tris += g.index!.count / 3;
      // Each tile is bounded by its own square (frustum culling and the far plane leave the rest out), not the bay's 5 km.
      expect(g.boundingSphere!.radius).toBeLessThan(1100);
    }
    expect(tiles.length).toBeGreaterThan(12);
    expect(tiles.length).toBeLessThan(40);
    expect(tris).toBeGreaterThan(10_000);
    expect(tris).toBeLessThan(40_000);
    for (const g of tiles) g.dispose();
  });

  it('builds its ground and bed a step at a time (MiamiView.update spreads them over frames), to the same meshes', () => {
    let steps = 0;
    const job = miamiGroundBuild(MIAMI_LANDS, CITY_WITH_BASE.lands);
    let r = job.next();
    for (; !r.done; r = job.next()) steps++;
    const whole = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands);
    // Each land's grid, triangles and walls apart, its triangles a couple of hundred at a time, each mesh apart.
    expect(steps).toBeGreaterThan(MIAMI_LANDS.length * 3);
    for (const k of ['paving', 'sand', 'seawall'] as const) {
      expect(r.value[k].length).toBe(whole[k].length);
      expect(r.value[k].reduce((n, g) => n + g.index!.count, 0)).toBe(whole[k].reduce((n, g) => n + g.index!.count, 0));
    }
    let bedSteps = 0;
    const bed = bedBuild();
    while (!bed.next().done) bedSteps++;
    expect(bedSteps).toBeGreaterThan(bedTiles().length * 2);
  });

  it("adds Low's far sea only where the plan's stops, over and past the Miami sea", () => {
    const sea = apronCells({ west: MIAMI_SEA.west - 3000, east: MIAMI_SEA.east + 3000, north: MIAMI_SEA.north - 3000, south: MIAMI_CHANNEL.south }, LOW_SEA_BOX);
    expect(sea.positions.length).toBeGreaterThan(0);
    for (let i = 0; i < sea.positions.length; i += 18) {
      // Each cell's centre (its first and third corners).
      const [cx, cz] = [(sea.positions[i]! + sea.positions[i + 6]!) / 2, (sea.positions[i + 2]! + sea.positions[i + 8]!) / 2];
      expect(cx > LOW_SEA_BOX.west && cx < LOW_SEA_BOX.east && cz > LOW_SEA_BOX.north && cz < LOW_SEA_BOX.south).toBe(false);
    }
    // The Miami sea's far corner is covered.
    expect(LOW_SEA_BOX.north).toBeGreaterThan(MIAMI_SEA.north);
  });
});
