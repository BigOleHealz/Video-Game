import { describe, expect, it } from 'vitest';
import { BANK_ROOM } from '../bank/geometry';
import { PALMA_QUAY, RESORT_BUILDINGS } from '../world/resort';
import {
  BLACKJACK_DEALER,
  BLACKJACK_SEATS,
  CASINO_ARRIVE,
  CASINO_DOOR,
  CASINO_DOOR_EXIT,
  FORECOURT_SLAB,
  COURTYARD_HEDGES,
  COURTYARD_POOLS,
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
  // The resort faces east: the front is the tower's east face, and the forecourt runs out from it to the quay's edge.
  const face = tower.x + tower.w / 2;
  const quayEdge = PALMA_QUAY.east;

  it('lies between the tower and the quay edge, with the door on the tower face', () => {
    expect(tower.front).toBe('e');
    expect(face).toBeLessThan(FOUNTAIN.x - FOUNTAIN.loopInner);
    expect(FOUNTAIN.x + FOUNTAIN.loopOuter).toBeLessThanOrEqual(quayEdge);
    expect(CASINO_DOOR.x).toBeGreaterThan(face);
    expect(CASINO_DOOR.x - face).toBeLessThan(2);
    // The valet stand and the fountain stay clear of the tower and of each other.
    for (const b of FORECOURT_STATICS) expect(b.x - b.hx).toBeGreaterThan(face);
    expect(Math.hypot(VALET_STAND.x - FOUNTAIN.x, VALET_STAND.z - FOUNTAIN.z)).toBeGreaterThan(FOUNTAIN.loopOuter);
    // The slab covers the forecourt and does not run past the quay.
    expect(FORECOURT_SLAB.x + FORECOURT_SLAB.hx).toBeLessThanOrEqual(quayEdge);
  });

  it('leaves clear standing room at the door, where you step out, and along the walk in from the mainland', () => {
    for (const s of [CASINO_DOOR, CASINO_DOOR_EXIT]) for (const b of FORECOURT_STATICS) expect(blocked(b, s.x, s.z), `${s.x},${s.z}`).toBe(false);
    // The route the e2e takes: in off the mainland's street 61 sidewalk, west along z 70 south of the valet stand, then north to the door.
    const route: [number, number][] = [[-77, 70], [-108, 70], [-111.6, 54]];
    for (const [x, z] of route) for (const b of FORECOURT_STATICS) expect(blocked(b, x, z), `${x},${z}`).toBe(false);
    for (let x = -77; x >= -111.6; x -= 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, x, 70), `x ${x.toFixed(1)}`).toBe(false);
    for (let z = 70; z >= 54; z -= 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, -111.6, z), `z ${z.toFixed(1)}`).toBe(false);
    expect(Math.hypot(-111.6 - CASINO_DOOR.x, 54 - CASINO_DOOR.z)).toBeLessThan(CASINO_DOOR.radius);
  });
});

describe('courtyard landscaping', () => {
  it('keeps the valet loop clear so cars can still drive round to the valet', () => {
    for (const b of [...COURTYARD_HEDGES, ...COURTYARD_POOLS]) {
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
        const d = Math.hypot(b.x + dx * b.hx - FOUNTAIN.x, b.z + dz * b.hz - FOUNTAIN.z);
        expect(d, `${b.x},${b.z}`).toBeGreaterThan(FOUNTAIN.loopOuter);
      }
    }
  });
});
