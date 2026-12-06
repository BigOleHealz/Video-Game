import { describe, expect, it } from 'vitest';
import { CAST_ORDER, PED_CAST, streetCast, tierCast } from './pedestrians-view';

describe('street cast', () => {
  it('orders every body once', () => {
    expect([...CAST_ORDER].sort((a, b) => a - b)).toEqual(PED_CAST.map((_, i) => i));
  });

  it('gives Low and Medium an even mix of women and men, without the default player body', () => {
    for (const size of [5, 10]) {
      const cast = tierCast(size);
      const women = cast.filter((c) => c.clips === 'rocketbox/female').length;
      expect(Math.abs(women - (size - women)), String(size)).toBeLessThanOrEqual(1);
      expect(cast.map((c) => c.model)).not.toContain('characters/civilian-1');
    }
  });

  it('draws every look with a body the tier holds, and a held look with its own body', () => {
    for (const size of [5, 10, PED_CAST.length]) {
      const held = new Set(tierCast(size));
      for (let look = 0; look < PED_CAST.length * 2; look++) expect(held.has(streetCast(look, size))).toBe(true);
      for (const i of CAST_ORDER.slice(0, size)) expect(streetCast(i, size)).toBe(PED_CAST[i]);
    }
  });
});
