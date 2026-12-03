import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, DRONE_SPECS, DroneKind, DroneState, MAX_HEALTH, Weapon, initPhysics, isDead, stepDrone, type Drone, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A at `at` facing north, B 20 m east. No police. */
function field(at = { x: -2, z: 10 }) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: at.x + 20, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  const drones = () => room.combat.drones.snapshot();
  return { room, a, b, send, drones };
}

describe('camera drone', () => {
  it('goes up from the hands on J, flies on the inputs while the body stands still, and lets itself down on J again', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.CameraDrone });
    expect(drones()).toHaveLength(1);
    expect(drones()[0]).toMatchObject({ owner: a.id, kind: DroneKind.Camera, state: DroneState.Flying });
    expect(room.sim.players.get(a.id)!.pilot).toBe(drones()[0]!.id);
    expect(room.combat.arms.get(a.id)!.weapon).toBe(Weapon.CameraDrone);
    // Climb for a second, then fly north for two: the body doesn't move.
    send(a.id, Buttons.Rise, {}, 30);
    send(a.id, 0, { moveZ: -1 }, 90);
    const d = drones()[0]!;
    expect(d.y).toBeGreaterThan(3);
    expect(10 - d.z).toBeGreaterThan(12);
    const body = room.sim.players.get(a.id)!;
    expect(Math.hypot(body.x + 2, body.z - 10)).toBeLessThan(0.05);
    // J again: back to the body, and the drone lets itself down and lands.
    send(a.id, 0, { select: Weapon.CameraDrone });
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
    expect(drones()[0]!.state).toBe(DroneState.Landing);
    for (let i = 0; i < 30 * 8; i++) room.step();
    expect(drones()[0]!.state).toBe(DroneState.Landed);
    // Walking now moves the body again.
    send(a.id, 0, { moveZ: -1 }, 10);
    expect(room.sim.players.get(a.id)!.z).toBeLessThan(9.5);
  });

  it('has no wall at the edge of its signal: the link is lost at the range and the camera drone lets itself down', () => {
    const { room, a, send, drones } = field();
    const range = DRONE_SPECS[DroneKind.Camera].range;
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, Buttons.Rise, {}, 30 * 12);
    // Out across the bay to the east, sprinting: it keeps flying through the whole fading band (no clamp)...
    let beyondFade = false;
    for (let i = 0; i < 30 * 20 && room.sim.players.get(a.id)!.pilot; i++) {
      send(a.id, Buttons.Sprint, { moveX: 1 });
      const d = drones()[0]!;
      const r = Math.hypot(d.x + 2, d.y - room.sim.players.get(a.id)!.y, d.z - 10);
      if (r > DRONE_SPECS[DroneKind.Camera].fade + 5) beyondFade = true;
      expect(r).toBeLessThan(range + 2);
    }
    // ...then the link goes: they are back in their body and the drone is coming down where it is.
    expect(beyondFade).toBe(true);
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
    expect(drones()[0]!.state).toBe(DroneState.Landing);
  });

  it('will not take hold of a drone that is out in the weak part of its signal', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, 0, { select: Weapon.CameraDrone });
    const d = drones()[0]!;
    d.x += DRONE_SPECS[DroneKind.Camera].fade + 10;
    send(a.id, 0, { select: Weapon.CameraDrone });
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
  });

  it('is shot out of the sky by a gun: it falls and breaks up where it lands, and the pilot is back in their body', () => {
    const { room, a, b, send, drones } = field();
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, Buttons.Rise, {}, 45);
    // B (8 m east) aims the carbine at it, correcting for where the rounds leave from (over the shoulder).
    room.sim.setPlayer(b.id, { x: 6, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(b.id, 0, { select: Weapon.Carbine }, 15);
    let from = { x: 6, y: 1.5, z: 10 };
    for (let i = 0; i < 40 && drones()[0]?.state === DroneState.Flying; i++) {
      const now = drones()[0]!;
      const dx = now.x - from.x;
      const dz = now.z - from.z;
      room.receiveInputs(b.id, [{ seq: 1000 + i, moveX: 0, moveZ: 0, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(now.y - from.y, Math.hypot(dx, dz)), view: room.tick, buttons: Buttons.Fire | Buttons.Aim }]);
      room.receiveInputs(a.id, [{ seq: 1000 + i, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0 }]);
      room.step();
      const shot = room.combat.takeShots().find((s) => s.shooter === b.id);
      if (shot) from = { x: shot.from[0], y: shot.from[1], z: shot.from[2] };
    }
    expect(drones()[0]!.state).toBe(DroneState.Falling);
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
    for (let i = 0; i < 30 * 4; i++) room.step();
    expect(drones()[0]!.state).toBe(DroneState.Wrecked);
    expect(drones()[0]!.y).toBeLessThan(1);
  });

  it('drops the link when the pilot is killed', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, Buttons.Rise, {}, 20);
    room.combat.hurt(a.id, 1000, room.tick, 0);
    expect(isDead(room.sim.players.get(a.id)!)).toBe(true);
    room.step();
    expect(drones()[0]!.state).toBe(DroneState.Landing);
  });
});

