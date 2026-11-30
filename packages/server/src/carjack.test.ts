import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, jackPull, JACK_APPROACH_TICKS, JACK_TICKS, MAX_HEALTH, PUNCH_WINDUP, signalLight, TICK_DT, VEHICLE_HEALTH, type Lane } from '@game/shared';
import { Room } from './room';
import { EJECT_DOWN_TICKS, PUNCH_DAMAGE } from './pedestrians';

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** A traffic car stopped at a red light on the middle avenue, and a player standing at its driver's door. */
function stoppedCar(room: Room) {
  const lane: Lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
  for (let i = 0; i < 1000 && signalLight(lane.group, room.tick * TICK_DT) !== 'red'; i++) room.step();
  const id = room.traffic.spawn(lane, 4, true);
  run(room, 30 * 6);
  const v = room.sim.vehicles.get(id)!;
  const p = room.addPlayer();
  // Heading north (-Z), the driver's door is on the west (-X) side.
  room.sim.setPlayer(p.id, { x: v.x - 2.2, y: 0, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  return { id, v, p };
}

let seq = 1;
const use = (room: Room, player: number) => {
  room.receiveInputs(player, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
  room.step();
  // Getting a driver out takes the door pull; a press beside an empty car is instant.
  for (let i = 0; i < JACK_TICKS + JACK_APPROACH_TICKS && room.state(player)?.jack; i++) idle(room, player, 1);
};
const idle = (room: Room, player: number, ticks: number) => {
  for (let i = 0; i < ticks; i++) {
    room.receiveInputs(player, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
    room.step();
  }
};

const pedsNear = (room: Room, x: number, z: number, r: number) => room.snapshotPeds().filter((p) => Math.hypot(p.x - x, p.z - z) < r);

describe('carjacking', () => {
  it('every traffic car has somebody from the street cast at the wheel, sent to clients', () => {
    const room = new Room(undefined, { traffic: 6 });
    const traffic = room.snapshotVehicles().filter((v) => room.traffic.isTraffic(v.id));
    expect(traffic.length).toBe(6);
    for (const v of traffic) {
      expect(v.occupant).toBeGreaterThan(0);
      expect(v.occupant).toBeLessThanOrEqual(15);
    }
    // The layout's parked car is empty.
    expect(room.snapshotVehicles().find((v) => v.id === 1)!.occupant).toBe(0);
  });

  it('getting a driver out is a door pull: the car holds even on green and the driver stays seated until it is done', () => {
    const room = new Room(undefined, { traffic: 0 });
    const { id, v, p } = stoppedCar(room);
    const lane: Lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
    // Press as the light is about to change, so traffic would pull away mid-pull.
    for (let i = 0; i < 2000 && signalLight(lane.group, (room.tick + 10) * TICK_DT) === 'red'; i++) idle(room, p.id, 1);
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    expect(room.state(p.id)).toMatchObject({ jack: id, vehicle: 0 });
    expect(room.snapshotPlayers().find((o) => o.id === p.id)?.jack).toBe(id);
    // A step round to the door, then the pull from the top.
    let walk = 0;
    while (jackPull(room.state(p.id)!) === null && walk < JACK_APPROACH_TICKS) {
      idle(room, p.id, 1);
      walk++;
    }
    expect(walk).toBeLessThan(10);
    expect(room.state(p.id)!.jackTicks).toBe(JACK_TICKS - 1);
    const z = v.z;
    idle(room, p.id, JACK_TICKS - 2);
    expect(signalLight(lane.group, room.tick * TICK_DT)).not.toBe('red');
    expect(room.state(p.id)!.vehicle).toBe(0);
    expect(room.snapshotVehicles().find((o) => o.id === id)!.occupant).toBeGreaterThan(0);
    expect(Math.abs(v.z - z)).toBeLessThan(0.3);
    idle(room, p.id, 1);
    expect(room.state(p.id)).toMatchObject({ vehicle: id, jack: 0 });
    expect(room.snapshotVehicles().find((o) => o.id === id)!.occupant).toBe(0);
  });

  it('the carjack is off if they cannot get to the door in time', () => {
    const room = new Room(undefined, { traffic: 0 });
    const { id, v, p } = stoppedCar(room);
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    expect(room.state(p.id)!.jack).toBe(id);
    // Shoved 20 m off (a blast, say): too far to walk back to the door before the walk runs out.
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, z: v.z + 20 });
    idle(room, p.id, JACK_TICKS + JACK_APPROACH_TICKS + 2);
    expect(room.state(p.id)).toMatchObject({ vehicle: 0, jack: 0 });
    expect(room.traffic.drivers.has(id)).toBe(true);
  });

  it('pulls the driver out and throws them down by the door; they get up and run', () => {
    const room = new Room();
    room.peds.fightChance = 0;
    room.peds.begChance = 0;
    const { id, v, p } = stoppedCar(room);
    const look = v.occupant! - 1;
    use(room, p.id);
    expect(room.state(p.id)!.vehicle).toBe(id);
    expect(room.snapshotVehicles().find((c) => c.id === id)!.occupant).toBe(0);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    expect(driver).toBeDefined();
    expect(driver!.look).toBe(look);
    // Beside the driver's (west) door, standing for a tick so every client sees the fall start.
    expect(driver!.x).toBeLessThan(v.x - 1);
    expect(driver!.down).toBe(false);
    room.step();
    room.step();
    const thrown = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(thrown.down).toBe(true);
    // Down for about a second and a half, sliding away from the car.
    run(room, EJECT_DOWN_TICKS - 4);
    const lying = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(lying.down).toBe(true);
    expect(lying.x).toBeLessThan(driver!.x - 0.3);
    run(room, 8);
    const up = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(up.down).toBe(false);
    expect(up.running).toBe(true);
    // Then away from the stolen car, and back onto the sidewalk.
    run(room, 30 * 4);
    const fled = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(Math.hypot(fled.x - v.x, fled.z - v.z)).toBeGreaterThan(8);
    expect(room.peds.fighting(driver!.id)).toBe(0);
  });

  it('a driver who begs kneels with their hands up after getting up, then runs', () => {
    const room = new Room();
    room.peds.fightChance = 0;
    room.peds.begChance = 1;
    const { v, p } = stoppedCar(room);
    use(room, p.id);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    run(room, 2 + EJECT_DOWN_TICKS + 6);
    const kneeling = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(kneeling.down).toBe(false);
    expect(kneeling.cower).toBe(true);
    expect(kneeling.running).toBe(false);
    const at = { x: kneeling.x, z: kneeling.z };
    run(room, 60);
    const still = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(Math.hypot(still.x - at.x, still.z - at.z)).toBeLessThan(0.3);
    // After a few seconds they get up and run from the car.
    run(room, 30 * 4);
    const fled = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(fled.cower).toBe(false);
    expect(Math.hypot(fled.x - v.x, fled.z - v.z)).toBeGreaterThan(6);
  });

  it('a driver who fights back runs at the thief and punches them', () => {
    const room = new Room();
    room.peds.fightChance = 1;
    const { v, p } = stoppedCar(room);
    use(room, p.id);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    expect(room.peds.fighting(driver!.id)).toBe(p.id);
    // The thief gets straight back out and stands there.
    run(room, 5);
    use(room, p.id);
    expect(room.state(p.id)!.vehicle).toBe(0);
    run(room, EJECT_DOWN_TICKS + 30 * 3);
    const hp = room.snapshotPlayers().find((q) => q.id === p.id)!.health;
    expect(hp).toBeLessThanOrEqual(MAX_HEALTH - PUNCH_DAMAGE);
    const ped = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    const me = room.state(p.id)!;
    expect(Math.hypot(ped.x - me.x, ped.z - me.z)).toBeLessThan(1.6);
  });

  /** A thief out of the car again with its driver fighting them, and the driver's swing events from here on. */
  function brawl(room: Room) {
    room.peds.fightChance = 1;
    const { v, p } = stoppedCar(room);
    use(room, p.id);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    run(room, 5);
    use(room, p.id);
    room.combat.takeSwings();
    const events: { tick: number; kind: string; target: number }[] = [];
    const watch = () => {
      for (const s of room.combat.takeSwings()) if (s.attacker === driver!.id) events.push({ tick: room.tick, kind: s.kind, target: s.target });
    };
    return { p, driver: driver!, events, watch };
  }

  it('a fighter winds up each punch: the swing goes out as it is thrown, the hit lands PUNCH_WINDUP ticks later', () => {
    const room = new Room();
    const { p, events, watch } = brawl(room);
    run(room, EJECT_DOWN_TICKS + 30 * 3, watch);
    const first = events.findIndex((e) => e.kind === 'swing');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(events[first + 1]).toEqual({ tick: events[first]!.tick + PUNCH_WINDUP, kind: 'person', target: p.id });
  });

  it('stepping back while a punch winds up makes it miss', () => {
    const room = new Room();
    const { p, driver, events, watch } = brawl(room);
    for (let i = 0; i < EJECT_DOWN_TICKS + 30 * 3 && !events.some((e) => e.kind === 'swing'); i++) run(room, 1, watch);
    expect(events.some((e) => e.kind === 'swing')).toBe(true);
    const hp = room.snapshotPlayers().find((q) => q.id === p.id)!.health;
    const me = room.state(p.id)!;
    const ped = room.snapshotPeds().find((q) => q.id === driver.id)!;
    const d = Math.hypot(me.x - ped.x, me.z - ped.z) || 1;
    room.sim.setPlayer(p.id, { ...me, x: ped.x + ((me.x - ped.x) / d) * 2.5, z: ped.z + ((me.z - ped.z) / d) * 2.5 });
    run(room, PUNCH_WINDUP, watch);
    expect(events.filter((e) => e.kind === 'person')).toEqual([]);
    expect(room.snapshotPlayers().find((q) => q.id === p.id)!.health).toBe(hp);
  });

  it('a fighter gives up once the thief drives off', () => {
    const room = new Room();
    room.peds.fightChance = 1;
    const { v, p } = stoppedCar(room);
    use(room, p.id);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    for (let i = 0; i < 30 * 4; i++) {
      room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.peds.fighting(driver!.id)).toBe(0);
    expect(room.snapshotPlayers().find((q) => q.id === p.id)!.health).toBe(MAX_HEALTH);
  });

  it('the driver of a burning car gets out and runs, without being thrown', () => {
    const room = new Room();
    const { id, v } = stoppedCar(room);
    room.combat.damageVehicle(id, VEHICLE_HEALTH, room.tick);
    room.step();
    expect(room.snapshotVehicles().find((c) => c.id === id)!.occupant).toBe(0);
    const [driver] = pedsNear(room, v.x, v.z, 4);
    expect(driver!.down).toBe(false);
    run(room, 30);
    const fled = room.snapshotPeds().find((q) => q.id === driver!.id)!;
    expect(fled.running).toBe(true);
    expect(fled.down).toBe(false);
  });
});
