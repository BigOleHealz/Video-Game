import { beforeAll, describe, expect, it } from 'vitest';
import {
  aimHeight,
  Buttons,
  CITY,
  CITY_WITH_BASE,
  GEAR,
  GEAR_INFO,
  GearActionCode,
  gearBit,
  initPhysics,
  isJetting,
  JET_FUEL_FULL,
  JET_SIDE,
  JET_TARGET,
  MAX_HEALTH,
  MoveMode,
  QUARTERMASTER,
  RocketKind,
  RUNWAY_X,
  shoulderFrame,
  SHOULDER_LOCK_TICKS,
  Weapon,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const JETPACK = GEAR.indexOf('jetpack');

/** A room with A on the runway and player B wearing the pack, hovering `up` m up `gap` m north of A, back to them. */
function sky(options: { up?: number; gap?: number; fuel?: number; layout?: typeof CITY } = {}) {
  const { up = 6, gap = 14, fuel } = options;
  const room = new Room(options.layout ?? CITY_WITH_BASE, { traffic: 0, peds: 0 });
  const a = room.addPlayer();
  const b = room.addPlayer();
  const at = { x: RUNWAY_X, z: -150 };
  room.gear.action(b.id, GearActionCode.Wear, JETPACK);
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: at.x, y: up, z: at.z - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, jetpack: true, mode: MoveMode.Fall, side: JET_SIDE, ...(fuel !== undefined ? { jetFuel: fuel } : {}) });
  let seq = 0;
  let bseq = 0;
  /** One tick: A sends `input` (if any), B keeps hovering facing north (its back to A). */
  const step = (input?: Partial<Omit<InputCommand, 'seq'>>) => {
    if (input) room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: 0, ...input, seq: ++seq, view: room.tick }]);
    room.receiveInputs(b.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: 0, seq: ++bseq, view: room.tick }]);
    room.step();
  };
  /** A's aim at B's middle. */
  const aim = (dy = 1.1) => {
    const p = room.state(a.id)!;
    const q = room.state(b.id)!;
    let yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
    let pitch = 0;
    for (let i = 0; i < 3; i++) {
      const o = shoulderFrame(p.x, p.y, p.z, yaw, pitch, aimHeight(p)).origin;
      yaw = Math.atan2(-(q.x - o.x), -(q.z - o.z));
      pitch = Math.atan2(q.y + dy - o.y, Math.hypot(q.x - o.x, q.z - o.z));
    }
    return { yaw, pitch };
  };
  return { room, a, b, step, aim };
}

/** Switches to the sidearm, then fires one round at a time until one finds B. */
function shootUntilHit(room: Room, target: number, ready: () => void, fire: () => void): void {
  for (let i = 0; i < 20; i++) ready();
  room.combat.takeShots();
  for (let i = 0; i < 40; i++) {
    fire();
    if (room.combat.takeShots().some((s) => s.target === target)) return;
    ready();
  }
  throw new Error('never hit');
}

