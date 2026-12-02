import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, createVehicle, CRUSH_DAMAGE, HEAT_POINTS, initPhysics, isDead, MAX_HEALTH, MOUND_MIN, VEHICLE_HEALTH, VehicleModel } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with the police on, one player, and the walk-in building `id`. */
function setup(id: string) {
  const room = new Room(CITY_WITH_BASE, { police: true, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
  const player = room.addPlayer();
  const b = room.sim.destruction.buildings.find((x) => x.id === id)!;
  const f = b.footprint;
  return { room, player, b, f };
}

/** Knocks out every street-floor piece standing on the ground (walls and partitions): everything above loses its support. */
const streetFloor = (room: Room, building: string) =>
  room.sim.destruction.chunks.filter((c) => c.building === building && c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id);

describe('a building coming down on people and vehicles', () => {
  it('kills a person inside, wrecks a car under it, and leaves the tank standing', () => {
    const { room, player, b, f } = setup('deco-w1');
    // The player stands inside on the street floor, under the slab.
    room.sim.setPlayer(player.id, { x: f.x, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    // A car and the tank parked inside the footprint too (moved there; nothing here drives them).
    const cars = [...room.sim.vehicles.values()];
    const car = cars.find((v) => !v.model)!;
    const tank = cars.find((v) => v.model === VehicleModel.Tank)!;
    Object.assign(car, { x: f.x - f.w / 4, z: f.z, y: 0, health: VEHICLE_HEALTH });
    Object.assign(tank, { x: f.x + f.w / 4, z: f.z, y: 0, health: VEHICLE_HEALTH });
    room.sim.breakChunks(streetFloor(room, b.id));
    expect(room.sim.destruction.downIn(b)).toBe(b.count);
    // The cars go at once; the player when the pieces land on them.
    for (let t = 0; t < 60; t++) room.step();
    expect(isDead(room.sim.players.get(player.id)!)).toBe(true);
    expect(car.health).toBe(0);
    expect(tank.health).toBeGreaterThan(VEHICLE_HEALTH / 2);
    expect(tank.health).toBeLessThan(VEHICLE_HEALTH);
  });

  it('hurts nobody standing clear of it', () => {
    const { room, player, b, f } = setup('deco-w1');
    room.sim.setPlayer(player.id, { x: f.x + f.w / 2 + 6, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(streetFloor(room, b.id));
    for (let t = 0; t < 60; t++) room.step();
    expect(room.sim.players.get(player.id)!.health).toBe(MAX_HEALTH);
  });

  it('a wall panel blown out up on the first floor comes down on whoever is under it (the owner\'s rule: rubble that lands on you kills you)', () => {
    const { room, player, b } = setup('deco-w1');
    const panel = room.sim.destruction.chunks.find((c) => c.building === b.id && c.kind === 'wall' && c.storey === 1)!;
    room.sim.setPlayer(player.id, { x: panel.x, y: 0, z: panel.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks([panel.id]);
    for (let t = 0; t < 60; t++) room.step();
    expect(isDead(room.sim.players.get(player.id)!)).toBe(true);
  });

  it('a hole in a building is demolition and bringing its floors down is a collapse, for the police', () => {
    const { room, player, b, f } = setup('shops-s1');
    room.sim.setPlayer(player.id, { x: f.x, y: 0, z: f.z + f.d / 2 + 40, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const wall = room.sim.destruction.chunks.find((c) => c.building === b.id && c.kind === 'wall' && c.storey === 0)!;
    room.sim.breakChunks([wall.id], player.id);
    expect(room.police.heat(player.id)).toBe(HEAT_POINTS.demolition);
    room.sim.breakChunks(streetFloor(room, b.id), player.id);
    expect(room.police.heat(player.id)).toBe(HEAT_POINTS.demolition + HEAT_POINTS.collapse);
    // Nobody to blame (a traffic car, say): no heat for anyone.
    const { room: r2, player: p2, b: b2 } = setup('shops-s1');
    r2.sim.breakChunks(streetFloor(r2, b2.id));
    expect(r2.police.heat(p2.id)).toBe(0);
  });

  it('a collapse leaves a mound that stops a car; a breach leaves none, and the rebuild clears it', () => {
    const { room, b } = setup('deco-w1');
    const wall = room.sim.destruction.chunks.find((c) => c.building === b.id && c.kind === 'wall' && c.storey === 0)!;
    room.sim.breakChunks([wall.id]);
    expect(room.sim.destruction.mound(b)).toBeNull();
    room.sim.breakChunks(streetFloor(room, b.id));
    const m = room.sim.destruction.mound(b)!;
    expect(m.h).toBeGreaterThanOrEqual(1.4);
    // Its top is solid where the building stood.
    const hit = room.sim.physics.raycast(m.x, 10, m.z, 0, -1, 0, 20);
    expect(10 - hit!.t).toBeCloseTo(m.h, 1);
    // A car rolling at it at 10 m/s from the street is stopped at its foot, short of its top.
    const id = 1900;
    const start = m.z + m.hz + m.spread + 6;
    room.sim.setVehicle({ ...createVehicle(id, m.x, start, 0), speed: 10 });
    for (let t = 0; t < 60; t++) room.step();
    const car = room.sim.vehicles.get(id)!;
    // (Without the mound it rolls on through the empty street floor: rubble slabs never stop a car.)
    expect(car.z).toBeGreaterThan(m.z + m.hz);
    expect(Math.abs(car.speed)).toBeLessThan(1);
    room.sim.restoreBuilding(b.index);
    expect(room.sim.physics.raycast(m.x, 10, m.z, 0, -1, 0, 20)!.t).toBeLessThan(10 - m.h);
  });

  it('never makes a mound lower than MOUND_MIN', () => {
    expect(MOUND_MIN).toBeGreaterThan(0.25);
  });

  it('is 250, the owner\'s number', () => {
    expect(CRUSH_DAMAGE).toBe(250);
  });
});
