import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLAST_RADIUS,
  Buttons,
  CITY,
  createVehicle,
  initPhysics,
  isDead,
  MAX_HEALTH,
  MoveMode,
  PERSON_BURN_TICKS,
  PERSON_BURN_PERIOD,
  BURN_DEATH_SECONDS,
  BURN_SPREAD_EVERY,
  BURN_SPREAD_RANGE,
  CHARRED_BODY_TICKS,
  TICK_HZ,
  burnDamage,
  onLand,
  SHOULDER_OFFSET,
  VEHICLE_HEALTH,
  Weapon,
  WEAPONS,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const flamer = WEAPONS[Weapon.Flamethrower]!;

/** A at (-2, 10) facing north with the flamethrower out, B `gap` metres up the street (or `side` metres off to the east). */
function range(gap: number, side = 0) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2 + side, y: 0, z: 10 - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  send(a.id, 0, { select: Weapon.Flamethrower });
  for (let i = 0; i < 10; i++) room.step();
  const health = (id: number) => room.state(id)!.health ?? MAX_HEALTH;
  return { room, a, b, send, health };
}

describe('flamethrower', () => {
  it('burns someone in the stream and sets them alight; the fire keeps hurting after the trigger lets go', () => {
    const { room, a, b, send, health } = range(5);
    send(a.id, Buttons.Fire);
    expect(health(b.id)).toBe(MAX_HEALTH - flamer.damage);
    expect(room.combat.burningList()).toContain(b.id);
    expect(room.combat.flamingList(room.tick)).toEqual([a.id]);
    const after = health(b.id);
    send(a.id, 0, {}, 30);
    expect(room.combat.flamingList(room.tick)).toEqual([]);
    expect(health(b.id)).toBeLessThan(after);
    expect(room.combat.burningList()).toContain(b.id);
  });

  it('uses a pulse of fuel every `interval` ticks while held, and refuels when the tank is dry', () => {
    const { room, a, send } = range(50);
    const arms = room.combat.arms.get(a.id)!;
    send(a.id, Buttons.Fire, {}, 20);
    expect(arms.ammo[Weapon.Flamethrower]).toBe(flamer.magazine - 20 / flamer.interval);
    arms.ammo[Weapon.Flamethrower] = 0;
    send(a.id, Buttons.Fire);
    expect(arms.reloadUntil).toBeGreaterThan(room.tick);
    expect(room.combat.flamingList(room.tick + 3)).toEqual([]);
  });

  it('reaches no further than its range, and not to the side of the cone', () => {
    const far = range(flamer.range + 3);
    far.send(far.a.id, Buttons.Fire, {}, 10);
    expect(far.health(far.b.id)).toBe(MAX_HEALTH);
    expect(far.room.combat.burningList()).toEqual([]);
    const beside = range(4, 4);
    beside.send(beside.a.id, Buttons.Fire, {}, 10);
    expect(beside.health(beside.b.id)).toBe(MAX_HEALTH);
  });

  it('does not burn through a wall', () => {
    const { room, a, b, send, health } = range(50);
    // Either side of the café's west wall (x 9): A west of it facing east, B inside.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: 5, z: 16 });
    room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: 11, z: 16 });
    send(a.id, Buttons.Fire, { yaw: -Math.PI / 2 }, 10);
    expect(health(b.id)).toBe(MAX_HEALTH);
  });

  it('burns out after PERSON_BURN_TICKS, and goes out in the water', () => {
    const { room, a, b, send, health } = range(5);
    send(a.id, Buttons.Fire);
    for (let i = 0; i <= PERSON_BURN_TICKS; i++) room.step();
    expect(room.combat.burningList()).toEqual([]);
    expect(isDead(room.state(b.id)!)).toBe(false);
    const left = health(b.id);
    room.combat.ignite(b.id, room.tick, a.id);
    room.sim.players.get(b.id)!.mode = MoveMode.Swim;
    room.combat.step(room.tick + 1);
    expect(room.combat.burningList()).toEqual([]);
    expect(health(b.id)).toBe(left);
    // Swimmers don't catch at all.
    room.combat.ignite(b.id, room.tick, a.id);
    expect(room.combat.burningList()).toEqual([]);
  });

  it('takes its time: a moment in the stream leaves them burning, not dead; held on them it kills', () => {
    const { room, a, b, send } = range(5);
    send(a.id, Buttons.Fire, {}, 10);
    send(a.id, 0, {}, 2 * TICK_HZ);
    expect(isDead(room.state(b.id)!)).toBe(false);
    expect(room.combat.burningList()).toContain(b.id);
    send(a.id, Buttons.Fire, {}, 6 * TICK_HZ);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(room.combat.burningList()).not.toContain(b.id);
  });

  it('spreads to anyone the burning person comes up against', () => {
    const { room, a, b } = range(BURN_SPREAD_RANGE * 0.6);
    room.combat.ignite(b.id, room.tick, a.id);
    for (let i = 0; i <= BURN_SPREAD_EVERY + 1; i++) room.step();
    expect(room.combat.burningList()).toContain(a.id);
  });

  it('does not spread across a gap', () => {
    const { room, a, b } = range(BURN_SPREAD_RANGE + 1.5);
    room.combat.ignite(b.id, room.tick, a.id);
    for (let i = 0; i < 30; i++) room.step();
    expect(room.combat.burningList()).not.toContain(a.id);
  });

  it('heats a car in the stream until it catches fire', () => {
    const { room, a, send } = range(50);
    room.sim.setVehicle(createVehicle(900, -2, 4, 0));
    room.step();
    const pulses = Math.ceil(VEHICLE_HEALTH / flamer.vehicleBurn!);
    send(a.id, Buttons.Fire, {}, pulses * flamer.interval + 2);
    expect(room.sim.vehicles.get(900)!.health).toBe(0);
    expect(room.combat.burning.has(900)).toBe(true);
  });

  it('does nothing from a car', () => {
    const { room, a, b, send, health } = range(5);
    const car = createVehicle(900, -2, 10, 0);
    room.sim.setVehicle(car);
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, vehicle: 900 });
    car.driver = a.id;
    send(a.id, Buttons.Fire, {}, 4);
    expect(health(b.id)).toBe(MAX_HEALTH);
    expect(room.combat.flamingList(room.tick)).toEqual([]);
  });
});

