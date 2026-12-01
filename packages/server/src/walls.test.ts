import { beforeAll, describe, expect, it } from 'vitest';
import { carSpec, CITY, createVehicle, initPhysics, MAX_HEALTH, TICK_HZ, VEHICLE_HEALTH, WALL_REBUILD_CLEAR, WALL_REBUILD_TICKS, WALL_STATE_TYPE, WALL_STRENGTH, type WallStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with one player standing at (x, z), and a loose car on the middle street heading south into Casa Luma's wall. */
function setup(x: number, z: number, momentum: number) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const car = createVehicle(900, -45, -436, Math.PI);
  car.speed = momentum / carSpec(car).mass;
  room.sim.setVehicle(car);
  const sent: WallStateMessage[] = [];
  const flush = () => room.walls.flush(room.players.keys(), (_id, m) => sent.push(m));
  return { room, id, sent, flush, car: room.sim.vehicles.get(900)! };
}

/** The tick a rebuild check falls on, at least `at`. */
const checkAt = (at: number) => Math.ceil(at / TICK_HZ) * TICK_HZ;

describe('breakable walls in a room', () => {
  it('a car smashing Casa Luma\'s wall breaks it for everyone, once, and takes damage', () => {
    const { room, sent, flush, car } = setup(0, 0, 2 * WALL_STRENGTH.garden);
    flush();
    expect(sent).toEqual([{ type: WALL_STATE_TYPE, revision: 0, broken: [] }]);
    for (let i = 0; i < 15; i++) room.step();
    flush();
    flush();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.broken.length).toBeGreaterThan(0);
    for (const b of sent[1]!.broken) {
      expect(b.at).toBeGreaterThan(0);
      expect(b.at).toBeLessThanOrEqual(room.tick);
      expect(b.vz).toBeGreaterThan(3);
    }
    expect(car.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    expect(car.wrecked ?? false).toBe(false);
  });

  it('a slower car crashes into the wall without breaking it', () => {
    const { room, car } = setup(0, 0, 0.7 * WALL_STRENGTH.garden);
    for (let i = 0; i < 30; i++) room.step();
    expect(room.sim.walls.broken.size).toBe(0);
    expect(car.z).toBeLessThan(-429);
  });

  it('stands the wall again ten minutes after it was hit, once nobody is near and nothing is in the way', () => {
    const { room, id, car } = setup(0, 0, 2 * WALL_STRENGTH.garden);
    for (let i = 0; i < 15; i++) room.step();
    const broken = [...room.sim.walls.broken.keys()];
    expect(broken.length).toBeGreaterThan(0);
    const hit = Math.max(...[...room.sim.walls.broken.values()].map((b) => b.at));
    // The player went off far away, and the car was driven off.
    room.sim.setPlayer(id, { x: -45 + WALL_REBUILD_CLEAR + 60, y: 0, z: -300, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.vehicles.delete(car.id);
    room.walls.step(checkAt(hit + WALL_REBUILD_TICKS - TICK_HZ));
    expect(room.sim.walls.broken.size).toBe(broken.length);
    // Someone near the wall: it waits.
    room.sim.setPlayer(id, { x: -30, y: 0, z: -440, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.walls.step(checkAt(hit + WALL_REBUILD_TICKS));
    expect(room.sim.walls.broken.size).toBe(broken.length);
    // Gone again: it stands, collision and all.
    room.sim.setPlayer(id, { x: -45 + WALL_REBUILD_CLEAR + 60, y: 0, z: -300, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.walls.step(checkAt(hit + WALL_REBUILD_TICKS + 1));
    expect(room.sim.walls.broken.size).toBe(0);
    expect(room.sim.physics.raycast(-45, 0.9, -436, 0, 0, 1, 10)?.t).toBeCloseTo(7, 1);
  });

  it('leaves a panel down while a car sits in the gap', () => {
    const { room, id, car } = setup(0, 0, 1.3 * WALL_STRENGTH.garden);
    for (let i = 0; i < 15 && room.sim.walls.broken.size === 0; i++) room.step();
    expect(room.sim.walls.broken.size).toBeGreaterThan(0);
    // Parked in the hole.
    Object.assign(car, { x: -45, z: -429, speed: 0, lateral: 0 });
    const hit = Math.max(...[...room.sim.walls.broken.values()].map((b) => b.at));
    room.sim.setPlayer(id, { x: -45 + WALL_REBUILD_CLEAR + 60, y: 0, z: -300, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.walls.step(checkAt(hit + WALL_REBUILD_TICKS));
    const wallPanels = [...room.sim.walls.broken.keys()].filter((p) => room.sim.walls.runs[room.sim.walls.panels[p]!.run]!.surface === 'travertine');
    expect(wallPanels.length).toBeGreaterThan(0);
  });
});
