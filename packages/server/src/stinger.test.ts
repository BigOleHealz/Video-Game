import { beforeAll, describe, expect, it } from 'vitest';
import {
  AIRCRAFT_ID_BASE,
  aimHeight,
  aircraftSpec,
  BASE_PICKUP_SPOTS,
  Buttons,
  CITY,
  CITY_WITH_BASE,
  FLARE_TARGET,
  initPhysics,
  isTank,
  LOADOUTS,
  MAX_HEALTH,
  RocketKind,
  RUNWAY_X,
  shoulderFrame,
  SHOULDER_LOCK_TICKS,
  SMOKE_LOAD,
  SMOKE_RELOAD_TICKS,
  SMOKE_TARGET,
  ThreatLevel,
  VEHICLE_HEALTH,
  Weapon,
  weaponBit,
  type InputCommand,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const APACHE = AIRCRAFT_ID_BASE;

/**
 * A military room with player A standing on the runway at `at`, holding the Stinger, and `hold(target, buttons, ticks)`
 * aiming them at a vehicle's middle (re-aimed each tick) while `pin` keeps it where the test wants it.
 */
function range(at = { x: RUNWAY_X, z: -150 }) {
  const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
  const a = room.addPlayer();
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.combat.give(a.id, Weapon.Stinger, room.tick);
  let seq = 0;
  let pin = (): void => {};
  const send = (input: Partial<Omit<InputCommand, 'seq'>>) => {
    pin();
    room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Stinger, ...input, seq: ++seq, view: room.tick }]);
    room.step();
  };
  const aimAt = (v: VehicleState) => {
    const p = room.state(a.id)!;
    const cy = v.y + (v.model === 6 ? 1 : aircraftSpec(v).centre);
    // Iterate once: the aim's origin over the shoulder moves a little with the aim.
    let yaw = Math.atan2(-(v.x - p.x), -(v.z - p.z));
    let pitch = 0;
    for (let i = 0; i < 3; i++) {
      const o = shoulderFrame(p.x, p.y, p.z, yaw, pitch, aimHeight(p)).origin;
      yaw = Math.atan2(-(v.x - o.x), -(v.z - o.z));
      pitch = Math.atan2(cy - o.y, Math.hypot(v.x - o.x, v.z - o.z));
    }
    return { yaw, pitch };
  };
  const hold = (v: VehicleState, buttons: number, ticks: number) => {
    for (let i = 0; i < ticks; i++) send({ ...aimAt(v), buttons });
  };
  return { room, a, send, hold, aimAt, setPin: (f: () => void) => (pin = f) };
}

/** The Apache pinned `up` m over the runway `ahead` m north of the shooter, flying north at `speed` once it flees. */
function airborneApache(sc: ReturnType<typeof range>, ahead = 220, up = 45) {
  const heli = sc.room.sim.vehicles.get(APACHE)!;
  const p = sc.room.state(sc.a.id)!;
  const at = { x: p.x, y: up, z: p.z - ahead };
  let speed = 0;
  sc.setPin(() => {
    at.z -= speed / 30;
    Object.assign(heli, { x: at.x, y: at.y, z: at.z, vy: 0, yaw: 0, speed, lateral: 0, pitch: 0, roll: 0, steer: 1 });
  });
  return { heli, flee: (s: number) => (speed = s) };
}

function tankOf(room: Room): VehicleState {
  return [...room.sim.vehicles.values()].find((v) => isTank(v))!;
}

