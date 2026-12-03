import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { OCTO_CLEAR, octopuses } from './octopuses';
import { insideWreck, wreckTouches } from './shipwreck';
import { WATER_LEVEL } from './water';

const all = octopuses(CITY_WITH_BASE.lands);

describe('octopuses', () => {
  it('puts octopuses on the reefs and the wreck, each with spots to jet between, the same way each time', () => {
    expect(all.filter((o) => o.site === 'reef').length).toBeGreaterThanOrEqual(4);
    expect(all.filter((o) => o.site === 'wreck').length).toBeGreaterThanOrEqual(2);
    for (const o of all) expect(o.spots.length).toBeGreaterThanOrEqual(2);
    expect(octopuses(CITY_WITH_BASE.lands)).toEqual(all);
  });

  it('keeps every spot under water, out of the steel, a short jet from the first, and apart from other octopuses', () => {
    for (const o of all) {
      for (const s of o.spots) {
        const at = `${o.site} ${s.x.toFixed(1)},${s.y.toFixed(2)},${s.z.toFixed(1)}`;
        expect(s.y, at).toBeLessThan(WATER_LEVEL - 2);
        expect(insideWreck(s.x, s.y + 0.1, s.z), at).toBe(false);
        expect(wreckTouches(s.x, s.y + 0.45, s.z, OCTO_CLEAR * 0.4), at).toBe(false);
        const d = Math.hypot(s.x - o.spots[0]!.x, s.z - o.spots[0]!.z);
        if (s !== o.spots[0]) expect(d, at).toBeGreaterThan(4.9);
        expect(d, at).toBeLessThan(12.1);
      }
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) for (const a of all[i]!.spots) for (const b of all[j]!.spots) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3.9);
  });
});
