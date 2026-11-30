import { describe, expect, it } from 'vitest';
import { BANK_ROOM } from '../bank/geometry';
import {
  BLACKJACK_DEALER,
  BLACKJACK_SEATS,
  CASINO_ARRIVE,
  CASINO_EXIT_PAD,
  CASINO_PARTITION,
  CASINO_ROOM,
  CASINO_STATICS,
  inCasinoRoom,
  type StaticBox,
} from './geometry';

/** True if a walking player (radius 0.4) standing at (x, z) would overlap the box. */
const blocked = (b: StaticBox, x: number, z: number, r = 0.4): boolean => b.y + b.hy > 0.3 && Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r;
const walls = CASINO_STATICS.slice(1);

describe('casino pocket room', () => {
  it('has clear floor at the arrival point, the exit pad, the seats and the dealer', () => {
    const spots = [CASINO_ARRIVE, { x: CASINO_EXIT_PAD.x, z: CASINO_EXIT_PAD.z - 0.4 }, BLACKJACK_DEALER, ...BLACKJACK_SEATS];
    // Everything but the floor and the four outer walls.
    for (const s of spots) for (const b of walls.slice(4)) expect(blocked(b, s.x, s.z), `${s.x},${s.z}`).toBe(false);
  });

  it('keeps the walk from the arrival point north through the archway to the table clear', () => {
    const x = CASINO_ARRIVE.x;
    expect(CASINO_PARTITION.halfGap).toBeGreaterThanOrEqual(2);
    for (let z = CASINO_ARRIVE.z; z >= 151; z -= 0.1) for (const b of walls.slice(5)) expect(blocked(b, x, z), `z ${z.toFixed(1)}`).toBe(false);
  });

  it('keeps the arrival and exit inside the room, and the room clear of the bank', () => {
    expect(inCasinoRoom(CASINO_ARRIVE.x, CASINO_ARRIVE.z)).toBe(true);
    expect(inCasinoRoom(CASINO_EXIT_PAD.x, CASINO_EXIT_PAD.z)).toBe(true);
    const north = CASINO_ROOM.z - CASINO_ROOM.hz;
    const west = CASINO_ROOM.x - CASINO_ROOM.hx;
    const east = CASINO_ROOM.x + CASINO_ROOM.hx;
    // The pocket rooms sit side by side south of the map: they may not share any floor.
    const apart = east + 1 < BANK_ROOM.west || west - 1 > BANK_ROOM.east || CASINO_ROOM.z + CASINO_ROOM.hz + 1 < BANK_ROOM.north || north - 1 > BANK_ROOM.south;
    expect(apart).toBe(true);
  });
});
