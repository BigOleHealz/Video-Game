import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, DRONE_SPECS, DroneKind, DroneState, MAX_HEALTH, ROBOT_AMMO, ROBOT_SIT_TICKS, Simulation, Weapon, initPhysics, robotCameraEye, robotCharacter, robotConverge, robotGunRay, robotLook, robotTrunnion, ROBOT_CAM_BACK, ROBOT_CAM_UP, stepRobot, type Drone, type InputCommand, type ShotEvent } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A at `at` facing north, B 12 m north of them. No police. */
function field(at = { x: -2, z: 10 }) {
  const room = new Room(CITY, { police: false, cruisers: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: at.x, y: 0, z: at.z - 12, vx: 0, vz: 0, yaw: Math.PI, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  const robot = (): Drone | undefined => room.combat.drones.snapshot().find((d) => d.kind === DroneKind.Robot);
  return { room, a, b, send, robot };
}

describe('robot dog', () => {
  it('walks out on L, walks on its pilot\'s inputs while the body stands, sits down on L again and is picked up', () => {
    const { room, a, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    const r = robot()!;
    expect(r).toMatchObject({ owner: a.id, state: DroneState.Flying, ammo: ROBOT_AMMO });
    expect(room.sim.players.get(a.id)!.pilot).toBe(r.id);
    // Set down on the ground in front of them, not in the air.
    expect(r.z).toBeLessThan(9.2);
    expect(Math.abs(r.y)).toBeLessThan(0.05);
    // Walk north for three seconds: about 1.8 m/s, and the body doesn't move.
    send(a.id, 0, { moveZ: -1 }, 90);
    const walked = robot()!;
    expect(9 - walked.z).toBeGreaterThan(4);
    expect(9 - walked.z).toBeLessThan(6.5);
    const body = room.sim.players.get(a.id)!;
    expect(Math.hypot(body.x + 2, body.z - 10)).toBeLessThan(0.05);
    // Sprint trots faster.
    const z0 = robot()!.z;
    send(a.id, Buttons.Sprint, { moveZ: -1 }, 60);
    expect(z0 - robot()!.z).toBeGreaterThan(4.5);
    // L again: back to the body; it stops and folds down, then lies there.
    send(a.id, 0, { select: Weapon.RobotDog });
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
    expect(robot()!.state).toBe(DroneState.Landing);
    for (let i = 0; i < ROBOT_SIT_TICKS + 2; i++) room.step();
    expect(robot()!.state).toBe(DroneState.Landed);
    // Walk up to it: picked up, and its character is gone from the physics world.
    const at = robot()!;
    room.sim.setPlayer(a.id, { ...room.sim.players.get(a.id)!, x: at.x, z: at.z + 0.8 });
    for (let i = 0; i < ROBOT_SIT_TICKS + 2; i++) send(a.id);
    expect(robot()).toBeUndefined();
    expect(room.sim.physics.hasCharacter(robotCharacter(at.id))).toBe(false);
  });

  it('turns its body towards the look while its turret follows the look at once', () => {
    const { a, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    // A small look to the side: the turret turns, the body stays put.
    send(a.id, 0, { yaw: 0.4 }, 10);
    expect(robot()!.yaw).toBeCloseTo(0.4, 3);
    expect(robot()!.heading!).toBeCloseTo(0, 3);
    // Well round: the body turns in place, at its own rate, until the look is inside its arc.
    send(a.id, 0, { yaw: 2 }, 3);
    const turning = robot()!.heading!;
    expect(turning).toBeGreaterThan(0);
    expect(turning).toBeLessThan(0.5);
    send(a.id, 0, { yaw: 2 }, 30);
    expect(2 - robot()!.heading!).toBeLessThanOrEqual(0.76);
    // Walking, it turns all the way.
    send(a.id, 0, { yaw: 2, moveZ: -1 }, 30);
    expect(robot()!.heading!).toBeCloseTo(2, 2);
  });

  it('fires its machine gun on the trigger: rounds hit whoever it aims at and come out of its box', () => {
    const { room, a, b, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    send(a.id, 0, {}, ROBOT_SIT_TICKS);
    // B stands 12 m north of the pilot, 11 m from the robot: aim at their chest.
    const r = robot()!;
    const pitch = Math.atan2(1.2 - 1, Math.abs(r.z - (10 - 12)));
    send(a.id, Buttons.Fire, { pitch }, 15);
    // 2 then 3 ticks between rounds: six rounds in the first fifteen ticks (720 a minute).
    expect(ROBOT_AMMO - robot()!.ammo!).toBe(6);
    expect(room.sim.players.get(b.id)!.health).toBeLessThan(MAX_HEALTH - 50);
    // Its own rounds don't hit it.
    expect(robot()!.health).toBe(DRONE_SPECS[DroneKind.Robot].health);
    // Nothing on the trigger, nothing fired.
    send(a.id, 0, {}, 10);
    expect(ROBOT_AMMO - robot()!.ammo!).toBe(6);
  });

  it('sends its rounds through the pilot\'s crosshair, not parallel to the view from the lower gun', () => {
    const { room, a, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    send(a.id, 0, {}, ROBOT_SIT_TICKS);
    // Aim a little down: the camera is over and behind the gun, so the crosshair's line and a parallel one from the muzzle differ by their height.
    // Turned off to the side, away from the other player standing in the street.
    const yaw = 0.6;
    const pitch = -0.1;
    const r = robot()!;
    const look = robotLook(yaw, pitch);
    const tr = robotTrunnion(r);
    const room2 = room.sim.physics.sphereCast(tr.x, tr.y + ROBOT_CAM_UP, tr.z, -look.dx, -look.dy, -look.dz, ROBOT_CAM_BACK, 0.18);
    const eye = robotCameraEye(r, yaw, pitch, false, room2);
    // Where the crosshair meets the world: 30 m out along the camera's line (that is nearer than anything, if the street is clear to the north).
    const hit = room.sim.physics.raycast(eye.x, eye.y, eye.z, look.dx, look.dy, look.dz, 30);
    const reach = Math.min(hit?.t ?? 30, 30);
    const point = { x: eye.x + look.dx * reach, y: eye.y + look.dy * reach, z: eye.z + look.dz * reach };
    (room.combat as unknown as { shots: ShotEvent[] }).shots.length = 0;
    send(a.id, Buttons.Fire, { pitch, yaw }, 1);
    const shot = (room.combat as unknown as { shots: ShotEvent[] }).shots.find((s) => s.shooter === a.id);
    expect(shot).toBeDefined();
    // Its line, out to where the crosshair's meets the world, passes within the scatter of that spot (0.012 rad over that range).
    const [fx, fy, fz] = shot!.from;
    const [tx, ty, tz] = shot!.to;
    const len = Math.hypot(tx - fx, ty - fy, tz - fz);
    const along = ((point.x - fx) * (tx - fx) + (point.y - fy) * (ty - fy) + (point.z - fz) * (tz - fz)) / len;
    const miss = Math.hypot(fx + ((tx - fx) / len) * along - point.x, fy + ((ty - fy) / len) * along - point.y, fz + ((tz - fz) / len) * along - point.z);
    expect(miss).toBeLessThan(0.017 * reach + 0.05);
    // A round fired parallel to the view from the muzzle runs well below the point (the bug this guards).
    const parallel = robotGunRay(r, yaw, pitch);
    const low = Math.abs(parallel.oy + parallel.dy * reach - point.y);
    expect(low).toBeGreaterThan(0.3);
  });

  it('turns the gun in to a point under the crosshair, and keeps the camera\'s look when the point is at the muzzle', () => {
    const d = { x: 0, y: 0, z: 0, yaw: 0 };
    const point = { x: 2, y: 1.2, z: -20 };
    const look = robotConverge(d, 0, 0, point);
    const ray = robotGunRay(d, look.yaw, look.pitch);
    const t = (point.z - ray.oz) / ray.dz;
    expect(ray.ox + ray.dx * t).toBeCloseTo(point.x, 2);
    expect(ray.oy + ray.dy * t).toBeCloseTo(point.y, 2);
    expect(robotConverge(d, 0.3, 0.1, { x: 0, y: 1.1, z: 0 })).toEqual({ yaw: 0.3, pitch: 0.1 });
  });

  it('is shot to a wreck by a carbine, and its pilot is back in their body', () => {
    const { room, a, b, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    const r = robot()!;
    // B, standing 11 m north of it, looks at it and holds the trigger.
    const pitch = Math.atan2(r.y + 0.6 - 1.55, 11);
    let wrecked = false;
    for (let i = 0; i < 30 * 6 && !wrecked; i++) {
      room.receiveInputs(b.id, [{ seq: i + 1, moveX: 0, moveZ: 0, yaw: Math.PI, pitch, view: room.tick, buttons: Buttons.Fire | Buttons.Aim }]);
      send(a.id);
      wrecked = robot()?.state === DroneState.Wrecked;
    }
    expect(wrecked).toBe(true);
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
    // A wreck can't be taken hold of again.
    send(a.id, 0, { select: Weapon.RobotDog });
    expect(room.sim.players.get(a.id)!.pilot).toBeUndefined();
  });

  it('is armoured against blasts: a near one wrecks it, a farther one only hurts it', () => {
    const { room, a, send, robot } = field();
    send(a.id, 0, { select: Weapon.RobotDog });
    const r = robot()!;
    room.combat.drones.caughtIn(r.x + 5, r.y, r.z, room.tick, 0);
    expect(robot()!.state).toBe(DroneState.Flying);
    expect(robot()!.health).toBeLessThan(DRONE_SPECS[DroneKind.Robot].health);
    room.combat.drones.caughtIn(r.x + 1, r.y, r.z, room.tick, 0);
    expect(robot()!.state).toBe(DroneState.Wrecked);
  });

  it('walks the same on the pilot\'s own copy of the world as on the server (prediction)', () => {
    const a = new Simulation(CITY);
    const b = new Simulation(CITY);
    const start = (): Drone => ({ id: 7, owner: 1, kind: DroneKind.Robot, state: DroneState.Flying, x: -2, y: 0, z: 9, vx: 0, vy: 0, vz: 0, yaw: 0, heading: 0, aim: 0, ammo: ROBOT_AMMO, battery: 0, health: 180, tick: 0 });
    const ra = start();
    const rb = start();
    for (let i = 0; i < 200; i++) {
      const input: InputCommand = { seq: i, moveX: i % 50 < 25 ? 0.6 : -0.3, moveZ: -1, yaw: i * 0.01, pitch: 0, buttons: i > 100 ? Buttons.Sprint : 0 };
      stepRobot(ra, input, 1 / 30, a.physics, DRONE_SPECS[DroneKind.Robot]);
      // The client steps from a copy rounded to the wire every so often, as its reconcile does.
      if (i % 7 === 0) Object.assign(rb, JSON.parse(JSON.stringify(rb)));
      stepRobot(rb, input, 1 / 30, b.physics, DRONE_SPECS[DroneKind.Robot]);
    }
    expect(rb.x).toBe(ra.x);
    expect(rb.z).toBe(ra.z);
    expect(rb.y).toBe(ra.y);
    a.dispose();
    b.dispose();
  });
});
