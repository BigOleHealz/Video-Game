import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLAST_RADIUS,
  BODY_PIVOT,
  Buttons,
  FLIPPED_FIRE_TICKS,
  lowestPoint,
  offWheels,
  tumbleBody,
  vehicleActive,
  CITY,
  createVehicle,
  initPhysics,
  isDead,
  MAX_HEALTH,
  MAX_ROCKETS,
  ROCKET_LIFE_TICKS,
  ROCKET_SPEED,
  rocketAt,
  TICK_DT,
  VEHICLE_HEALTH,
  Weapon,
  WEAPONS,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const rpg = WEAPONS[Weapon.Launcher]!;

/** A at (-2, 10) facing north with the rocket launcher out, B `gap` metres up the street. No traffic or police. */
function range(gap: number) {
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
  send(a.id, 0, { select: Weapon.Launcher });
  for (let i = 0; i < 10; i++) room.step();
  room.combat.takeBlasts();
  // From over the right shoulder (0.55 m) at B's chest.
  const aim = { yaw: Math.atan2(0.55, gap), pitch: Math.atan2(1.0 - 1.5, gap) };
  return { room, a, b, send, aim };
}

describe('rocket launcher', () => {
  it('fires one rocket that flies straight at ROCKET_SPEED, then reloads', () => {
    const { room, a, send } = range(200);
    send(a.id, Buttons.Fire, { pitch: 0.3 });
    const rockets = room.combat.rocketList();
    expect(rockets).toHaveLength(1);
    const r = rockets[0]!;
    expect(r.shooter).toBe(a.id);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.ammo[Weapon.Launcher]).toBe(0);
    expect(arms.reloadUntil).toBeGreaterThan(room.tick);
    // Holding the trigger fires nothing more until the reload is done.
    send(a.id, Buttons.Fire, { pitch: 0.3 }, 5);
    expect(room.combat.rocketList()).toHaveLength(1);
    const at = rocketAt(r, room.tick);
    expect(Math.hypot(at.x - r.x, at.y - r.y, at.z - r.z)).toBeCloseTo((room.tick - r.tick) * TICK_DT * ROCKET_SPEED, 3);
    send(a.id, 0, {}, rpg.reloadTicks);
    expect(arms.ammo[Weapon.Launcher]).toBe(1);
  });

  it('a rocket that meets someone bursts on them: a blast event, and they die', () => {
    const { room, a, b, send, aim } = range(25);
    send(a.id, Buttons.Fire, aim);
    // 25 m at 45 m/s is under 17 ticks.
    for (let i = 0; i < 20 && room.combat.rocketList().length; i++) room.step();
    expect(room.combat.rocketList()).toHaveLength(0);
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(Math.hypot(blasts[0]!.x - -2, blasts[0]!.z - (10 - 25))).toBeLessThan(1.5);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(isDead(room.state(a.id)!)).toBe(false);
  });

  it('bursts at the ground, not under it', () => {
    const { room, a, send } = range(200);
    // Straight down into the street: it goes off at the road, not under it.
    send(a.id, Buttons.Fire, { pitch: -0.6 });
    for (let i = 0; i < 10 && room.combat.rocketList().length; i++) room.step();
    const ground = room.combat.takeBlasts();
    expect(ground).toHaveLength(1);
    expect(ground[0]!.y).toBeGreaterThan(-0.05);
  });

  it('bursts on the near side of a wall', () => {
    const { room, a, send } = range(200);
    // West of the café's west wall (x 9), facing east at it.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: 1, z: 16 });
    send(a.id, Buttons.Fire, { yaw: -Math.PI / 2 });
    for (let i = 0; i < 10 && room.combat.rocketList().length; i++) room.step();
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.x).toBeLessThan(9);
    expect(blasts[0]!.x).toBeGreaterThan(8);
  });

  it('bursts in the air at the end of its range when it meets nothing', () => {
    const { room, a, send } = range(200);
    send(a.id, Buttons.Fire, { pitch: 1.2 });
    const r = room.combat.rocketList()[0]!;
    for (let i = 0; i < ROCKET_LIFE_TICKS + 2 && room.combat.rocketList().length; i++) room.step();
    const sky = room.combat.takeBlasts();
    expect(sky).toHaveLength(1);
    expect(Math.hypot(sky[0]!.x - r.x, sky[0]!.y - r.y, sky[0]!.z - r.z)).toBeGreaterThan(rpg.range - ROCKET_SPEED * TICK_DT * 2);
  });

  it('keeps no more than MAX_ROCKETS in the air: the oldest bursts to make room', () => {
    const { room, a, send } = range(200);
    const arms = room.combat.arms.get(a.id)!;
    for (let i = 0; i <= MAX_ROCKETS; i++) {
      arms.reloadUntil = 0;
      arms.ammo[Weapon.Launcher] = 1;
      arms.nextShot = 0;
      send(a.id, Buttons.Fire, { pitch: 1.2 });
      send(a.id, 0);
    }
    expect(room.combat.rocketList()).toHaveLength(MAX_ROCKETS);
    expect(room.combat.takeBlasts()).toHaveLength(1);
  });

  it('does nothing from a car', () => {
    const { room, a, send } = range(200);
    const car = createVehicle(900, -2, 10, 0);
    room.sim.setVehicle(car);
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, vehicle: 900 });
    car.driver = a.id;
    send(a.id, Buttons.Fire);
    expect(room.combat.rocketList()).toHaveLength(0);
  });
});

