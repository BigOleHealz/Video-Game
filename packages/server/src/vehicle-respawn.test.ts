import { beforeAll, describe, expect, it } from 'vitest';
import {
  AIRCRAFT_ID_BASE,
  BOAT_ID_BASE,
  BOAT_WRECK_TICKS,
  Buttons,
  CITY_WITH_BASE,
  initPhysics,
  MAX_HEALTH,
  VEHICLE_HEALTH,
  aircraftSpec,
  airborne,
  carSubmerged,
  isAircraft,
  isBoat,
  stepAircraft,
  NO_PILOT,
  WATER_LEVEL,
  type InputCommand,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';
import { SUNK_TICKS } from './combat';

beforeAll(() => initPhysics());

/** What a vehicle fresh at its spawn looks like (a room nobody has touched). */
function freshOf(id: number): VehicleState {
  return { ...new Room(CITY_WITH_BASE).sim.vehicles.get(id)! };
}

/** A room with player A standing beside vehicle `id`, and a way to send A's inputs a tick at a time. */
function scene(id: number) {
  const room = new Room(CITY_WITH_BASE);
  const a = room.addPlayer();
  const v = room.sim.vehicles.get(id)!;
  let seq = 0;
  const send = (input: Partial<Omit<InputCommand, 'seq'>> = {}, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0, ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  /** Stands A beside it (off its side) and presses E. */
  const board = () => {
    const side = isAircraft(v) ? aircraftSpec(v).halfWidth + 1 : 2.2;
    room.sim.setPlayer(a.id, { x: v.x + Math.cos(v.yaw) * side, y: v.y, z: v.z - Math.sin(v.yaw) * side, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send({ buttons: Buttons.Use });
    send();
    return room.state(a.id)!.vehicle;
  };
  return { room, a, v, send, board };
}

/** Steps until `done` or `max` ticks; returns whether it happened. */
function until(send: () => void, done: () => boolean, max: number): boolean {
  for (let i = 0; i < max; i++) {
    if (done()) return true;
    send();
  }
  return done();
}

/** The spawn's pose and state are back exactly: upright, still, at its spot, whole, and on the ground. */
function expectFresh(v: VehicleState, fresh: VehicleState): void {
  expect(v.sinking).toBeFalsy();
  expect(v.wrecked).toBeFalsy();
  expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  expect(v.x).toBeCloseTo(fresh.x, 3);
  expect(v.z).toBeCloseTo(fresh.z, 3);
  expect(v.y).toBeCloseTo(fresh.y, 3);
  expect(v.yaw).toBeCloseTo(fresh.yaw, 3);
  expect(Math.abs(v.pitch)).toBeLessThan(1e-4);
  expect(Math.abs(v.roll)).toBeLessThan(1e-4);
  expect(v.vy).toBeUndefined();
  expect(airborne(v)).toBe(false);
  expect(v.speed).toBe(0);
}

/** A ray straight down onto the vehicle's middle: where its collider's top is (the hull, for an aircraft). */
function topOf(room: Room, v: VehicleState): number | undefined {
  const hit = room.sim.physics.raycast(v.x, 60, v.z, 0, -1, 0, 120);
  return hit ? 60 - hit.t : undefined;
}

describe('a vehicle that sank comes back at its spawn as new', () => {
  const AIRCRAFT = [
    ['Apache', AIRCRAFT_ID_BASE],
    ['Black Hawk', AIRCRAFT_ID_BASE + 1],
    ['F-35B', AIRCRAFT_ID_BASE + 2],
  ] as const;

  it.each(AIRCRAFT)('the %s ditched in the bay respawns upright on its pad, with its hull there, and can be flown again', (_name, id) => {
    const fresh = freshOf(id);
    const { room, a, v, send, board } = scene(id);
    const padTop = topOf(room, v);
    expect(board()).toBe(id);
    // Into the sea well off the island's west shore, hard: it splashes in, the pilot swims clear, and it goes down.
    const apache = room.sim.vehicles.get(AIRCRAFT_ID_BASE)!;
    Object.assign(v, { x: apache.x - 160, z: apache.z, yaw: Math.PI / 2, y: 5, vy: -18, speed: 30, lateral: 0 });
    expect(until(send, () => !!v.sinking && room.state(a.id)!.vehicle === 0 && v.y < WATER_LEVEL - 5, 30 * 20)).toBe(true);
    expect(v.pitch).toBeGreaterThan(0.1);
    // Left on the seabed, it goes back to its pad.
    expect(until(send, () => Math.hypot(v.x - fresh.x, v.z - fresh.z) < 1, SUNK_TICKS + 30 * 5)).toBe(true);
    // And stays as it was put there (a leftover sinking flag went on sinking it into the pad, nose down and listing).
    send({}, 60);
    expectFresh(v, fresh);
    expect(topOf(room, v)).toBeCloseTo(padTop!, 2);
    expect(room.sim.physics.hullClear(id)).toBe(true);
    // A walker can get in again (it read as airborne, so E did nothing).
    expect(board()).toBe(id);
    expect(v.driver).toBe(a.id);
  });

  it('a parked car driven into the bay comes back on its spot, upright and drivable', () => {
    const room = new Room(CITY_WITH_BASE);
    const id = 1;
    const v = room.sim.vehicles.get(id)!;
    const fresh = freshOf(id);
    const apache = room.sim.vehicles.get(AIRCRAFT_ID_BASE)!;
    Object.assign(v, { x: apache.x - 160, z: apache.z, y: WATER_LEVEL + 1, vy: -3, pitch: 0.4, roll: 0.3 });
    room.sim.physics.placeBox(id, v.x, v.z, v.yaw);
    let i = 0;
    while (!carSubmerged(v) && i++ < 30 * 20) room.step();
    expect(carSubmerged(v)).toBe(true);
    for (i = 0; i < SUNK_TICKS + 60 && Math.hypot(v.x - fresh.x, v.z - fresh.z) > 1; i++) room.step();
    for (i = 0; i < 30; i++) room.step();
    expectFresh(v, fresh);
    const { board } = scene(id);
    expect(board()).toBe(id);
  });

  it('a boat that blew up and sank comes back at its berth afloat, with its collider back', () => {
    const { room, v, send, board } = scene(BOAT_ID_BASE);
    expect(isBoat(v)).toBe(true);
    const fresh = freshOf(BOAT_ID_BASE);
    room.combat.damageVehicle(v.id, VEHICLE_HEALTH * 10, room.tick);
    expect(until(send, () => !!v.wrecked, 30 * 10)).toBe(true);
    send({}, BOAT_WRECK_TICKS + 60);
    expect(v.wrecked).toBeFalsy();
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    expect(v.x).toBeCloseTo(fresh.x, 1);
    expect(v.z).toBeCloseTo(fresh.z, 1);
    expect(Math.abs(v.pitch)).toBeLessThan(0.05);
    expect(Math.abs(v.roll)).toBeLessThan(0.05);
    expect(board()).toBe(v.id);
  });

  it('a client copy that still thinks the aircraft is sinking stops once it is back on dry ground', () => {
    // The wire doesn't carry `sinking`: a client that flew it into the bay keeps the flag on its own copy.
    const room = new Room(CITY_WITH_BASE);
    const v = room.sim.vehicles.get(AIRCRAFT_ID_BASE)!;
    const y = v.y;
    v.sinking = true;
    stepAircraft(v, NO_PILOT, 1 / 30, false, room.sim.physics);
    expect(v.sinking).toBeFalsy();
    expect(v.pitch).toBe(0);
    expect(v.roll).toBe(0);
    expect(v.y).toBe(y);
  });
});
