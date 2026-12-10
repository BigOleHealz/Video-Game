import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { CITY_WITH_BASE } from './index';
import { BAG_SIZE, BAGGAGE_BED, BAGGAGE_LOAD, BAGGAGE_TRUCK, BAGGAGE_TRUCK_SEATS, BAGGAGE_TRUCK_SPEC, bagSlot, isBaggageTruck, shakeLoad, type BaggageLoad } from './baggage-truck';
import { isLandModel } from './bus';
import { carSpec, landShape } from './vehicle';
import { seatCount, seatPoint } from './seats';
import { VehicleModel } from './boat';
import { AIRPORT_BAGGAGE_TRUCKS } from './world/airport-ground-vehicles';
import { airportStatics } from './world/airport';
import { AIRPORT_BUSES } from './world/airport-car-park';
import { GATE_SHELTER, GATE_STAND } from './world/airport-terminal';

beforeAll(() => initPhysics());

const calm = (): BaggageLoad => ({ shake: 0, speed: 0, lateral: 0 });

/** Drives truck `id` with `inputs` (one per tick), shaking its load the way the server does; returns the bags lost. */
function drive(sim: Simulation, id: number, inputs: { moveX: number; moveZ: number; buttons?: number }[]): number {
  const load = calm();
  let seq = 100;
  let lost = 0;
  for (const i of inputs) {
    sim.applyInput(1, { seq: ++seq, moveX: i.moveX, moveZ: i.moveZ, yaw: 0, buttons: i.buttons ?? 0 }, TICK_DT);
    const v = sim.vehicles.get(id)!;
    const n = shakeLoad(load, v, TICK_DT);
    v.bags = (v.bags ?? 0) - n;
    lost += n;
  }
  return lost;
}

