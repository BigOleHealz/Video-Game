import { describe, expect, it } from 'vitest';
import { CITY, HARBOR_BEACH, SEAWALL_TOP, shoreEdges, WATER_LEVEL } from '@game/shared';
import { edgeOf, sandParts, SHORE_PROFILE } from './beach-shore';
import { BEACH_WATERLINE } from './water/lands';

/** Height of the profile at offset o (linear between its points). */
function heightAt(o: number): number {
  for (let i = 1; i < SHORE_PROFILE.length; i++) {
    const [a, b] = [SHORE_PROFILE[i - 1]!, SHORE_PROFILE[i]!];
    if (o <= b.o) return a.y + ((b.y - a.y) * (o - a.o)) / (b.o - a.o);
  }
  return SHORE_PROFILE[SHORE_PROFILE.length - 1]!.y;
}

describe('beach shore', () => {
  it('meets the water where the foam is drawn', () => {
    expect(heightAt(BEACH_WATERLINE)).toBeCloseTo(WATER_LEVEL, 1);
  });

  it('rises to the seawall collider over its footprint, so walkers stop at the sand, and starts flush with the beach', () => {
    // The parapet collider stands from o = 0 to 0.5 at SEAWALL_TOP.
    expect(Math.max(...SHORE_PROFILE.filter((p) => p.o >= 0 && p.o <= 0.5).map((p) => p.y))).toBeCloseTo(SEAWALL_TOP, 1);
    expect(SHORE_PROFILE[0]!.y).toBeLessThan(0.05);
    // A walker (0.35 m radius) pressed against the collider has its feet on near-flat sand.
    expect(heightAt(-0.35)).toBeLessThan(0.12);
  });

  it('draws a shore along each of the beach\'s water edges and none along Harbor Key\'s', () => {
    const edges = shoreEdges(CITY.lands).filter((e) => edgeOf(e, HARBOR_BEACH));
    expect(edges).toHaveLength(3);
    // The ground (four pieces round the Beach Club's pool), three edges, two rounded corners and two caps where the
    // shore meets Harbor Key's seawall.
    const parts = sandParts(CITY.lands);
    expect(parts).toHaveLength(4 + 3 + 2 + 2);
    for (const p of parts) {
      expect(p.getAttribute('color')).toBeDefined();
      expect(p.getAttribute('wet')).toBeDefined();
      p.dispose();
    }
  });
});
