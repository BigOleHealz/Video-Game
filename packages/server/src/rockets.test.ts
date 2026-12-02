import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLAST_RADIUS,
  aimRay,
  BODY_PIVOT,
  Buttons,
  FLIPPED_FIRE_TICKS,
  lowestPoint,
  offWheels,
  throwVehicle,
  tumbleBody,
  vehicleActive,
  CITY,
  createVehicle,
  initPhysics,
  isDead,
  openWater,
  WATER_LEVEL,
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
  type VehicleState,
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
    // Thrown clear: daylight under its lowest point. (Its pivot's height says less: the wheels on the low side squat
    // into their springs as it tips, rather than the body being pushed straight up out of the road.)
    let clear = -Infinity;
    for (let i = 0; i < 300 && vehicleActive(v); i++) {
      room.step();
      clear = Math.max(clear, v.y + BODY_PIVOT + lowestPoint(tumbleBody(v), v.pitch, v.roll) - room.sim.physics.carGround(v.x, v.z).y);
    }
    expect(clear).toBeGreaterThan(0.2);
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

  it('a car blown up in the air carries on along its throw, as it was turning', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    room.addPlayer();
    room.sim.setVehicle(createVehicle(900, 20, -14, 0));
    room.step();
    const v = room.sim.vehicles.get(900)!;
    // Thrown over its right side and on, then its fire reaches the tank in the air.
    const body = tumbleBody(v);
    throwVehicle(v, body, body.mass * 7, body.mass * 7, 0, -body.halfWidth, -0.2, 0, 0.32);
    room.step();
    room.combat.damageVehicle(900, VEHICLE_HEALTH, room.tick);
    room.combat.burning.set(900, room.tick + 1);
    const before = { roll: v.roll, rollRate: v.rollRate, pitchRate: v.pitchRate, lateral: v.lateral, vy: v.vy! };
    room.step();
    expect(v.wrecked).toBe(true);
    // Not levelled, not stopped, not kicked tail-up: the step is free flight.
    expect(v.roll).toBeGreaterThan(before.roll);
    expect(v.rollRate).toBeCloseTo(before.rollRate, 3);
    expect(v.pitchRate).toBeCloseTo(before.pitchRate, 3);
    expect(v.lateral).toBeCloseTo(before.lateral, 3);
    expect(v.vy!).toBeLessThan(before.vy);
  });
});

/** Which face of a car's box points down: its wheels, roof, a side, its nose or its tail. */
function faceDown(v: VehicleState): string {
  const sp = Math.sin(v.pitch);
  const cp = Math.cos(v.pitch);
  const sr = Math.sin(v.roll);
  const cr = Math.cos(v.roll);
  const faces: [string, number][] = [['side', -Math.abs(sr * cp)], ['roof', cr * cp], ['wheels', -cr * cp], ['tail', sp], ['nose', -sp]];
  return faces.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
}

/**
 * A player `dist` m from a parked car (facing `yaw`) fires a rocket at the point (lx, ly, lz) of it (car frame: x
 * right, z back, y over the road). Steps until the car comes to rest; reports where it first came down after leaving
 * the ground, how it lay at the end, and every blast after the first two (rocket and car).
 */
