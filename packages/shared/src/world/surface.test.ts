import { describe, expect, it } from 'vitest';
import { CITY, HARBOR_BEACH } from './city';
import { lawnRects } from './ground-zones';
import { tyreSurface } from './surface';
import type { BlockLayout } from './block';

describe('tyreSurface', () => {
  it('uses a polygon sand edge and does not create city lawns across a distant island', () => {
    const island: BlockLayout = {
      bounds: { west: 500, east: 520, north: -200, south: -180 },
      lands: [{ name: 'test coast', kind: 'land', west: 500, east: 520, north: -200, south: -180, coast: { vertices: [
        { x: 500, z: -200, edge: 'limestone' }, { x: 520, z: -200, edge: 'limestone' },
        { x: 520, z: -180, edge: 'sand' }, { x: 500, z: -180, edge: 'limestone' },
      ] } }],
      roads: [], buildings: [], spawn: { x: 510, z: -190, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
    };
    expect(lawnRects(island)).toEqual([]);
    expect(tyreSurface(island, 510, -183)).toBe('sand');
    expect(tyreSurface(island, 510, -195)).toBe('hard');
    expect(tyreSurface(island, 540, -190)).toBe('hard');
  });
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
