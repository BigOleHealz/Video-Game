import { describe, expect, it } from 'vitest';
import { BEACH_WATERLINE, beachProfile, CITY, HARBOR_BEACH, STRIP_BEACH, ISLA_LARGA, edgeOf, polygonDistance, shoreEdges, WATER_LEVEL } from '@game/shared';
import { coastNormals, isleParts, ISLE_DRY_SAND, sandParts, SHORE_PROFILE } from './beach-shore';
import { bayLands } from './water/lands';

/** Height of the profile at offset o (linear between its points). */
function heightAt(o: number): number {
  for (let i = 1; i < SHORE_PROFILE.length; i++) {
    const [a, b] = [SHORE_PROFILE[i - 1]!, SHORE_PROFILE[i]!];
    if (o <= b.o) return a.y + ((b.y - a.y) * (o - a.o)) / (b.o - a.o);
  }
  return SHORE_PROFILE[SHORE_PROFILE.length - 1]!.y;
}

describe('beach shore', () => {
  it('is drawn where walkers stand: the shared beach slope, flush with the sand at the top', () => {
    for (let o = 0; o <= SHORE_PROFILE[SHORE_PROFILE.length - 1]!.o; o += 0.25) expect(heightAt(o) - 0.01).toBeCloseTo(beachProfile(o), 6);
    expect(SHORE_PROFILE[0]!.y).toBeCloseTo(0.01, 6);
  });

  it('meets the water where the foam is drawn, wet below it and dry up the slope', () => {
    expect(heightAt(BEACH_WATERLINE) - 0.01).toBeCloseTo(WATER_LEVEL, 6);
    const beach = bayLands(CITY.lands, 0.5).lands.find((r) => Math.abs(r.x1 - (HARBOR_BEACH.east + BEACH_WATERLINE)) < 1e-6);
    expect(beach).toBeDefined();
    expect(SHORE_PROFILE[0]!.wet).toBe(0);
    expect(SHORE_PROFILE.find((p) => p.o === BEACH_WATERLINE)!.wet).toBe(1);
  });

  it('draws a shore along each of the beach\'s water edges, round its corners and round onto Harbor Key\'s water where they meet', () => {
    const edges = shoreEdges(CITY.lands).filter((e) => edgeOf(e, HARBOR_BEACH));
    expect(edges).toHaveLength(3);
    // The ground (four pieces round the Beach Club's pool), three edges, two rounded corners and two quarters
    // wrapping onto Harbor Key's side; then the Strip's beach on Isla Larga: its ground, its sea and south edges (North
    // Point's dunes cover its north end), the corner between them and a quarter at each end.
    const parts = sandParts(CITY.lands);
    expect(parts).toHaveLength(4 + 3 + 2 + 2 + (1 + 2 + 1 + 2));
    expect(sandParts(CITY.lands.filter((l) => l !== STRIP_BEACH))).toHaveLength(4 + 3 + 2 + 2);
    for (const p of parts) {
      expect(p.getAttribute('color')).toBeDefined();
      expect(p.getAttribute('wet')).toBeDefined();
      p.dispose();
    }
  });
});

describe('a natural island (Isla Larga)', () => {
  it('sweeps its beach outward all round the coast, the dry sand and grass inside it', () => {
    const ring = ISLA_LARGA.outline!;
    const normals = coastNormals(ring);
    ring.forEach(([x, z], i) => {
      const [nx, nz] = normals[i]!;
      // 4 m out along the normal is in the water; 4 m in is on the island.
      expect(polygonDistance(ring, x + nx * 4, z + nz * 4)).toBeGreaterThan(0);
      expect(polygonDistance(ring, x - nx * 4, z - nz * 4)).toBeLessThan(0);
    });
    const { sand, grass } = isleParts(ISLA_LARGA);
    // The grass's edge is the dry sand's inner edge: inside the coast by about its width, nowhere out on the beach.
    const p = grass[0]!.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(polygonDistance(ring, p.getX(i), p.getZ(i))).toBeLessThan(-ISLE_DRY_SAND * 0.6);
    expect(grass[0]!.getIndex()!.count / 3).toBeGreaterThanOrEqual(ring.length - 2);
    // Every grass and sand face looks up.
    for (const g of [...sand, ...grass]) {
      g.computeVertexNormals();
      const n = g.getAttribute('normal');
      let down = 0;
      for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) down++;
      expect(down).toBe(0);
    }
  });
});
