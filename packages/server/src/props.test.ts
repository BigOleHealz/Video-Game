import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, createVehicle, PropKind, VEHICLE_HEALTH, initPhysics, MAX_HEALTH, PROP_RESPAWN_TICKS, PROP_STATE_TYPE, TICK_HZ, type PropStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with one player standing at (x, z), and a loose car rolling east into the first sunbed at 12 m/s. */
function setup(x: number, z: number) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const lounger = room.sim.props.props[0]!;
  const car = createVehicle(900, lounger.x - 5, lounger.z, -Math.PI / 2);
  car.speed = 12;
  room.sim.setVehicle(car);
  const sent: PropStateMessage[] = [];
  const flush = () => room.props.flush(room.players.keys(), (_id, m) => sent.push(m));
  return { room, id, lounger, sent, flush };
}

describe('knockable props in a room', () => {
  it('knocking over a lamp post dents the car a little; a sunbed does not', () => {
    const { room, id } = setup(0, 0);
    for (let i = 0; i < 10; i++) room.step();
    expect(room.sim.props.isStanding(0)).toBe(false);
    expect(room.sim.vehicles.get(900)!.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    const lamp = room.sim.props.props.find((p) => p.kind === PropKind.LampPost)!;
    const [ax, az] = [-Math.sin(lamp.yaw), -Math.cos(lamp.yaw)];
    const car = createVehicle(901, lamp.x + ax * 5, lamp.z + az * 5, lamp.yaw + Math.PI);
    car.speed = 15;
    room.sim.setVehicle(car);
    const full = room.sim.vehicles.get(901)!.health ?? VEHICLE_HEALTH;
    room.sim.setPlayer(id, { x: lamp.x, y: 0, z: lamp.z + 30, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let i = 0; i < 15 && room.sim.props.isStanding(lamp.id); i++) room.step();
    expect(room.sim.props.isStanding(lamp.id)).toBe(false);
    const health = room.sim.vehicles.get(901)!.health ?? VEHICLE_HEALTH;
    expect(health).toBeLessThan(full);
    expect(health).toBeGreaterThan(full - 12);
    // A dent at the front, where it hit.
    expect(room.sim.vehicles.get(901)!.dents?.[0] ?? 0).toBeGreaterThan(0);
  });

  it('a car knocks a sunbed over; everyone hears it once, with the tick and the push', () => {
    const { room, sent, flush } = setup(0, 0);
    flush(); // the newcomer's first copy: nothing down
    expect(sent).toEqual([{ type: PROP_STATE_TYPE, revision: 0, knocked: [] }]);
    for (let i = 0; i < 10; i++) room.step();
    flush();
    flush();
    expect(sent).toHaveLength(2);
    const knock = sent[1]!.knocked.find((k) => k.id === 0)!;
    expect(knock.at).toBeGreaterThan(0);
    expect(knock.at).toBeLessThanOrEqual(room.tick);
    expect(knock.vx).toBeGreaterThan(5);
    expect(room.sim.props.isStanding(0)).toBe(false);
  });

  it('stands a knocked prop up again after 45 s once nobody is near, with no car over its spot', () => {
    const { room, lounger } = setup(0, 0);
    for (let i = 0; i < 10; i++) room.step();
    expect(room.sim.props.isStanding(0)).toBe(false);
    // The car rolled on; take it away so it isn't parked over the spot.
    room.sim.removeVehicle(900);
    while (room.tick < PROP_RESPAWN_TICKS - TICK_HZ) room.step();
    expect(room.sim.props.isStanding(0)).toBe(false);
    for (let i = 0; i < 3 * TICK_HZ; i++) room.step();
    expect(room.sim.props.isStanding(0)).toBe(true);
    // Its collider is back: a car meets it again.
    const hit = room.sim.physics.raycast(lounger.x - 3, 0.2, lounger.z, 1, 0, 0, 6);
    expect(hit!.t).toBeLessThan(3);
  });

  it('waits while someone is close enough to see it, or a car is parked on the spot', () => {
    const { room, id, lounger } = setup(0, 0);
    for (let i = 0; i < 10; i++) room.step();
    room.sim.removeVehicle(900);
    room.sim.setPlayer(id, { x: lounger.x - 40, y: 0, z: lounger.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    while (room.tick < PROP_RESPAWN_TICKS + 5 * TICK_HZ) room.step();
    expect(room.sim.props.isStanding(0)).toBe(false);
    // They leave; a car is left on the spot.
    room.sim.setPlayer(id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setVehicle(createVehicle(901, lounger.x, lounger.z + 1, 0));
    for (let i = 0; i < 3 * TICK_HZ; i++) room.step();
    expect(room.sim.props.isStanding(0)).toBe(false);
    room.sim.removeVehicle(901);
    for (let i = 0; i < 2 * TICK_HZ; i++) room.step();
    expect(room.sim.props.isStanding(0)).toBe(true);
  });

  it('sends a reconnecting client the knocked list again', () => {
    const { room, id, sent, flush } = setup(0, 0);
    for (let i = 0; i < 10; i++) room.step();
    flush();
    const before = sent.length;
    room.resetConnection(id);
    flush();
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1)!.knocked.length).toBeGreaterThan(0);
  });
});