function board(): { sim: Simulation; id: number } {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.spawnVehicles();
  const t = AIRPORT_BAGGAGE_TRUCKS[0]!;
  // Nose south: the driver's (left) side is east.
  sim.setPlayer(1, { x: t.x + BAGGAGE_TRUCK.halfWidth + 0.7, y: 0, z: t.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.applyInput(1, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, TICK_DT);
  expect(sim.players.get(1)!.vehicle).toBe(t.id);
  return { sim, id: t.id };
}

const ticks = (seconds: number, input: { moveX: number; moveZ: number; buttons?: number }) => Array.from({ length: Math.round(seconds / TICK_DT) }, () => input);

describe('the baggage truck', () => {
  it('is a small two-seat land vehicle with its own box and spec', () => {
    const v = { id: AIRPORT_BAGGAGE_TRUCKS[0]!.id, model: VehicleModel.BaggageTruck };
    expect(isBaggageTruck(v)).toBe(true);
    expect(isLandModel(v)).toBe(true);
    expect(carSpec(v)).toBe(BAGGAGE_TRUCK_SPEC);
    expect(landShape(v)).toBe(BAGGAGE_TRUCK);
    expect(seatCount(v)).toBe(2);
    expect(seatPoint(v, 1).at).toEqual(BAGGAGE_TRUCK_SEATS[1]);
  });

  it('stacks a full load on its bed, every bag apart and inside the bed', () => {
    expect(BAGGAGE_LOAD).toBe(12);
    const slots = Array.from({ length: BAGGAGE_LOAD }, (_, i) => bagSlot(i));
    for (const s of slots) {
      expect(Math.abs(s.x) + BAG_SIZE.width / 2).toBeLessThanOrEqual(BAGGAGE_BED.half + 1e-6);
      expect(s.z - BAG_SIZE.length / 2).toBeGreaterThanOrEqual(BAGGAGE_BED.front - 0.05);
      expect(s.z + BAG_SIZE.length / 2).toBeLessThanOrEqual(BAGGAGE_BED.back + 0.05);
      expect(s.z + BAG_SIZE.length / 2).toBeLessThanOrEqual(BAGGAGE_TRUCK.halfLength);
      expect(s.y - BAG_SIZE.height / 2).toBeGreaterThanOrEqual(BAGGAGE_BED.top - 1e-6);
    }
    for (let a = 0; a < slots.length; a++) {
      for (let b = a + 1; b < slots.length; b++) {
        const [p, q] = [slots[a]!, slots[b]!];
        const apart = Math.abs(p.x - q.x) >= BAG_SIZE.width - 0.08 || Math.abs(p.z - q.z) >= BAG_SIZE.length - 0.05 || Math.abs(p.y - q.y) >= BAG_SIZE.height - 1e-6;
        expect(apart, `bags ${a} and ${b}`).toBe(true);
      }
    }
    // The top layer goes first: the last bags are the upper ones.
    expect(bagSlot(BAGGAGE_LOAD - 1).y).toBeGreaterThan(bagSlot(0).y);
  });

  it('waits loaded on the gate stand, nose south, clear of the shelter and the parked service vehicles', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    expect(AIRPORT_BAGGAGE_TRUCKS.map((t) => t.id)).toEqual([AIRPORT_BUSES.at(-1)!.id + 1, AIRPORT_BUSES.at(-1)!.id + 2]);
    expect(AIRPORT_BAGGAGE_TRUCKS.at(-1)!.id).toBeLessThan(40);
    for (const t of AIRPORT_BAGGAGE_TRUCKS) {
      const v = sim.vehicles.get(t.id)!;
      expect(v.model).toBe(VehicleModel.BaggageTruck);
      expect(v.bags).toBe(BAGGAGE_LOAD);
      expect(-Math.cos(v.yaw)).toBeCloseTo(1, 6);
      expect(t.z - BAGGAGE_TRUCK.halfLength).toBeGreaterThan(GATE_SHELTER.south);
      expect(t.x).toBeGreaterThan(GATE_STAND.west + 2);
      expect(t.x).toBeLessThan(GATE_STAND.east - 2);
      // Clear of every solid on the airport (its buildings, fence, masts and the parked aircraft and equipment).
      for (const s of airportStatics()) {
        // (Overhead, like the boarding shelter's canopy, it drives under.)
        if (s.y - s.hy > BAGGAGE_TRUCK.halfHeight * 2) continue;
        const clear = Math.abs(s.x - t.x) > s.hx + BAGGAGE_TRUCK.halfWidth + 0.5 || Math.abs(s.z - t.z) > s.hz + BAGGAGE_TRUCK.halfLength + 0.5;
        expect(clear).toBe(true);
      }
      expect(sim.respawnVehicle(t.id)!.bags).toBe(BAGGAGE_LOAD);
    }
  });

  it('keeps its load through a steady drive: pulling away flat out, a gentle bend and stopping on the brakes', () => {
    const { sim, id } = board();
    const lost = drive(sim, id, [...ticks(3, { moveX: 0, moveZ: -1 }), ...ticks(1.5, { moveX: 0.3, moveZ: -1 }), ...ticks(2.5, { moveX: 0, moveZ: 1 })]);
    const v = sim.vehicles.get(id)!;
    expect(Math.abs(v.speed)).toBeLessThan(1.5);
    expect(lost).toBe(0);
    expect(v.bags).toBe(BAGGAGE_LOAD);
  });

  it('sheds bags when thrown about: flat out, then swerving hard left and right', () => {
    const { sim, id } = board();
    const swerve = [...ticks(0.6, { moveX: -1, moveZ: -1 }), ...ticks(0.6, { moveX: 1, moveZ: -1 })];
    const lost = drive(sim, id, [...ticks(3, { moveX: 0, moveZ: -1 }), ...swerve, ...swerve, ...swerve]);
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(BAGGAGE_LOAD);
    expect(sim.vehicles.get(id)!.bags).toBe(BAGGAGE_LOAD - lost);
  });

  it('loses bags in a crash, and the whole load when wrecked; an empty bed loses nothing more', () => {
    const load = calm();
    const v = { bags: 12, speed: 10, lateral: 0, spin: 0, pitch: 0, roll: 0 };
    shakeLoad(load, v, TICK_DT);
    // Into a wall: 10 m/s to rest in one tick.
    expect(shakeLoad(load, { ...v, speed: 0 }, TICK_DT)).toBeGreaterThanOrEqual(2);
    expect(shakeLoad(calm(), { ...v, wrecked: true }, TICK_DT)).toBe(12);
    expect(shakeLoad(calm(), { ...v, bags: 0, speed: 0 }, TICK_DT)).toBe(0);
    // Tipped well over, the load slides off within a second or so.
    const tipped = calm();
    let gone = 0;
    for (let i = 0; i < 45; i++) gone += shakeLoad(tipped, { ...v, speed: 0, roll: 0.5 }, TICK_DT);
    expect(gone).toBeGreaterThanOrEqual(2);
  });
});
