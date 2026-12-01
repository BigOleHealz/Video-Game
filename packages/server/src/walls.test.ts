import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, carSpec, CITY, createVehicle, initPhysics, RocketKind, VehicleModel, type InputCommand, MAX_HEALTH, TICK_HZ, VEHICLE_HEALTH, WALL_REBUILD_CLEAR, WALL_REBUILD_TICKS, WALL_STATE_TYPE, WALL_STRENGTH, type WallStateMessage } from '@game/shared';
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

  // Regression: walls fell to the tank's hull but not to its gun, and piers couldn't be broken at all.
  it('a tank shell fired at a palazzo pier breaks it and the wall beside it for everyone', () => {
    const room = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
    const a = room.addPlayer();
    room.step();
    const sent: WallStateMessage[] = [];
    const flush = () => room.walls.flush(room.players.keys(), (_id, m) => sent.push(m));
    flush();
    // A tank on the middle street, 12 m short of the palazzo's pier at x 14.5 (its wall is at z -445.6), facing it (-Z).
    const tank = { ...createVehicle(950, 14.5, -433, 0), model: VehicleModel.Tank, turret: 0, gun: 0 };
    room.sim.setVehicle(tank);
    room.sim.setPlayer(a.id, { x: 14.5 + 2.6, y: 0, z: -433, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    let seq = 0;
    const send = (input: Partial<InputCommand> = {}, ticks = 1) => {
      for (let i = 0; i < ticks; i++) {
        room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0, ...input }]);
        room.step();
      }
    };
    send({ buttons: Buttons.Use });
    send({}, 3);
    expect(room.sim.players.get(a.id)!.vehicle).toBe(950);
    // Aim a little down onto the pier, let the turret come round, then fire.
    send({ pitch: -0.08 }, 30);
    send({ pitch: -0.08, buttons: Buttons.Fire });
    expect(room.combat.rocketList().some((r) => r.kind === RocketKind.Shell)).toBe(true);
    for (let i = 0; i < 30 && room.combat.rocketList().length; i++) send({ pitch: -0.08 });
    const pier = room.sim.walls.panels.find((p) => room.sim.walls.runs[p.run]!.pier && Math.abs(p.x - 14.5) < 0.1)!;
    expect(room.sim.walls.isStanding(pier.id)).toBe(false);
    flush();
    expect(sent.at(-1)!.broken.map((b) => b.id)).toContain(pier.id);
    // A gun doesn't break walls: only the blast did, so nothing beyond the hole is down.
    for (const b of sent.at(-1)!.broken) expect(Math.abs(room.sim.walls.panels[b.id]!.x - 14.5)).toBeLessThan(5);
  });
});
