import { describe, expect, it } from 'vitest';
import { PALMA_QUAY, RESORT_BUILDINGS } from '../world/resort';
import {
  BLACKJACK_DEALER,
  BLACKJACK_SEATS,
  CASINO_ARRIVE,
  CASINO_DOOR,
  CASINO_DOOR_EXIT,
  FORECOURT_SLAB,
  CASINO_GARDEN,
  COURTYARD_HEDGES,
  GARDEN_STATICS,
  GARDEN_STATUES,
  COURTYARD_POOLS,
  FORECOURT_STATICS,
  FOUNTAIN,
  VALET_STAND,
  CASINO_EXIT_PAD,
  CASINO_PARTITION,
  CASINO_ROOM,
  CASINO_BOUNDS,
  CASINO_SHELL_COUNT,
  CASINO_WINGS,
  CASINO_STATICS,
  inCasinoRoom,
  ROULETTE_REACH,
  ROULETTE_TABLE,
  SLOT_ISLANDS,
  type StaticBox,
} from './geometry';

/** True if a walking player (radius 0.4) standing at (x, z) would overlap the box. */
const blocked = (b: StaticBox, x: number, z: number, r = 0.4): boolean => b.y + b.hy > 0.3 && Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r;
const furniture = CASINO_STATICS.slice(CASINO_SHELL_COUNT);

