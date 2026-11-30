import { beforeAll, describe, expect, it } from 'vitest';
import { CAR_BAIL_CARRY, CAR_BAIL_MAX_DAMAGE, CAR_BAIL_MAX_SLIDE, CAR_BAIL_SPEED, bailDamage, bailVelocity, carVelocity } from './bail';
import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation, type SimPlayer } from './sim';
import { MAINLAND } from './world/mainland';

beforeAll(() => initPhysics());

describe('bailVelocity', () => {
  it('steps out of a slow car', () => {
    expect(bailVelocity({ yaw: 0, speed: CAR_BAIL_SPEED - 0.1, lateral: 0 })).toBeNull();
  });

  it('carries part of the car velocity, forward and sideways, out of the door', () => {
    // Facing -X (yaw pi/2), 10 m/s forward and 2 m/s sliding to its right (-Z).
    const car = carVelocity({ yaw: Math.PI / 2, speed: 10, lateral: 2 });
    expect(car.vx).toBeCloseTo(-10, 6);
    expect(car.vz).toBeCloseTo(-2, 6);
    const b = bailVelocity({ yaw: Math.PI / 2, speed: 10, lateral: 2 })!;
    expect(b.speed).toBeCloseTo(Math.hypot(10, 2), 6);
    expect(b.vx).toBeCloseTo(-10 * CAR_BAIL_CARRY, 5);
    expect(b.vz).toBeCloseTo(-2 * CAR_BAIL_CARRY, 5);
  });

  it('caps the slide for a fast car', () => {
    const b = bailVelocity({ yaw: 0, speed: 50, lateral: 0 })!;
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(CAR_BAIL_MAX_SLIDE, 4);
    expect(b.vz).toBeLessThan(0);
  });

  it('hurts more the faster the car, up to a cap', () => {
    expect(bailDamage(CAR_BAIL_SPEED)).toBe(0);
    expect(bailDamage(20)).toBeGreaterThan(bailDamage(12));
    expect(bailDamage(80)).toBe(CAR_BAIL_MAX_DAMAGE);
  });
});

describe('bailing out in the simulation', () => {
  const start = (): SimPlayer => ({ x: MAINLAND.spawn.x, y: 0, z: MAINLAND.spawn.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const car = MAINLAND.vehicles[0]!;
  const yaw = Math.atan2(-(car.x - MAINLAND.spawn.x), -(car.z - MAINLAND.spawn.z));

  /** Walk to the car, get in, floor it for `drive` ticks, then press use. */
  function inputs(drive: number): InputCommand[] {
    const out: InputCommand[] = [];
    let seq = 0;
    for (let i = 0; i < 60; i++) out.push({ seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 });
    out.push({ seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: Buttons.Use });
    for (let i = 0; i < drive; i++) out.push({ seq: ++seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });
    out.push({ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
    for (let i = 0; i < 20; i++) out.push({ seq: ++seq, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 });
    return out;
  }

  it('throws a driver out of a fast car down and sliding, and tells the server how fast', () => {
    const sim = new Simulation(MAINLAND);
    sim.spawnVehicles();
    sim.setPlayer(1, start());
    const bails: number[] = [];
    sim.onBail = (_id, speed) => bails.push(speed);
    const list = inputs(45);
    let exitSpeed = 0;
    for (const input of list) {
      const before = sim.players.get(1)!.vehicle;
      if (before) exitSpeed = Math.abs(sim.vehicles.get(before)!.speed);
      sim.applyInput(1, input, TICK_DT);
      if (before && !sim.players.get(1)!.vehicle) break;
    }
    const p = sim.players.get(1)!;
    expect(exitSpeed).toBeGreaterThan(CAR_BAIL_SPEED);
    expect(p.vehicle).toBe(0);
    expect(p.down).toBe(true);
    expect(bails).toHaveLength(1);
    expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(CAR_BAIL_SPEED * CAR_BAIL_CARRY * 0.9);
    // The slide carries them on along the road and slows to a stop; the stick does nothing while down.
    const at = { x: p.x, z: p.z };
    for (let i = 0; i < 60; i++) sim.applyInput(1, { seq: 999 + i, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    expect(Math.hypot(p.x - at.x, p.z - at.z)).toBeGreaterThan(1.5);
    expect(Math.hypot(p.vx, p.vz)).toBe(0);
  });

  it('steps out of a car at a crawl on their feet', () => {
    const sim = new Simulation(MAINLAND);
    sim.spawnVehicles();
    sim.setPlayer(1, start());
    let bailed = false;
    sim.onBail = () => (bailed = true);
    for (const input of inputs(3)) sim.applyInput(1, input, TICK_DT);
    expect(sim.players.get(1)!.vehicle).toBe(0);
    expect(sim.players.get(1)!.down).toBeFalsy();
    expect(bailed).toBe(false);
  });

  it('is predicted in step with the server: no correction when the bail lands', () => {
    const server = new Simulation(MAINLAND);
    const client = new Simulation(MAINLAND);
    server.spawnVehicles();
    server.setPlayer(1, start());
    const predictor = new Predictor(client, 1);
    // The wire always carries `down` (a snapshot from before the bail says false), so the copy does too.
    const sync = (ack: number) => predictor.reconcile({ ...server.players.get(1)!, down: !!server.players.get(1)!.down }, [...server.vehicles.values()].map((v) => ({ ...v })), ack);
    sync(0);
    const list = inputs(45);
    for (const [i, input] of list.entries()) {
      predictor.apply(input);
      if (i >= 4) {
        server.applyInput(1, list[i - 4]!, TICK_DT);
        sync(list[i - 4]!.seq);
        expect(predictor.visual.x).toBeCloseTo(predictor.state!.x, 5);
        expect(predictor.visual.z).toBeCloseTo(predictor.state!.z, 5);
      }
    }
    expect(server.players.get(1)!.down).toBe(true);
  });
});
