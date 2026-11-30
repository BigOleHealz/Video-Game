import { describe, expect, it } from 'vitest';
import { onLand } from '../world/block';
import { CITY } from '../world/city';
import { COUNTER_REACH, GOOD_INFO, GOODS, MARKET_ALLEY, MARKET_STATICS, STALLS, stallAt, stallOffers } from './index';

describe('Harbor Key Market', () => {
  const halls = CITY.buildings.filter((b) => b.kind === 'market');

  it('puts the alley exactly between the two market halls, on Harbor Key', () => {
    expect(halls).toHaveLength(2);
    const [north, south] = [...halls].sort((a, b) => a.z - b.z);
    expect(north!.z + north!.d / 2).toBe(MARKET_ALLEY.north);
    expect(south!.z - south!.d / 2).toBe(MARKET_ALLEY.south);
    for (const h of halls) {
      expect(h.x - h.w / 2).toBe(MARKET_ALLEY.west);
      expect(h.x + h.w / 2).toBe(MARKET_ALLEY.east);
    }
    for (const s of STALLS) expect(onLand(CITY, s.x, s.z)).toBe(true);
  });

  it('keeps every counter and keeper in the alley, clear of the walls and each other, with room to stand in front', () => {
    for (const [i, s] of STALLS.entries()) {
      const box = MARKET_STATICS[i]!;
      expect(box.x - box.hx).toBeGreaterThan(MARKET_ALLEY.west);
      expect(box.x + box.hx).toBeLessThan(MARKET_ALLEY.east);
      expect(box.z - box.hz).toBeGreaterThan(MARKET_ALLEY.north);
      expect(box.z + box.hz).toBeLessThan(MARKET_ALLEY.south);
      // The keeper stands between the wall and the counter, the customer on the other side.
      expect((s.keeper.z - s.z) * s.side).toBeLessThan(-box.hz - 0.2);
      expect(stallAt(s.x, s.z + s.side * (box.hz + 0.6))).toBe(s);
      // Behind the counter is not "at" it.
      expect(stallAt(s.keeper.x, s.keeper.z)).toBeNull();
      for (const o of MARKET_STATICS) if (o !== box) expect(Math.abs(o.x - box.x) >= o.hx + box.hx || Math.abs(o.z - box.z) >= o.hz + box.hz).toBe(true);
    }
    // Facing counters leave a walkway between them.
    const north = MARKET_STATICS.filter((_, i) => STALLS[i]!.side === 1);
    const south = MARKET_STATICS.filter((_, i) => STALLS[i]!.side === -1);
    expect(Math.min(...south.map((b) => b.z - b.hz)) - Math.max(...north.map((b) => b.z + b.hz))).toBeGreaterThan(1.2);
  });

  it('serves you at the counter you are nearest, and nowhere out of reach', () => {
    const s = STALLS[0]!;
    expect(stallAt(s.x + 0.5, s.z + 0.8)).toBe(s);
    expect(stallAt(s.x + 1.1 + COUNTER_REACH + 0.1, s.z + 0.6)).toBeNull();
    // Across the alley, the facing counter serves you instead.
    expect(stallAt(s.x, s.z + 0.25 + COUNTER_REACH + 0.1)).toBe(STALLS[2]);
    expect(stallAt(0, -100)).toBeNull();
  });

  it('stocks the old game’s goods and prices', () => {
    expect(GOODS).toEqual(['snack', 'wrap', 'tape']);
    expect(GOODS.map((g) => GOOD_INFO[g].price)).toEqual([8, 20, 35]);
    expect(STALLS.map((s) => s.stock)).toEqual([
      { snack: 0, wrap: 2, tape: 3 },
      { snack: 2, wrap: 0, tape: 0 },
      { snack: 6, wrap: 3, tape: 0 },
      { snack: 0, wrap: 4, tape: 2 },
    ]);
  });

  it('offers what is in stock, priced, or free to take when the keeper is down', () => {
    const stock = { snack: 0, wrap: 2, tape: 1 };
    expect(stallOffers({ down: false, stock })).toEqual([
      { good: 'wrap', label: 'First-aid wrap $20 (2)' },
      { good: 'tape', label: 'Marine repair kit $35 (1)' },
    ]);
    expect(stallOffers({ down: true, stock }).map((o) => o.label)).toEqual(['Take First-aid wrap (2)', 'Take Marine repair kit (1)']);
  });
});
