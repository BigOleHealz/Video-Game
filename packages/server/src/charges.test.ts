import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  CITY,
  CHARGE_CHAIN_TICKS,
  ChargeHold,
  ChargeKind,
  MAX_C4,
  MAX_HEALTH,
  MAX_MINES,
  MINE_ARM_TICKS,
  MINE_CAR_LIFT,
  Weapon,
  createVehicle,
  initPhysics,
  isDead,
  personToWorld,
  vehicleToWorld,
  worldToPerson,
  worldToVehicle,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A at `at` facing north with `weapon` out, B parked far away. No police. Pedestrians cleared off. */
function field(weapon: number, at = { x: -2, z: 10 }) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: at.x + 40, y: 0, z: at.z + 40, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  send(a.id, 0, { select: weapon });
  for (let i = 0; i < 10; i++) room.step();
  room.combat.takeBlasts();
  const charges = () => room.combat.charges.snapshot();
  return { room, a, b, send, charges };
}

describe('frames charges ride in', () => {
  it('a point turned into a tumbling car body and back is the same point', () => {
    const v = { x: 3, y: 0.4, z: -7, yaw: 0.8, pitch: -0.6, roll: 2.1 };
    const w = vehicleToWorld(v, 0.5, 0.3, -1.2);
    const l = worldToVehicle(v, w.x, w.y, w.z);
    expect([l.x, l.y, l.z].map((n) => +n.toFixed(6))).toEqual([0.5, 0.3, -1.2]);
    const p = personToWorld(1, 0, 2, 2.4, 0.2, 1.3, -0.1);
    const back = worldToPerson(1, 0, 2, 2.4, p.x, p.y, p.z);
    expect([back.x, back.y, back.z].map((n) => +n.toFixed(6))).toEqual([0.2, 1.3, -0.1]);
    // Facing north (yaw 0), a body's right is +X and its back is +Z, as the client draws it.
    expect(vehicleToWorld({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, 1, 0, 0).x).toBeCloseTo(1, 6);
    expect(personToWorld(0, 0, 0, Math.PI / 2, 0, 0, -1).x).toBeCloseTo(-1, 6);
  });
});

describe('C4', () => {
  it('is lobbed ahead, sticks to the ground where it lands, and goes off on the detonator from anywhere', () => {
    const { room, a, send, charges } = field(Weapon.C4);
    send(a.id, Buttons.Fire, { pitch: 0.1 });
    expect(charges()).toHaveLength(1);
    expect(charges()[0]).toMatchObject({ owner: a.id, kind: ChargeKind.C4, hold: ChargeHold.Flying });
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.C4]).toBe(MAX_C4 - 1);
    send(a.id, 0, {}, 60);
    const c = charges()[0]!;
    expect(c.hold).toBe(ChargeHold.World);
    // A lob: some metres up the street (north is -Z), lying on the road.
    expect(10 - c.z).toBeGreaterThan(5);
    expect(10 - c.z).toBeLessThan(30);
    expect(c.ny).toBeGreaterThan(0.9);
    expect(c.y).toBeLessThan(0.3);
    // The detonator works with another weapon in hand.
    send(a.id, 0, { select: Weapon.Carbine }, 10);
    room.combat.takeBlasts();
    send(a.id, Buttons.Detonate);
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.z).toBeCloseTo(c.z, 1);
    expect(charges()).toHaveLength(0);
    send(a.id, 0, { select: Weapon.C4 }, 2);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.C4]).toBe(MAX_C4);
  });

  it('holds at most MAX_C4 out at once', () => {
    const { a, send, charges } = field(Weapon.C4);
    for (let i = 0; i < MAX_C4 + 2; i++) {
      send(a.id, Buttons.Fire, { pitch: 0.3 });
      send(a.id, 0, { pitch: 0.3 }, 20);
    }
    expect(charges()).toHaveLength(MAX_C4);
  });

  it('goes out once a press: holding Fire throws one, not one each cooldown', () => {
    const { a, send, charges } = field(Weapon.C4);
    send(a.id, Buttons.Fire, { pitch: 0.3 }, 90);
    expect(charges()).toHaveLength(1);
  });

  it('sticks to a car it hits and rides along on it; going off, it wrecks the car', () => {
    const { room, a, send, charges } = field(Weapon.C4);
    const car = createVehicle(900, -2, 4, 0);
    room.sim.setVehicle(car);
    room.step();
    send(a.id, Buttons.Fire, { pitch: -0.05 });
    send(a.id, 0, {}, 30);
    const c = charges()[0]!;
    expect(c.hold).toBe(ChargeHold.Vehicle);
    expect(c.target).toBe(900);
    const v = room.sim.vehicles.get(900)!;
    // On the car's near (back, +Z) end or its roof, not floating off it.
    expect(Math.abs(c.lz) + Math.abs(c.ly)).toBeGreaterThan(0.5);
    v.x += 6;
    v.yaw = 1;
    room.step();
    const w = vehicleToWorld(v, c.lx, c.ly, c.lz);
    expect(Math.hypot(charges()[0]!.x - w.x, charges()[0]!.z - w.z)).toBeLessThan(1e-3);
    room.combat.takeBlasts();
    send(a.id, Buttons.Detonate);
    // The charge's blast, and the car's own tank going up with it.
    expect(room.combat.takeBlasts().length).toBeGreaterThanOrEqual(1);
    // Blown up at once, and thrown.
    const after = room.sim.vehicles.get(900)!;
    expect(after.wrecked).toBe(true);
    expect(after.vy ?? 0).toBeGreaterThan(0);
  });

  it('sticks to a person it hits, goes where they go, and kills them', () => {
    const { room, a, b, send, charges } = field(Weapon.C4);
    room.sim.setPlayer(b.id, { x: -2, y: 0, z: 6, vx: 0, vz: 0, yaw: Math.PI, vehicle: 0, health: MAX_HEALTH });
    room.step();
    // From over the right shoulder, at B's chest.
    send(a.id, Buttons.Fire, { pitch: -0.05, yaw: Math.atan2(0.55, 4) });
    send(a.id, 0, {}, 15);
    const c = charges()[0]!;
    expect(c.hold).toBe(ChargeHold.Person);
    expect(c.target).toBe(b.id);
    expect(c.ly).toBeGreaterThanOrEqual(1);
    room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: 10, z: -20 });
    room.step();
    expect(Math.hypot(charges()[0]!.x - 10, charges()[0]!.z + 20)).toBeLessThan(0.4);
    send(a.id, Buttons.Detonate);
    expect(isDead(room.state(b.id)!)).toBe(true);
  });

  it("goes with its owner when they leave the room", () => {
    const { room, a, send, charges } = field(Weapon.C4);
    send(a.id, Buttons.Fire, { pitch: 0.2 });
    expect(charges()).toHaveLength(1);
    room.removePlayer(a.id);
    expect(charges()).toHaveLength(0);
  });
});

