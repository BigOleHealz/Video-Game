import { beforeAll, describe, expect, it } from 'vitest';
import { CHEETAH, createVehicle, stepVehicle, tumbleBody, vehicleActive, type VehicleHooks, type VehicleState } from './vehicle';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { MAINLAND } from './world/mainland';
import { lowestPoint, offWheels, throwVehicle, tumbleResting, tumbling, BODY_PIVOT } from './tumble';
import { TICK_DT } from './constants';

beforeAll(() => initPhysics());

let sim: Simulation;
/** A car of the mainland's on an open street (avenue 32, south of 810 Brickell), facing `yaw`. */
function car(yaw = 0, x = 32, z = 60): VehicleState {
  sim ??= new Simulation(MAINLAND);
  sim.removeVehicle(1);
  sim.setVehicle(createVehicle(1, x, z, yaw));
  return sim.vehicles.get(1)!;
}

/** Steps an empty car until it settles (or `ticks` run out); returns the highest it got. */
function settle(v: VehicleState, ticks = 600, trace?: string[], hooks?: VehicleHooks): { top: number; ticks: number } {
  let top = v.y;
  for (let i = 0; i < ticks; i++) {
    stepVehicle(v, { throttle: 0, steer: 0 }, TICK_DT, sim.physics, hooks);
    top = Math.max(top, v.y);
    trace?.push(`${i} y=${v.y.toFixed(2)} x=${v.x.toFixed(2)} z=${v.z.toFixed(2)} p=${v.pitch.toFixed(2)} r=${v.roll.toFixed(2)} pr=${v.pitchRate.toFixed(2)} rr=${v.rollRate.toFixed(2)} spin=${v.spin.toFixed(2)}`);
    if (!vehicleActive(v)) return { top, ticks: i };
  }
  return { top, ticks };
}

/** A blast's throw as the server's shove makes it: speed away and up, struck at the box's nearest point. */
function blastFromLeft(v: VehicleState, push: number, lift: number): void {
  const body = tumbleBody(v);
  throwVehicle(v, body, -body.mass * push, body.mass * lift, 0, -body.halfWidth, -0.2, 0, 0.32);
}

