import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { BOAT_ID_BASE, Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { createBoat, isBoat, isSub, stepBoat, SUB, VehicleModel } from './boat';
import { SUB_DIVE_SPEED, SUB_DOME, SUB_KEEL, SUB_PILOT_FLOOR, SUB_PILOT_HIP, SUB_PILOT_TOES, SUB_SCALE, SUB_STEP, subFloor, subLowest, subSubmerged } from './sub';
import { WATER_LEVEL } from './water';
import { BREATH } from './swim';
import { CITY, SUB_BERTHS } from './world/city';
import { WRECK_REACH } from './shipwreck';
import { seatCount, seatPoint } from './seats';

beforeAll(() => initPhysics());

const SUB_ID = BOAT_ID_BASE + (CITY.boats ?? []).findIndex((b) => b.model === VehicleModel.Sub);

function dock() {
  const sim = new Simulation(CITY);
  sim.spawnVehicles();
  const sub = sim.vehicles.get(SUB_ID)!;
  // On the jetty head, beside the sub's port side.
  sim.setPlayer(1, { x: 97, y: 0, z: sub.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number, each?: () => void) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
      each?.();
    }
    return sim.players.get(1)!;
  };
  const use = () => run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
  return { sim, sub, run, use };
}

const idle: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
const dive: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive };
const rise: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Rise };
const ahead = (buttons = 0, steer = 0): Omit<InputCommand, 'seq'> => ({ moveX: steer, moveZ: -1, yaw: 0, buttons });

/** Boards the sub at the jetty and takes it (by a jump cut) out over 40 m of water past the shelf. */
function deep() {
  const d = dock();
  d.use();
  d.sim.setVehicle({ ...d.sub, x: 60, z: -620 });
  d.run(idle, 1);
  return d;
}

/** Out in deep water and down to `depth` under the surface. */
function outAndDown(depth: number) {
  const d = deep();
  d.run(dive, 30 * 12, () => {
    if (d.sub.y < WATER_LEVEL - depth) d.sub.pitchRate = 0;
  });
  return d;
}

