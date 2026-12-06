import { describe, expect, it } from 'vitest';
import { BLACKJACK_SEATS, CASINO_ROOM, PLAYER_BODIES, ROULETTE_TABLE, SEAT_REACH, SLOT_MACHINES } from '@game/shared';
import { CASINO_CAST, DEALER_ID } from './casino-cast';

describe('casino cast', () => {
  it('dresses the dealer and the croupier in bodies no player can pick, so nobody meets their twin dealing (#937)', () => {
    const playerModels = new Set(PLAYER_BODIES.map((b) => b.model));
    expect(CASINO_CAST.some((c) => c.id === DEALER_ID)).toBe(true);
    for (const id of [DEALER_ID, -2]) expect(playerModels.has(CASINO_CAST.find((c) => c.id === id)!.body.model)).toBe(false);
  });

  it('uses negative ids, one each, so none collides with a player', () => {
    const ids = CASINO_CAST.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toBeLessThan(0);
  });

  it('stands everyone inside the gaming room, off the seats, the roulette rail and the slot fronts', () => {
    for (const c of CASINO_CAST) {
      expect(Math.abs(c.x - CASINO_ROOM.x)).toBeLessThan(CASINO_ROOM.hx - 0.3);
      expect(Math.abs(c.z - CASINO_ROOM.z)).toBeLessThan(CASINO_ROOM.hz - 0.3);
      for (const s of BLACKJACK_SEATS) expect(Math.hypot(c.x - s.x, c.z - s.z)).toBeGreaterThan(SEAT_REACH);
      for (const m of SLOT_MACHINES) expect(Math.hypot(c.x - m.front.x, c.z - m.front.z)).toBeGreaterThan(0.8);
      // Players bet from the roulette table's south side.
      const onRail = Math.abs(c.x - ROULETTE_TABLE.x) < ROULETTE_TABLE.hx && c.z > ROULETTE_TABLE.z;
      expect(onRail).toBe(false);
    }
  });
});