describe('the flamethrower on pedestrians', () => {
  it('sets a pedestrian in the stream alight', () => {
    const room = new Room(CITY, { police: false, cruisers: false, peds: 6 });
    const a = room.addPlayer();
    room.step();
    const ped = room.peds.targets()[0]!;
    // Two and a half metres behind them, the crosshair (over the right shoulder) on them.
    const yaw = 0;
    room.sim.setPlayer(a.id, { x: ped.x - SHOULDER_OFFSET, y: ped.y, z: ped.z + 2.5, vx: 0, vz: 0, yaw, vehicle: 0, health: MAX_HEALTH });
    let seq = 0;
    room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, view: room.tick, buttons: 0, select: Weapon.Flamethrower }]);
    // Out once the switch is done.
    for (let i = 0; i < 12; i++) room.step();
    room.receiveInputs(a.id, [{ seq: seq + 1, moveX: 0, moveZ: 0, yaw, pitch: -0.1, view: room.tick, buttons: Buttons.Fire }]);
    room.step();
    expect(room.combat.burningList()).toContain(ped.id);
  });
});

describe('pedestrians on fire', () => {
  function lit() {
    const room = new Room(CITY, { police: false, cruisers: false, peds: 0 });
    const a = room.addPlayer();
    room.step();
    const id = room.peds.post(-2, 4, 0, 0);
    room.step();
    room.combat.ignite(id, room.tick, a.id);
    const ped = room.peds.peds.get(id)!;
    return { room, a, id, ped };
  }

  it('run about screaming for several seconds before the fire kills them, and lie charred a long while', () => {
    const { room, a, id, ped } = lit();
    const from = { x: ped.x, z: ped.z };
    let moved = 0;
    let lastX = ped.x;
    let lastZ = ped.z;
    for (let i = 0; i < 3 * TICK_HZ; i++) {
      room.step();
      moved += Math.hypot(ped.x - lastX, ped.z - lastZ);
      lastX = ped.x;
      lastZ = ped.z;
    }
    // Still alive, still burning, and running (not walking, not standing at their post).
    expect(ped.health).toBeGreaterThan(0);
    expect(room.combat.burningList()).toContain(id);
    expect(moved / 3).toBeGreaterThan(2.5);
    expect(room.peds.snapshot().find((s) => s.id === id)?.running).toBe(true);
    expect(Math.hypot(ped.x - from.x, ped.z - from.z)).toBeGreaterThan(0.5);
    let killedAt = 0;
    for (let i = 0; i < (BURN_DEATH_SECONDS + 2) * TICK_HZ && !killedAt; i++) {
      room.step();
      if (ped.health <= 0) killedAt = room.tick;
    }
    expect(killedAt).toBeGreaterThan(0);
    expect(room.combat.burningList()).not.toContain(id);
    void a;
    // A body normally goes after 20 s; a charred one stays.
    for (let i = 0; i < 25 * TICK_HZ; i++) room.step();
    expect(room.peds.peds.has(id)).toBe(true);
    for (let i = 0; i < CHARRED_BODY_TICKS; i++) room.step();
    expect(room.peds.peds.has(id)).toBe(false);
  });

  it('never run into the bay', () => {
    const { room, ped } = lit();
    for (let i = 0; i < 6 * TICK_HZ && ped.health > 0; i++) {
      room.step();
      expect(onLand(room.sim.layout, ped.x, ped.z)).toBe(true);
    }
  });

  it('take a burning officer the same way: as long, whatever their health', () => {
    expect(burnDamage(100) * (BURN_DEATH_SECONDS * TICK_HZ / PERSON_BURN_PERIOD)).toBeGreaterThanOrEqual(95);
    expect(burnDamage(40) * (BURN_DEATH_SECONDS * TICK_HZ / PERSON_BURN_PERIOD)).toBeGreaterThanOrEqual(38);
    expect(burnDamage(40) * ((BURN_DEATH_SECONDS - 1.5) * TICK_HZ / PERSON_BURN_PERIOD)).toBeLessThan(40);
  });
});

describe('blasts set people alight', () => {
  it('survivors close to the centre catch fire; those further out are only hurt', () => {
    // B 0.45 of the radius from the blast (close enough to catch, far enough to live), A 0.7 of it.
    const { room, a, b, health } = range(BLAST_RADIUS * 0.25);
    room.combat.blast(-2, 0.7, 10 - BLAST_RADIUS * 0.7, room.tick);
    expect(isDead(room.state(b.id)!)).toBe(false);
    expect(room.combat.burningList()).toContain(b.id);
    expect(health(a.id)).toBeLessThan(MAX_HEALTH);
    expect(room.combat.burningList()).not.toContain(a.id);
  });
});
