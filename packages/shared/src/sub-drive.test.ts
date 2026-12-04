import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { BOAT_ID_BASE, Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { isBoat, isSub, SUB, subDeep, subDepth, subFloor, VehicleModel } from './boat';
import { seatCount } from './seats';
import { SUB_DEEP, SUB_FLOAT, SUB_HATCH, SUB_PITCH, SUB_VERTICAL } from './sub';
import { seabedY, WATER_LEVEL, DEEP_WRECK_SITE } from './water';
import { CITY, SUB_BERTH, SUB_DOCK } from './world/city';
import { isSwimming, SWIM_REST_Y } from './swim';

beforeAll(() => initPhysics());

const cmd = (moveX: number, moveZ: number, buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX, moveZ, yaw: 0, buttons });

/** A room's worth of world with player 1 standing on the jetty beside the sub's hatch. */
function world() {
  const sim = new Simulation(CITY);
  sim.spawnVehicles();
  const sub = [...sim.vehicles.values()].find(isSub)!;
  sim.setPlayer(1, { x: SUB_DOCK.west + 0.3, y: 0, z: SUB_BERTH.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
    }
    return sim.players.get(1)!;
  };
  return { sim, sub, run };
}

/** Aboard and out of the berth into open water to the south-east, clear of the shelf. */
function atSea() {
  const w = world();
  w.run(cmd(0, 0, Buttons.Use), 1);
  // Bow south at the berth: straight ahead for a few lengths, then to port (east) and out over the bay floor.
  w.run(cmd(0, -1), 30 * 5);
  w.run(cmd(-1, -1), 50);
  w.run(cmd(0, -1), 30 * 20);
  return w;
}

