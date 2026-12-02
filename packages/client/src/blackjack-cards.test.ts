import { describe, expect, it } from 'vitest';
import { BLACKJACK_STOOLS, BLACKJACK_TABLE } from '@game/shared';
import { CARD_W, cardSpots, cardUv } from './blackjack-cards';

describe('blackjack cards on the felt', () => {
  it("lays the dealer's hole card just under the up card, face down", () => {
    const [up, hole] = cardSpots(0, [12, -1]);
    expect(hole!.down).toBe(true);
    expect(up!.down).toBe(false);
    expect(hole!.y).toBeLessThan(up!.y);
    // Overlapping, but the up card's index side stays clear.
    expect(hole!.x - up!.x).toBeGreaterThan(CARD_W * 0.4);
    expect(hole!.x - up!.x).toBeLessThan(CARD_W);
  });

  it("cascades each seat's cards toward the dealer, turned to face its stool, every corner index in view", () => {
    for (let seat = 0; seat < BLACKJACK_STOOLS.length; seat++) {
      const stool = BLACKJACK_STOOLS[seat]!;
      const spots = cardSpots(seat + 1, [1, 2, 3, 4, 5]);
      for (const s of spots) {
        expect(s.yaw).toBeCloseTo(stool.yaw);
        expect(Math.abs(s.x - BLACKJACK_TABLE.x)).toBeLessThan(BLACKJACK_TABLE.hx);
        expect(Math.abs(s.z - BLACKJACK_TABLE.z)).toBeLessThan(BLACKJACK_TABLE.hz + 0.2);
      }
      for (let i = 1; i < spots.length; i++) {
        const a = spots[i - 1]!;
        const b = spots[i]!;
        // Each card sits on the last, stepped to the player's right far enough to leave its index showing.
        const right = (b.x - a.x) * Math.cos(stool.yaw) - (b.z - a.z) * Math.sin(stool.yaw);
        expect(b.y).toBeGreaterThan(a.y);
        expect(right).toBeGreaterThan(CARD_W * 0.35);
        // And nearer the dealer than the one before.
        expect(Math.hypot(b.x - BLACKJACK_TABLE.x, b.z - (BLACKJACK_TABLE.z - BLACKJACK_TABLE.hz))).toBeLessThan(Math.hypot(a.x - BLACKJACK_TABLE.x, a.z - (BLACKJACK_TABLE.z - BLACKJACK_TABLE.hz)) + 0.03);
      }
    }
  });

  it('maps each card to its own atlas cell, and hidden cards to the back', () => {
    const cells = new Set<string>();
    for (let c = 0; c < 52; c++) cells.add(cardUv(c).join());
    expect(cells.size).toBe(52);
    expect(cells.has(cardUv(-1).join())).toBe(false);
    expect(cardUv(-1)[3]).toBeCloseTo(0.2);
  });
});
