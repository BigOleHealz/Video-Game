import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLAST_RADIUS,
  Buttons,
  CITY,
  FIRE_LIFE_TICKS,
  GRENADE_FUSE_TICKS,
  MAX_HEALTH,
  ThrownKind,
  VEHICLE_HEALTH,
  Weapon,
  WEAPONS,
  createVehicle,
  initPhysics,
  isDead,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A at (-2, 10) facing north holding `weapon`, B `gap` metres up the street. No traffic or police. */
function yard(weapon: number, gap = 14) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: 0, z: 10 - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  send(a.id, 0, { select: weapon });
  send(b.id, 0, {}, 10);
  room.combat.takeBlasts();
  return { room, a, b, send };
}

describe('grenades', () => {
  it('holding Fire cooks it, letting go throws it; it lands, rolls and goes off when its fuse runs out', () => {
    const { room, a, b, send } = yard(Weapon.Grenade);
    send(a.id, Buttons.Fire, { pitch: -0.05 }, 15);
    expect(room.combat.windingList()).toEqual([a.id]);
    expect(room.combat.throwables.thrownList()).toHaveLength(0);
    const pulled = room.combat.arms.get(a.id)!.cook!.at;
    send(a.id, 0, { pitch: -0.05 });
    const [g] = room.combat.throwables.thrownList();
    expect(g!.kind).toBe(ThrownKind.Grenade);
    expect(g!.thrower).toBe(a.id);
    expect(room.combat.windingList()).toEqual([]);
    expect(room.combat.arms.get(a.id)!.reloadUntil).toBeGreaterThan(room.tick);
    // Out ahead (north is -z) and coming down onto the street, where it stops.
    let blasts = room.combat.takeBlasts();
    while (room.tick < pulled + GRENADE_FUSE_TICKS - 1) {
      send(b.id);
      blasts = blasts.concat(room.combat.takeBlasts());
    }
    expect(blasts).toHaveLength(0);
    const lying = room.combat.throwables.thrownList()[0]!;
    expect(lying.z).toBeLessThan(10 - 6);
    expect(lying.y).toBeGreaterThan(-0.2);
    expect(lying.y).toBeLessThan(0.4);
    expect(lying.rest).toBe(true);
    send(b.id, 0, {}, 2);
    blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(room.combat.throwables.thrownList()).toHaveLength(0);
    // About 26 m out (it skips and rolls well past B, 14 m out): B is outside the blast and unhurt.
    expect(lying.z).toBeLessThan(10 - 14 - BLAST_RADIUS);
    expect(room.sim.players.get(b.id)!.health).toBe(MAX_HEALTH);
  });

  it('kills whoever it lands by and spares someone far off', () => {
    const { room, a, b, send } = yard(Weapon.Grenade, 80);
    const c = room.addPlayer();
    send(a.id, Buttons.Fire, { pitch: 0.1 }, 2);
    send(a.id, 0, { pitch: 0.1 });
    // Wherever it went, put C on it just before it goes off.
    for (let i = 0; i < GRENADE_FUSE_TICKS - 8; i++) send(b.id);
    const g = room.combat.throwables.thrownList()[0]!;
    room.sim.setPlayer(c.id, { x: g.x + 1, y: 0, z: g.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(b.id, 0, {}, 10);
    expect(room.combat.takeBlasts().length).toBeGreaterThan(0);
    expect(isDead(room.sim.players.get(c.id)!)).toBe(true);
    expect(room.sim.players.get(b.id)!.health).toBe(MAX_HEALTH);
  });

  it('cooked too long it goes off in the hand', () => {
    const { room, a, send } = yard(Weapon.Grenade);
    send(a.id, Buttons.Fire, {}, GRENADE_FUSE_TICKS + 3);
    expect(room.combat.takeBlasts()).toHaveLength(1);
    expect(isDead(room.sim.players.get(a.id)!)).toBe(true);
  });

  it('a thrower whose inputs stop coming still has it go off in the hand', () => {
    const { room, a, send } = yard(Weapon.Grenade);
    send(a.id, Buttons.Fire, {}, 10);
    for (let i = 0; i < GRENADE_FUSE_TICKS; i++) room.step();
    expect(room.combat.takeBlasts()).toHaveLength(1);
  });

  it("the fuse runs on the thrower's own inputs: a late burst of them doesn't cook it off in the hand", () => {
    const { room, a, b, send } = yard(Weapon.Grenade);
    // Two seconds of Fire held and the release, arriving together long after (a stalled connection catching up).
    const burst: InputCommand[] = [];
    for (let i = 0; i < 60; i++) burst.push({ seq: 1000 + i, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: Buttons.Fire });
    burst.push({ seq: 1060, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0 });
    room.receiveInputs(a.id, burst);
    for (let i = 0; i < 20; i++) send(b.id);
    expect(room.combat.takeBlasts()).toHaveLength(0);
    const g = room.combat.throwables.thrownList()[0]!;
    expect(isDead(room.sim.players.get(a.id)!)).toBe(false);
    // Thrown with about two seconds left on it.
    expect(g.fuse! - room.tick).toBeGreaterThan(GRENADE_FUSE_TICKS - 60 - 25);
  });

  it('switching weapons with the pin out puts it away; being shot down drops it live', () => {
    const { room, a, send } = yard(Weapon.Grenade);
    send(a.id, Buttons.Fire, {}, 10);
    send(a.id, Buttons.Fire, { select: Weapon.Carbine });
    expect(room.combat.windingList()).toEqual([]);
    expect(room.combat.throwables.thrownList()).toHaveLength(0);
    send(a.id, 0, { select: Weapon.Grenade }, 12);
    send(a.id, Buttons.Fire, {}, 10);
    room.combat.hurt(a.id, MAX_HEALTH * 2, room.tick);
    send(a.id, Buttons.Fire);
    const dropped = room.combat.throwables.thrownList();
    expect(dropped).toHaveLength(1);
    expect(Math.hypot(dropped[0]!.x - -2, dropped[0]!.z - 10)).toBeLessThan(1.5);
  });
});

describe('Molotovs', () => {
  it('break where they land and spread burning pools that set people alight and burn them', () => {
    const { room, a, b, send } = yard(Weapon.Molotov, 30);
    send(a.id, Buttons.Fire, { pitch: -0.1 }, 3);
    send(a.id, 0, { pitch: -0.1 });
    expect(room.combat.throwables.thrownList()[0]!.kind).toBe(ThrownKind.Molotov);
    for (let i = 0; i < 60 && room.combat.throwables.thrownList().length; i++) send(b.id);
    expect(room.combat.throwables.thrownList()).toHaveLength(0);
    const fires = room.combat.throwables.fireList();
    expect(fires.length).toBeGreaterThanOrEqual(2);
    const main = fires[0]!;
    expect(main.y).toBeGreaterThan(-0.3);
    expect(main.y).toBeLessThan(0.5);
    // Walk B into the fire.
    room.sim.setPlayer(b.id, { x: main.x, y: main.y, z: main.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(b.id, 0, {}, 25);
    expect(room.combat.burningList()).toContain(b.id);
    expect(room.sim.players.get(b.id)!.health!).toBeLessThan(MAX_HEALTH);
    // It all burns out.
    for (let i = 0; i < FIRE_LIFE_TICKS + 20; i++) room.step();
    expect(room.combat.throwables.fireList()).toHaveLength(0);
  });

  it('a car parked in the fire catches alight', () => {
    const { room, a, b, send } = yard(Weapon.Molotov, 30);
    send(a.id, Buttons.Fire, { pitch: -0.1 }, 3);
    send(a.id, 0, { pitch: -0.1 });
    for (let i = 0; i < 60 && room.combat.throwables.thrownList().length; i++) send(b.id);
    const main = room.combat.throwables.fireList()[0]!;
    const car = { ...createVehicle(901, main.x, main.z, 0), y: room.sim.physics.carGround(main.x, main.z).y };
    room.sim.setVehicle(car);
    for (let i = 0; i < 6 * 30; i++) room.step();
    const v = room.sim.vehicles.get(car.id)!;
    expect(v.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    expect(room.combat.burning.has(car.id) || v.wrecked).toBe(true);
  });

  it('a bottle that hits someone breaks on them and sets them alight', () => {
    const { room, a, b, send } = yard(Weapon.Molotov, 5);
    // Straight at B's chest, flat: from 1.5 m up over the shoulder, 5 m out.
    send(a.id, Buttons.Fire, { pitch: -0.25, yaw: Math.atan2(0.55, 5) }, 2);
    send(a.id, 0, { pitch: -0.25, yaw: Math.atan2(0.55, 5) });
    for (let i = 0; i < 20 && room.combat.throwables.thrownList().length; i++) send(b.id);
    expect(room.combat.burningList()).toContain(b.id);
  });
});

describe('Molotovs and dogs', () => {
  it('a dog in the burning pool catches too, and one standing by as a bottle flies over its head is left alone', () => {
    const { room, a, b, send } = yard(Weapon.Molotov, 30);
    // A dog tied up 5 m ahead, under the bottle's flight.
    const under = room.dogs.tie(-2, 5, 0, room.tick);
    send(a.id, Buttons.Fire, { pitch: -0.1 }, 3);
    send(a.id, 0, { pitch: -0.1 });
    for (let i = 0; i < 60 && room.combat.throwables.thrownList().length; i++) send(b.id);
    const main = room.combat.throwables.fireList()[0]!;
    expect(Math.hypot(main.x + 2, main.z - 5)).toBeGreaterThan(3);
    expect(room.combat.isBurning(under)).toBe(false);
    const dog = room.dogs.tie(main.x, main.z, 0, room.tick);
    send(b.id, 0, {}, 25);
    expect(room.combat.burningList()).toContain(dog);
    expect(room.dogs.dogs.get(dog)!.health).toBeLessThan(room.dogs.dogs.get(under)!.health);
  });
});

describe('throw weapons', () => {
  it('everyone starts with grenades and Molotovs in the testing armory', () => {
    const { room, a } = yard(Weapon.Grenade);
    const owned = room.combat.arms.get(a.id)!.owned;
    expect(owned & (1 << Weapon.Grenade)).toBeTruthy();
    expect(owned & (1 << Weapon.Molotov)).toBeTruthy();
    expect(WEAPONS[Weapon.Grenade]!.kind).toBe('throw');
  });
});
