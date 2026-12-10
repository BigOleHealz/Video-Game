import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { CITY_WITH_BASE } from './index';
import { BUS, BUS_SEATS, BUS_SPEC, isBus, isLandModel } from './bus';
import { carSpec, landShape } from './vehicle';
import { seatCount, seatPoint } from './seats';
import { VehicleModel } from './boat';
import { AIRPORT_BUSES } from './world/airport-car-park';

beforeAll(() => initPhysics());

describe('the airport bus', () => {
  it('is a modelled land vehicle with its own box, spec and twelve seats inside its body', () => {
    const v = { id: AIRPORT_BUSES[0]!.id, model: VehicleModel.Bus };
    expect(isBus(v)).toBe(true);
    expect(isLandModel(v)).toBe(true);
    expect(isLandModel({ model: VehicleModel.Paloma })).toBe(false);
    expect(carSpec(v)).toBe(BUS_SPEC);
    expect(landShape(v)).toBe(BUS);
    expect(seatCount(v)).toBe(12);
    const seen = new Set<string>();
    for (let s = 0; s < BUS_SEATS.length; s++) {
      const [x, y, z] = seatPoint(v, s).at;
      expect(Math.abs(x)).toBeLessThan(BUS.halfWidth - 0.3);
      expect(Math.abs(z)).toBeLessThan(BUS.halfLength - 0.5);
      expect(y).toBeLessThan(BUS.halfHeight * 2 - 1);
      seen.add(`${x},${z}`);
    }
    expect(seen.size).toBe(BUS_SEATS.length);
    // The driver sits at the front on the left.
    expect(BUS_SEATS[0]![0]).toBeLessThan(0);
    expect(BUS_SEATS[0]![2]).toBeLessThan(Math.min(...BUS_SEATS.slice(1).map((s) => s[2])));
  });

  it('can be boarded at its stand and driven out west onto the spur road, slower to pull away than a car', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    const b = AIRPORT_BUSES[0]!;
    // By the driver's door: the front left (nose west, so left is south).
    sim.setPlayer(1, { x: b.x - BUS.halfLength + 1.5, y: 0, z: b.z + BUS.halfWidth + 0.8, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, TICK_DT);
    expect(sim.players.get(1)!.vehicle).toBe(b.id);
    const bus = sim.vehicles.get(b.id)!;
    expect(bus.driver).toBe(1);
    const x0 = bus.x;
    for (let i = 0; i < 60; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    const after = sim.vehicles.get(b.id)!;
    expect(x0 - after.x).toBeGreaterThan(3);
    expect(after.speed).toBeGreaterThan(2);
    expect(after.speed).toBeLessThan(12);
    expect(Math.abs(after.z - b.z)).toBeLessThan(0.5);
  });
});
