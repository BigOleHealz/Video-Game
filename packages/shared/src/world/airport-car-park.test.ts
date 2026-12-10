import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY, CITY_WITH_BASE, isBus, MOTOR_POOL_VEHICLES, palmTrees, Simulation, VehicleModel } from '../index';
import { TERMINAL } from './airport-terminal';
import { AIRPORT_BUSES, AIRPORT_PARKED_CARS, airportCarParkStatics, CAR_BAY, CAR_PARK, carBayCentre, GARDEN_BED, gardenHedge, SHUTTLE_BUS, TERMINAL_PLANTERS } from './airport-car-park';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;
const P = CAR_PARK;

describe('the airport car park', () => {
  it('fills the block inside the forecourt loop, clear of every road, lamp and palm', () => {
    for (const r of layout.roads) {
      const [w, e, n, s] = r.axis === 'ew' ? [r.from, r.to, r.at - r.width / 2, r.at + r.width / 2] : [r.at - r.width / 2, r.at + r.width / 2, r.from, r.to];
      expect(e < P.west - 2.5 || w > P.east + 2.5 || s < P.north - 2.5 || n > P.south + 2.5, `road at ${r.at}`).toBe(true);
    }
    const inPark = (x: number, z: number, pad: number) => x > P.west - pad && x < P.east + pad && z > P.north - pad && z < P.south + pad;
    for (const l of layout.lamps) expect(inPark(l.x, l.z, 0.8), `lamp ${l.x},${l.z}`).toBe(false);
    for (const p of palmTrees(layout)) expect(inPark(p.x, p.z, 0.8), `palm ${p.x},${p.z}`).toBe(false);
    for (const p of TERMINAL_PLANTERS) {
      expect(p.x0).toBeGreaterThan(TERMINAL.east);
      for (const l of layout.lamps) expect(l.x > p.x0 - 0.5 && l.x < p.x1 + 0.5 && l.z > p.z0 - 0.5 && l.z < p.z1 + 0.5).toBe(false);
      for (const t of palmTrees(layout)) expect(t.x > p.x0 - 0.8 && t.x < p.x1 + 0.8 && t.z > p.z0 - 0.8 && t.z < p.z1 + 0.8).toBe(false);
    }
  });

  it('parks its cars in bays with ids of their own, so every other vehicle keeps the id it had', () => {
    // The layout's own list is untouched: the city's three, then the motor pool's.
    expect(layout.vehicles).toEqual([...CITY.vehicles, ...MOTOR_POOL_VEHICLES]);
    const sim = new Simulation(layout);
    sim.spawnVehicles();
    for (const c of AIRPORT_PARKED_CARS) {
      expect(c.id).toBeGreaterThan(layout.vehicles.length);
      expect(c.id).toBeLessThan(40);
      const v = sim.vehicles.get(c.id)!;
      expect([v.x, v.z]).toEqual([c.x, c.z]);
      expect(sim.respawnVehicle(c.id)).toBeDefined();
    }
    // A car a server parks next (an e2e room's CAR_AT) still gets the first id after the layout's.
    expect(sim.parkVehicle({ x: 0, z: 0, yaw: 0 })).toBe(layout.vehicles.length + 1);
    const bays = Array.from({ length: CAR_BAY.count }, (_, i) => carBayCentre(i));
    expect(bays.at(-1)!.x + CAR_BAY.width / 2).toBeLessThan(GARDEN_BED.west - 1);
    for (const c of AIRPORT_PARKED_CARS) {
      expect(bays.some((b) => b.x === c.x && b.z === c.z)).toBe(true);
      // Clear of every solid by more than a car's half-size (2.4 x 1.0 m).
      for (const s of airportCarParkStatics()) expect(Math.abs(c.x - s.x) < s.hx + 1.1 && Math.abs(c.z - s.z) < s.hz + 2.5, `car ${c.x} against ${s.x},${s.z}`).toBe(false);
    }
  });

  it('has two shuttle buses nose to tail in the bus lane, inside the block and apart: real buses, driven off and back', () => {
    expect(AIRPORT_BUSES.length).toBe(2);
    const box = (b: (typeof AIRPORT_BUSES)[number]) => ({ x: b.x, z: b.z, hx: SHUTTLE_BUS.length / 2, hz: SHUTTLE_BUS.width / 2 });
    const [a, b] = AIRPORT_BUSES.map(box);
    expect(b!.x - b!.hx - (a!.x + a!.hx)).toBeGreaterThan(1);
    for (const s of AIRPORT_BUSES.map(box)) {
      expect(s.x - s.hx).toBeGreaterThan(P.west);
      expect(s.x + s.hx).toBeLessThan(GARDEN_BED.west - 0.5);
      expect(s.z + s.hz).toBeLessThan(P.south);
      expect(s.z - s.hz).toBeGreaterThan(P.north + CAR_BAY.depth + 2.5);
    }
    // Their ids follow the parked cars', below the showroom's turntable cars (40, 41).
    expect(AIRPORT_BUSES.map((x) => x.id)).toEqual([AIRPORT_PARKED_CARS.at(-1)!.id + 1, AIRPORT_PARKED_CARS.at(-1)!.id + 2]);
    expect(AIRPORT_BUSES.at(-1)!.id).toBeLessThan(40);
    const sim = new Simulation(layout);
    sim.spawnVehicles();
    for (const x of AIRPORT_BUSES) {
      const v = sim.vehicles.get(x.id)!;
      expect(v.model).toBe(VehicleModel.Bus);
      expect(isBus(v)).toBe(true);
      expect(v.x).toBeCloseTo(x.x, 3);
      // Nose west, to the spur road.
      expect(-Math.sin(v.yaw)).toBeCloseTo(-1, 6);
      expect(sim.respawnVehicle(x.id)!.model).toBe(VehicleModel.Bus);
    }
    // Their ids follow the parked cars', below the showroom's turntable cars (40, 41).
    expect(AIRPORT_BUSES.map((x) => x.id)).toEqual([AIRPORT_PARKED_CARS.at(-1)!.id + 1, AIRPORT_PARKED_CARS.at(-1)!.id + 2]);
    expect(AIRPORT_BUSES.at(-1)!.id).toBeLessThan(40);
  });

  it('is solid where it should be: the hedge has a gate', () => {
    const physics = new PhysicsWorld(layout);
    let at = { x: 0, y: 0, z: 0 };
    expect(gardenHedge().length).toBe(5);
    // In by the gate from the west to the middle of the bed.
    const mid = (GARDEN_BED.north + GARDEN_BED.south) / 2;
    physics.addCharacter(3, GARDEN_BED.west - 2, 1, mid);
    for (let i = 0; i < 60; i++) at = physics.moveCharacter(3, 0.1, 0);
    expect(at.x).toBeGreaterThan(GARDEN_BED.west + 3);
  });
});