describe('the research sub as a vehicle', () => {
  it('is a boat, the last of the layout\'s, moored afloat at her berth with six seats', () => {
    const { sim, sub } = world();
    expect(isBoat(sub)).toBe(true);
    expect(sub.model).toBe(VehicleModel.Sub);
    expect(sub.id).toBe(BOAT_ID_BASE + CITY.boats!.length - 1);
    expect(sub.y).toBe(WATER_LEVEL);
    expect(seatCount(sub)).toBe(6);
    // Enough water under her at the berth: she isn't sitting on the shelf.
    expect(seabedY(CITY.lands, sub.x, sub.z)).toBeLessThan(SUB.keel);
    // Her hatch stands clear of the water.
    expect(sub.y - SUB_FLOAT + SUB_HATCH.y).toBeGreaterThan(WATER_LEVEL + 1);
    sim.dispose();
  });

  it('is boarded from the jetty with Use, and the pilot gets out onto the jetty again', () => {
    const { sim, sub, run } = world();
    let p = run(cmd(0, 0, Buttons.Use), 1);
    expect(p.vehicle).toBe(sub.id);
    expect(sub.driver).toBe(1);
    p = run(cmd(0, 0, Buttons.Use), 1);
    expect(p.vehicle).toBe(0);
    expect(p.y).toBe(0);
    expect(p.x).toBeGreaterThan(SUB_DOCK.west);
    expect(p.x).toBeLessThan(SUB_DOCK.east);
    sim.dispose();
  });

  it('takes a second player aboard as a passenger', () => {
    const { sim, sub, run } = world();
    run(cmd(0, 0, Buttons.Use), 1);
    sim.setPlayer(2, { x: SUB_DOCK.west + 0.3, y: 0, z: SUB_BERTH.z + 1.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.applyInput(2, { seq: 1, ...cmd(0, 0, Buttons.Use) }, TICK_DT);
    const q = sim.players.get(2)!;
    expect(q.vehicle).toBe(sub.id);
    expect(q.seat).toBeGreaterThan(0);
    sim.dispose();
  });

  it('gets under way, reaches about 7 m/s, and turns on the spot at rest', () => {
    const { sim, sub, run } = world();
    run(cmd(0, 0, Buttons.Use), 1);
    run(cmd(0, -1), 30 * 8);
    expect(sub.speed).toBeGreaterThan(6.5);
    expect(sub.speed).toBeLessThanOrEqual(SUB.ahead);
    run(cmd(0, 0), 30 * 12);
    expect(Math.abs(sub.speed)).toBeLessThan(0.3);
    const yaw = sub.yaw;
    run(cmd(1, 0), 30);
    expect(Math.abs(sub.yaw - yaw)).toBeGreaterThan(0.3);
    sim.dispose();
  });

  it('dives on the dive button, holds her depth when it is let go, and rises on the rise button back to the surface', () => {
    const { sim, sub, run } = atSea();
    run(cmd(0, 0), 30 * 10);
    run(cmd(0, 0, Buttons.Dive), 60);
    expect(subDepth(sub)).toBeGreaterThan(SUB_VERTICAL * 2 - 0.5);
    const held = sub.y;
    run(cmd(0, 0), 90);
    expect(sub.y).toBe(held);
    const p = run(cmd(0, 0, Buttons.Rise), 200);
    expect(sub.y).toBe(WATER_LEVEL);
    expect(p.y).toBeCloseTo(sub.y, 5);
    sim.dispose();
  });

  it('never goes into the seabed: held down, she settles just over it', () => {
    const { sim, sub, run } = atSea();
    run(cmd(0, 0, Buttons.Dive), 30 * 40);
    const floor = subFloor(CITY.lands, sub.x, sub.z, sub.yaw);
    expect(sub.y).toBeCloseTo(floor, 4);
    expect(sub.y + SUB.keel - WATER_LEVEL).toBeGreaterThan(seabedY(CITY.lands, sub.x, sub.z));
    expect(subDeep(sub)).toBe(true);
    sim.dispose();
  });

  it('noses down while diving under way, and levels off', () => {
    const { sim, sub, run } = atSea();
    run(cmd(0, -1, Buttons.Dive), 45);
    // Positive pitch is bow down.
    expect(sub.pitch).toBeGreaterThan(0.05);
    expect(sub.pitch).toBeLessThanOrEqual(SUB_PITCH);
    run(cmd(0, 0), 30 * 8);
    expect(Math.abs(sub.pitch)).toBeLessThan(0.01);
    sim.dispose();
  });

  it('locks a diver out at depth through the hatch, and takes them back aboard from beside it', () => {
    const { sim, sub, run } = atSea();
    run(cmd(0, 0), 30 * 10);
    run(cmd(0, 0, Buttons.Dive), 90);
    const depth = sub.y;
    let p = run(cmd(0, 0, Buttons.Use), 1);
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(isSwimming(p)).toBe(true);
    expect(p.y).toBeLessThan(SWIM_REST_Y - 2);
    expect(p.y).toBeGreaterThan(depth);
    // She stays where she was left.
    run(cmd(0, 0), 30);
    expect(sub.y).toBe(depth);
    p = run(cmd(0, 0, Buttons.Use), 1);
    expect(p.vehicle).toBe(sub.id);
    sim.dispose();
  });

  it('cannot be boarded from the surface while she is far below', () => {
    const { sim, sub, run } = atSea();
    run(cmd(0, 0), 30 * 10);
    run(cmd(0, 0, Buttons.Dive), 30 * 6);
    expect(subDepth(sub)).toBeGreaterThan(5);
    sim.setPlayer(2, { x: sub.x, y: SWIM_REST_Y, z: sub.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
    sim.applyInput(2, { seq: 1, ...cmd(0, 0, Buttons.Use) }, TICK_DT);
    expect(sim.players.get(2)!.vehicle).toBe(0);
    sim.dispose();
  });

  it('goes over the shipwreck, never through it', () => {
    const { sim, sub } = world();
    const over = subFloor(CITY.lands, DEEP_WRECK_SITE.x, DEEP_WRECK_SITE.z, 0);
    const beside = subFloor(CITY.lands, DEEP_WRECK_SITE.x + 80, DEEP_WRECK_SITE.z, 0);
    expect(over).toBeGreaterThan(beside + 3);
    expect(sub).toBeDefined();
    sim.dispose();
  });

  it('is clear of the surface\'s hulls once deep: SUB_DEEP puts her top under any keel', () => {
    expect(SUB_DEEP + SUB_FLOAT - SUB_HATCH.y).toBeGreaterThan(1.2);
  });
});