describe('submarine', () => {
  it('lies afloat at its berth by the jetty head, a hire boat with three seats', () => {
    const { sim, sub } = dock();
    expect(isBoat(sub)).toBe(true);
    expect(isSub(sub)).toBe(true);
    expect(sub.model).toBe(VehicleModel.Sub);
    expect(sub.y).toBe(WATER_LEVEL);
    expect(sub.x).toBeCloseTo(SUB_BERTHS[0]!.x);
    expect(seatCount(sub)).toBe(3);
    sim.dispose();
  });

  it('boards from the jetty, dives at its dive speed and holds its depth when let go', () => {
    const { sim, sub, use, run } = dock();
    expect(use().vehicle).toBe(SUB_ID);
    sim.setVehicle({ ...sub, x: 60, z: -620 });
    const top = sub.y;
    run(dive, 30 * 3);
    expect(sub.pitchRate).toBeCloseTo(-SUB_DIVE_SPEED, 3);
    expect(sub.y).toBeLessThan(top - 3);
    expect(subSubmerged(sub)).toBe(true);
    // Let go: the ballast trims out and it hangs there.
    run(idle, 30 * 3);
    const held = sub.y;
    run(idle, 30 * 3);
    expect(sub.pitchRate).toBe(0);
    expect(sub.y).toBe(held);
    // Bow down while diving: positive pitch.
    sim.dispose();
  });

  it('pitches its bow toward a dive and back level when it holds depth', () => {
    const { sim, sub, run } = deep();
    run(ahead(), 30 * 6);
    run(ahead(Buttons.Dive), 30 * 2);
    expect(sub.pitch).toBeGreaterThan(0.1);
    run(ahead(), 30 * 4);
    expect(Math.abs(sub.pitch)).toBeLessThan(0.02);
    sim.dispose();
  });

  it('runs at 7 m/s ahead and turns on the spot with no way on', () => {
    const { sim, sub, run } = outAndDown(4);
    run(ahead(), 30 * 8);
    expect(sub.speed).toBeCloseTo(SUB.ahead, 1);
    run(idle, 30 * 12);
    expect(Math.abs(sub.speed)).toBeLessThan(0.05);
    const yaw = sub.yaw;
    const [x, z] = [sub.x, sub.z];
    run({ moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, 30 * 2);
    expect(Math.abs(sub.yaw - yaw)).toBeGreaterThan(0.8);
    expect(Math.hypot(sub.x - x, sub.z - z)).toBeLessThan(0.3);
    sim.dispose();
  });

  it('rises back to the surface and floats there', () => {
    const { sim, sub, run } = outAndDown(5);
    expect(sub.y).toBeLessThan(WATER_LEVEL - 4);
    run(rise, 30 * 6);
    expect(sub.y).toBe(WATER_LEVEL);
    expect(sub.pitchRate).toBe(0);
    sim.dispose();
  });

  it('never goes into the seabed: diving on, it settles just over the bottom', () => {
    const { sim, sub, run } = dock();
    sim.players.get(1)!;
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
    run(ahead(), 30 * 6);
    run(dive, 30 * 30, () => {
      expect(sub.y).toBeGreaterThanOrEqual(subLowest(subFloor(sim.physics, sub.x, sub.z, sub.yaw, SUB.halfWidth, SUB.halfLength)) - 1e-4);
    });
    expect(sub.y).toBeCloseTo(subLowest(subFloor(sim.physics, sub.x, sub.z, sub.yaw, SUB.halfWidth, SUB.halfLength)), 3);
    sim.dispose();
  });

  it('locks a diver out under the water with a full breath, and takes them back aboard', () => {
    const { sim, sub, run } = outAndDown(6);
    const depth = sub.y;
    let p = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(p.y).toBeLessThan(depth);
    expect(p.air ?? BREATH).toBeGreaterThan(BREATH - 0.1);
    expect(sub.driver).toBe(0);
    run(idle, 10);
    p = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
    expect(p.vehicle).toBe(SUB_ID);
    expect(sub.driver).toBe(1);
    sim.dispose();
  });

  it('is too big for the wreck: driven at it flat out at its depth, it stops at the steel and never goes in', () => {
    // A sub alone (no layout objects in the way) out at the wreck, aimed at its middle from the east.
    const sim = new Simulation(CITY);
    const v = createBoat(9000, WRECK_REACH.x + WRECK_REACH.radius + 8, WRECK_REACH.z, Math.PI / 2, VehicleModel.Sub);
    sim.setVehicle(v);
    const sub = sim.vehicles.get(9000)!;
    // Down to well below the wreck's decks, beside it.
    for (let i = 0; i < 30 * 30; i++) stepBoat(sub, { throttle: 0, steer: 0, rise: -1 }, TICK_DT, sim.physics);
    const bottom = sub.y;
    expect(bottom).toBeLessThan(WATER_LEVEL - 30);
    let blocked = 0;
    for (let i = 0; i < 30 * 20; i++) {
      const before = sub.y;
      stepBoat(sub, { throttle: 1, steer: 0 }, TICK_DT, sim.physics);
      // It never jumps up more than a step onto the steel.
      expect(sub.y - before).toBeLessThanOrEqual(SUB_STEP + 1e-4);
      if (Math.abs(sub.speed) < 1.5) blocked++;
    }
    expect(blocked).toBeGreaterThan(0);
    expect(sub.x).toBeGreaterThan(WRECK_REACH.x - WRECK_REACH.radius);
    sim.dispose();
  });
});

describe('the pilot fits in the bow dome', () => {
  // A seated adult: knees about 0.5 m ahead of the hip, the head's top about 0.9 m over it, feet on the floor.
  const inDome = (y: number, z: number, x = 0) => Math.hypot(x, y - SUB_DOME.y, z - SUB_DOME.z) < SUB_DOME.radius;
  const [hx, hy, hz] = SUB_PILOT_HIP;

  it('seats the pilot with hip, knees, feet and head all inside the dome (their legs hung out under the 1x dome)', () => {
    expect(seatPoint({ id: 0, model: VehicleModel.Sub, police: false }, 0).at).toEqual(SUB_PILOT_HIP);
    expect(inDome(hy, hz, hx)).toBe(true);
    expect(inDome(hy, hz - 0.5, 0.15)).toBe(true);
    expect(inDome(SUB_PILOT_FLOOR + 0.08, SUB_PILOT_TOES, 0.15)).toBe(true);
    expect(inDome(hy + 0.9, hz + 0.05)).toBe(true);
    // The feet reach the floor from a seat: about a shin and a half below the hip.
    expect(hy - SUB_PILOT_FLOOR).toBeGreaterThan(0.45);
    expect(hy - SUB_PILOT_FLOOR).toBeLessThan(0.7);
  });

  it('keeps the dome inside the hull box, which runs from keel to hatch and covers the scaled model', () => {
    expect(SUB_SCALE).toBeGreaterThanOrEqual(1.5);
    expect(SUB_DOME.y - SUB_DOME.radius).toBeGreaterThan(-SUB_KEEL);
    expect(SUB.halfLength).toBeGreaterThan(Math.abs(SUB_DOME.z) + SUB_DOME.radius);
    expect(SUB.halfLength).toBeGreaterThanOrEqual(3.2 * SUB_SCALE);
    expect(SUB.halfWidth).toBeGreaterThanOrEqual(1.25 * SUB_SCALE);
    expect(SUB.keel).toBeCloseTo(WATER_LEVEL - SUB_KEEL, 6);
  });
});
