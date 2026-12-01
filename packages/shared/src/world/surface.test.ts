import { describe, expect, it } from 'vitest';
import { CITY, HARBOR_BEACH } from './city';
import { lawnRects } from './ground-zones';
import { tyreSurface } from './surface';

describe('tyreSurface', () => {
  it('is sand on the beach and on its slope into the water', () => {
    const z = (HARBOR_BEACH.north + HARBOR_BEACH.south) / 2;
    expect(tyreSurface(CITY, (HARBOR_BEACH.west + HARBOR_BEACH.east) / 2, z)).toBe('sand');
    expect(tyreSurface(CITY, HARBOR_BEACH.east + 3, z)).toBe('sand');
  });

  it('is grass in a lawn and hard on every road', () => {
    const [w, n, e, s] = lawnRects(CITY)[0]!;
    expect(tyreSurface(CITY, (w + e) / 2, (n + s) / 2)).toBe('grass');
    for (const r of CITY.roads) {
      const along = (r.from + r.to) / 2;
      const [x, z] = r.axis === 'ns' ? [r.at, along] : [along, r.at];
      if (CITY.lands.some((l) => l.kind === 'sand' && x >= l.west && x <= l.east && z >= l.north && z <= l.south)) continue;
      expect(tyreSurface(CITY, x, z), `${r.axis} ${r.at}`).toBe('hard');
    }
  });
});