describe('the Stinger', () => {
  it('nobody starts with it; two lie on the military base, and walking over one picks it up', () => {
    expect(LOADOUTS.testing.owned & weaponBit(Weapon.Stinger)).toBe(0);
    expect(LOADOUTS.street.owned & weaponBit(Weapon.Stinger)).toBe(0);
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    const base = room.pickups.list().filter((k) => k.weapon === Weapon.Stinger);
    const stingers = BASE_PICKUP_SPOTS.filter((k) => k.weapon === Weapon.Stinger).length;
    expect(base).toHaveLength(stingers);
    expect(new Room(CITY).pickups.list().some((k) => k.weapon === Weapon.Stinger)).toBe(false);
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { x: base[0]!.x, y: 0, z: base[0]!.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.step();
    expect((room.snapshotPlayers().find((p) => p.id === a.id)!.owned ?? 0) & weaponBit(Weapon.Stinger)).not.toBe(0);
    expect(room.pickups.list().filter((k) => k.weapon === Weapon.Stinger)).toHaveLength(stingers - 1);
  });

  it('aimed down at a helicopter it seeks, then locks after the hold, and the crew are warned of each', () => {
    const sc = range();
    const { heli } = airborneApache(sc);
    sc.hold(heli, Buttons.Sights, 2);
    expect(sc.room.combat.threatList(sc.room.tick)).toEqual([{ vehicle: APACHE, level: ThreatLevel.Seek, rocket: 0 }]);
    sc.hold(heli, Buttons.Sights, SHOULDER_LOCK_TICKS);
    expect(sc.room.combat.threatList(sc.room.tick)).toEqual([{ vehicle: APACHE, level: ThreatLevel.Lock, rocket: 0 }]);
    // Not aiming down it: no seeker, no warning.
    sc.hold(heli, 0, 1);
    expect(sc.room.combat.threatList(sc.room.tick)).toEqual([]);
  });

  it('fired locked, the missile chases the fleeing helicopter (the crew see it tracking them) and brings it down', () => {
    const sc = range();
    const { heli, flee } = airborneApache(sc);
    sc.hold(heli, Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    sc.hold(heli, Buttons.Sights | Buttons.Fire, 1);
    const missile = sc.room.combat.rocketList().find((r) => r.shooter === sc.a.id)!;
    expect(missile.kind).toBe(RocketKind.Stinger);
    expect(missile.target).toBe(APACHE);
    flee(50);
    sc.send({});
    expect(sc.room.combat.threatList(sc.room.tick)).toEqual([{ vehicle: APACHE, level: ThreatLevel.Missile, rocket: missile.id }]);
    for (let i = 0; i < 90 && sc.room.combat.rocketList().length; i++) sc.send({});
    expect(sc.room.combat.rocketList()).toHaveLength(0);
    expect(heli.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH / 2);
  });

  it('fired before the lock is made, it flies straight where it was aimed and misses a fleeing helicopter', () => {
    const sc = range();
    const { heli, flee } = airborneApache(sc);
    // Long enough to have the launcher up, short of the lock.
    sc.hold(heli, Buttons.Sights, 12);
    sc.hold(heli, Buttons.Sights | Buttons.Fire, 1);
    const missile = sc.room.combat.rocketList().find((r) => r.shooter === sc.a.id)!;
    expect(missile.target).toBeUndefined();
    flee(60);
    for (let i = 0; i < 90 && sc.room.combat.rocketList().length; i++) sc.send({});
    expect(heli.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('a helicopter that drops flares as the missile comes pulls it off and escapes', () => {
    const sc = range();
    const { heli, flee } = airborneApache(sc, 320);
    sc.hold(heli, Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    sc.hold(heli, Buttons.Sights | Buttons.Fire, 1);
    const missile = sc.room.combat.rocketList().find((r) => r.shooter === sc.a.id)!;
    flee(40);
    for (let i = 0; i < 4; i++) sc.send({});
    for (let i = 0; i < 3; i++) {
      expect(sc.room.combat.dropFlares(heli, sc.room.tick)).toBe(true);
      sc.send({});
      sc.send({});
    }
    expect(sc.room.combat.rocketList().find((r) => r.id === missile.id)?.target).toBeGreaterThanOrEqual(FLARE_TARGET);
    for (let i = 0; i < 90 && sc.room.combat.rocketList().length; i++) sc.send({});
    expect(heli.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('locks a tank too, and the missile strikes it', () => {
    const sc = range();
    const tank = tankOf(sc.room);
    const p = sc.room.state(sc.a.id)!;
    Object.assign(tank, { x: p.x, z: p.z - 180, y: 0, yaw: Math.PI, speed: 0, turret: 0 });
    sc.room.sim.setVehicle(tank);
    const health = tank.health ?? VEHICLE_HEALTH;
    sc.hold(tank, Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    expect(sc.room.combat.threatList(sc.room.tick)).toEqual([{ vehicle: tank.id, level: ThreatLevel.Lock, rocket: 0 }]);
    sc.hold(tank, Buttons.Sights | Buttons.Fire, 1);
    expect(sc.room.combat.rocketList()[0]?.target).toBe(tank.id);
    for (let i = 0; i < 60 && sc.room.combat.rocketList().length; i++) sc.send({});
    expect(tank.health ?? VEHICLE_HEALTH).toBeLessThan(health);
  });
});

describe("the tank's smoke screen", () => {
  /** The tank 400 m north of a Stinger on the runway, facing the shooter, with player B at its controls. */
  function duel() {
    const sc = range({ x: RUNWAY_X, z: -100 });
    const tank = tankOf(sc.room);
    const p = sc.room.state(sc.a.id)!;
    Object.assign(tank, { x: p.x, z: p.z - 260, y: 0, yaw: Math.PI, speed: 0, turret: 0 });
    sc.room.sim.setVehicle(tank);
    const b = sc.room.addPlayer();
    sc.room.sim.setPlayer(b.id, { x: tank.x, y: 0, z: tank.z, vx: 0, vz: 0, yaw: 0, vehicle: tank.id, health: MAX_HEALTH });
    tank.driver = b.id;
    let seq = 0;
    const crew = (buttons: number) => sc.room.receiveInputs(b.id, [{ moveX: 0, moveZ: 0, yaw: Math.PI, pitch: 0, buttons, seq: ++seq, view: sc.room.tick }]);
    return { ...sc, tank, crew };
  }

  it('X fires a salvo from the dischargers while it holds one, and they reload in time', () => {
    const { room, tank, crew, send } = duel();
    for (let i = 0; i < 16; i++) send({});
    expect(tank.flares).toBe(SMOKE_LOAD);
    crew(Buttons.Flare);
    send({});
    expect(tank.flares).toBe(SMOKE_LOAD - 1);
    expect(room.combat.smokeList()).toHaveLength(1);
    expect(room.combat.smokeList()[0]).toMatchObject({ vehicle: tank.id });
    for (let i = 0; i < 200; i++) {
      crew(Buttons.Flare);
      send({});
    }
    expect(tank.flares).toBe(0);
    expect(room.combat.smokeList()).toHaveLength(SMOKE_LOAD);
    for (let i = 0; i < SMOKE_RELOAD_TICKS + 30; i++) send({});
    expect(tank.flares).toBe(1);
    expect(room.snapshotVehicles().find((v) => v.id === tank.id)!.flares).toBe(1);
  });

  it("the Stinger can't lock a tank behind its smoke", () => {
    const { room, tank, crew, send, hold } = duel();
    crew(Buttons.Flare);
    send({});
    for (let i = 0; i < 60; i++) send({});
    hold(tank, Buttons.Sights, SHOULDER_LOCK_TICKS + 5);
    expect(room.combat.threatList(room.tick)).toEqual([]);
  });

  it('a missile already tracking the tank loses it in the smoke and bursts inside the cloud, short of the tank', () => {
    const { room, tank, crew, send, hold } = duel();
    const health = tank.health ?? VEHICLE_HEALTH;
    hold(tank, Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    hold(tank, Buttons.Sights | Buttons.Fire, 1);
    const missile = room.combat.rocketList()[0]!;
    expect(missile.target).toBe(tank.id);
    // The crew hear the warning and pop smoke.
    crew(Buttons.Flare);
    send({});
    let decoyed = false;
    for (let i = 0; i < 90 && room.combat.rocketList().length; i++) {
      send({});
      decoyed ||= (room.combat.rocketList()[0]?.target ?? 0) >= SMOKE_TARGET;
    }
    expect(decoyed).toBe(true);
    expect(room.combat.rocketList()).toHaveLength(0);
    expect(tank.health ?? VEHICLE_HEALTH).toBe(health);
  });
});
