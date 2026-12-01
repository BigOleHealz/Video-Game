import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, type PhysicsWorld } from './physics';
import { AIRCRAFT_ID_BASE, Simulation } from './sim';
import { aircraftExit, aircraftSpec, APACHE, BLACK_HAWK, F35B } from './aircraft';
import { seatCount, seatExit } from './seats';
import { CHEETAH } from './vehicle';
import { BODY_HEIGHTS } from './stance';
import { CITY_WITH_BASE } from './world/military';
import type { VehicleState } from './vehicle';

beforeAll(() => initPhysics());

const APACHE_ID = AIRCRAFT_ID_BASE;
const HAWK_ID = AIRCRAFT_ID_BASE + 1;
const JET_ID = AIRCRAFT_ID_BASE + 2;
const CAR_ID = 9001;

/** The aircraft's own frame: right (+x), up, back (+z; the nose is on -z), from the world. */
function frame(v: VehicleState) {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return {
    world: (right: number, back: number) => ({ x: v.x + right * c + back * s, z: v.z - right * s + back * c }),
    local: (x: number, z: number) => ({ right: (x - v.x) * c - (z - v.z) * s, back: (x - v.x) * s + (z - v.z) * c }),
    dir: (right: number, back: number) => ({ x: right * c + back * s, z: -right * s + back * c }),
  };
}

function setup() {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.spawnVehicles();
  return sim;
}

/** Walks someone from (right, back) in the aircraft's frame along (dr, db) for 30 m or until they stop; where they end up. */
function walk(sim: Simulation, id: number, right: number, back: number, dr: number, db: number, height?: number) {
  const v = sim.vehicles.get(id)!;
  const f = frame(v);
  const start = f.world(right, back);
  const dir = f.dir(dr, db);
  const pid = 990;
  sim.physics.addCharacter(pid, start.x, v.y, start.z);
  let at = start;
  for (let i = 0; i < 600; i++) at = sim.physics.moveCharacter(pid, dir.x * 0.05, dir.z * 0.05, height);
  sim.physics.removeCharacter(pid);
  return f.local(at.x, at.z);
}

/** Drives a car's box from (right, back) along (dr, db) (its nose that way) until it meets something; where its middle stops. */
function drive(physics: PhysicsWorld, v: VehicleState, right: number, back: number, dr: number, db: number, reach = 30) {
  const f = frame(v);
  const start = f.world(right, back);
  const dir = f.dir(dr, db);
  // The car's yaw for that heading (forward is -Z at yaw 0).
  const yaw = Math.atan2(-dir.x, -dir.z);
  physics.addBox(CAR_ID, CHEETAH, start.x, start.z, yaw);
  const hit = physics.sweepBox(CAR_ID, start.x, start.z, yaw, dir.x * reach, dir.z * reach);
  physics.removeBox(CAR_ID);
  const t = hit ? hit.fraction : 1;
  return { ...f.local(start.x + dir.x * reach * t, start.z + dir.z * reach * t), vehicle: hit?.vehicle };
}

