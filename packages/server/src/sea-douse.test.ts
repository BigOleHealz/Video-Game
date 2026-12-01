import { beforeAll, describe, expect, it } from 'vitest';
import { CAR_ROOF, CITY, initPhysics, MAINLAND_LAND, VEHICLE_HEALTH, WATER_LEVEL } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A car parked on the east promenade, by the bay. */
function scene() {
  const room = new Room(CITY, { traffic: 0, peds: 0 });
  const id = room.sim.parkVehicle({ x: MAINLAND_LAND.east - 4, z: 0, yaw: 0 });
  const v = room.sim.vehicles.get(id)!;
  return { room, v };
}

describe('the sea puts out burning cars', () => {
  it('a burning car that goes under is put out and sinks instead of blowing up', () => {
    const { room, v } = scene();
    room.combat.damageVehicle(v.id, VEHICLE_HEALTH, room.tick);
    expect(room.combat.burning.has(v.id)).toBe(true);
    // Into the bay, roof under, before its fire runs out.
    Object.assign(v, { x: MAINLAND_LAND.east + 40, y: WATER_LEVEL - CAR_ROOF - 1 });
    room.combat.takeBlasts();
    let blasts = 0;
    for (let i = 0; i < 30 * 8; i++) {
      room.step();
      blasts += room.combat.takeBlasts().length;
    }
    expect(room.combat.burning.has(v.id)).toBe(false);
    expect(blasts).toBe(0);
    expect(v.wrecked).toBeFalsy();
  });

  it("a car wrecked by damage under the water doesn't catch fire", () => {
    const { room, v } = scene();
    Object.assign(v, { x: MAINLAND_LAND.east + 40, y: WATER_LEVEL - CAR_ROOF - 1 });
    room.combat.damageVehicle(v.id, VEHICLE_HEALTH, room.tick);
    expect(room.combat.burning.has(v.id)).toBe(false);
  });
});
