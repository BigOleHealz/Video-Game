import { describe, expect, it } from 'vitest';
import { BEACH_WATERLINE, beachProfile, CITY, HARBOR_BEACH, edgeOf, shoreEdges, WATER_LEVEL } from '@game/shared';
import { sandParts, SHORE_PROFILE } from './beach-shore';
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
    // wrapping onto Harbor Key's side.
    const parts = sandParts(CITY.lands);
    expect(parts).toHaveLength(4 + 3 + 2 + 2);
    for (const p of parts) {
      expect(p.getAttribute('color')).toBeDefined();
      expect(p.getAttribute('wet')).toBeDefined();
      p.dispose();
    }
  });
});