describe('bomb drone', () => {
  it('goes off on Fire as a blast where it is, and its pilot is back in their body', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.BombDrone });
    expect(drones()[0]!.kind).toBe(DroneKind.Bomb);
    send(a.id, Buttons.Rise, {}, 20);
    send(a.id, 0, { moveZ: -1 }, 20);
    const d = drones()[0]!;
    room.combat.takeBlasts();
    send(a.id, Buttons.Fire);
    expect(drones()).toHaveLength(0);
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(Math.hypot(blasts[0]!.x - d.x, blasts[0]!.z - d.z)).toBeLessThan(2);
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
  });

  it('after one goes off, clicking with the remote in hand sends up a fresh drone instead of blowing up the pilot', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.BombDrone });
    send(a.id, Buttons.Rise, {}, 20);
    send(a.id, 0, { moveZ: -1 }, 30);
    send(a.id, Buttons.Fire);
    send(a.id, 0);
    expect(drones()).toHaveLength(0);
    room.combat.takeBlasts();
    const health = room.sim.players.get(a.id)!.health ?? 0;
    // The remote is still in hand: a click (held for a few ticks, like a real mouse press) launches another one.
    send(a.id, Buttons.Fire, {}, 4);
    send(a.id, 0, {}, 2);
    expect(room.combat.takeBlasts()).toHaveLength(0);
    expect(drones()).toHaveLength(1);
    expect(drones()[0]).toMatchObject({ kind: DroneKind.Bomb, state: DroneState.Flying });
    expect(room.sim.players.get(a.id)!.pilot).toBe(drones()[0]!.id);
    expect(room.sim.players.get(a.id)!.health).toBeGreaterThanOrEqual(health);
    // A fresh click after letting go is what sets the new one off.
    send(a.id, Buttons.Fire);
    expect(drones()).toHaveLength(0);
    expect(room.combat.takeBlasts()).toHaveLength(1);
  });

  it('a Fire held while K launches it does not set it off until it is pressed again', () => {
    const { room, a, send, drones } = field();
    send(a.id, Buttons.Fire, { select: Weapon.BombDrone });
    send(a.id, Buttons.Fire, {}, 5);
    expect(drones()).toHaveLength(1);
    expect(room.combat.takeBlasts()).toHaveLength(0);
    send(a.id, 0);
    send(a.id, Buttons.Fire);
    expect(drones()).toHaveLength(0);
  });

  it('flies where its camera looks and goes off flying into a wall', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.BombDrone });
    room.combat.takeBlasts();
    // Dive at the ground at speed.
    send(a.id, Buttons.Rise, {}, 15);
    send(a.id, Buttons.Sprint, { moveZ: -1, pitch: -1.2 }, 60);
    expect(drones()).toHaveLength(0);
    expect(room.combat.takeBlasts().length).toBeGreaterThan(0);
  });

  it('goes off when shot', () => {
    const { room, b, drones } = field();
    const owner = [...room.sim.players.keys()][0]!;
    room.receiveInputs(owner, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.BombDrone }]);
    room.step();
    const d = drones()[0]!;
    room.combat.takeBlasts();
    room.combat.drones.damage(d.id, 100, room.tick, b.id);
    expect(drones()).toHaveLength(0);
    expect(room.combat.takeBlasts()).toHaveLength(1);
  });
});

describe('stepDrone', () => {
  it('is the same on replay: the pilot predicts exactly what the server steps', () => {
    const make = (): Drone => ({ id: 1, owner: 1, kind: DroneKind.Camera, state: DroneState.Flying, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, yaw: 0, battery: 0, health: 30, tick: 0 });
    const a = make();
    const b = make();
    const inputs: InputCommand[] = Array.from({ length: 50 }, (_, i) => ({ seq: i, moveX: Math.sin(i), moveZ: -1, yaw: i * 0.01, buttons: i % 3 ? Buttons.Rise : 0 }));
    for (const i of inputs) stepDrone(a, i, 1 / 30);
    for (const i of inputs.slice(0, 20)) stepDrone(b, i, 1 / 30);
    const mid = { ...b };
    const c = { ...mid };
    for (const i of inputs.slice(20)) stepDrone(c, i, 1 / 30);
    expect(c).toEqual(a);
  });
});

