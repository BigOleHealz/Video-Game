import { describe, expect, it } from 'vitest';
import { BANK_ROOM } from '../bank/geometry';
import { PALMA_QUAY, RESORT_BUILDINGS } from '../world/resort';
import {
  BLACKJACK_DEALER,
  BLACKJACK_SEATS,
  CASINO_ARRIVE,
  CASINO_DOOR,
  CASINO_DOOR_EXIT,
  FORECOURT_STATICS,
  FOUNTAIN,
  VALET_STAND,
  CASINO_EXIT_PAD,
  CASINO_PARTITION,
  CASINO_ROOM,
  CASINO_STATICS,
  inCasinoRoom,
  ROULETTE_REACH,
  ROULETTE_TABLE,
  SLOT_ISLANDS,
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

describe('roulette table', () => {
  it('stands on the floor clear of the other tables and the slot islands, with room to stand on its south side', () => {
    const t = ROULETTE_TABLE;
    const west = CASINO_ROOM.x - CASINO_ROOM.hx;
    const east = CASINO_ROOM.x + CASINO_ROOM.hx;
    expect(t.x - t.hx).toBeGreaterThan(-60 + 0.5);
    expect(t.x + t.hx).toBeLessThan(east - 1);
    expect(t.x - t.hx).toBeGreaterThan(west);
    for (const i of SLOT_ISLANDS) expect(t.z + t.hz + 0.8 < i.z - i.hz || Math.abs(t.x - i.x) > t.hx + i.hx + 0.8).toBe(true);
    // A player standing a metre south of the table can reach it and is not inside a static.
    const stand = { x: t.x, z: t.z + t.hz + 1 };
    expect(Math.hypot(stand.x - t.x, stand.z - t.z)).toBeLessThanOrEqual(ROULETTE_REACH);
    for (const b of CASINO_STATICS.slice(4)) {
      if (b.hx === t.hx && b.hz === t.hz) continue;
      expect(blocked(b, stand.x, stand.z), `${b.x},${b.z}`).toBe(false);
    }
  });
});

describe('Palma de Sal forecourt', () => {
  const tower = RESORT_BUILDINGS.find((b) => b.id === 'casino')!;
  const face = tower.z + tower.d / 2;
  const quayEdge = PALMA_QUAY.south;

  it('lies between the tower and the sidewalk, with the door on the tower face', () => {
    expect(face).toBeLessThan(FOUNTAIN.z - FOUNTAIN.loopInner);
    expect(FOUNTAIN.z + FOUNTAIN.loopOuter).toBeLessThanOrEqual(quayEdge);
    expect(CASINO_DOOR.z).toBeGreaterThan(face);
    expect(CASINO_DOOR.z - face).toBeLessThan(2);
    // The valet stand and the fountain stay clear of the tower and of each other.
    for (const b of FORECOURT_STATICS) expect(b.z - b.hz).toBeGreaterThan(face);
    expect(Math.hypot(VALET_STAND.x - FOUNTAIN.x, VALET_STAND.z - FOUNTAIN.z)).toBeGreaterThan(FOUNTAIN.loopOuter);
  });

  it('leaves clear standing room at the door, where you step out, and along the walk in from the west', () => {
    for (const s of [CASINO_DOOR, CASINO_DOOR_EXIT]) for (const b of FORECOURT_STATICS) expect(blocked(b, s.x, s.z), `${s.x},${s.z}`).toBe(false);
    // The route the e2e takes: west of the fountain, then along the tower face.
    const route: [number, number][] = [[-124, 74], [-124.4, 72.6], [-120, 70.4]];
    for (const [x, z] of route) for (const b of FORECOURT_STATICS) expect(blocked(b, x, z), `${x},${z}`).toBe(false);
    for (let x = -128; x <= -120; x += 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, x, 72.2), `x ${x.toFixed(1)}`).toBe(false);
    expect(Math.hypot(-120 - CASINO_DOOR.x, 70.4 - CASINO_DOOR.z)).toBeLessThan(CASINO_DOOR.radius);
  });
});
