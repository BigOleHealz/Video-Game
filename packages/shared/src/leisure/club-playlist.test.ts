import { describe, expect, it } from 'vitest';
import { clubOrder, clubSlot } from './club-playlist';

const D = [137.2, 220, 101, 76.9, 89.6];
const TOTAL = D.reduce((a, b) => a + b, 0);

describe('club playlist', () => {
  it('plays every track once per round', () => {
    for (let r = 0; r < 30; r++) expect([...clubOrder(5, r)].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('never repeats a track across a round boundary', () => {
    for (let r = 1; r < 60; r++) {
      const last = clubOrder(5, r - 1, r > 1 ? clubOrder(5, r - 2)[4]! : -1)[4]!;
      expect(clubSlot(r * TOTAL + 0.01, D)!.track).not.toBe(last);
    }
  });

  it('is the same for every caller and moves forward in step with the clock', () => {
    const a = clubSlot(1234.5, D)!;
    expect(clubSlot(1234.5, D)).toEqual(a);
    const b = clubSlot(1234.5 + 1, D)!;
    if (b.track === a.track) expect(b.offset).toBeCloseTo(a.offset + 1, 6);
  });

  it('keeps offset inside the track and covers the whole round', () => {
    const seen = new Set<number>();
    for (let t = 0; t < TOTAL * 2; t += 0.5) {
      const s = clubSlot(t, D)!;
      expect(s.offset).toBeGreaterThanOrEqual(0);
      expect(s.offset).toBeLessThan(D[s.track]!);
      expect(s.offset + s.remaining).toBeCloseTo(D[s.track]!, 6);
      seen.add(s.track);
    }
    expect(seen.size).toBe(5);
  });

  it('has no slot without usable durations', () => {
    expect(clubSlot(10, [])).toBeNull();
    expect(clubSlot(10, [10, 0])).toBeNull();
    expect(clubSlot(Number.NaN, D)).toBeNull();
  });
});