describe('drones flown into people', () => {
  /** A at (-2, 10) facing north, B standing 12 m up the street in the drone's path. */
  function lined() {
    const f = field();
    f.room.sim.setPlayer(f.b.id, { x: -2, y: 0, z: -2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    return f;
  }

  it('a camera drone flown hard into someone hurts them and bounces off, worse for wear', () => {
    const { room, a, b, send, drones } = lined();
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, Buttons.Sprint, { moveZ: -1 }, 90);
    expect(room.sim.players.get(b.id)!.health).toBeLessThan(MAX_HEALTH);
    const d = drones()[0]!;
    expect(d.health).toBeLessThan(DRONE_SPECS[DroneKind.Camera].health);
    expect(d.z).toBeGreaterThan(-2);
  });

  it('a drone flown back through its own pilot passes them by', () => {
    const { room, a, send, drones } = field();
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, 0, { moveZ: -1 }, 60);
    send(a.id, Buttons.Sprint, { moveZ: 1 }, 240);
    expect(room.sim.players.get(a.id)!.health).toBe(MAX_HEALTH);
    const d = drones()[0]!;
    expect(d.health).toBe(DRONE_SPECS[DroneKind.Camera].health);
    expect(d.z).toBeGreaterThan(12);
  });

  it('a drone launched against someone flies away from them, then bumps them coming back', () => {
    const { room, a, b, send, drones } = field();
    // B right where the drone leaves A's hands.
    room.sim.setPlayer(b.id, { x: -2, y: 0, z: 9.2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(a.id, 0, { select: Weapon.CameraDrone });
    send(a.id, 0, { moveZ: -1, yaw: -Math.PI / 2 }, 60);
    send(a.id, 0, {}, 30);
    const away = drones()[0]!;
    expect(away.x).toBeGreaterThan(0);
    expect(room.sim.players.get(b.id)!.health).toBe(MAX_HEALTH);
    send(a.id, Buttons.Sprint, { moveZ: -1, yaw: Math.atan2(-(-2 - away.x), -(9.2 - away.z)) }, 90);
    expect(room.sim.players.get(b.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('a bomb drone flown into someone goes off on them', () => {
    const { room, a, b, send, drones } = lined();
    send(a.id, 0, { select: Weapon.BombDrone });
    room.combat.takeBlasts();
    send(a.id, Buttons.Sprint, { moveZ: -1 }, 90);
    expect(drones()).toHaveLength(0);
    const blast = room.combat.takeBlasts()[0]!;
    expect(Math.hypot(blast.x + 2, blast.z + 2)).toBeLessThan(1.2);
    expect(isDead(room.sim.players.get(b.id)!) || room.sim.players.get(b.id)!.health! < MAX_HEALTH).toBe(true);
  });
});

describe('drone handling', () => {
  const fly = (kind: DroneKind, input: Partial<InputCommand>, ticks: number, from?: Partial<Drone>): Drone => {
    const d: Drone = { id: 1, owner: 1, kind, state: DroneState.Flying, x: 0, y: 50, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, battery: 0, health: 30, tick: 0, ...from };
    for (let i = 0; i < ticks; i++) stepDrone(d, { seq: i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, ...input } as InputCommand, 1 / 30);
    return d;
  };

  it('tops out at 12.8 m/s (camera) and 25.6 m/s (bomb), 20% under what they were', () => {
    expect(Math.hypot(fly(DroneKind.Camera, { moveZ: -1 }, 300).vx, fly(DroneKind.Camera, { moveZ: -1 }, 300).vz)).toBeCloseTo(12.8, 0);
    expect(DRONE_SPECS[DroneKind.Camera].speed).toBeCloseTo(16 * 0.8);
    expect(DRONE_SPECS[DroneKind.Bomb].speed).toBeCloseTo(32 * 0.8);
    expect(DRONE_SPECS[DroneKind.Bomb].boost).toBeCloseTo(42 * 0.8);
  });

  it('spools up rather than snapping to speed, and drifts on after the stick is let go', () => {
    for (const kind of [DroneKind.Camera, DroneKind.Bomb]) {
      const spec = DRONE_SPECS[kind];
      // Half a second in, nowhere near top speed (it was ~90% there at 0.5 s before).
      const early = fly(kind, { moveZ: -1 }, 15);
      expect(Math.hypot(early.vx, early.vz)).toBeLessThan(spec.speed * 0.6);
      // Never speeds up faster than its rotors allow.
      const one = fly(kind, { moveZ: -1 }, 1);
      expect(Math.hypot(one.vx, one.vz)).toBeLessThanOrEqual(spec.accel / 30 + 0.01);
      // Stick let go at full speed: still moving a second later, and it goes a good way before it settles.
      const cruising = fly(kind, { moveZ: -1 }, 300);
      const coast = fly(kind, {}, 30, cruising);
      expect(Math.hypot(coast.vx, coast.vz)).toBeGreaterThan(spec.speed * 0.3);
      expect(Math.hypot(coast.x - cruising.x, coast.z - cruising.z)).toBeGreaterThan(spec.speed * 0.4);
    }
  });

  it('the bomb drone is still livelier than the camera drone, which is livelier than a helicopter', () => {
    expect(DRONE_SPECS[DroneKind.Bomb].accel).toBeGreaterThan(DRONE_SPECS[DroneKind.Camera].accel);
    const cam = fly(DroneKind.Camera, { moveZ: -1 }, 30);
    const bomb = fly(DroneKind.Bomb, { moveZ: -1 }, 30);
    expect(Math.hypot(bomb.vx, bomb.vz)).toBeGreaterThan(Math.hypot(cam.vx, cam.vz));
  });
});
