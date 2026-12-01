import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { PLAYER_FIELDS, Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import type { InputCommand } from './input';
import { createVehicle, VEHICLE_FIELDS } from './vehicle';
import { shaped, unset } from './shape';
import { CITY } from './world/city';
import { MAINLAND, MAINLAND_LAND } from './world/mainland';

beforeAll(() => initPhysics());

const PLAYER_KEYS = Object.keys(PLAYER_FIELDS);
const VEHICLE_KEYS = Object.keys(VEHICLE_FIELDS);

describe('shape helpers', () => {
  it('copies onto the full template and clears a field without removing its key', () => {
    const o = shaped<{ a: number; b?: number; c?: string }>({ a: 0, b: undefined, c: undefined }, { c: 'x', a: 2, b: 3 });
    expect(Object.keys(o)).toEqual(['a', 'b', 'c']);
    unset(o, 'b');
    expect(o.b).toBeUndefined();
    expect(Object.keys(o)).toEqual(['a', 'b', 'c']);
  });
});

// A field added or deleted on the fly gives the object a new hidden class, and every hot loop that reads players or
// cars deoptimizes (shape.ts): that was most of the server tick's tail. These walk players and cars through the
// systems that set and clear their optional fields and check the keys never change.
describe('simulation objects keep one shape', () => {
  it('keeps every player field, in order, through walking, crouching, jumping, swimming and driving', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: MAINLAND_LAND.east - 3, y: 0, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
        expect(Object.keys(sim.players.get(1)!)).toEqual(PLAYER_KEYS);
      }
    };
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Crouch }, 1);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, 10);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Crouch }, 1);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Jump }, 1);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, 40);
    // East off the promenade, over the seawall and into the bay.
    run({ moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, 120);
    expect(sim.players.get(1)!.mode).toBeDefined();
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive }, 30);

    // Into a car, a drive, and out again.
    const car = createVehicle(9, 32, 40, Math.PI / 2);
    sim.setVehicle(car);
    sim.setPlayer(1, { x: 32, y: 0, z: 41.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(Object.keys(sim.players.get(1)!)).toEqual(PLAYER_KEYS);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
    expect(sim.players.get(1)!.vehicle).toBe(9);
    run({ moveX: 0.5, moveZ: -1, yaw: 0, buttons: 0 }, 60);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, 1);
    run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, 5);
    expect(Object.keys(sim.vehicles.get(9)!)).toEqual(VEHICLE_KEYS);
  });

  it('keeps every vehicle field, in order, through hard driving and a crash', () => {
    const sim = new Simulation(MAINLAND);
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-810')!;
    sim.setVehicle(createVehicle(9, 32, tower.z, Math.PI / 2));
    expect(Object.keys(sim.vehicles.get(9)!)).toEqual(VEHICLE_KEYS);
    sim.setPlayer(1, { x: 32, y: 0, z: tower.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }, TICK_DT);
    // Flat out (wheelspin comes and goes) into 810 Brickell's east face, then hard on the handbrake.
    for (let i = 0; i < 30 * 6; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: i > 120 ? 1 : 0, moveZ: -1, yaw: 0, buttons: i > 150 ? Buttons.Handbrake : 0 }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
      expect(Object.keys(sim.vehicles.get(9)!)).toEqual(VEHICLE_KEYS);
    }
  });
});
