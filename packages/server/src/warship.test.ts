import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, DESTROYER_ANCHORAGE, initPhysics, MAX_HEALTH, VehicleModel, WARSHIP_ID_BASE } from '@game/shared';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, cruisers: false } as const;

describe('warships in a room', () => {
  it('puts the destroyer at her anchorage in a Free Roam room that asks for one', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    const v = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(v.model).toBe(VehicleModel.Destroyer);
    expect([v.x, v.z, v.yaw]).toEqual([DESTROYER_ANCHORAGE.x, DESTROYER_ANCHORAGE.z, DESTROYER_ANCHORAGE.yaw]);
    expect(room.snapshotVehicles().some((s) => s.id === WARSHIP_ID_BASE && s.model === VehicleModel.Destroyer)).toBe(true);
  });

  it('has none by default, and none in a Zombie Survival room', () => {
    expect(new Room(CITY_WITH_BASE, quiet).sim.vehicles.has(WARSHIP_ID_BASE)).toBe(false);
    expect(new Room(CITY_WITH_BASE, { ...quiet, warships: 1, mode: 'zombies' }).sim.vehicles.has(WARSHIP_ID_BASE)).toBe(false);
  });

  it('brings an abandoned ship back to her anchorage', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const v = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    room.sim.setVehicle({ ...v, x: 3900, z: -400 });
    for (let i = 0; i < 30 * (RETURN_SECONDS + 20); i++) room.step();
    const back = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(Math.hypot(back.x - DESTROYER_ANCHORAGE.x, back.z - DESTROYER_ANCHORAGE.z)).toBeLessThan(0.5);
  });
});
