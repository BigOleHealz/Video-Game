import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { BOAT_ID_BASE, Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { JET_SKI, PALOMA, RIB, SPEEDBOAT, VehicleModel, boatSpec, createBoat, isBoat, stepBoat } from './boat';
import { SEAWALL_THICKNESS, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { MAINLAND_LAND } from './world/mainland';

beforeAll(() => initPhysics());

const EAST = MAINLAND_LAND.east;
const BOAT = BOAT_ID_BASE;

function harbour() {
  const sim = new Simulation(CITY);
  sim.spawnVehicles();
  const boat = sim.vehicles.get(BOAT)!;
  // On the promenade, beside the first cruiser.
  sim.setPlayer(1, { x: EAST - 0.5, y: 0, z: boat.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
    }
    return sim.players.get(1)!;
  };
  const use = () => run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
  return { sim, boat, run, use };
}

const ahead = (steer = 0): Omit<InputCommand, 'seq'> => ({ moveX: steer, moveZ: -1, yaw: 0, buttons: 0 });
const idle: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };

describe('boats', () => {
  it('spawns cruisers afloat beside the promenade', () => {
    const { sim, boat } = harbour();
    expect(isBoat(boat)).toBe(true);
    expect(boat.y).toBe(WATER_LEVEL);
    expect(boat.x - PALOMA.halfWidth).toBeGreaterThan(EAST + SEAWALL_THICKNESS);
    sim.dispose();
  });

  it('boards from the seawall and steps back off onto the promenade', () => {
    const { sim, boat, use, run } = harbour();
    let p = use();
    expect(p.vehicle).toBe(BOAT);
    expect(boat.driver).toBe(1);
    run(idle, 5);
    p = use();
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBe(0);
    expect(p.x).toBeLessThan(EAST);
    sim.dispose();
  });

  it('gets up to speed, coasts to a stop with the throttle off, and turns the way the helm is put', () => {
    const { sim, boat, use, run } = harbour();
    use();
    // Out from the wall first: a little starboard helm (east, away from the promenade).
    run(ahead(0.6), 60);
    run(ahead(), 30 * 9);
    expect(boat.speed).toBeGreaterThan(PALOMA.ahead * 0.95);
    expect(boat.speed).toBeLessThanOrEqual(PALOMA.ahead + 1e-9);
    // Starboard (right) helm at speed: the heading swings right (yaw falls), she heels into it.
    const yaw = boat.yaw;
    run(ahead(1), 30);
    expect(boat.yaw).toBeLessThan(yaw - 0.2);
    expect(boat.spin).toBeGreaterThan(0.3);
    expect(boat.roll).toBeGreaterThan(0);
    // And skids outward (to port) while she turns.
    expect(boat.lateral).toBeLessThan(0);
    run(idle, 30 * 40);
    expect(boat.speed).toBe(0);
    sim.dispose();
  });

  it('trims bow-up at speed', () => {
    const v = createBoat(1, 0, 0, 0);
    for (let i = 0; i < 30 * 15; i++) stepBoat(v, { throttle: 1, steer: 0 }, TICK_DT);
    expect(v.pitch).toBeLessThan(-PALOMA.trim * 0.9);
  });

  it('can\'t sail through the seawall, and reports the hit', () => {
    const { sim, boat, use, run } = harbour();
    let hardest = 0;
    sim.onCrash = (_v, incoming) => (hardest = Math.max(hardest, incoming));
    // Out in the bay, bow west at the promenade.
    sim.setVehicle({ ...boat, x: EAST + 30, yaw: Math.PI / 2 });
    sim.setPlayer(1, { ...sim.players.get(1)!, x: EAST + 30, y: WATER_LEVEL });
    use();
    run(ahead(), 30 * 10);
    expect(boat.x - PALOMA.halfLength).toBeGreaterThan(EAST + SEAWALL_THICKNESS - 0.05);
    expect(boat.x - PALOMA.halfLength).toBeLessThan(EAST + SEAWALL_THICKNESS + 1);
    expect(hardest).toBeGreaterThan(0.5);
    sim.dispose();
  });

  it('puts the helmsman in the water when they step off at sea, and a swimmer can climb back aboard', () => {
    const { sim, use, run } = harbour();
    use();
    // Starboard helm all the way, round east into open water (Harbor Key's beach is dead ahead to the north).
    run(ahead(1), 30 * 7);
    run(idle, 30 * 30);
    let p = use();
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBe(MoveMode.Swim);
    p = use();
    expect(p.vehicle).toBe(BOAT);
    expect(p.mode).toBeUndefined();
    sim.dispose();
  });

  it('keeps a swimmer from surfacing up through the hull', () => {
    const { sim, boat, use, run } = harbour();
    use();
    // Starboard helm all the way, round east into open water (Harbor Key's beach is dead ahead to the north).
    run(ahead(1), 30 * 7);
    run(idle, 30 * 30);
    use();
    // Dive, swim under her (she's on our starboard side, so swim the way her right points), then try to come up.
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive }, 40);
    const rx = Math.cos(boat.yaw);
    const rz = -Math.sin(boat.yaw);
    const p = sim.players.get(1)!;
    const yaw = Math.atan2(-rx, -rz);
    run({ moveX: 0, moveZ: -1, yaw, buttons: Buttons.Dive }, 40);
    run({ moveX: 0, moveZ: 0, yaw, buttons: Buttons.Rise }, 90);
    const dx = p.x - boat.x;
    const dz = p.z - boat.z;
    const across = Math.abs(dx * rx + dz * rz);
    if (across < PALOMA.halfWidth) expect(p.y + 1.84).toBeLessThan(PALOMA.keel);
    sim.dispose();
  });

  it('is reproduced exactly by a second simulation (the client\'s prediction)', () => {
    const a = harbour();
    const b = harbour();
    a.use();
    b.use();
    for (const [input, ticks] of [[ahead(0.6), 60], [ahead(1), 90], [ahead(-1), 300], [idle, 60]] as const) {
      a.run(input, ticks);
      b.run(input, ticks);
      expect(b.boat).toEqual(a.boat);
    }
    a.sim.dispose();
    b.sim.dispose();
  });

  it('respawns at its mooring', () => {
    const { sim } = harbour();
    const fresh = sim.respawnVehicle(BOAT)!;
    expect(isBoat(fresh)).toBe(true);
    expect(fresh.x).toBe(CITY.boats![0]!.x);
    sim.dispose();
  });

  describe('hull types', () => {
    const KINDS = [
      ['cruiser', VehicleModel.Paloma, PALOMA],
      ['jet ski', VehicleModel.JetSki, JET_SKI],
      ['speedboat', VehicleModel.Speedboat, SPEEDBOAT],
      ['RIB', VehicleModel.Rib, RIB],
    ] as const;

    /** Open water, no physics: full throttle for `seconds`, then the helm hard over for as long again. */
    function trial(model: number, seconds: number) {
      const v = createBoat(1, 0, 0, 0, model);
      const ticks = Math.round(seconds / TICK_DT);
      let toTop = Infinity;
      let to8 = Infinity;
      for (let i = 0; i < ticks; i++) {
        stepBoat(v, { throttle: 1, steer: 0 }, TICK_DT);
        if (toTop === Infinity && v.speed >= boatSpec(v).ahead * 0.95) toTop = (i + 1) * TICK_DT;
        if (to8 === Infinity && v.speed >= 8) to8 = (i + 1) * TICK_DT;
      }
      const top = v.speed;
      let heel = 0;
      for (let i = 0; i < ticks; i++) {
        stepBoat(v, { throttle: 1, steer: 1 }, TICK_DT);
        heel = Math.max(heel, Math.abs(v.roll));
      }
      // The steady turn's radius: speed over yaw rate.
      return { top, toTop, to8, radius: Math.abs(v.speed / v.spin), heel };
    }

    it.each(KINDS)('the %s is a boat with its own spec and reaches its top speed', (_name, model, spec) => {
      expect(isBoat({ model })).toBe(true);
      expect(boatSpec({ model })).toBe(spec);
      const t = trial(model, 12);
      expect(t.top).toBeCloseTo(spec.ahead, 1);
      // Floored throttle gets every hull to 95% of its top speed in under ten seconds.
      expect(t.toTop).toBeLessThan(10);
    });

    it('the jet ski is the quickest off the mark, turns tightest and leans furthest; the cruiser is the slowest', () => {
      const ski = trial(VehicleModel.JetSki, 12);
      const others = [VehicleModel.Paloma, VehicleModel.Speedboat, VehicleModel.Rib].map((m) => trial(m, 12));
      for (const o of others) {
        expect(ski.top).toBeGreaterThan(o.top);
        // Off the mark: the time to 8 m/s (about 15 kn).
        expect(ski.to8).toBeLessThan(o.to8);
        expect(ski.radius).toBeLessThan(o.radius);
        expect(ski.heel).toBeGreaterThan(o.heel);
      }
      const cruiser = others[0]!;
      for (const o of others.slice(1)) expect(o.top).toBeGreaterThan(cruiser.top);
      // The RIB grips flatter than the speedboat in the same turn.
      expect(others[2]!.radius).toBeLessThan(others[1]!.radius);
    });

    it('moors every kind in the layout afloat, and a respawn keeps the kind', () => {
      const sim = new Simulation(CITY);
      sim.spawnVehicles();
      const kinds = new Set<number>();
      (CITY.boats ?? []).forEach((m, i) => {
        const v = sim.vehicles.get(BOAT_ID_BASE + i)!;
        expect(v.model).toBe(m.model ?? VehicleModel.Paloma);
        kinds.add(v.model!);
        expect(sim.respawnVehicle(v.id)!.model).toBe(v.model);
      });
      expect([...kinds].sort()).toEqual([VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib, VehicleModel.Sub].sort());
      sim.dispose();
    });
  });
});

