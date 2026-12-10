import { describe, expect, it } from 'vitest';
import { fromBodyFrame, manateeStroke, openWater, toBodyFrame } from './marine';
import { BAY_BOUNDS, beachProfile, deepSeabedY, distanceOut, FLOOR_DEPTH, inBay, onLandOrWall, SEAWALL_THICKNESS, seabedY, SHELF_BOUNDS, SHELF_DEPTH, SHELF_REACH, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { createRng } from './rng';

describe('openWater', () => {
  it('agrees with onLandOrWall and seabedY everywhere in the bay', () => {
    // The single-pass test must answer exactly as the two separate ones it replaced.
    const reference = (x: number, z: number, depth: number, pad: number) => {
      if (!inBay(x, z, pad)) return false;
      if (onLandOrWall(CITY.lands, x, z, pad)) return false;
      return WATER_LEVEL - seabedY(CITY.lands, x, z) >= depth;
    };
    const rng = createRng(5);
    let open = 0;
    // Over the plateau, where the islands are, and a few points out in the deep sea past it.
    for (let i = 0; i < 20_000; i++) {
      const b = i % 10 ? SHELF_BOUNDS : BAY_BOUNDS;
      const x = b.west + rng.next() * (b.east - b.west);
      const z = b.north + rng.next() * (b.south - b.north);
      const depth = 1 + rng.next() * (i % 10 ? 8 : 60);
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
        // A natural island (an isle: Cayo Pilar, on the plateau's edge) is beach all round, like the sand.
        if (l.kind === 'sand' || l.kind === 'isle') {
          beach = Math.max(beach, beachProfile(distanceOut(l, x, z)));
          continue;
        }
        const dx = Math.max(l.west - SEAWALL_THICKNESS - x, 0, x - l.east - SEAWALL_THICKNESS);
        const dz = Math.max(l.north - SEAWALL_THICKNESS - z, 0, z - l.south - SEAWALL_THICKNESS);
        d = Math.min(d, Math.max(dx, dz));
      }
      const shelf = Math.max(beach, WATER_LEVEL - SHELF_DEPTH - (FLOOR_DEPTH - SHELF_DEPTH) * Math.min(1, d / SHELF_REACH));
      // Out on the floor, the open seabed (deeper past the plateau's edge).
      return shelf > WATER_LEVEL - FLOOR_DEPTH + 1e-9 ? shelf : deepSeabedY(x, z);
    };
    const rng = createRng(6);
    let floor = 0;
    // A margin outside the plateau too, where every land is searched.
    for (let i = 0; i < 20_000; i++) {
      const x = SHELF_BOUNDS.west - 30 + rng.next() * (SHELF_BOUNDS.east - SHELF_BOUNDS.west + 60);
      const z = SHELF_BOUNDS.north - 30 + rng.next() * (SHELF_BOUNDS.south - SHELF_BOUNDS.north + 60);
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

describe('body frame', () => {
  it('round-trips an offset through an animal\'s heading and pitch, and puts its nose along local -z', () => {
    for (const [yaw, pitch] of [[0, 0], [1.2, 0.3], [-2.5, -0.6], [3, 0.9]] as const) {
      const out = fromBodyFrame(yaw, pitch, ...toBodyFrame(yaw, pitch, 1.5, -0.4, 2.2));
      expect(out[0]).toBeCloseTo(1.5, 9);
      expect(out[1]).toBeCloseTo(-0.4, 9);
      expect(out[2]).toBeCloseTo(2.2, 9);
      // The way it faces in the world is local forward (0, 0, -1).
      const nose = toBodyFrame(yaw, pitch, -Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      expect(nose[0]).toBeCloseTo(0, 9);
      expect(nose[1]).toBeCloseTo(0, 9);
      expect(nose[2]).toBeCloseTo(-1, 9);
    }
  });
});
