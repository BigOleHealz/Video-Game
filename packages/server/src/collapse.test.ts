import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, CRUSH_DAMAGE, HEAT_POINTS, initPhysics, isDead, MAX_HEALTH, VEHICLE_HEALTH, VehicleModel } from '@game/shared';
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
    expect(isDead(room.sim.players.get(player.id)!)).toBe(true);
    expect(car.health).toBe(0);
    expect(tank.health).toBeGreaterThan(VEHICLE_HEALTH / 2);
    expect(tank.health).toBeLessThan(VEHICLE_HEALTH);
  });

  it('hurts nobody standing clear of it, and a piece hit straight on does no crush damage', () => {
    const { room, player, b, f } = setup('deco-w1');
    room.sim.setPlayer(player.id, { x: f.x + f.w / 2 + 6, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(streetFloor(room, b.id));
    expect(room.sim.players.get(player.id)!.health).toBe(MAX_HEALTH);
    // A wall panel up on the first floor broken by itself (nothing above it falls): no crush below it.
    const { room: r2, player: p2, b: b2 } = setup('deco-w1');
    const panel = r2.sim.destruction.chunks.find((c) => c.building === b2.id && c.kind === 'wall' && c.storey === 1)!;
    r2.sim.setPlayer(p2.id, { x: panel.x, y: 0, z: panel.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    r2.sim.breakChunks([panel.id]);
    expect(r2.sim.players.get(p2.id)!.health).toBe(MAX_HEALTH);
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

  it('is 250, the owner\'s number', () => {
    expect(CRUSH_DAMAGE).toBe(250);
  });
});
