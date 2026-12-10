import { beforeAll, describe, expect, it } from 'vitest';
import { AIRPORT_BAGGAGE_TRUCKS, BAGGAGE_LOAD, CITY_WITH_BASE, initPhysics, Simulation } from '@game/shared';
import { BaggageLoads, RELOAD_TICKS } from './baggage';

beforeAll(() => initPhysics());

describe('the baggage trucks\' loads', () => {
  it('drops bags from a truck shaken hard, and loads it again once it has stood at its stand a while', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    const loads = new BaggageLoads(sim);
    const t = AIRPORT_BAGGAGE_TRUCKS[1]!;
    const v = sim.vehicles.get(t.id)!;
    loads.step();
    // A hard knock: 9 m/s to rest in a tick (a crash), at the stand.
    v.speed = 9;
    loads.step();
    v.speed = 0;
    loads.step();
    const left = v.bags!;
    expect(left).toBeLessThan(BAGGAGE_LOAD);
    expect(left).toBeGreaterThan(0);
    // The other truck, untouched, keeps its load.
    expect(sim.vehicles.get(AIRPORT_BAGGAGE_TRUCKS[0]!.id)!.bags).toBe(BAGGAGE_LOAD);
    for (let i = 0; i < RELOAD_TICKS - 2; i++) loads.step();
    expect(v.bags).toBe(left);
    for (let i = 0; i < 3; i++) loads.step();
    expect(v.bags).toBe(BAGGAGE_LOAD);
  });

  it('does not reload a truck left away from its stand, or one with a driver', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    const loads = new BaggageLoads(sim);
    const [a, b] = AIRPORT_BAGGAGE_TRUCKS.map((t) => sim.vehicles.get(t.id)!);
    a!.bags = 4;
    a!.x += 10;
    b!.bags = 5;
    b!.driver = 99;
    for (let i = 0; i < RELOAD_TICKS * 2; i++) loads.step();
    expect(a!.bags).toBe(4);
    expect(b!.bags).toBe(5);
    loads.dispose();
  });
});
