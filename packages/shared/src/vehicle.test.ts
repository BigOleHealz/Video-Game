import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { CHEETAH, coastSpeed, createVehicle, stepVehicle } from './vehicle';
import { MAINLAND } from './world/mainland';

beforeAll(() => initPhysics());

const drive = (ticks: number, throttle: number, steer = 0, v = createVehicle(1, 0, 0, 0)) => {
  for (let i = 0; i < ticks; i++) stepVehicle(v, throttle, steer, TICK_DT);
  return v;
};

describe('vehicle handling (ported Cheetah tuning)', () => {
  it('accelerates forward (-Z at yaw 0) and tops out at max speed', () => {
    const v = drive(30 * 20, 1);
    expect(v.speed).toBeCloseTo(CHEETAH.maxSpeed, 1);
    expect(v.z).toBeLessThan(-100);
    expect(Math.abs(v.x)).toBeLessThan(1e-6);
  });

  it('reaches 100 km/h in a supercar-ish time', () => {
    const v = createVehicle(1, 0, 0, 0);
    let ticks = 0;
    while (v.speed < 27.8 && ticks < 600) {
      stepVehicle(v, 1, 0, TICK_DT);
      ticks++;
    }
    expect(ticks * TICK_DT).toBeGreaterThan(2);
    expect(ticks * TICK_DT).toBeLessThan(6);
  });

  it('brakes to a stop before reversing', () => {
    const v = drive(60, 1);
    let ticks = 0;
    while (v.speed > 0 && ticks < 300) {
      stepVehicle(v, -1, 0, TICK_DT);
      ticks++;
    }
    expect(v.speed).toBe(0);
    stepVehicle(v, -1, 0, TICK_DT);
    expect(v.speed).toBe(0);
    drive(30, -1, 0, v);
    expect(v.speed).toBeLessThan(0);
    expect(v.speed).toBeGreaterThanOrEqual(-CHEETAH.reverseSpeed);
  });

  it('steers right with positive steer', () => {
    const v = drive(30, 1);
    drive(30, 1, 1, v);
    expect(v.x).toBeGreaterThan(0.5);
    expect(v.yaw).toBeLessThan(0);
  });

  it('coasts to a stop', () => {
    let s = 20;
    for (let i = 0; i < 30 * 60; i++) s = coastSpeed(s, TICK_DT);
    expect(s).toBe(0);
  });

  it('stops at a building instead of driving through it', () => {
    const sim = new Simulation(MAINLAND);
    // Aim the car west from avenue 32, straight at 810 Brickell's east face.
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-810')!;
    const wall = tower.x + tower.w / 2;
    const v = createVehicle(9, 32, tower.z, Math.PI / 2);
    sim.setVehicle(v);
    const car = sim.vehicles.get(9)!;
    for (let i = 0; i < 30 * 5; i++) stepVehicle(car, 1, 0, TICK_DT, sim.physics);
    expect(car.x - CHEETAH.halfLength).toBeGreaterThanOrEqual(wall - 0.05);
    expect(car.x).toBeLessThan(wall + 5);
  });

  it('is deterministic', () => {
    const a = drive(200, 1, 0.4);
    const b = drive(200, 1, 0.4);
    expect(a).toEqual(b);
  });
});