describe('jet ski handling', () => {
  const drive = (model: number, steps: { throttle: number; steer: number; secs: number }[]) => {
    const v = createBoat(1, 0, 0, 0, model);
    const trace: { speed: number; lateral: number; pitch: number; roll: number; spin: number }[] = [];
    for (const s of steps) for (let i = 0; i < s.secs * 30; i++) {
      stepBoat(v, { throttle: s.throttle, steer: s.steer }, 1 / 30);
      trace.push({ speed: v.speed, lateral: v.lateral, pitch: v.pitch, roll: v.roll, spin: v.spin });
    }
    return { v, trace };
  };

  it('lifts its bow when the throttle is floored from rest and settles as she planes out', () => {
    const { trace } = drive(VehicleModel.JetSki, [{ throttle: 1, steer: 0, secs: 8 }]);
    const early = Math.min(...trace.slice(0, 45).map((t) => t.pitch));
    const late = trace[trace.length - 1]!.pitch;
    expect(early).toBeLessThan(-0.12);
    expect(late).toBeGreaterThan(early + 0.08);
    // The other hulls only trim with speed: they never lift the bow harder than their trim.
    for (const m of [VehicleModel.Paloma, VehicleModel.Speedboat, VehicleModel.Rib]) {
      const { trace: t } = drive(m, [{ throttle: 1, steer: 0, secs: 8 }]);
      expect(Math.min(...t.map((x) => x.pitch))).toBeGreaterThanOrEqual(-boatSpec({ model: m }).trim - 1e-3);
    }
  });

  it('leans into the turn the moment the wheel goes over, without waiting for the yaw', () => {
    const { trace } = drive(VehicleModel.JetSki, [{ throttle: 1, steer: 0, secs: 6 }, { throttle: 1, steer: 1, secs: 0.4 }]);
    const after = trace[trace.length - 1]!;
    expect(after.roll).toBeGreaterThan(0.2);
    expect(Math.abs(after.roll)).toBeLessThanOrEqual(JET_SKI.maxHeel + 1e-3);
  });

  it('slides wider coasting through a turn than under power, and steers softer', () => {
    const lead = [{ throttle: 1, steer: 0, secs: 6 }];
    const powered = drive(VehicleModel.JetSki, [...lead, { throttle: 1, steer: 1, secs: 2 }]).trace.at(-1)!;
    const coasting = drive(VehicleModel.JetSki, [...lead, { throttle: 0, steer: 1, secs: 2 }]).trace.at(-1)!;
    expect(Math.abs(coasting.spin)).toBeLessThan(Math.abs(powered.spin));
    // The slide is a larger share of the speed she still has.
    expect(Math.abs(coasting.lateral) / coasting.speed).toBeGreaterThan(Math.abs(powered.lateral) / powered.speed);
  });

  it('keeps the 36 m/s top speed', () => {
    expect(drive(VehicleModel.JetSki, [{ throttle: 1, steer: 0, secs: 12 }]).v.speed).toBeCloseTo(36, 1);
  });
});
