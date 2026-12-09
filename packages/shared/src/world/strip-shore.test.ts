import { describe, expect, it } from 'vitest';
import { isleGroundY } from '../water';
import { cayHeight, cayNaturalHeight, cayOutline, inMade, MADE_INSET, MADE_VOID, madeDistance } from './cays';
import { NORTH_POINT, NORTH_POINT_ISLE, stripShoreX } from './north-point';
import { STRIP_ACCESS, STRIP_BEACH, STRIP_BLOCKS, STRIP_LANDS, STRIP_MADE, STRIP_NORTH, STRIP_SAND_EAST, STRIP_SOUTH } from './the-strip';

/** Metres from (x, z) to a rectangle (0 inside). */
function rectDistance(r: { west: number; east: number; north: number; south: number }, x: number, z: number): number {
  return Math.hypot(Math.max(r.west - x, 0, x - r.east), Math.max(r.north - z, 0, z - r.south));
}

describe("the Strip's natural shore (North Point's isle runs on south round the made blocks)", () => {
  const coast = cayOutline(NORTH_POINT);

  it("keeps North Point's own coast exactly as it was (edgeKeys keep its seeded wander when the Strip's edges went in)", () => {
    // Pinned from main before the Strip's shore joined North Point's outline: count and coordinate sums of every coast
    // point north of the Strip's levelled seam.
    const north = coast.filter(([, z]) => z < -2405);
    expect(north.length).toBe(580);
    expect(north.reduce((s, [x]) => s + x, 0)).toBeCloseTo(2802962.106, 2);
    expect(north.reduce((s, [, z]) => s + z, 0)).toBeCloseTo(-1611399.126, 2);
  });

  it('winds: the bay shore wanders tens of metres in and out along the Strip (not a straight seawall)', () => {
    const bay = coast.filter(([x, z]) => z > STRIP_NORTH && z < STRIP_SOUTH && x < 4700).map(([x]) => x);
    expect(bay.length).toBeGreaterThan(40);
    expect(Math.max(...bay) - Math.min(...bay)).toBeGreaterThan(40);
    // The ocean beach curves too: its waterline moves by more than ten metres between the Strip's ends.
    const sea = [];
    for (let z = STRIP_NORTH + 40; z < STRIP_SOUTH - 40; z += 20) sea.push(stripShoreX(z));
    expect(Math.max(...sea) - Math.min(...sea)).toBeGreaterThan(10);
  });

  it('stays at least 6 m clear of every made block, so no block hangs over the water', () => {
    for (const r of STRIP_MADE) {
      let near = Infinity;
      for (const [x, z] of coast) near = Math.min(near, rectDistance(r, x, z));
      expect(near, r.name).toBeGreaterThanOrEqual(6);
    }
  });

  it('keeps every block a far rect land on the isle (Land.far, so far-island spawning skips it)', () => {
    for (const l of STRIP_LANDS) expect(l.far, l.name).toBe(true);
    expect(STRIP_BLOCKS.length).toBeGreaterThanOrEqual(6);
    // Irregular blocks: their bay-side edges differ.
    expect(new Set(STRIP_BLOCKS.map((b) => b.west)).size).toBeGreaterThan(4);
  });

  it("drops the isle's ground out from under the made blocks and ramps it to street level round them", () => {
    for (const b of STRIP_BLOCKS) {
      const [x, z] = [(b.west + b.east) / 2, (b.north + b.south) / 2];
      expect(inMade(NORTH_POINT, x, z, MADE_INSET)).toBe(true);
      expect(cayNaturalHeight(NORTH_POINT, x, z)).toBe(MADE_VOID);
      expect(cayHeight(NORTH_POINT, x, z)).toBe(MADE_VOID);
      expect(isleGroundY(NORTH_POINT_ISLE, x, z)).toBe(MADE_VOID);
      // Just off the block's bay side the natural ground meets it at street level (no step or cliff at the kerb).
      const off = b.west - 1;
      if (madeDistance(NORTH_POINT, off, z) < 2) expect(Math.abs(isleGroundY(NORTH_POINT_ISLE, off, z))).toBeLessThan(0.35);
    }
  });

  it('raises a fore-dune behind the beach, with gaps at the beach access paths', () => {
    const crest = (z: number) => {
      let top = -Infinity;
      for (let x = STRIP_SAND_EAST + 5; x < STRIP_SAND_EAST + 45; x += 1) top = Math.max(top, cayNaturalHeight(NORTH_POINT, x, z));
      return top;
    };
    // Between the paths the dune stands clear of the flat sand; at a path it's cut down.
    const mid = (STRIP_ACCESS[1]! + STRIP_ACCESS[2]!) / 2;
    expect(crest(mid)).toBeGreaterThan(crest(STRIP_ACCESS[1]!) + 0.3);
  });

  it("draws the beach's band under the boardwalk as the isle's own ground, flat at street level (one sand, no seam)", () => {
    // Not made ground (no hole in the isle's ground there): the isle's sand runs on to the blocks. A seam showed where the
    // band's own paler sand met it.
    expect(STRIP_MADE).not.toContain(STRIP_BEACH);
    for (let z = STRIP_SOUTH - 20; z > STRIP_NORTH + 20; z -= 97) {
      for (const x of [STRIP_BEACH.west + 1, (STRIP_BEACH.west + STRIP_BEACH.east) / 2, STRIP_BEACH.east - 1]) {
        expect(inMade(NORTH_POINT, x, z)).toBe(false);
        // Flat at the band's own level, where its slab collides (and the boardwalk stands).
        expect(isleGroundY(NORTH_POINT_ISLE, x, z)).toBeCloseTo(0, 6);
      }
    }
  });
});
