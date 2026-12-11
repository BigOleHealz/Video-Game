import { describe, expect, it } from 'vitest';
import { MIAMI_SEA, WATER_LEVEL } from '@game/shared';
import { apronCells, LOW_SEA_BOX } from '../skyline-plan';
import { bedTiles } from './miami-view';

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

  it("adds Low's far sea only where the plan's stops, over and past the Miami sea", () => {
    const sea = apronCells({ west: MIAMI_SEA.west - 3000, east: MIAMI_SEA.east + 3000, north: 520, south: MIAMI_SEA.south + 3000 }, LOW_SEA_BOX);
    expect(sea.positions.length).toBeGreaterThan(0);
    for (let i = 0; i < sea.positions.length; i += 18) {
      // Each cell's centre (its first and third corners).
      const [cx, cz] = [(sea.positions[i]! + sea.positions[i + 6]!) / 2, (sea.positions[i + 2]! + sea.positions[i + 8]!) / 2];
      expect(cx > LOW_SEA_BOX.west && cx < LOW_SEA_BOX.east && cz > LOW_SEA_BOX.north && cz < LOW_SEA_BOX.south).toBe(false);
    }
    // The Miami sea's far corner is covered.
    expect(LOW_SEA_BOX.south).toBeLessThan(MIAMI_SEA.south);
  });
});
