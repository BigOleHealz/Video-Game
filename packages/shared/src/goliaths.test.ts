import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { GOLIATH_LENGTH, goliathFits, goliathPathClear, goliaths } from './goliaths';
import { WRECK_REACH } from './shipwreck';

const lands = CITY_WITH_BASE.lands;
const all = goliaths(lands);

describe('goliath groupers', () => {
  it('is the same every time (every client places them alike)', () => {
    expect(goliaths(lands)).toEqual(all);
  });

  it('puts three on the steel wreck and one on the wooden wreck', () => {
    expect(all.filter((g) => g.site === 'wreck')).toHaveLength(3);
    expect(all.filter((g) => g.site === 'wooden-wreck')).toHaveLength(1);
    for (const g of all.filter((o) => o.site === 'wreck')) {
      for (const s of g.stations) expect(Math.hypot(s.x - WRECK_REACH.x, s.z - WRECK_REACH.z)).toBeLessThan(WRECK_REACH.radius + 4);
    }
  });

  it('sizes them as real goliaths', () => {
    for (const g of all) {
      expect(g.length).toBeGreaterThanOrEqual(GOLIATH_LENGTH[0]);
      expect(g.length).toBeLessThanOrEqual(GOLIATH_LENGTH[1]);
    }
  });

  it('keeps every station clear of the steel and the sand, and each reachable from the next', () => {
    for (const g of all) {
      expect(g.stations.length).toBeGreaterThanOrEqual(2);
      const deep = g.site === 'wreck';
      g.stations.forEach((s, i) => {
        expect(goliathFits(lands, s.x, s.y, s.z, g.length, deep)).toBe(true);
        const next = g.stations[(i + 1) % g.stations.length]!;
        expect(goliathPathClear(lands, s, next, g.length, deep)).toBe(true);
      });
    }
  });
});
