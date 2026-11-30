import { describe, expect, it } from 'vitest';
import { openWater } from './marine';
import { BAY_BOUNDS, onLandOrWall, seabedY, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { createRng } from './rng';

describe('openWater', () => {
  it('agrees with onLandOrWall and seabedY everywhere in the bay', () => {
    // The single-pass test must answer exactly as the two separate ones it replaced.
    const reference = (x: number, z: number, depth: number, pad: number) => {
      const b = BAY_BOUNDS;
      if (x < b.west + pad || x > b.east - pad || z < b.north + pad || z > b.south - pad) return false;
      if (onLandOrWall(CITY.lands, x, z, pad)) return false;
      return WATER_LEVEL - seabedY(CITY.lands, x, z) >= depth;
    };
    const rng = createRng(5);
    let open = 0;
    for (let i = 0; i < 20_000; i++) {
      const x = BAY_BOUNDS.west + rng.next() * (BAY_BOUNDS.east - BAY_BOUNDS.west);
      const z = BAY_BOUNDS.north + rng.next() * (BAY_BOUNDS.south - BAY_BOUNDS.north);
      const depth = 1 + rng.next() * 8;
      const pad = rng.next() * 8;
      const got = openWater(CITY.lands, x, z, depth, pad);
      expect(got, `(${x}, ${z}) depth ${depth} pad ${pad}`).toBe(reference(x, z, depth, pad));
      if (got) open++;
    }
    // Both answers turn up, so the comparison means something.
    expect(open).toBeGreaterThan(2000);
    expect(open).toBeLessThan(18_000);
  });
});