describe('blasts push the world about', () => {
  it('shoves a parked car away from the centre and lifts it off the ground', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    const car = createVehicle(900, 20, -14, 0);
    room.sim.setVehicle(car);
    room.step();
    // Three metres west of it, at the fuel tank's height.
    room.combat.blast(17, 0.7, -14, room.tick);
    const v = room.sim.vehicles.get(900)!;
    expect(v.vy).toBeGreaterThan(1.5);
    const x0 = v.x;
    for (let i = 0; i < 10; i++) room.step();
    expect(room.sim.vehicles.get(900)!.x).toBeGreaterThan(x0 + 0.5);
  });

  it('a blast beside a car rolls it over away from the blast and throws it on', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    // Facing north (-Z): its right is +X. The rocket goes off three metres off its left side, low (near enough to
    // throw it, not quite enough to set it alight).
    room.sim.setVehicle(createVehicle(900, 20, -14, 0));
    room.step();
    room.combat.blast(17, 0.5, -14, room.tick);
    const v = room.sim.vehicles.get(900)!;
    let top = v.y;
    for (let i = 0; i < 300 && vehicleActive(v); i++) {
      room.step();
      top = Math.max(top, v.y);
    }
    expect(top).toBeGreaterThan(1);
    expect(v.health).toBeGreaterThan(0);
    expect(v.x).toBeGreaterThan(22);
    // Over on its side or roof, rolled toward its right (away from the blast), lying on the ground.
    expect(offWheels(v)).toBe(true);
    expect(v.roll).not.toBeCloseTo(0, 1);
    expect(v.y + BODY_PIVOT + lowestPoint(tumbleBody(v), v.pitch, v.roll)).toBeCloseTo(room.sim.physics.carGround(v.x, v.z).y, 2);
    // Dented where it came down, and hurt by the blast and the landing.
    expect(Math.max(...(v.dents ?? [0]))).toBeGreaterThan(0);
  });

  it('a car that blows up is thrown up and to one side, and comes down a wreck', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    room.sim.setVehicle(createVehicle(900, 20, -14, 0));
    room.step();
    const ground = room.sim.vehicles.get(900)!.y;
    // Shot up until it burns, then left to go up.
    room.combat.damageVehicle(900, VEHICLE_HEALTH, room.tick);
    for (let i = 0; i < 400 && !room.sim.vehicles.get(900)!.wrecked; i++) room.step();
    const v = room.sim.vehicles.get(900)!;
    expect(v.wrecked).toBe(true);
    let top = ground;
    let turned = 0;
    for (let i = 0; i < 300 && vehicleActive(v); i++) {
      room.step();
      top = Math.max(top, v.y);
      turned = Math.max(turned, Math.abs(v.roll), Math.abs(v.pitch));
    }
    expect(top).toBeGreaterThan(ground + 1);
    // Not straight up: it tips well over, and lands away from where it stood.
    expect(turned).toBeGreaterThan(1);
    expect(Math.hypot(v.x - 20, v.z + 14)).toBeGreaterThan(1);
    expect(vehicleActive(v)).toBe(false);
  });

  it('a car left on its roof catches fire', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    const car = createVehicle(900, 20, -14, 0);
    // On its roof, at rest.
    Object.assign(car, { roll: Math.PI });
    room.sim.setVehicle(car);
    const v = room.sim.vehicles.get(900)!;
    v.y = room.sim.physics.carGround(20, -14).y - BODY_PIVOT - lowestPoint(tumbleBody(v), 0, Math.PI);
    for (let i = 0; i < FLIPPED_FIRE_TICKS + 10; i++) room.step();
    expect(room.combat.burning.has(900)).toBe(true);
    expect(v.health).toBe(0);
  });

  it('throws over the props around it, and not those out of reach', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    room.step();
    const prop = room.sim.props.props[0]!;
    room.combat.blast(prop.x + 1, 0.7, prop.z, room.tick);
    expect(room.sim.props.isStanding(prop.id)).toBe(false);
    const push = room.sim.props.knocked.get(prop.id)!;
    expect(push.vx).toBeLessThan(0);
    const far = room.sim.props.props.find((p) => Math.hypot(p.x - prop.x - 1, p.z - prop.z) > BLAST_RADIUS * 2)!;
    expect(room.sim.props.isStanding(far.id)).toBe(true);
  });
});