describe("the F-35B's body is its real shape", () => {
  it('stops a car at the nose itself, not a box around it', () => {
    const sim = setup();
    const v = sim.vehicles.get(JET_ID)!;
    // Head-on at the nose: the cone's tip (7.82 m ahead of the middle) is 1.5 m up, over the car's 1.25 m roof, so the
    // car noses in under it and stops where the chin comes down to roof height, about 6.5 m ahead of the middle.
    const head = drive(sim.physics, v, 0, -20, 0, 1);
    expect(head.vehicle).toBe(JET_ID);
    expect(head.back + CHEETAH.halfLength).toBeLessThan(-6.0);
    expect(head.back + CHEETAH.halfLength).toBeGreaterThan(-7.0);
    // Beside the nose, a metre and a half off the centre line (the old box was 3 m wide here): no jet in the way.
    const beside = drive(sim.physics, v, 1.6, -20, 0, 1, 14);
    expect(beside.vehicle).toBeUndefined();
  });

  it('lets a car drive under the wing and stops it at the main gear', () => {
    const sim = setup();
    const v = sim.vehicles.get(JET_ID)!;
    // In from the right, square across the wing at the main gear's station.
    const under = drive(sim.physics, v, 12, 1.6, -1, 0);
    expect(under.vehicle).toBe(JET_ID);
    // The car's right side stops at the gear leg (about 2.3 m out), well under the 5.4 m wing.
    expect(under.right - CHEETAH.halfLength).toBeLessThan(2.6);
    expect(under.right - CHEETAH.halfLength).toBeGreaterThan(1.9);
  });

  it('lets people walk under the wings to the fuselage, and stops them at the nose', () => {
    const sim = setup();
    // Under the wing's root to the intake's side, which slopes in under the belly (1.2 m up 2.25 m out).
    const side = walk(sim, JET_ID, 8, -0.4, -1, 0);
    expect(side.right).toBeGreaterThan(1.8);
    expect(side.right).toBeLessThan(2.4);
    const nose = walk(sim, JET_ID, 0, -14, 0, 1);
    expect(nose.back).toBeLessThan(-7.8);
    expect(nose.back).toBeGreaterThan(-8.2);
    // In under the wing at the main gear's station: standing, as far as the wing is over head height (it is 1.9 m up
    // out to the tip, 1.6 m at the root)...
    const tip = walk(sim, JET_ID, 8, 2.4, -1, 0);
    expect(tip.right).toBeLessThan(3.3);
    expect(tip.right).toBeGreaterThan(2.7);
    // ...and crouched (1.2 m), right in to the main gear's wheel.
    const crouched = walk(sim, JET_ID, 8, 2.4, -1, 0, BODY_HEIGHTS[1]);
    expect(crouched.right).toBeLessThan(2.7);
  });

  it('takes hits where the jet is drawn: on the wing, not under it', () => {
    const sim = setup();
    const v = sim.vehicles.get(JET_ID)!;
    const f = frame(v);
    // Straight down onto the wing 4.5 m out: hits the jet near the wing's top (about 2 m up).
    const over = f.world(4.5, 2.4);
    const down = sim.physics.raycast(over.x, v.y + 6, over.z, 0, -1, 0, 10);
    expect(down?.vehicle).toBe(JET_ID);
    expect(v.y + 6 - down!.t).toBeGreaterThan(1.8);
    expect(v.y + 6 - down!.t).toBeLessThan(2.3);
    // Level across under the wing at knee height, between the gear and the tip: misses the jet.
    const dir = f.dir(-1, 0);
    const from = f.world(10, 3.4);
    const low = sim.physics.raycast(from.x, v.y + 0.6, from.z, dir.x, 0, dir.z, 6.5);
    expect(low?.vehicle).not.toBe(JET_ID);
  });

  it('flies into a wall wingtip first', () => {
    const sim = setup();
    const v = sim.vehicles.get(JET_ID)!;
    const f = frame(v);
    // A tall box (a container) standing square beside the right wing, its side 8 m out; the jet slides right into it.
    const wall = { halfWidth: 1, halfHeight: 2, halfLength: 3, boardRange: 0, exitSide: 0 };
    const at = f.world(9, 2.5);
    sim.physics.addBox(CAR_ID, wall, at.x, at.z, v.yaw);
    const spec = aircraftSpec(v);
    const q = { x: 0, y: Math.sin(v.yaw / 2), z: 0, w: Math.cos(v.yaw / 2) };
    const d = f.dir(6, 0);
    const hit = sim.physics.sweepAir(v.id, { x: spec.halfWidth, y: spec.halfHeight, z: spec.halfLength }, v.x, v.y + spec.centre, v.z, q, d.x, 0, d.z);
    expect(hit?.vehicle).toBe(CAR_ID);
    // The wingtip (5.37 m out) reaches the side 8 m out after about 2.6 m; the old box (3 m) needed 5.
    expect(hit!.fraction * 6).toBeGreaterThan(2.4);
    expect(hit!.fraction * 6).toBeLessThan(2.8);
  });
});

describe('the helicopters are their real shapes', () => {
  it('stub wings take shots the old box missed', () => {
    const sim = setup();
    for (const id of [APACHE_ID, HAWK_ID]) {
      const v = sim.vehicles.get(id)!;
      const f = frame(v);
      const wing = f.world(2.6, -2.2);
      const down = sim.physics.raycast(wing.x, v.y + 6, wing.z, 0, -1, 0, 10);
      expect(down?.vehicle).toBe(id);
    }
  });
});

describe('parked aircraft', () => {
  it('stand clear of the hangars, the tower and each other', () => {
    const sim = setup();
    for (const v of sim.vehicles.values()) if (v.id >= AIRCRAFT_ID_BASE && v.id < AIRCRAFT_ID_BASE + 10) expect(sim.physics.hullClear(v.id), aircraftSpec(v).name).toBe(true);
  });
});

describe('getting out', () => {
  it('every exit stands clear of the hull', () => {
    const sim = setup();
    for (const id of [APACHE_ID, HAWK_ID, JET_ID]) {
      const v = sim.vehicles.get(id)!;
      const outs = [aircraftExit(v)];
      for (let seat = 1; seat < seatCount(v); seat++) outs.push({ ...seatExit(v, seat), y: v.y });
      for (const o of outs) expect(sim.physics.insideHull(id, o.x, v.y, o.z), `${aircraftSpec(v).name} exit at ${o.x.toFixed(1)}, ${o.z.toFixed(1)}`).toBe(false);
    }
  });

  it('keeps the hulls inside their rough boxes lengthwise and on the ground', () => {
    for (const spec of [APACHE, BLACK_HAWK, F35B]) {
      let low = Infinity;
      for (const part of spec.hull) for (let i = 1; i < part.length; i += 3) low = Math.min(low, part[i]!);
      expect(low).toBeGreaterThanOrEqual(-0.06);
      expect(low).toBeLessThan(0.05);
    }
  });
});
