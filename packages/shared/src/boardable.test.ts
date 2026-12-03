import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { createVehicle } from './vehicle';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

// The touch controls show their ENTER button from this, so it must agree with what a Use press does (toggleVehicle).
describe('boardableVehicle', () => {
  const world = () => new Simulation(CITY);

  it('finds a car beside the player, and nothing out of reach', () => {
    const sim = world();
    sim.setVehicle(createVehicle(9, 32, 40, Math.PI / 2));
    sim.setPlayer(1, { x: 32, y: 0, z: 41.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(sim.boardableVehicle(sim.players.get(1)!)?.id).toBe(9);
    sim.setPlayer(1, { x: 32, y: 0, z: 70, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(sim.boardableVehicle(sim.players.get(1)!)).toBeNull();
  });

  it('skips a wreck', () => {
    const sim = world();
    const car = createVehicle(9, 32, 40, Math.PI / 2);
    car.wrecked = true;
    sim.setVehicle(car);
    sim.setPlayer(1, { x: 32, y: 0, z: 41.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(sim.boardableVehicle(sim.players.get(1)!)).toBeNull();
  });
});
