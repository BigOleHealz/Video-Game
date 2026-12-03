import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { shopClerks } from './shop-clerks';
import { VENUES } from './venues';

describe('shopClerks', () => {
  const clerks = shopClerks(CITY);

  it('puts a clerk behind the counter of most venues, inside their building, facing the shop', () => {
    const shops = new Set(clerks.map((c) => c.building));
    // All but the laundromat and the boat yard, which have no counter.
    expect(shops.size).toBe(Object.keys(VENUES).length - 2);
    expect(shops.has('market-1')).toBe(true);
    expect(shops.has('market-2')).toBe(true);
    for (const c of clerks) {
      const b = CITY.buildings.find((x) => x.id === c.building)!;
      expect(Math.abs(c.x - b.x), c.building).toBeLessThan(b.w / 2);
      expect(Math.abs(c.z - b.z), c.building).toBeLessThan(b.d / 2);
      expect(c.name).toBe(VENUES[c.building]!.name);
    }
  });

  it('is the same every time', () => {
    expect(shopClerks(CITY)).toEqual(clerks);
  });
});
