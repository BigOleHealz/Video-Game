import { describe, expect, it } from 'vitest';
import { BANK_ROOM } from '../bank/geometry';
import { MAINLAND_BUILDINGS, SIDEWALK, STREETS_Z, ROAD_WIDTH } from '../world/mainland';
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

describe('Palma de Sal forecourt', () => {
  const tower = MAINLAND_BUILDINGS.find((b) => b.id === 'casino')!;
  const face = tower.z + tower.d / 2;
  const sidewalkStart = STREETS_Z[3]! - ROAD_WIDTH / 2 - SIDEWALK;

  it('lies between the tower and the sidewalk, with the door on the tower face', () => {
    expect(face).toBeLessThan(FOUNTAIN.z - FOUNTAIN.loopInner);
    expect(FOUNTAIN.z + FOUNTAIN.loopOuter).toBeLessThanOrEqual(sidewalkStart + 1);
    expect(CASINO_DOOR.z).toBeGreaterThan(face);
    expect(CASINO_DOOR.z - face).toBeLessThan(2);
    // The valet stand and the fountain stay clear of the tower and of each other.
    for (const b of FORECOURT_STATICS) expect(b.z - b.hz).toBeGreaterThan(face);
    expect(Math.hypot(VALET_STAND.x - FOUNTAIN.x, VALET_STAND.z - FOUNTAIN.z)).toBeGreaterThan(FOUNTAIN.loopOuter);
  });

  it('leaves clear standing room at the door, where you step out, and along the walk in from the west', () => {
    for (const s of [CASINO_DOOR, CASINO_DOOR_EXIT]) for (const b of FORECOURT_STATICS) expect(blocked(b, s.x, s.z), `${s.x},${s.z}`).toBe(false);
    // The route the e2e takes: west of the fountain, then along the tower face.
    const route: [number, number][] = [[-66, 54.5], [-66, 47.6], [-63.8, 47.2]];
    for (const [x, z] of route) for (const b of FORECOURT_STATICS) expect(blocked(b, x, z), `${x},${z}`).toBe(false);
    for (let z = 54.5; z >= 47.6; z -= 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, -66, z), `z ${z.toFixed(1)}`).toBe(false);
    expect(Math.hypot(-63.8 - CASINO_DOOR.x, 47.2 - CASINO_DOOR.z)).toBeLessThan(CASINO_DOOR.radius);
  });
});