function rocketAtCar(yaw: number, from: number, dist: number, lx: number, ly: number, lz: number) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  // An open square, nothing to hit for 18 m round.
  room.sim.setVehicle(createVehicle(900, 48, -172, yaw));
  const px = 48 + Math.sin(from) * dist;
  const pz = -172 + Math.cos(from) * dist;
  room.sim.setPlayer(a.id, { x: px, y: 0, z: pz, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (buttons = 0, extra: Partial<InputCommand> = {}): void => {
    room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
    room.step();
  };
  room.step();
  send(0, { select: Weapon.Launcher });
  for (let i = 0; i < 10; i++) room.step();
  room.combat.takeBlasts();
  const v = room.sim.vehicles.get(900)!;
  const body = tumbleBody(v);
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const tx = v.x + c * lx + s * lz;
  const tz = v.z - s * lx + c * lz;
  const ty = v.y + ly;
  // Aim from over the shoulder at the point.
  let aimYaw = 0;
  let pitch = 0;
  for (let k = 0; k < 4; k++) {
    const ray = aimRay(px, 0, pz, aimYaw, pitch);
    aimYaw = Math.atan2(-(tx - ray.ox), -(tz - ray.oz));
    pitch = Math.atan2(ty - ray.oy, Math.hypot(tx - ray.ox, tz - ray.oz));
  }
  const ground = v.y;
  send(Buttons.Fire, { yaw: aimYaw, pitch });
  let hitTick = -1;
  let wreckTick = -1;
  let flew = false;
  let first = '';
  const blasts: number[] = [];
  for (let i = 0; i < 600; i++) {
    send(0, { yaw: aimYaw, pitch });
    const now = room.combat.takeBlasts().length;
    if (now) blasts.push(...Array<number>(now).fill(room.tick));
    if (hitTick < 0 && (v.health ?? VEHICLE_HEALTH) < VEHICLE_HEALTH) hitTick = room.tick;
    if (wreckTick < 0 && v.wrecked) wreckTick = room.tick;
    const low = v.y + BODY_PIVOT + lowestPoint(body, v.pitch, v.roll) - ground;
    if (low > 0.3) flew = true;
    else if (flew && !first && low < 0.03) first = faceDown(v);
    if (v.wrecked && !vehicleActive(v)) break;
  }
  return { v, hitTick, wreckTick, first, final: offWheels(v) ? faceDown(v) : 'wheels', blasts };
}

describe('a rocket into a car', () => {
  it('blows it up as it hits, once', () => {
    // From 20 m off its left side, at the middle of the door.
    const { v, hitTick, wreckTick, blasts } = rocketAtCar(0, -Math.PI / 2, 20, 0, 0.7, 0);
    expect(hitTick).toBeGreaterThan(0);
    expect(v.wrecked).toBe(true);
    expect(wreckTick).toBe(hitTick);
    // The rocket's blast and the car's own, together, and nothing after.
    expect(blasts).toEqual([hitTick, hitTick]);
    // Thrown well away from the rocket, not stopped where it went up.
    expect(v.x).toBeGreaterThan(48 + 4);

  });

  it('a rocket into its bumper still blows it up', () => {
    // From behind, low on the rear bumper: the end farthest from the car's middle.
    const { v, hitTick, wreckTick } = rocketAtCar(0, 0, 20, 0, 0.5, 0);
    expect(v.wrecked).toBe(true);
    expect(wreckTick).toBe(hitTick);
    // Kicked up by its tail, it runs on over its front tyres and comes down on its wheels well up the road, rather than
    // planting its nose and stopping where it stood.
    expect(v.z).toBeLessThan(-172 - 6);
    expect(offWheels(v)).toBe(false);
  });

  it('cars come down every way up, not nose first every time', () => {
    // Rockets from all round, at every part of the car. (Before the fix every thrown car's tank went off in the air,
    // levelled and stopped it and kicked its tail up: every one of the 51 here that flew came down nose first.)
    let seed = 7;
    const rand = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const first: Record<string, number> = {};
    const final: Record<string, number> = {};
    let flew = 0;
    for (let n = 0; n < 60; n++) {
      const yaw = rand() * Math.PI * 2;
      const from = rand() * Math.PI * 2;
      const dist = 12 + rand() * 15;
      const r = rocketAtCar(yaw, from, dist, (rand() * 2 - 1) * 0.9, 0.4 + rand() * 0.7, (rand() * 2 - 1) * 2);
      if (r.hitTick < 0) continue;
      if (r.first) {
        flew++;
        first[r.first] = (first[r.first] ?? 0) + 1;
      }
      final[r.final] = (final[r.final] ?? 0) + 1;
    }
    const summary = JSON.stringify({ flew, first, final });
    expect(flew, summary).toBeGreaterThan(15);
    // Nose first is one way among several, not the rule.
    expect((first.nose ?? 0) / flew, summary).toBeLessThan(0.3);
    for (const face of ['wheels', 'side', 'roof']) {
      expect(first[face] ?? 0, summary).toBeGreaterThan(2);
      expect(final[face] ?? 0, summary).toBeGreaterThan(3);
    }
    // 60 whole rooms stepped for up to 20 s of game time each: about 10 s on a quiet machine, over the default 20 s when
    // the runner is busy. The checks above are unchanged; only the time allowed is.
  }, 120_000);
});

describe('rockets at the waterline', () => {
  /** A point of open bay, found by search. */
  function bay(): { x: number; z: number } {
    for (let x = -2500; x <= 2500; x += 20) for (let z = -2500; z <= 2500; z += 20) if (openWater(CITY.lands, x, z, 6, 15)) return { x, z };
    throw new Error('no open water');
  }

  it('plunges in and goes off under the surface, not at it', () => {
    const room = new Room(CITY, { police: false, cruisers: false });
    const a = room.addPlayer();
    const { x, z } = bay();
    room.step();
    const d = Math.SQRT1_2;
    // 8 m up, 45 degrees down: crosses the surface after 8 m of flight.
    (room.combat as unknown as { addRocket(r: unknown, t: number): void }).addRocket({ id: 0, shooter: a.id, x, y: WATER_LEVEL + 8, z, dx: 0, dy: -d, dz: -d, tick: room.tick }, room.tick);
    room.combat.takeBlasts();
    const found: { y: number }[] = [];
    for (let i = 0; i < 60 && !found.length; i++) {
      room.step();
      found.push(...room.combat.takeBlasts());
    }
    expect(found).toHaveLength(1);
    expect(found[0]!.y).toBeLessThan(WATER_LEVEL - 3);
  });
});
