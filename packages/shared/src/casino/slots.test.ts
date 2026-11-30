import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { SLOT_MACHINES, SLOT_STAKES, slotMachineAt, slotPayout, slotReturnToPlayer, spinReels, reelStop } from './slots';
import { CASINO_STATICS } from './geometry';

describe('slots', () => {
  it('pays three of a kind by symbol, two cherries 1.5x, and nothing else', () => {
    expect(slotPayout([0, 0, 0], 10)).toBe(50);
    expect(slotPayout([4, 4, 4], 20)).toBe(2000);
    expect(slotPayout([5, 5, 5], 50)).toBe(25000);
    expect(slotPayout([0, 0, 3], 10)).toBe(15);
    expect(slotPayout([0, 2, 0], 50)).toBe(75);
    expect(slotPayout([0, 1, 2], 10)).toBe(0);
    expect(slotPayout([1, 1, 0], 10)).toBe(0);
    for (const stake of SLOT_STAKES) expect(Number.isInteger(slotPayout([0, 0, 1], stake))).toBe(true);
  });

  it('returns 90 to 97 cents on the dollar over the long run', () => {
    const rtp = slotReturnToPlayer();
    expect(rtp).toBeGreaterThan(0.9);
    expect(rtp).toBeLessThan(0.97);
  });

  it('spins reels that follow the weights, and match the exact return when sampled', () => {
    expect([0, 0.333, 0.34, 0.58, 0.6, 0.999].map(reelStop)).toEqual([0, 0, 1, 1, 2, 5]);
    const rng = createRng(2024);
    let paid = 0;
    const n = 200_000;
    for (let i = 0; i < n; i++) paid += slotPayout(spinReels(() => rng.next()), 10);
    expect(Math.abs(paid / (n * 10) - slotReturnToPlayer())).toBeLessThan(0.05);
  });

  it('places machines on clear floor in front of each screen, each reachable and none shared', () => {
    expect(SLOT_MACHINES).toHaveLength(6 + 10 * 2);
    const seen = new Set<number>();
    for (const [i, m] of SLOT_MACHINES.entries()) {
      // A player standing at the front is nearest to that machine, and not inside any collision.
      expect(slotMachineAt(m.front.x, m.front.z)).toBe(i);
      for (const b of CASINO_STATICS.slice(5)) {
        const inside = b.hy * 2 > 0.3 && Math.abs(m.front.x - b.x) < b.hx + 0.4 && Math.abs(m.front.z - b.z) < b.hz + 0.4;
        expect(inside, `machine ${i} front blocked`).toBe(false);
      }
      seen.add(Math.round(m.x * 10) * 10000 + Math.round(m.z * 10));
    }
    expect(seen.size).toBe(SLOT_MACHINES.length);
    expect(slotMachineAt(-62, 160)).toBe(-1);
  });
});
