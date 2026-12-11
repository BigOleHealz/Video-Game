import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { polygonDistance, polygonInside } from './block';
import { COAST_EXACT, coastDistance, coastEdgeNear, coastGrid, coastInside, coastSigned } from './coast-grid';
import { MIAMI_LANDS } from './miami/lands';

describe('coast grid (real Miami: docs/MIAMI-ISLAND.md, MI3)', () => {
  it("answers inside tests and coast distances as the plain polygon sums do, near the coast and far from it", () => {
    const rng = createRng(31);
    for (const l of MIAMI_LANDS) {
      const ring = l.outline!;
      const g = coastGrid(ring);
      // Points over the land's box and 150 m round it, and points right on the coast's edges' middles nudged either way.
      const pts: [number, number][] = [];
      for (let k = 0; k < 400; k++) pts.push([l.west - 150 + (l.east - l.west + 300) * rng.next(), l.north - 150 + (l.south - l.north + 300) * rng.next()]);
      for (let i = 0; i < ring.length; i += 7) {
        const [ax, az] = ring[i]!;
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        for (const s of [-0.3, 0.3, -5, 5]) pts.push([(ax + bx) / 2 + (bz - az) * 0.01 * s, (az + bz) / 2 - (bx - ax) * 0.01 * s]);
      }
      for (const [x, z] of pts) {
        const inside = polygonInside(ring, x, z);
        expect(coastInside(g, x, z), `${l.name} ${x},${z}`).toBe(inside);
        const d = Math.abs(polygonDistance(ring, x, z));
        expect(coastDistance(g, x, z)).toBeCloseTo(d, 9);
        const capped = coastSigned(g, x, z, COAST_EXACT);
        expect(Math.abs(capped)).toBeCloseTo(Math.min(d, COAST_EXACT), 9);
        expect(capped < 0 || (capped === 0 && inside)).toBe(inside);
      }
    }
  });

  it('finds the edge beside a point with its outward normal', () => {
    // A square, counter-clockwise on a north-up map, and the same square wound the other way.
    for (const ring of [
      [[0, 0], [0, 100], [100, 100], [100, 0]],
      [[0, 0], [100, 0], [100, 100], [0, 100]],
    ] as [number, number][][]) {
      const g = coastGrid(ring);
      const east = coastEdgeNear(g, 99, 50, 2, () => true)!;
      expect(east.nx).toBeCloseTo(1, 12);
      expect(east.nz).toBeCloseTo(0, 12);
      expect(east.distance).toBeCloseTo(-1, 12);
      const north = coastEdgeNear(g, 50, -0.5, 2, () => true)!;
      expect(north.nx).toBeCloseTo(0, 12);
      expect(north.nz).toBeCloseTo(-1, 12);
      expect(north.distance).toBeCloseTo(0.5, 12);
      expect(coastEdgeNear(g, 50, 50, 2, () => true)).toBeNull();
      // Past a corner (not beside either edge): nothing.
      expect(coastEdgeNear(g, 101, -1, 2, () => true)).toBeNull();
      // Only edges let through count.
      expect(coastEdgeNear(g, 99, 50, 2, () => false)).toBeNull();
    }
  });
});
