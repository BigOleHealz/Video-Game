import { describe, expect, it } from 'vitest';
import { poolAt, poolFloorAt, poolSurfaceAt } from '../pools';
import { SWIM_DRAFT } from '../swim';
import { CITY } from './city';
import { STRIP_POOLS, stripPoolBands, stripPoolFloors } from './strip-pools';
import { STRIP_BEACHWALK, STRIP_OCEANSIDE, STRIP_X } from './the-strip';

describe('the Strip pool decks', () => {
  it('gives every tower a pool on its ocean side, inside the land, clear of the beachwalk and the tower', () => {
    expect(STRIP_POOLS.length).toBe(12);
    for (const p of STRIP_POOLS) {
      const t = CITY.buildings.find((b) => b.id === p.tower)!;
      expect(p.deck.west).toBeGreaterThan(t.x + t.w / 2);
      expect(p.deck.east).toBeLessThan(STRIP_X.dune - STRIP_BEACHWALK);
      expect(p.deck.north).toBeGreaterThan(STRIP_OCEANSIDE.north);
      expect(p.deck.south).toBeLessThan(STRIP_OCEANSIDE.south);
      expect(p.pit.west).toBeGreaterThan(p.deck.west + 3);
      expect(p.pit.east).toBeLessThan(p.deck.east - 3);
      expect(p.pit.north).toBeGreaterThan(p.deck.north + 5);
      expect(p.pit.south).toBeLessThan(p.deck.south - 5);
    }
    for (let i = 1; i < STRIP_POOLS.length; i++) expect(STRIP_POOLS[i]!.deck.south).toBeLessThan(STRIP_POOLS[i - 1]!.deck.north);
  });

  it('walks in down treads to a waist-deep shallow end, then steps down to a deep end you swim in', () => {
    for (const p of STRIP_POOLS) {
      const bands = stripPoolBands(p);
      expect(bands[0]!.west).toBe(p.pit.west);
      expect(bands[bands.length - 1]!.east).toBeCloseTo(p.pit.east, 6);
      for (let i = 1; i < bands.length; i++) {
        expect(bands[i]!.top).toBeLessThan(bands[i - 1]!.top);
        expect(bands[i - 1]!.top - bands[i]!.top).toBeLessThanOrEqual(0.4);
      }
      expect(p.surface - bands[0]!.top).toBeLessThan(0.4);
      expect(p.surface - bands[bands.length - 1]!.top).toBeGreaterThan(SWIM_DRAFT);
      expect(stripPoolFloors(p).length).toBe(bands.length);
    }
  });

  it('is a swimming pool to the swim code', () => {
    const p = STRIP_POOLS[4]!;
    const [x, z] = [p.pit.east - 1, (p.pit.north + p.pit.south) / 2];
    expect(poolAt(x, z)?.pit).toBe(p.pit);
    expect(poolSurfaceAt(x, z)).toBe(p.surface);
    expect(poolFloorAt(x, z)).toBe(p.pit.floor);
    expect(poolSurfaceAt(p.deck.west + 1, z)).toBeUndefined();
  });
});
