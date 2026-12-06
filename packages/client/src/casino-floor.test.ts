import { describe, expect, it } from 'vitest';
import { BLACKJACK_SEATS, SLOT_MACHINES } from '@game/shared';
import { SLOT_STOOLS } from './casino-floor';

describe('slot stools', () => {
  it('puts one stool in front of every machine, between its screen and where its player stands, facing it', () => {
    expect(SLOT_STOOLS.length).toBe(SLOT_MACHINES.length);
    SLOT_STOOLS.forEach((s, i) => {
      const m = SLOT_MACHINES[i]!;
      expect(s.x).toBe(m.x);
      const out = (s.z - m.z) * m.facing;
      expect(out).toBeGreaterThan(0.5);
      expect(out).toBeLessThan(0.95);
      expect(s.yaw).toBeCloseTo(m.facing === 1 ? 0 : Math.PI);
    });
  });

  it('keeps every stool clear of the blackjack seats', () => {
    for (const s of SLOT_STOOLS) for (const seat of BLACKJACK_SEATS) expect(Math.hypot(s.x - seat.x, s.z - seat.z)).toBeGreaterThan(1.5);
  });
});
