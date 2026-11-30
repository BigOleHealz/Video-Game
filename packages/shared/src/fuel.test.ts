import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { FUEL_SITES, FUEL_STATICS, fuelOf, fuelSiteAt, fuelTenths, PELICAN_PUMPS, PUMP_ISLANDS_X, stepFuel } from './fuel';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { CHEETAH, createVehicle, stepVehicle, type VehicleState } from './vehicle';
import { CITY } from './world/city';
import { MAINLAND } from './world/mainland';

beforeAll(() => initPhysics());

const ticks = (seconds: number) => Math.round(seconds / TICK_DT);

/** A sim with player 1 at the wheel of car `v`; `step` drives one tick. */
function driven(v: VehicleState, layout = CITY) {
  const sim = new Simulation(layout);
  v.driver = 1;
  sim.setVehicle(v);
  sim.setPlayer(1, { x: v.x, y: 0, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id });
  const step = (throttle: number) => sim.applyInput(1, { seq: 0, moveX: 0, moveZ: -throttle, yaw: 0, buttons: 0 }, TICK_DT);
  return { sim, step, car: () => sim.vehicles.get(v.id)! };
}

describe('fuel (the old vehicle-fuel.js rules)', () => {
  it('burns 1.6% in ten seconds at cruise, and less idling', () => {
    const v = { ...createVehicle(1, 0, 0, 0), speed: 12 };
    for (let i = 0; i < ticks(10); i++) stepFuel(v, 0, TICK_DT);
    expect(fuelOf(v)).toBeCloseTo(98.4, 5);
    const idle = createVehicle(2, 0, 0, 0);
    for (let i = 0; i < ticks(10); i++) stepFuel(idle, 0, TICK_DT);
    expect(fuelOf(idle)).toBeCloseTo(100 - 0.16 * 0.14 * 10, 5);
  });

  it('burns only in the driven car: a parked car keeps its tank', () => {
    const { sim, step } = driven(createVehicle(1, 0, 40, 0), MAINLAND);
    const parked = createVehicle(2, 10, 40, 0);
    sim.setVehicle(parked);
    for (let i = 0; i < ticks(5); i++) {
      step(1);
      sim.stepUnoccupied(TICK_DT);
    }
    expect(fuelOf(sim.vehicles.get(1)!)).toBeLessThan(100);
    expect(sim.vehicles.get(2)!.fuel).toBeUndefined();
  });

  it('an empty car rolls to a stop and won\'t pull away, but still brakes', () => {
    const empty = { ...createVehicle(1, 0, 0, 0), fuel: 0 };
    for (let i = 0; i < ticks(2); i++) stepVehicle(empty, { throttle: 1, steer: 0 }, TICK_DT);
    expect(empty.speed).toBe(0);
    const rolling = { ...createVehicle(2, 0, 0, 0), speed: 20, fuel: 0 };
    const coasting = { ...rolling, id: 3 };
    for (let i = 0; i < ticks(1); i++) {
      stepVehicle(rolling, { throttle: 1, steer: 0 }, TICK_DT);
      stepVehicle(coasting, { throttle: 0, steer: 0 }, TICK_DT);
    }
    expect(rolling.speed).toBeCloseTo(coasting.speed, 6);
    const braking = { ...createVehicle(4, 0, 0, 0), speed: 20, fuel: 0 };
    for (let i = 0; i < ticks(1); i++) stepVehicle(braking, { throttle: -1, steer: 0 }, TICK_DT);
    expect(braking.speed).toBeLessThan(rolling.speed - 5);
  });

  it('running dry mid-drive cuts the drive', () => {
    const { step, car } = driven({ ...createVehicle(1, 0, 40, 0), fuel: 0.05 }, MAINLAND);
    for (let i = 0; i < ticks(3); i++) step(1);
    expect(car().fuel).toBe(0);
    const speed = car().speed;
    for (let i = 0; i < ticks(1); i++) step(1);
    expect(car().speed).toBeLessThan(speed);
  });

  it('fills a car stopped at Pelican Fuel at 5% a second with nobody pressing anything, and only there', () => {
    const site = FUEL_SITES[0]!;
    const { step, car } = driven({ ...createVehicle(1, site.x, site.z, 0), fuel: 0 });
    for (let i = 0; i < ticks(1); i++) step(0);
    expect(fuelOf(car())).toBeCloseTo(5, 5);
    for (let i = 0; i < ticks(20); i++) step(0);
    expect(car().fuel).toBeUndefined(); // full
    // Rolling past the pump doesn't fill.
    const moving = { ...createVehicle(2, site.x, site.z, 0), fuel: 10, speed: 3 };
    expect(fuelSiteAt(moving)).toBeNull();
    // Nor does stopping across the street.
    expect(fuelSiteAt({ ...createVehicle(3, site.x, site.z - site.radius - 1, 0) })).toBeNull();
    // A wreck on the forecourt doesn't.
    expect(fuelSiteAt({ ...createVehicle(4, site.x, site.z, 0), wrecked: true })).toBeNull();
  });

  it('the pump sits on Harbor Key\'s forecourt, clear of the shop, with room to pull in between the islands', () => {
    const shop = CITY.buildings.find((b) => b.kind === 'fuel')!;
    expect(PELICAN_PUMPS.x - FUEL_SITES[0]!.radius).toBeGreaterThan(shop.x + shop.w / 2 - 1);
    const gap = PUMP_ISLANDS_X[1] - PUMP_ISLANDS_X[0] - 2 * FUEL_STATICS[0]!.hx;
    expect(gap).toBeGreaterThan(2 * CHEETAH.halfWidth + 3);
    const sim = new Simulation(CITY);
    sim.setVehicle(createVehicle(9, 0, 40, 0));
    // The islands block a car; the lane between them is clear.
    expect(sim.physics.boxBlocked(9, PUMP_ISLANDS_X[0], PELICAN_PUMPS.z, 0)).toBe(true);
    expect(sim.physics.boxBlocked(9, PELICAN_PUMPS.x, PELICAN_PUMPS.z, 0)).toBe(false);
  });

  it('sends tenths, rounded up so a nearly empty tank never reads empty', () => {
    expect(fuelTenths({})).toBe(1000);
    expect(fuelTenths({ fuel: 37.43 })).toBe(375);
    expect(fuelTenths({ fuel: 0.01 })).toBe(1);
    expect(fuelTenths({ fuel: 0 })).toBe(0);
  });
});