describe('jetpack on the server', () => {
  it('everyone owns one in the testing armory; nobody under the street armory or in Zombie Survival', () => {
    const testing = new Room(CITY);
    expect(testing.gear.owned(testing.addPlayer().id) & gearBit('jetpack')).not.toBe(0);
    const street = new Room(CITY, { armory: 'street' });
    expect(street.gear.owned(street.addPlayer().id) & gearBit('jetpack')).toBe(0);
    const zombies = new Room(CITY, { mode: 'zombies' });
    expect(zombies.gear.owned(zombies.addPlayer().id) & gearBit('jetpack')).toBe(0);
  });

  it('is sold for its price at the quartermaster under the street armory, and worn puts it on their back', () => {
    const room = new Room(CITY_WITH_BASE, { armory: 'street', traffic: 0, peds: 0 });
    const id = room.addPlayer().id;
    room.economy.give(id, GEAR_INFO.jetpack.price + 5, 'test');
    room.sim.setPlayer(id, { x: QUARTERMASTER.x, y: 0, z: QUARTERMASTER.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.gear.action(id, GearActionCode.Buy, JETPACK);
    expect(room.gear.owned(id) & gearBit('jetpack')).not.toBe(0);
    expect(room.economy.cash(id)).toBe(5);
    room.step();
    expect(room.sim.players.get(id)!.jetpack).toBe(true);
    expect(room.snapshotPlayers().find((p) => p.id === id)!.jetpack).toBe(true);
    room.gear.action(id, GearActionCode.TakeOff, JETPACK);
    room.step();
    expect(room.sim.players.get(id)!.jetpack).toBeUndefined();
  });

  it('flies from the client inputs, and the snapshot carries the flight', () => {
    const { room, b, step } = sky();
    step();
    const snap = room.snapshotPlayers().find((p) => p.id === b.id)!;
    expect(isJetting(snap)).toBe(true);
    expect(snap.jetpack).toBe(true);
    expect(snap.jetFuel).toBeLessThan(JET_FUEL_FULL);
  });

  it('a round into the tanks of a pack more than half full sets it alight and knocks the wearer out of the sky', () => {
    const { room, b, step, aim } = sky();
    step();
    shootUntilHit(room, b.id, () => step({ ...aim(), select: Weapon.Sidearm }), () => step({ ...aim(), buttons: Buttons.Fire }));
    const me = room.sim.players.get(b.id)!;
    expect(isJetting(me)).toBe(false);
    expect(me.jetFuel).toBe(0);
    expect(room.combat.burningPeople.has(b.id)).toBe(true);
    expect(me.health ?? MAX_HEALTH).toBeLessThan(MAX_HEALTH);
  });

  it('a round into a pack under half full only makes it flinch', () => {
    const { room, b, step, aim } = sky({ fuel: JET_FUEL_FULL * 0.3 });
    step();
    shootUntilHit(room, b.id, () => step({ ...aim(), select: Weapon.Sidearm }), () => step({ ...aim(), buttons: Buttons.Fire }));
    const me = room.sim.players.get(b.id)!;
    expect(isJetting(me)).toBe(true);
    expect(me.jetCut).toBeGreaterThan(0);
    expect(room.combat.burningPeople.has(b.id)).toBe(false);
  });

  it('keeps the RPG down in flight: no rocket leaves', () => {
    const { room, b } = sky();
    // B fires its own launcher while flying.
    room.receiveInputs(b.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Launcher, seq: 9000, view: room.tick }]);
    room.step();
    for (let i = 0; i < 40; i++) {
      room.receiveInputs(b.id, [{ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: Buttons.Fire | Buttons.Aim, seq: 9001 + i, view: room.tick }]);
      room.step();
    }
    expect(isJetting(room.sim.players.get(b.id)!)).toBe(true);
    expect(room.combat.rocketList().filter((r) => r.shooter === b.id)).toHaveLength(0);
  });

  it('the Stinger locks a flyer and its missile brings them down', () => {
    const { room, a, b, step, aim } = sky({ up: 30, gap: 120 });
    room.combat.give(a.id, Weapon.Stinger, room.tick);
    for (let i = 0; i < SHOULDER_LOCK_TICKS + 3; i++) step({ ...aim(1), select: Weapon.Stinger, buttons: Buttons.Sights | Buttons.Aim });
    step({ ...aim(1), select: Weapon.Stinger, buttons: Buttons.Sights | Buttons.Aim | Buttons.Fire });
    const missile = room.combat.rocketList().find((r) => r.shooter === a.id);
    expect(missile?.kind).toBe(RocketKind.Stinger);
    expect(missile?.target).toBe(JET_TARGET + b.id);
    for (let i = 0; i < 120 && room.combat.rocketList().length; i++) step({});
    expect(room.combat.rocketList()).toHaveLength(0);
    const me = room.sim.players.get(b.id)!;
    expect(me.health ?? MAX_HEALTH).toBeLessThan(MAX_HEALTH / 2);
  });
});
