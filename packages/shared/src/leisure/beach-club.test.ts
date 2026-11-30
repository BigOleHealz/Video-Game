import { describe, expect, it } from 'vitest';
import { CITY } from '../world/city';
import { BAR_ENDS, beachClubFloor, CLUB_CAST, CLUB_DECK, CLUB_POOL, CLUB_STAGE, CLUB_STATICS, guestAt } from './beach-club';
import { COURT } from './basketball';
import { VOLLEY_COURT } from './volleyball';

const inside = (x: number, z: number, b: { x: number; z: number; hx: number; hz: number }, pad = 0) => Math.abs(x - b.x) < b.hx + pad && Math.abs(z - b.z) < b.hz + pad;

describe('Beach Club layout', () => {
  it('stands on the beach, clear of the courts and of every building', () => {
    const D = CLUB_DECK;
    expect(D.x - D.w / 2).toBeGreaterThan(38 + 3);
    expect(D.x + D.w / 2).toBeLessThan(76);
    expect(D.z - D.d / 2).toBeGreaterThan(VOLLEY_COURT.z + VOLLEY_COURT.halfLength + 2);
    expect(D.z - D.d / 2).toBeGreaterThan(COURT.z + COURT.length / 2);
    for (const b of CITY.buildings) expect(Math.abs(b.x - D.x) < (b.w + D.w) / 2 && Math.abs(b.z - D.z) < (b.d + D.d) / 2).toBe(false);
  });

  it('floors: the deck, a step down into the pool and two up at its north end, the stage, the stairs', () => {
    expect(beachClubFloor(CLUB_DECK.x - 7, CLUB_DECK.z)).toBe(CLUB_DECK.y);
    expect(beachClubFloor(CLUB_POOL.x, CLUB_POOL.z)).toBeCloseTo(CLUB_DECK.y - CLUB_POOL.depth);
    expect(beachClubFloor(CLUB_POOL.x, CLUB_POOL.z - CLUB_POOL.d / 2 + 0.3)).toBeCloseTo(CLUB_DECK.y - 0.2);
    expect(beachClubFloor(CLUB_STAGE.x, CLUB_STAGE.z)).toBeCloseTo(CLUB_DECK.y + CLUB_STAGE.rise);
    const stair = beachClubFloor(CLUB_DECK.x - CLUB_DECK.w / 2 - 0.2, -195.3)!;
    expect(stair).toBeGreaterThan(0.5);
    expect(stair).toBeLessThan(CLUB_DECK.y);
    expect(beachClubFloor(CLUB_DECK.x - CLUB_DECK.w / 2 - 3, -195.3)).toBeUndefined();
  });

  it('the cast stand clear of the furniture, and the guests’ walk to the bar never crosses it or the pool', () => {
    const furniture = CLUB_STATICS.filter((b) => b.y > CLUB_DECK.y && b.hx < 3); // not the deck, the pool or the stage
    for (const c of CLUB_CAST) for (const b of furniture) expect(inside(c.x, c.z, b, 0.15)).toBe(false);
    for (const i of [0, 1]) {
      for (let t = 0; t < 68; t += 0.25) {
        const at = guestAt(i, t);
        for (const b of furniture) expect(inside(at.x, at.z, b, 0.1)).toBe(false);
        expect(beachClubFloor(at.x, at.z)).toBe(CLUB_DECK.y);
      }
      // They do reach the bar.
      const there = guestAt(i, 40 - i * 29 + 68);
      expect(Math.hypot(there.x - BAR_ENDS[i]!.x, there.z - BAR_ENDS[i]!.z)).toBeLessThan(0.01);
    }
  });
});