describe('casino pocket room', () => {
  it('has clear floor at the arrival point, the exit pad, the seats and the dealer', () => {
    const spots = [CASINO_ARRIVE, { x: CASINO_EXIT_PAD.x, z: CASINO_EXIT_PAD.z - 0.4 }, BLACKJACK_DEALER, ...BLACKJACK_SEATS];
    // Everything but the floor and the four outer walls.
    for (const s of spots) for (const b of furniture) expect(blocked(b, s.x, s.z), `${s.x},${s.z}`).toBe(false);
  });

  it('keeps the walk from the arrival point north through the archway to the table clear', () => {
    const x = CASINO_ARRIVE.x;
    expect(CASINO_PARTITION.halfGap).toBeGreaterThanOrEqual(2);
    for (let z = CASINO_ARRIVE.z; z >= 151; z -= 0.1) for (const b of furniture.slice(1)) expect(blocked(b, x, z), `z ${z.toFixed(1)}`).toBe(false);
  });

  it('keeps the arrival and exit inside the room', () => {
    expect(inCasinoRoom(CASINO_ARRIVE.x, CASINO_ARRIVE.z)).toBe(true);
    expect(inCasinoRoom(CASINO_EXIT_PAD.x, CASINO_EXIT_PAD.z)).toBe(true);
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
    for (const b of furniture) {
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
    // The route the e2e takes: in off the mainland's street 61 sidewalk, west along z 62 south of the valet stand, then north to the door.
    const route: [number, number][] = [[-77, 62], [-108, 62], [-111.6, 46]];
    for (const [x, z] of route) for (const b of FORECOURT_STATICS) expect(blocked(b, x, z), `${x},${z}`).toBe(false);
    for (let x = -77; x >= -111.6; x -= 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, x, 62), `x ${x.toFixed(1)}`).toBe(false);
    for (let z = 62; z >= 46; z -= 0.1) for (const b of FORECOURT_STATICS) expect(blocked(b, -111.6, z), `z ${z.toFixed(1)}`).toBe(false);
    expect(Math.hypot(-111.6 - CASINO_DOOR.x, 46 - CASINO_DOOR.z)).toBeLessThan(CASINO_DOOR.radius);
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

describe('the resort wings', () => {
  const solid = CASINO_STATICS.filter((b) => b.y + b.hy > 0.3);
  const clear = (x: number, z: number): boolean => solid.every((b) => !blocked(b, x, z));

  it('lie inside the casino bounds', () => {
    for (const w of [CASINO_WINGS.fanHall, CASINO_WINGS.supperClub]) {
      expect(w.x - w.hx).toBeGreaterThanOrEqual(CASINO_BOUNDS.west);
      expect(w.z - w.hz).toBeGreaterThanOrEqual(CASINO_BOUNDS.north);
      expect(w.z + w.hz).toBeLessThanOrEqual(CASINO_BOUNDS.south);
      expect(inCasinoRoom(w.x, w.z)).toBe(true);
    }
  });

  it('can be walked into from the gaming floor and the lobby, through the doorways in the west wall, and across each room', () => {
    const fan = CASINO_WINGS.fanHall;
    for (let x = CASINO_ROOM.x - 6; x >= fan.x; x -= 0.1) expect(clear(x, fan.door.z), `fan hall x ${x.toFixed(1)}`).toBe(true);
    const supper = CASINO_WINGS.supperClub;
    for (let x = CASINO_ROOM.x - 6; x >= supper.x; x -= 0.1) expect(clear(x, supper.door.z), `supper club x ${x.toFixed(1)}`).toBe(true);
    // Across the Fan Hall's width, south of its bar, and between the Supper Club's two rows of tables.
    for (let x = fan.x - 8; x <= fan.x + 8; x += 0.1) expect(clear(x, 152), `fan hall row ${x.toFixed(1)}`).toBe(true);
    for (let x = supper.x - 8; x <= supper.x + 8; x += 0.1) expect(clear(x, 166), `supper club row ${x.toFixed(1)}`).toBe(true);
  });

  it('are closed off from each other and from outside: the walls stand everywhere but the doorways', () => {
    const fan = CASINO_WINGS.fanHall;
    // The west wall between the wings' doorways and beside them.
    const westX = CASINO_ROOM.x - CASINO_ROOM.hx;
    expect(clear(westX, 145)).toBe(false);
    expect(clear(westX, 166)).toBe(false);
    expect(clear(westX, fan.door.z)).toBe(true);
    // The divider between the wings, and each wing's outer wall.
    expect(clear(fan.x, 157.5)).toBe(false);
    expect(clear(fan.x, 141.7)).toBe(false);
    expect(clear(CASINO_BOUNDS.west + 0.2, 150)).toBe(false);
  });
});

describe('casino gardens', () => {
  it('lie inside their block, clear of the forecourt and its valet loop', () => {
    for (const b of GARDEN_STATICS) {
      expect(b.x - b.hx).toBeGreaterThanOrEqual(CASINO_GARDEN.west);
      expect(b.x + b.hx).toBeLessThanOrEqual(CASINO_GARDEN.east);
      expect(b.z - b.hz).toBeGreaterThanOrEqual(CASINO_GARDEN.north);
      expect(b.z + b.hz).toBeLessThanOrEqual(CASINO_GARDEN.south);
    }
    expect(CASINO_GARDEN.west).toBeGreaterThanOrEqual(FOUNTAIN.x + FOUNTAIN.loopOuter);
  });

  it('leave a walk open on each side of the pool', () => {
    // Between a bed and the pool's coping there is room to walk: no solid on the pool's long sides within 1.5 m of the coping.
    for (const dz of [-1, 1]) {
      const z = 44 + dz * (2.4 + 0.4 + 1.6);
      for (let x = -73; x <= -49; x += 0.5) for (const b of GARDEN_STATICS) expect(blocked(b, x, z), `${x},${z}`).toBe(false);
    }
  });

  it("turns both garden statues to face the street, away from the casino", () => {
    // The marble model looks down its own -z; three.js turns local (0, 0, -1) by yaw θ to (-sin θ, -cos θ).
    for (const s of GARDEN_STATUES) {
      const [fx, fz] = [-Math.sin(s.yaw), -Math.cos(s.yaw)];
      expect(fx).toBeGreaterThan(0.99);
      expect(Math.abs(fz)).toBeLessThan(0.05);
      expect(s.x).toBeGreaterThan(CASINO_DOOR.x);
    }
  });
});

describe('blackjack stools', () => {
  it('stand round the curved front, clear of the table box, each facing the dealer', async () => {
    const { BLACKJACK_STOOLS, BLACKJACK_TABLE: t, BLACKJACK_DEALER: d, SEAT_COUNT } = await import('./geometry');
    expect(BLACKJACK_STOOLS).toHaveLength(SEAT_COUNT);
    for (const s of BLACKJACK_STOOLS) {
      const inside = Math.abs(s.x - t.x) < t.hx && Math.abs(s.z - t.z) < t.hz;
      expect(inside).toBe(false);
      // Forward (-z turned by yaw) points at the dealer.
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const len = Math.hypot(d.x - s.x, d.z - s.z);
      expect(fx * (d.x - s.x) / len + fz * (d.z - s.z) / len).toBeCloseTo(1);
    }
  });
});
