import { describe, expect, it } from 'vitest';
import { neighbourLists } from './destruction';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { polySource } from './world/miami/poly-source';

/**
 * The first damage to a building works out which of its chunks touch (Destruction's neighbour lists, which every
 * support rule reads). Miami's polygon buildings do it by cells instead of trying every pair (F6 #1574): the lists
 * must be the same ids in the same order, or a collapse would differ. On the real blockout.
 */
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);
const TOUCH = 0.05;

describe("a polygon building's neighbour lists by cells", () => {
  it('are the all-pairs lists, in the same order, on 50 real buildings from 256 chunks to the thousand-chunk ones', () => {
    // Every destructible building's chunk count, then 50 spread evenly through them by size (the biggest included).
    const sized: { b: number; count: number }[] = [];
    for (let b = 0; b < source.count; b += 3) if (source.destructible[b]) sized.push({ b, count: source.fracture(b, 0).chunks.length });
    // (From 256 chunks: below that a building tries every pair whatever is asked, NEIGHBOUR_BUCKETS_FROM.)
    const big = sized.filter((s) => s.count >= 256).sort((p, q) => p.count - q.count || p.b - q.b);
    expect(big.length).toBeGreaterThan(100);
    const picked = Array.from({ length: 50 }, (_, i) => big[Math.round((i * (big.length - 1)) / 49)]!);
    expect(picked.at(-1)!.count).toBeGreaterThanOrEqual(900);
    let pairs = 0;
    for (const { b, count } of picked) {
      const rule = source.fracture(b, 0).rule;
      const base = 1000 * b;
      const plain: (number[] | undefined)[] = [];
      const cells: (number[] | undefined)[] = [];
      neighbourLists(rule, 0, count, TOUCH, base, plain);
      neighbourLists(rule, 0, count, TOUCH, base, cells, true);
      expect(cells, source.ids[b]).toEqual(plain);
      for (const list of plain) pairs += list!.length;
    }
    expect(pairs).toBeGreaterThan(100_000);
  }, 120_000);

  it('a wider touch (a house) and a range inside a longer table give the same lists too', () => {
    const b = d.ids.indexOf('bk-w294683622');
    const rule = source.fracture(b, 0).rule;
    const padded = [...rule.slice(0, 40), ...rule];
    for (const touch of [0.05, 0.35]) {
      const plain: (number[] | undefined)[] = [];
      const cells: (number[] | undefined)[] = [];
      neighbourLists(padded, 40, padded.length, touch, 7, plain);
      neighbourLists(padded, 40, padded.length, touch, 7, cells, true);
      expect(cells).toEqual(plain);
      expect(plain[0]).toBeUndefined();
    }
  });
});
