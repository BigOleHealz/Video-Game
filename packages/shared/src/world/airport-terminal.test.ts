import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { AIRPORT_RUNWAY, CITY_WITH_BASE, palmTrees } from '../index';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_SPUR_X } from './isla-larga';
import { AIRPORT_TOWER } from './airport-tower';
import { airportTerminalStatics, TERMINAL_KIOSK, TERMINAL_KIOSKS, TERMINAL_LANTERN, TERMINAL_SHOP, TERMINAL_SHOPS, TERMINAL_SEATS, GATE_CROSSING, GATE_SHELTER, GATE_STAND, TERMINAL, TERMINAL_ENTRANCE_Z, TERMINAL_DESKS, TERMINAL_GATE_X, terminalFittings, terminalShell } from './airport-terminal';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;
const T = TERMINAL;

describe('the airport terminal', () => {
  it('stands on the apron between the tower and the spur road, clear of roads, lamps, palms and vehicles', () => {
    expect(T.west).toBeGreaterThan(AIRPORT_TOWER.x + AIRPORT_TOWER.baseX + 3);
    expect(T.east).toBeLessThan(AIRPORT_SPUR_X - 5 - 3);
    expect(T.north).toBeGreaterThan(AIRPORT_ISLAND.north + 6);
    expect(T.south).toBeLessThan(AIRPORT_APRON_Z - 5 - 3);
    const inHall = (x: number, z: number, pad: number) => x > T.west - pad && x < T.east + pad && z > T.north - pad && z < T.south + pad;
    for (const l of layout.lamps) expect(inHall(l.x, l.z, 1), `lamp ${l.x},${l.z}`).toBe(false);
    for (const p of palmTrees(layout)) expect(inHall(p.x, p.z, 1), `palm ${p.x},${p.z}`).toBe(false);
    for (const v of layout.vehicles) expect(inHall(v.x, v.z, 4)).toBe(false);
  });

  it('has its gate stand between the apron road and the runway, with the shelter on it', () => {
    expect(GATE_STAND.north).toBe(AIRPORT_APRON_Z + 5);
    expect(GATE_STAND.south).toBe(AIRPORT_RUNWAY.z - AIRPORT_RUNWAY.width / 2);
    expect(GATE_STAND.west).toBeGreaterThan(AIRPORT_RUNWAY.west);
    expect(GATE_STAND.east).toBeLessThan(AIRPORT_RUNWAY.east);
    expect(GATE_SHELTER.north).toBeGreaterThan(GATE_STAND.north);
    expect(GATE_SHELTER.south).toBeLessThan(GATE_STAND.south);
    expect(GATE_CROSSING.x).toBe(TERMINAL_GATE_X);
    const inShelter = (x: number, z: number) => x > GATE_SHELTER.west - 1 && x < GATE_SHELTER.east + 1 && z > GATE_SHELTER.north - 1 && z < GATE_SHELTER.south + 1;
    for (const l of layout.lamps) expect(inShelter(l.x, l.z), `lamp ${l.x},${l.z}`).toBe(false);
    for (const p of palmTrees(layout)) expect(inShelter(p.x, p.z), `palm ${p.x},${p.z}`).toBe(false);
  });

  it('is walked through as a terminal is: in from the road, across the hall, out of the gates and over to the runway', () => {
    const physics = new PhysicsWorld(layout);
    physics.addCharacter(1, T.east + 3, 1, TERMINAL_ENTRANCE_Z);
    let at = { x: 0, y: 0, z: 0 };
    const go = (dx: number, dz: number, steps: number) => {
      for (let i = 0; i < steps; i++) at = physics.moveCharacter(1, dx, dz);
    };
    // In through the entrance, to the middle of the hall's east aisle.
    go(-0.1, 0, 90);
    expect(at.x).toBeLessThan(T.east - 5);
    // West to the gates' line, then south between the seat rows' end and the wall, out of the airside doors.
    go(-0.1, 0, Math.round((at.x - TERMINAL_GATE_X) / 0.1));
    expect(Math.abs(at.x - TERMINAL_GATE_X)).toBeLessThan(0.5);
    go(0, 0.1, 600);
    // Over the road and under the shelter to the stand, then on to the runway's edge.
    expect(at.z).toBeGreaterThan(GATE_STAND.south - 1);
    expect(Math.abs(at.x - TERMINAL_GATE_X)).toBeLessThan(0.5);
  });

  it('stops a walker at its walls, has solid desks, and holds one on its roof', () => {
    expect(terminalShell().length).toBe(9);
    expect(airportTerminalStatics().length).toBe(9 + terminalFittings().length + 5);
    const physics = new PhysicsWorld(layout);
    const walk = (id: number, x: number, z: number, dx: number, dz: number, steps: number) => {
      physics.addCharacter(id, x, 1, z);
      let at = { x, y: 1, z };
      for (let i = 0; i < steps; i++) at = physics.moveCharacter(id, dx, dz);
      physics.removeCharacter(id);
      return at;
    };
    // Into the east wall beside the entrance.
    expect(walk(1, T.east + 3, T.north + 5, -0.1, 0, 80).x).toBeGreaterThan(T.east);
    // From the hall west: the wall behind the desks.
    expect(walk(2, T.west + 10, T.north + 20, -0.1, 0, 120).x).toBeGreaterThan(T.west + T.wall);
    // The desks are solid: one dropped on them stands on their top.
    physics.addCharacter(4, (TERMINAL_DESKS.x0 + TERMINAL_DESKS.x1) / 2, 3, (TERMINAL_DESKS.z0 + TERMINAL_DESKS.z1) / 2);
    expect(3 - physics.groundBelow(4, 10)!).toBeCloseTo(TERMINAL_DESKS.top, 1);
    physics.removeCharacter(4);
    physics.addCharacter(3, T.west + 3, 18, T.north + 5);
    expect(18 - physics.groundBelow(3, 30)!).toBeCloseTo(T.height + T.roof, 0);
    physics.removeCharacter(3);
    // The roof's lantern is solid too.
    physics.addCharacter(5, (T.west + T.east) / 2, 18, (T.north + T.south) / 2);
    expect(18 - physics.groundBelow(5, 30)!).toBeCloseTo(T.height + T.roof + TERMINAL_LANTERN.rise, 0);
  });

  it('keeps its kiosks, shops, desks and seats inside the hall and apart, with the ways in and out clear', () => {
    type R = { x0: number; x1: number; z0: number; z1: number; what: string };
    const k = TERMINAL_KIOSK;
    const sh = TERMINAL_SHOP;
    const d = TERMINAL_DESKS;
    const b = TERMINAL_SEATS;
    const things: R[] = [
      ...TERMINAL_KIOSKS.map((q, i) => ({ x0: q.x - k.d / 2, x1: q.x + k.d / 2, z0: q.z - k.w / 2, z1: q.z + k.w / 2, what: `kiosk ${i}` })),
      ...TERMINAL_SHOPS.map((q) => ({ x0: q.x - sh.w / 2, x1: q.x + sh.w / 2, z0: q.z - sh.d / 2, z1: q.z + sh.d / 2, what: q.name })),
      { x0: d.x0, x1: d.x1, z0: d.z0, z1: d.z1, what: 'desks' },
      ...b.rows.map((z) => ({ x0: b.x0, x1: b.x1, z0: z - b.depth / 2, z1: z + b.depth / 2, what: `seats ${z}` })),
    ];
    const inner = { x0: T.west + T.wall, x1: T.east - T.wall, z0: T.north + T.wall, z1: T.south - T.wall };
    for (const r of things) {
      expect(r.x0 > inner.x0 && r.x1 < inner.x1 && r.z0 > inner.z0 && r.z1 < inner.z1, r.what).toBe(true);
      for (const o of things) if (o !== r) expect(r.x1 + 0.9 < o.x0 || o.x1 + 0.9 < r.x0 || r.z1 + 0.9 < o.z0 || o.z1 + 0.9 < r.z0, `${r.what} by ${o.what}`).toBe(true);
    }
    // A 3 m way in from the entrance to the hall's middle, and down from the hall to the airside doors.
    const way = (x0: number, x1: number, z0: number, z1: number) => things.every((r) => r.x1 < x0 || r.x0 > x1 || r.z1 < z0 || r.z0 > z1);
    expect(way(TERMINAL_GATE_X, T.east, TERMINAL_ENTRANCE_Z - 1.5, TERMINAL_ENTRANCE_Z + 1.5)).toBe(true);
    expect(way(TERMINAL_GATE_X - 1.5, TERMINAL_GATE_X + 1.5, TERMINAL_ENTRANCE_Z, T.south)).toBe(true);
  });

  it('walks in at the entrance, past the kiosks, and out of the airside doors on foot (from the ground)', () => {
    const physics = new PhysicsWorld(layout);
    physics.addCharacter(1, T.east + 3, 0, TERMINAL_ENTRANCE_Z);
    let at = { x: T.east + 3, y: 0, z: TERMINAL_ENTRANCE_Z };
    const go = (tx: number, tz: number) => {
      for (let i = 0; i < 800; i++) {
        const [dx, dz] = [tx - at.x, tz - at.z];
        const dist = Math.hypot(dx, dz);
        if (dist < 0.05) return;
        const s = Math.min(0.1, dist) / dist;
        at = physics.moveCharacter(1, dx * s, dz * s);
      }
    };
    go(TERMINAL_GATE_X, TERMINAL_ENTRANCE_Z);
    expect(Math.hypot(at.x - TERMINAL_GATE_X, at.z - TERMINAL_ENTRANCE_Z)).toBeLessThan(0.2);
    go(TERMINAL_GATE_X, T.south + 3);
    expect(at.z).toBeGreaterThan(T.south + 2.8);
    expect(at.y).toBeLessThan(0.3);
  });
});
