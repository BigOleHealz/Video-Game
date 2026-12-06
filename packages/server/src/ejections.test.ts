import { beforeAll, describe, expect, it } from 'vitest';
import {
  BELT_TICKS,
  beltDamage,
  CITY,
  createVehicle,
  ejectGlassDamage,
  EJECT_SPEED,
  initPhysics,
  isFalling,
  MAX_HEALTH,
  Pane,
  paneLevel,
  SHATTERED,
  VehicleModel,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** The casino's east face (it can't be knocked down): a car parked east of it, facing west, drives straight into it. */
const WALL_X = -130 + 16;

function setup(opts: { passenger?: boolean; model?: number } = {}) {
  const room = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false, spawn: { x: 6.5, z: 36, yaw: 0 } });
  const a = room.addPlayer();
  const b = opts.passenger ? room.addPlayer() : null;
  room.step();
  const id = 1;
  const car = room.sim.vehicles.get(id)!;
  const seat = (pid: number, s: number) => room.sim.setPlayer(pid, { ...room.sim.players.get(pid)!, vehicle: id, ...(s ? { seat: s } : {}) });
  if (opts.model !== undefined) room.sim.setVehicle({ ...createVehicle(id, car.x, car.z, car.yaw), model: opts.model });
  room.sim.vehicles.get(id)!.driver = a.id;
  seat(a.id, 0);
  if (b) seat(b.id, 1);
  let seq = 0;
  const drive = (pid: number, moveZ: number) => room.receiveInputs(pid, [{ seq: ++seq, moveX: 0, moveZ, yaw: 0, buttons: 0 }]);
  /** Puts the car `gap` m short of the wall at `speed` m/s and floors it until it hits (and a few ticks more). */
  const crash = (speed: number, gap = 6) => {
    const v = room.sim.vehicles.get(id)!;
    const x = WALL_X + gap + 2.3;
    room.sim.setVehicle({ ...v, x, y: room.sim.physics.carGround(x, 44).y, z: 44, yaw: Math.PI / 2, speed, lateral: 0, spin: 0 });
    let hit = 0;
    const onCrash = room.sim.onCrash!;
    room.sim.onCrash = (car, incoming, nx, nz, c) => {
      if (car.id === id) hit = Math.max(hit, incoming);
      onCrash(car, incoming, nx, nz, c);
    };
    for (let t = 0; t < 20 && !hit; t++) {
      drive(a.id, -1);
      room.step();
    }
    room.sim.onCrash = onCrash;
    return hit;
  };
  const p = (pid: number) => room.sim.players.get(pid)!;
  const v = (): VehicleState => room.sim.vehicles.get(id)!;
  const belt = (pid: number) => {
    // Sit still for the belt to buckle itself.
    for (let t = 0; t < BELT_TICKS + 2; t++) {
      drive(a.id, 0);
      room.step();
    }
    return room.ejections.belted(pid);
  };
  const idle = (ticks: number) => {
    for (let t = 0; t < ticks; t++) {
      drive(a.id, 0);
      if (b) drive(b.id, 0);
      room.step();
    }
  };
  return { room, a, b, p, v, crash, belt, idle };
}

describe('seatbelts', () => {
  it('buckle after 1.5 s sitting in a still car, not while it moves, and at a later stop', () => {
    const { room, a, belt, crash } = setup();
    // Driving off at once: no belt.
    crash(15, 40);
    expect(room.ejections.belted(a.id)).toBe(false);
    // A stop of 1.5 s buckles it.
    expect(belt(a.id)).toBe(true);
  });
});

describe('a hard head-on crash', () => {
  it('throws an unbelted driver and front passenger out through the windscreen, and hurts them when they land', () => {
    const { room, a, b, p, v, crash, idle } = setup({ passenger: true });
    const incoming = crash(26);
    expect(incoming).toBeGreaterThanOrEqual(EJECT_SPEED);
    for (const pid of [a.id, b!.id]) {
      expect(p(pid).vehicle).toBe(0);
      expect(p(pid).down).toBe(true);
      expect(isFalling(p(pid))).toBe(true);
      expect(p(pid).vy).toBeGreaterThan(0);
      // Not hurt yet: the glass and the ground come together on landing.
      expect(p(pid).health).toBe(MAX_HEALTH);
    }
    expect(v().driver).toBe(0);
    expect(paneLevel(v().glass, Pane.Windscreen)).toBe(SHATTERED);
    // The arc's vertical speed goes out in the snapshot, or the thrower's own prediction drops them at once.
    expect(room.snapshotPlayers().find((s) => s.id === a.id)?.vy).toBe(p(a.id).vy);
    const startY = p(a.id).y;
    let top = startY;
    for (let t = 0; t < 90 && isFalling(p(a.id)); t++) {
      idle(1);
      top = Math.max(top, p(a.id).y);
    }
    expect(top).toBeGreaterThan(startY + 0.5);
    expect(isFalling(p(a.id))).toBe(false);
    idle(1);
    expect(p(a.id).health).toBeLessThanOrEqual(MAX_HEALTH - ejectGlassDamage(incoming));
    expect(p(a.id).down).toBe(true);
    room.dispose();
  });

  it('kills at 67 mph and up', () => {
    const { p, a, crash, idle } = setup();
    expect(crash(34)).toBeGreaterThanOrEqual(30);
    expect(p(a.id).vehicle).toBe(0);
    idle(90);
    expect(p(a.id).health ?? MAX_HEALTH).toBeLessThanOrEqual(0);
  });

  it('keeps a belted driver in the seat with a smaller injury', () => {
    const { room, a, p, v, crash, belt } = setup();
    expect(belt(a.id)).toBe(true);
    const incoming = crash(26);
    expect(incoming).toBeGreaterThanOrEqual(EJECT_SPEED);
    room.step();
    expect(p(a.id).vehicle).toBe(1);
    expect(p(a.id).health).toBeCloseTo(MAX_HEALTH - beltDamage(incoming), 0);
    expect(paneLevel(v().glass, Pane.Windscreen)).not.toBe(SHATTERED);
  });

  it('leaves everyone in below 45 mph', () => {
    const { p, a, crash } = setup();
    const incoming = crash(15);
    expect(incoming).toBeGreaterThan(5);
    expect(incoming).toBeLessThan(EJECT_SPEED);
    expect(p(a.id).vehicle).toBe(1);
    expect(p(a.id).health).toBe(MAX_HEALTH);
  });

  it('throws nobody out of a Humvee', () => {
    const { p, a, crash } = setup({ model: VehicleModel.Humvee });
    expect(crash(26)).toBeGreaterThanOrEqual(EJECT_SPEED);
    expect(p(a.id).vehicle).toBe(1);
  });
});