describe('tumble', () => {
  it('a blast beside a car throws it away from the blast and rolls it over', () => {
    // Facing -Z, so its right is +X; the blast is on its left (-X).
    const v = car(0);
    const body = tumbleBody(v);
    throwVehicle(v, body, body.mass * 9, body.mass * 8, 0, -body.halfWidth, -0.2, 0, 0.32);
    expect(tumbling(v)).toBe(true);
    const { top } = settle(v);
    expect(top).toBeGreaterThan(1);
    // Thrown several metres to the right, and rolled (roof to the right first): on its roof or side.
    expect(v.x - 32).toBeGreaterThan(3);
    expect(Math.abs(v.z - 60)).toBeLessThan(0.5);
    expect(offWheels(v)).toBe(true);
    expect(Math.abs(v.roll)).toBeGreaterThan(1.4);
    expect(tumbleResting(v)).toBe(true);
    // Lying exactly on the face, the lowest point on the ground.
    expect(v.y + BODY_PIVOT + lowestPoint(body, v.pitch, v.roll)).toBeCloseTo(0, 3);
  });

  it('a blast off the nose flips the car end over end', () => {
    const v = car(0);
    const body = tumbleBody(v);
    // In front of the bumper (-Z), low: push back (+Z) and up, struck at the nose.
    throwVehicle(v, body, 0, body.mass * 9, body.mass * 8, 0, -0.3, -body.halfLength, 0.32);
    const trace: string[] = [];
    settle(v, 600, trace);
    expect(v.z - 60).toBeGreaterThan(3);
    expect(Math.abs(Math.abs(v.pitch) - Math.PI / 2) < 0.01 || Math.cos(v.pitch) < 0 || Math.cos(v.roll) < 0.1, trace.join('\n')).toBe(true);
  });

  it('kicked up by its tail, it runs on over its front tyres instead of digging its nose in', () => {
    const v = car(0);
    const body = tumbleBody(v);
    // Behind the rear bumper (+Z), low: push forward (-Z) and up, struck at the tail.
    throwVehicle(v, body, 0, body.mass * 6, -body.mass * 7, 0, 0.1, body.halfLength, 0.32);
    const trace: string[] = [];
    settle(v, 600, trace);
    // Up on its nose for a moment, then back on its wheels, well up the road (the old corner friction stopped it dead
    // about a metre and a half on).
    expect(v.z - 60, trace.join('\n')).toBeLessThan(-6);
    expect(offWheels(v)).toBe(false);
  });

  it('a gentle lift comes back down on its wheels and drives again', () => {
    const v = car(0);
    const body = tumbleBody(v);
    throwVehicle(v, body, 0, body.mass * 4, 0, 0, -BODY_PIVOT, 0, 0.32);
    settle(v, 120);
    expect(tumbling(v)).toBe(false);
    expect(v.vy).toBeUndefined();
    expect(v.y).toBe(sim.physics.carGround(v.x, v.z).y);
    // Back under its own power.
    for (let i = 0; i < 60; i++) stepVehicle(v, { throttle: 1, steer: 0 }, TICK_DT);
    expect(v.speed).toBeGreaterThan(5);
  });

  it('a car on its roof ignores the pedals and costs nothing to step', () => {
    const v = car(0);
    blastFromLeft(v, 9, 8);
    settle(v);
    expect(tumbleResting(v)).toBe(true);
    const before = { ...v };
    stepVehicle(v, { throttle: 1, steer: 1 }, TICK_DT);
    expect(v).toEqual(before);
    expect(vehicleActive(v)).toBe(false);
  });

  it('a car turning fast through level in the air keeps tumbling', () => {
    const v = car(0);
    Object.assign(v, { y: 3, vy: 2, roll: 0.01, rollRate: 6 });
    expect(tumbling(v)).toBe(true);
    stepVehicle(v, { throttle: 0, steer: 0 }, TICK_DT);
    expect(v.rollRate).toBeCloseTo(6, 5);
    expect(v.roll).toBeGreaterThan(0.15);
  });

  it('a car thrown at a building hits its wall, dented and damaged, and never goes through', () => {
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-810')!;
    const wall = tower.x + tower.w / 2;
    // Six metres east of the tower's east face, the blast east of the car: thrown west into the wall.
    const v = car(0, wall + 6, tower.z);
    const body = tumbleBody(v);
    throwVehicle(v, body, -body.mass * 13, body.mass * 9, 0, body.halfWidth, -0.2, 0, 0.32);
    const crashes: number[] = [];
    let xmin = Infinity;
    for (let i = 0; i < 300 && vehicleActive(v); i++) {
      stepVehicle(v, { throttle: 0, steer: 0 }, TICK_DT, sim.physics, { crash: (_, incoming) => crashes.push(incoming) });
      xmin = Math.min(xmin, v.x);
    }
    expect(Math.max(...crashes)).toBeGreaterThan(5);
    expect(xmin - CHEETAH.halfWidth).toBeGreaterThan(wall - 0.1);
  });

  it('a thrown car flies over a car parked in its way', () => {
    const v = car(0, 32, 60);
    sim.removeVehicle(2);
    sim.setVehicle(createVehicle(2, 36, 60, 0));
    const body = tumbleBody(v);
    // Straight up hard and across (no turning): it clears the other car's roof.
    throwVehicle(v, body, body.mass * 9, body.mass * 12, 0, 0, -BODY_PIVOT, 0, 0);
    let bumped = false;
    for (let i = 0; i < 22; i++) stepVehicle(v, { throttle: 0, steer: 0 }, TICK_DT, sim.physics, { vehicle: (id) => sim.vehicles.get(id), bump: () => (bumped = true) });
    expect(bumped).toBe(false);
    expect(v.x).toBeGreaterThan(38);
    sim.removeVehicle(2);
  });

  it('is deterministic', () => {
    const run = () => {
      const v = car(0.7);
      blastFromLeft(v, 10, 9);
      settle(v);
      return { ...v };
    };
    expect(run()).toEqual(run());
  });
});
