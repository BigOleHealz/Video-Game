import { describe, expect, it } from 'vitest';
import { manateeStroke, openWater } from './marine';
import { BAY_BOUNDS, beachProfile, distanceOut, FLOOR_DEPTH, onLandOrWall, SEAWALL_THICKNESS, seabedY, SHELF_DEPTH, SHELF_REACH, WATER_LEVEL } from './water';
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

  it('seabedY from the nearby lands matches the seabed over every land', () => {
    // The shelf over all lands, as seabedY measured it before it looked up only the nearby ones, and the beach's slope.
    const reference = (x: number, z: number) => {
      let d = Infinity;
      let beach = -Infinity;
      for (const l of CITY.lands) {
        // Bridges stand over the bay: no shelf under them.
        if (l.kind === 'bridge') continue;
        if (l.kind === 'sand') {
          beach = Math.max(beach, beachProfile(distanceOut(l, x, z)));
          continue;
        }
        const dx = Math.max(l.west - SEAWALL_THICKNESS - x, 0, x - l.east - SEAWALL_THICKNESS);
        const dz = Math.max(l.north - SEAWALL_THICKNESS - z, 0, z - l.south - SEAWALL_THICKNESS);
        d = Math.min(d, Math.max(dx, dz));
      }
      return Math.max(beach, WATER_LEVEL - SHELF_DEPTH - (FLOOR_DEPTH - SHELF_DEPTH) * Math.min(1, d / SHELF_REACH));
    };
    const rng = createRng(6);
    let floor = 0;
    // A margin outside the bay too, where every land is searched.
    for (let i = 0; i < 20_000; i++) {
      const x = BAY_BOUNDS.west - 30 + rng.next() * (BAY_BOUNDS.east - BAY_BOUNDS.west + 60);
      const z = BAY_BOUNDS.north - 30 + rng.next() * (BAY_BOUNDS.south - BAY_BOUNDS.north + 60);
      const y = seabedY(CITY.lands, x, z);
      expect(y, `(${x}, ${z})`).toBeCloseTo(reference(x, z), 9);
      if (y < WATER_LEVEL - FLOOR_DEPTH + 1e-9) floor++;
    }
    expect(floor).toBeGreaterThan(1000);
  });
});

describe('manatee strokes', () => {
  it('beats a few times then glides, differently for each animal', () => {
    for (const id of [1, 12, 13]) {
      const effort = Array.from({ length: 400 }, (_, i) => manateeStroke(id, i * 0.05));
      expect(Math.min(...effort)).toBe(0);
      expect(Math.max(...effort)).toBe(1);
      for (const e of effort) expect(e).toBeGreaterThanOrEqual(0);
      // Gliding more of the time than stroking.
      expect(effort.filter((e) => e === 0).length).toBeGreaterThan(effort.length / 2);
    }
    expect(manateeStroke(12, 3)).not.toBe(manateeStroke(13, 3));
  });
});
