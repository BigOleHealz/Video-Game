import { describe, expect, it } from 'vitest';
import { MIAMI_SEA, WATER_LEVEL } from '@game/shared';
import { apronCells, LOW_SEA_BOX } from '../skyline-plan';
import { bedGeometry } from './miami-view';

describe("real Miami's lazy view (docs/MIAMI-ISLAND.md, MI1)", () => {
  it('lays the bay bed under the water only, in a bounded number of triangles', () => {
    const g = bedGeometry();
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeLessThanOrEqual(WATER_LEVEL - 0.6 + 1e-6);
    const tris = g.index!.count / 3;
    expect(tris).toBeGreaterThan(10_000);
    expect(tris).toBeLessThan(40_000);
    g.dispose();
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
