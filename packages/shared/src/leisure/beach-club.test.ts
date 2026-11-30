import { describe, expect, it } from 'vitest';
import { CITY } from '../world/city';
import { BAR_ENDS, beachClubFloor, CLUB_CAST, CLUB_DECK, CLUB_PIT, CLUB_POOL, CLUB_STAGE, clubStatics, guestAt, poolTreads } from './beach-club';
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

  it('floors: the deck a step up from the sand, the pool down its treads into the sand, the stage', () => {
    expect(CLUB_DECK.y).toBeGreaterThan(0);
    expect(CLUB_DECK.y).toBeLessThanOrEqual(0.3); // the walk steps up 0.3 m: no stairs needed
    expect(beachClubFloor(CLUB_DECK.x - 7, CLUB_DECK.z)).toBe(CLUB_DECK.y);
    expect(beachClubFloor(CLUB_POOL.x, CLUB_POOL.z)).toBeCloseTo(CLUB_PIT.floor);
    expect(CLUB_PIT.floor).toBeLessThan(-0.9); // waist deep, sunk into the sand
    // Down the treads from the north end, a step at a time.
    let last: number = CLUB_DECK.y;
    for (const t of poolTreads()) {
      const at = beachClubFloor(CLUB_POOL.x, (t.north + t.south) / 2)!;
      expect(at).toBeCloseTo(t.top);
      expect(last - at).toBeLessThan(0.3);
      last = at;
    }
    expect(last - CLUB_PIT.floor).toBeLessThan(0.3);
    expect(beachClubFloor(CLUB_STAGE.x, CLUB_STAGE.z)).toBeCloseTo(CLUB_DECK.y + CLUB_STAGE.rise);
    expect(beachClubFloor(CLUB_DECK.x - CLUB_DECK.w / 2 - 0.2, -195.3)).toBeUndefined();
  });

  it('the cast stand clear of the furniture, and the guests’ walk to the bar never crosses it or the pool', () => {
    const furniture = clubStatics(true).filter((b) => b.y > CLUB_DECK.y && b.hx < 3); // not the deck, the pool or the stage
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
