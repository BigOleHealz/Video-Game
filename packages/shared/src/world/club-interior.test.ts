import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { CITY } from './city';
import { LUCERO, LUCERO_DOOR, LUCERO_STATICS } from './club-lucero';
import { inLucero, LUCERO_CEILING, LUCERO_IN, LUCERO_INTERIOR, LUCERO_PARTITION, LUCERO_POLES, LUCERO_ROUND, LUCERO_STAGE, luceroRoomAt, luceroStatics } from './club-interior';

beforeAll(() => initPhysics());

/** Walks player 1 through `points` in turn (re-aiming each tick); returns where they got to and the highest they stood. */
function walk(sim: Simulation, from: { x: number; z: number }, points: { x: number; z: number }[], seconds: number) {
  sim.setPlayer(1, { x: from.x, y: 0, z: from.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.physics.placeCharacter(1, from.x, 0, from.z);
  let seq = 0;
  let k = 0;
  let top = 0;
  for (let i = 0; i < seconds * 30 && k < points.length; i++) {
    const p = sim.players.get(1)!;
    const t = points[k]!;
    if (Math.hypot(t.x - p.x, t.z - p.z) < 0.35) {
      k++;
      continue;
    }
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(t.x - p.x), -(t.z - p.z)), buttons: 0 }, TICK_DT);
    top = Math.max(top, sim.players.get(1)!.y);
  }
  const p = sim.players.get(1)!;
  return { x: p.x, z: p.z, y: p.y, reached: k, top };
}

const overlaps = (x: number, z: number, r: number, b: { x: number; z: number; hx: number; hz: number }) => Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r;

describe('Club Lucero interior', () => {
  it('is walk-in in the city layout, inside the footprint', () => {
    expect(CITY.buildings.find((b) => b.id === LUCERO.id)?.open).toBe(true);
    for (const p of LUCERO_INTERIOR.parts) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(LUCERO.x - LUCERO.w / 2 - 1e-6);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(LUCERO.x + LUCERO.w / 2 + 1e-6);
      expect(p.z - p.d / 2).toBeGreaterThanOrEqual(LUCERO.z - LUCERO.d / 2 - 1e-6);
      expect(p.z + p.d / 2).toBeLessThanOrEqual(LUCERO.z + LUCERO.d / 2 + 1e-6);
    }
  });

  it('leaves the front door and the arch open', () => {
    const solids = luceroStatics();
    // A 0.6 m-wide walker straight in from the carpet through the door and the arch is never in a collider below head height.
    for (let z = LUCERO_DOOR.z - 1; z < LUCERO_PARTITION.z + 1; z += 0.1) {
      for (const b of solids) if (b.y - b.hy < 2) expect(overlaps(LUCERO_DOOR.x, z, 0.3, b), `z ${z.toFixed(1)}`).toBe(false);
    }
    expect(LUCERO_PARTITION.arch.x).toBe(LUCERO_DOOR.x);
  });

  it('walks in from the carpet, up the steps and onto the stage', () => {
    const sim = new Simulation(CITY);
    const st = LUCERO_STAGE;
    const route = [
      { x: LUCERO_DOOR.x, z: LUCERO_DOOR.z + 1 },
      { x: LUCERO_DOOR.x, z: LUCERO_PARTITION.z + 1.5 },
      { x: st.west + 0.8, z: st.north - 1.4 },
      { x: st.west + 0.8, z: st.north + 0.6 },
    ];
    const end = walk(sim, { x: LUCERO_DOOR.x, z: LUCERO_DOOR.z - 2.5 }, route, 25);
    expect(end.reached).toBe(route.length);
    expect(inLucero(end.x, end.z)).toBe(true);
    expect(end.y).toBeCloseTo(st.top, 1);
  });

  it('stops a walker at the walls (no way in but the door)', () => {
    const sim = new Simulation(CITY);
    // From the sidewalk east of the door, straight south into the north wall.
    const end = walk(sim, { x: LUCERO.x + 4.5, z: LUCERO_DOOR.z - 1.5 }, [{ x: LUCERO.x + 4.5, z: LUCERO.z }], 6);
    expect(end.z).toBeLessThan(LUCERO_DOOR.z);
  });

  it('stands the dancers on the stage, each pole on it, and seats people where nothing solid is', () => {
    for (const pole of LUCERO_POLES) expect(pole.base).toBe(LUCERO_STAGE.top);
    const onStage = (x: number, z: number) =>
      (x > LUCERO_STAGE.west && x < LUCERO_STAGE.east && z > LUCERO_STAGE.north && z < LUCERO_IN.south) ||
      Math.hypot(x - LUCERO_ROUND.x, z - LUCERO_ROUND.z) < LUCERO_ROUND.r * Math.SQRT1_2;
    for (const d of LUCERO_INTERIOR.dancers) {
      if (d.y === LUCERO_STAGE.top) expect(onStage(d.x, d.z), `${d.x},${d.z}`).toBe(true);
      if (d.pole !== null) expect(Math.hypot(d.x - LUCERO_POLES[d.pole]!.x, d.z - LUCERO_POLES[d.pole]!.z)).toBeLessThan(0.5);
    }
    const solids = luceroStatics().filter((b) => b.y - b.hy < 0.3 && b.y + b.hy > 0.3);
    const people = [...LUCERO_INTERIOR.seats, LUCERO_INTERIOR.bartender, ...LUCERO_INTERIOR.standing];
    for (const p of people) {
      expect(inLucero(p.x, p.z)).toBe(true);
      // Seats sit on their own (non-solid) chairs; a banquette sitter's front edge is the seat's edge.
      const hits = solids.filter((b) => overlaps(p.x, p.z, 0.1, b));
      for (const b of hits) expect(b.y + b.hy, `${p.x},${p.z}`).toBeLessThanOrEqual(0.46);
    }
  });

  it('gives the camera the room ceiling inside and nothing outside', () => {
    expect(luceroRoomAt(LUCERO.x, LUCERO.z)?.ceiling).toBe(LUCERO_CEILING);
    expect(luceroRoomAt(LUCERO_DOOR.x, LUCERO_DOOR.z - 1)).toBeNull();
    // The rope outside stays where it was.
    for (const b of LUCERO_STATICS) expect(inLucero(b.x, b.z)).toBe(false);
  });
});
