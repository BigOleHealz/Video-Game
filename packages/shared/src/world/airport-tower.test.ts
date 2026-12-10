import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { AIRPORT_RUNWAY, CITY_WITH_BASE } from '../index';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND } from './isla-larga';
import { AIRLINE_HANGAR, AIRLINE_HANGAR_ROW } from './airport-hangars';
import { AIRPORT_TOWER, airportTowerStatics, SHAFT_DOOR, TOWER_STAIR_CORE, TOWER_STAIR_LANE, TOWER_STAIR_RISE, TOWER_STAIR_SIDES, TOWER_STAIR_TREADS, towerStair } from './airport-tower';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;
const T = AIRPORT_TOWER;

describe('the airport control tower', () => {
  it('stands on the apron between the hangars and the spur, clear of roads, lamps and vehicles', () => {
    const [w, e, n, s] = [T.x - T.baseX, T.x + T.baseX, T.z - T.baseZ, T.z + T.baseZ];
    expect(w).toBeGreaterThan(AIRLINE_HANGAR_ROW.east + 10);
    expect(n).toBeGreaterThan(AIRPORT_ISLAND.north + 6);
    expect(s).toBeLessThan(AIRPORT_APRON_Z - 5);
    for (const r of layout.roads) {
      const [rw, re, rn, rs] = r.axis === 'ew' ? [r.from, r.to, r.at - r.width / 2, r.at + r.width / 2] : [r.at - r.width / 2, r.at + r.width / 2, r.from, r.to];
      expect(re < w - 2 || rw > e + 2 || rs < n - 2 || rn > s + 2, `road at ${r.at}`).toBe(true);
    }
    const near = (x: number, z: number, pad: number) => x > w - pad && x < e + pad && z > n - pad && z < s + pad;
    for (const l of layout.lamps) expect(near(l.x, l.z, 1)).toBe(false);
    for (const v of layout.vehicles) expect(near(v.x, v.z, 4)).toBe(false);
  });

  it('looks over the hangars to the whole runway from its cab', () => {
    expect(T.shaftTop).toBeGreaterThan(AIRLINE_HANGAR.ridge + 10);
    expect(T.x).toBeGreaterThan(AIRPORT_RUNWAY.west);
    expect(T.x).toBeLessThan(AIRPORT_RUNWAY.east);
    expect(T.cab).toBeGreaterThan(T.shaft);
    expect(T.mastTop).toBeGreaterThan(T.cabTop);
  });

  it('is solid: a walker is stopped by the base, and the cab roof and base roof hold one', () => {
    expect(airportTowerStatics().length).toBe(6 + 4 + 6 + 4 + 2 + 8 + 1 + 1 + towerStair().length);
    const physics = new PhysicsWorld(layout);
    physics.addCharacter(1, T.x, 1, T.z + T.baseZ + 3);
    let at = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 80; i++) at = physics.moveCharacter(1, 0, -0.1);
    expect(at.z).toBeGreaterThan(T.z + T.baseZ);
    physics.removeCharacter(1);
    physics.addCharacter(2, T.x, 45, T.z);
    expect(45 - physics.groundBelow(2, 50)!).toBeCloseTo(T.cabTop, 0);
    physics.removeCharacter(2);
    physics.addCharacter(3, T.x + T.baseX - 1, 12, T.z);
    expect(12 - physics.groundBelow(3, 20)!).toBeCloseTo(T.baseTop, 0);
  });

  it('has a stair from the floor to the cab: easy risers, one flight above another with headroom', () => {
    const steps = towerStair();
    expect(steps.length).toBe(TOWER_STAIR_SIDES * (TOWER_STAIR_TREADS + 1));
    expect(TOWER_STAIR_RISE).toBeLessThan(0.25);
    expect(steps.at(-1)!.top).toBeCloseTo(T.shaftTop, 6);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.top - steps[i - 1]!.top).toBeCloseTo(TOWER_STAIR_RISE, 6);
    // Every tread lies in the lane between the core and the shaft's walls.
    const inner = T.shaft - T.shaftWall;
    for (const s of steps) {
      const [dx, dz] = [Math.abs(s.x - T.x), Math.abs(s.z - T.z)];
      expect(Math.max(dx + s.hx, dz + s.hz)).toBeLessThanOrEqual(inner + 1e-9);
      expect(Math.max(dx - s.hx, dz - s.hz)).toBeGreaterThanOrEqual(TOWER_STAIR_CORE - 1e-9);
    }
    // Over any tread, the next flight up is more than a storey above it.
    for (const a of steps) for (const b of steps) {
      if (b.top <= a.top) continue;
      const over = Math.abs(a.x - b.x) < a.hx + b.hx - 1e-6 && Math.abs(a.z - b.z) < a.hz + b.hz - 1e-6;
      if (over) expect(b.top - b.hy * 2 - a.top).toBeGreaterThan(2.1);
    }
    expect(TOWER_STAIR_LANE).toBeGreaterThan(1.2);
  });

  it('can be climbed: in at the base door, into the shaft, up every flight and out through the hatch into the cab', () => {
    const physics = new PhysicsWorld(layout);
    const c = TOWER_STAIR_CORE + TOWER_STAIR_LANE / 2;
    physics.addCharacter(1, T.x + T.baseDoorX, 0, T.z + T.baseZ + 2);
    let at = { x: T.x + T.baseDoorX, y: 0, z: T.z + T.baseZ + 2 };
    const go = (tx: number, tz: number) => {
      for (let i = 0; i < 400; i++) {
        const [dx, dz] = [tx - at.x, tz - at.z];
        const d = Math.hypot(dx, dz);
        if (d < 0.05) return;
        const k = Math.min(0.1, d) / d;
        at = physics.moveCharacter(1, dx * k, dz * k);
      }
    };
    // Through the base's door, along inside its south wall, and through the shaft's door onto the first corner.
    go(T.x + T.baseDoorX, T.z + T.shaft + 1.2);
    expect(at.z).toBeLessThan(T.z + T.baseZ - 1);
    go(T.x + (SHAFT_DOOR.x0 + SHAFT_DOOR.x1) / 2, T.z + T.shaft + 1.2);
    go(T.x - c, T.z + c);
    expect(at.z).toBeLessThan(T.z + T.shaft);
    expect(at.y).toBeLessThan(2);
    // Round the corners, flight by flight.
    const corners: [number, number][] = [[c, c], [c, -c], [-c, -c], [-c, c]];
    for (let side = 0; side < TOWER_STAIR_SIDES; side++) {
      const [cx, cz] = corners[side % 4]!;
      go(T.x + cx, T.z + cz);
      expect(at.y, `flight ${side + 1}`).toBeGreaterThan((side + 1) * (TOWER_STAIR_TREADS + 1) * TOWER_STAIR_RISE - 0.3);
    }
    // Off the top landing onto the cab's floor.
    go(T.x - c, T.z);
    go(T.x - 3, T.z + 2);
    expect(at.y).toBeGreaterThan(T.shaftTop - 0.2);
    expect(at.y).toBeLessThan(T.shaftTop + 1.5);
  });
});