describe('landmines', () => {
  /** A lays a mine and walks off it; returns where it lies. */
  function laid() {
    const f = field(Weapon.Mine);
    f.send(f.a.id, Buttons.Fire);
    const m = f.charges()[0]!;
    f.room.sim.setPlayer(f.a.id, { ...f.room.state(f.a.id)!, x: m.x + 15, z: m.z });
    return { ...f, m };
  }

  it('is laid on the ground just ahead of the feet and arms after a moment', () => {
    const { send, a, m, charges } = laid();
    expect(m).toMatchObject({ kind: ChargeKind.Mine, hold: ChargeHold.World, armed: false });
    expect(m.z).toBeCloseTo(10 - 0.7, 1);
    expect(m.y).toBeLessThan(0.2);
    send(a.id, 0, {}, MINE_ARM_TICKS);
    expect(charges()[0]!.armed).toBe(true);
  });

  it("doesn't go off under someone before it's armed; once armed, the next step on it kills", () => {
    const { room, send, a, b, m, charges } = laid();
    room.sim.setPlayer(b.id, { x: m.x + 0.2, y: 0, z: m.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(a.id, 0, {}, 5);
    expect(charges()).toHaveLength(1);
    room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: m.x + 5 });
    send(a.id, 0, {}, MINE_ARM_TICKS);
    room.combat.takeBlasts();
    room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: m.x + 0.3 });
    send(a.id);
    expect(charges()).toHaveLength(0);
    expect(room.combat.takeBlasts()).toHaveLength(1);
    expect(isDead(room.state(b.id)!)).toBe(true);
  });

  it('throws a car that drives onto it up in the air, and wrecks it', () => {
    const { room, send, a, m } = laid();
    send(a.id, 0, {}, MINE_ARM_TICKS);
    const car = createVehicle(900, m.x + 1, m.z + 0.8, 0);
    room.sim.setVehicle(car);
    room.step();
    const v = room.sim.vehicles.get(900)!;
    // The blast's own throw from right under it and the mine's extra kick: some 7 m up.
    expect(v.vy ?? 0).toBeGreaterThan(MINE_CAR_LIFT + 6);
    expect(v.wrecked).toBe(true);
  });

  it('a sixth mine takes up the oldest', () => {
    const { room, a, send, charges } = field(Weapon.Mine);
    const first: number[] = [];
    for (let i = 0; i < MAX_MINES + 1; i++) {
      room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: -2 + i * 0.0, z: 10 - i * 3 });
      send(a.id, Buttons.Fire);
      send(a.id, 0, {}, 30);
      if (i === 0) first.push(charges()[0]!.id);
    }
    expect(charges()).toHaveLength(MAX_MINES);
    expect(charges().some((c) => c.id === first[0])).toBe(false);
  });

  it('a blast beside a mine sets it off too, a moment later', () => {
    const { room, send, a, m, charges } = laid();
    send(a.id, 0, {}, MINE_ARM_TICKS);
    room.combat.takeBlasts();
    room.combat.blast(m.x + 2, 0.5, m.z, room.tick);
    expect(charges()).toHaveLength(1);
    send(a.id, 0, {}, CHARGE_CHAIN_TICKS);
    expect(charges()).toHaveLength(0);
    expect(room.combat.takeBlasts()).toHaveLength(2);
  });
});
