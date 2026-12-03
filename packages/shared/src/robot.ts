import type { Ray, WeaponDef } from './combat';
import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { Buttons } from './movement';
import type { PhysicsWorld } from './physics';
import type { Drone } from './drones';

/**
 * The robot dog: a remote-controlled four-legged ground robot (a generic military quadruped, no brand) with a light
 * machine gun on a turret, a sensor head and an ammunition box on its back. It is the third kind of drone
 * (drones.ts DroneKind.Robot): deployed from the same handheld remote (L), driven by its pilot's inputs while their body
 * stands holding the controller, shot at and wrecked like the others, and carried on the snapshot's drones section.
 *
 * Where a quadcopter flies, the robot walks: `stepRobot` moves it as a character on the ground (physics.ts
 * moveCharacter, so it climbs stairs and rubble and slides along walls exactly as a person does), drops it off ledges,
 * and turns its body towards where its pilot looks. The turret aims where the camera aims, all the way round. The
 * server and the pilot's own prediction run the same code on the same collision, so the pilot drives it without lag.
 * Its legs are the client's alone (robot-gait.ts): a trot laid on top of the motion the server decides.
 */

/** How the robot is built (m), shared by the server's guns and the client's model. Feet at y 0, facing -z. */
export const ROBOT_BODY = {
  /** The body's middle above the feet, standing; and folded down to the ground, sitting. */
  stand: 0.68,
  sit: 0.2,
  /** Half its length, width and height. */
  halfLength: 0.46,
  halfWidth: 0.19,
  halfHeight: 0.1,
  /** The hips: this far either side of the middle, and this far fore and aft. */
  hipX: 0.15,
  hipZ: 0.36,
  /** The legs hang this far either side of the middle (outside the body, off the hips' side housings). */
  legX: 0.235,
  /** The upper leg (hip to knee) and the lower leg (knee to the foot's middle). */
  thigh: 0.35,
  shin: 0.37,
  /** The foot's radius: the rubber ball it stands on. */
  foot: 0.035,
  /** The turret's yaw axis, back from the body's middle; its trunnion above the body's top. */
  turretZ: 0.06,
  trunnion: 0.3,
  /** The gun's muzzle out from the trunnion along the barrel, and the barrel's height over the trunnion. */
  barrel: 1.02,
  barrelRise: 0.03,
} as const;

/** Where the turret's guns can point, up and down (rad). It turns all the way round. */
export const ROBOT_PITCH_MIN = -0.42;
export const ROBOT_PITCH_MAX = 0.62;

/** Its body turns to face where its pilot looks this fast (rad/s). */
export const ROBOT_TURN_RATE = 2.4;
/** Standing still, the body only turns once the look is this far off its nose (rad): short of it, the turret does. */
export const ROBOT_TURN_IN_PLACE = 0.75;
/** Backing up and walking sideways go at these fractions of its speed forward. */
export const ROBOT_BACK = 0.55;
export const ROBOT_SIDE = 0.7;
/** It falls off ledges under this gravity (m/s²). */
export const ROBOT_GRAVITY = 9.81;
/** A landing faster than this (m/s down) hurts it: this much damage per m/s past it. */
export const ROBOT_FALL_SPEED = 7;
export const ROBOT_FALL_DAMAGE = 14;
/** It's lost if it wades deeper than this into the sea (m under the surface at its feet): it shorts out and sinks. */
export const ROBOT_DROWN_DEPTH = 0.35;
/** It leaves the pilot's side this far in front of them (m). */
export const ROBOT_DEPLOY_AHEAD = 1.3;
/** Rounds in a full belt (its box), and the robot's light machine gun: a 7.62 mm belt-fed gun, ten rounds a second. */
export const ROBOT_AMMO = 400;
/**
 * Ticks between rounds, in turn: the server ticks at 30 Hz, so 2 then 3 averages 2.5 ticks, a steady 720 rounds a minute
 * (a light machine gun's cyclic rate; a flat 2 or 3 would be 900 or 600).
 */
export const ROBOT_SHOT_GAPS: readonly number[] = [2, 3];
/** Seconds per round, averaged over the cycle (the client spaces the report by it). */
export const ROBOT_SHOT_PERIOD = (ROBOT_SHOT_GAPS.reduce((a, b) => a + b, 0) / ROBOT_SHOT_GAPS.length) * TICK_DT;
export const ROBOT_GUN: WeaponDef = { name: 'robot gun', kind: 'gun', damage: 20, headshot: 2, interval: 2.5, magazine: 0, reloadTicks: 0, range: 400 };
/** How far its rounds scatter (rad either way). */
export const ROBOT_SPREAD = 0.012;
/** Sitting down or standing up takes this long (ticks). */
export const ROBOT_SIT_TICKS = 24;
/** A wrecked robot lies this long before it's gone (ticks). */
export const ROBOT_WRECK_TICKS = 30 * 25;
/** A vehicle hitting it faster than this (m/s) hurts it: this much a m/s. */
export const ROBOT_RAM_SPEED = 3;
export const ROBOT_RAM_DAMAGE = 9;

/** The robot's character in the physics world (other ids are people): a range of its own. */
export const ROBOT_CHARACTER = 0x40000000;
export const robotCharacter = (id: number): number => ROBOT_CHARACTER + id;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clampPitch = (p: number): number => Math.max(ROBOT_PITCH_MIN, Math.min(ROBOT_PITCH_MAX, p));

/** The parts of a drone the robot adds (drones.ts): optional so the quadcopters needn't carry them. */
export interface RobotFields {
  /** Which way its body faces (rad, like yaw: 0 is -z). The drone's `yaw` is the turret's. */
  heading?: number;
  /** The guns' elevation (rad, up is +). */
  aim?: number;
  /** Rounds left in its box. */
  ammo?: number;
}

/** Puts the robot's character where its state says (it is re-placed every step, so a reconcile can't leave it stale). */
export function placeRobot(physics: PhysicsWorld, d: Pick<Drone, 'id' | 'x' | 'y' | 'z'>): void {
  const id = robotCharacter(d.id);
  if (!physics.hasCharacter(id)) physics.addCharacter(id, d.x, d.y, d.z);
  else physics.placeCharacter(id, d.x, d.y, d.z);
}

/**
 * One tick of the robot walking under its pilot's input: W/S/A/D walk it relative to where the camera looks (sprint
 * trots faster), its body turns towards the look, its turret follows the look exactly, and it walks the ground as a
 * person does. Pure apart from the physics queries, which both sides answer the same: the server runs it on the
 * pilot's input and the pilot's client the same to predict. Returns how fast it landed (m/s, 0 if it didn't), for
 * fall damage.
 */
export function stepRobot(d: Drone, input: InputCommand, dt: number, physics: PhysicsWorld, spec: { speed: number; boost: number; accel: number; brake: number; response: number }): number {
  const heading = d.heading ?? d.yaw;
  // What the stick asks for, in the body's frame: slower backing up and sideways.
  const length = Math.hypot(input.moveX, input.moveZ);
  const scale = length > 1 ? 1 / length : 1;
  const top = input.buttons & Buttons.Sprint ? spec.boost : spec.speed;
  const sy = Math.sin(input.yaw);
  const cy = Math.cos(input.yaw);
  const mx = input.moveX * scale;
  const fwd = -input.moveZ * scale;
  // World direction from the camera, then weighed against the body's facing.
  let wx = cy * mx - sy * fwd;
  let wz = -sy * mx - cy * fwd;
  const sh = Math.sin(heading);
  const ch = Math.cos(heading);
  const along = -(sh * wx + ch * wz);
  const across = ch * wx - sh * wz;
  const k = (along >= 0 ? 1 : ROBOT_BACK) * Math.abs(along) + ROBOT_SIDE * Math.abs(across);
  const weigh = Math.hypot(along, across) > 1e-6 ? Math.min(1, k / Math.hypot(along, across)) : 1;
  wx *= top * weigh;
  wz *= top * weigh;
  // Chases the asked-for velocity, as hard as its legs can push: a quick start and a firm stop.
  let ax = (wx - d.vx) * spec.response;
  let az = (wz - d.vz) * spec.response;
  const into = ax * d.vx + az * d.vz;
  const cap = (into < 0 || length < 0.05 ? spec.brake : spec.accel) * dt;
  const push = Math.hypot(ax, az) * dt;
  if (push > cap) {
    const f = cap / push;
    ax *= f;
    az *= f;
  }
  d.vx += ax * dt;
  d.vz += az * dt;
  if (Math.hypot(d.vx, d.vz) < 0.02 && length < 0.05) d.vx = d.vz = 0;
  // The body turns towards the look: always while walking; standing, only once the look is well off its nose.
  const diff = wrap(input.yaw - heading);
  const walking = Math.hypot(d.vx, d.vz) > 0.1 || length > 0.05;
  let next = heading;
  if (walking || Math.abs(diff) > ROBOT_TURN_IN_PLACE) next = wrap(heading + Math.max(-ROBOT_TURN_RATE * dt, Math.min(ROBOT_TURN_RATE * dt, diff)));
  d.heading = Math.round(next * 10000) / 10000;
  d.yaw = input.yaw;
  d.aim = Math.round(clampPitch(input.pitch ?? 0) * 1000) / 1000;
  // On the ground as a person walks it: stairs, kerbs, rubble and slopes, sliding along walls.
  placeRobot(physics, d);
  const id = robotCharacter(d.id);
  const was = { x: d.x, z: d.z };
  const moved = physics.moveCharacter(id, d.vx * dt, d.vz * dt);
  let y = moved.y;
  // Held up by a wall: it loses the speed it couldn't make (no pushing on into it).
  if (dt > 0) {
    const gx = (moved.x - was.x) / dt;
    const gz = (moved.z - was.z) / dt;
    if (Math.hypot(gx, gz) < Math.hypot(d.vx, d.vz) - 0.05) {
      d.vx = gx;
      d.vz = gz;
    }
  }
  // Off a ledge: it falls until it meets something.
  let landed = 0;
  const gap = physics.groundBelow(id, 60);
  if (gap === null || gap > 0.03 || d.vy > 0) {
    d.vy -= ROBOT_GRAVITY * dt;
    const drop = -d.vy * dt;
    if (gap !== null && drop >= gap) {
      y -= gap;
      landed = -d.vy;
      d.vy = 0;
    } else y -= drop;
    physics.placeCharacter(id, moved.x, y, moved.z);
  } else d.vy = 0;
  d.x = moved.x;
  d.y = y;
  d.z = moved.z;
  d.battery++;
  snapRobot(d);
  physics.placeCharacter(id, d.x, d.y, d.z);
  return landed;
}

/** Rounds the robot's motion to what the wire carries, like snapDrone. */
export function snapRobot(d: Drone): void {
  d.vx = Math.round(d.vx * 100) / 100;
  d.vy = Math.round(d.vy * 100) / 100;
  d.vz = Math.round(d.vz * 100) / 100;
  d.x = Math.fround(d.x);
  d.y = Math.fround(d.y);
  d.z = Math.fround(d.z);
}

/** The turret's trunnion (where the guns pivot) in the world, for a robot standing at `d`. */
export function robotTrunnion(d: Pick<Drone, 'x' | 'y' | 'z' | 'yaw'> & RobotFields): { x: number; y: number; z: number } {
  const h = d.heading ?? d.yaw;
  // The yaw axis sits back from the body's middle along the body.
  return { x: d.x + Math.sin(h) * ROBOT_BODY.turretZ, y: d.y + ROBOT_BODY.stand + ROBOT_BODY.halfHeight + ROBOT_BODY.trunnion, z: d.z + Math.cos(h) * ROBOT_BODY.turretZ };
}

/**
 * The ray a round leaves the robot's gun along, aimed at world `yaw`, `pitch` (the camera's), with `jitter` two numbers
 * in -1..1 for its scatter. From the muzzle, out along the barrel.
 */
export function robotGunRay(d: Pick<Drone, 'x' | 'y' | 'z' | 'yaw'> & RobotFields, yaw: number, pitch: number, jitter: readonly [number, number] = [0, 0]): Ray {
  const t = robotTrunnion(d);
  const p = clampPitch(pitch) + jitter[1] * ROBOT_SPREAD;
  const a = yaw + jitter[0] * ROBOT_SPREAD;
  const cp = Math.cos(p);
  const dx = -Math.sin(a) * cp;
  const dy = Math.sin(p);
  const dz = -Math.cos(a) * cp;
  const out = ROBOT_BODY.barrel;
  return { ox: t.x + dx * out, oy: t.y + ROBOT_BODY.barrelRise + dy * out, oz: t.z + dz * out, dx, dy, dz };
}

/** The robot's hit shape for rounds: a ball round its body and turret (its middle above the feet, and radius). */
export const ROBOT_HIT_Y = 0.7;
export const ROBOT_HIT_RADIUS = 0.58;

/** The pilot's chase camera sits this far up and back from the trunnion along the aim (pulled in short of a wall behind). */
export const ROBOT_CAM_UP = 0.42;
export const ROBOT_CAM_BACK = 2.3;
/** The camera's own pitch limit (wider than the turret's, so it can look about while the guns stop at theirs). */
export const ROBOT_LOOK_MIN = -1.2;
export const ROBOT_LOOK_MAX = 1.1;
/** The sensor head's lens in the turret's frame (m): right, up and forward-negative, as the model has it. */
export const ROBOT_SENSOR = { x: 0.18, y: 0.37, z: -0.05 } as const;

/** The unit direction the pilot's camera looks along for the look `yaw`, `pitch`. */
export function robotLook(yaw: number, pitch: number): { dx: number; dy: number; dz: number } {
  const p = Math.max(ROBOT_LOOK_MIN, Math.min(ROBOT_LOOK_MAX, pitch));
  const cp = Math.cos(p);
  return { dx: -Math.sin(yaw) * cp, dy: Math.sin(p), dz: -Math.cos(yaw) * cp };
}

/**
 * Where the pilot's camera is, so the gun can be aimed through the crosshair at the screen's centre: through the sensor
 * head's lens when looking through the gun camera, else behind and above the turret (`room` is how far back it
 * got, short of a wall: `ROBOT_CAM_BACK` when clear).
 */
export function robotCameraEye(d: Pick<Drone, 'x' | 'y' | 'z' | 'yaw'> & RobotFields, yaw: number, pitch: number, sights: boolean, room: number = ROBOT_CAM_BACK): { x: number; y: number; z: number } {
  const t = robotTrunnion(d);
  if (sights) {
    // The turret's frame turned by `yaw`; its origin is the trunnion less the post's height.
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return { x: t.x + ROBOT_SENSOR.x * c + ROBOT_SENSOR.z * s, y: t.y - ROBOT_BODY.trunnion + ROBOT_SENSOR.y, z: t.z - ROBOT_SENSOR.x * s + ROBOT_SENSOR.z * c };
  }
  const l = robotLook(yaw, pitch);
  const oy = t.y + ROBOT_CAM_UP;
  return { x: t.x - l.dx * room, y: Math.max(oy - l.dy * room, t.y - 0.3), z: t.z - l.dz * room };
}

/**
 * The look (yaw, pitch) that sends a round from the robot's muzzle through `point`, the spot under the crosshair. The
 * camera sits above and behind the gun, so a round fired parallel to the view runs below the crosshair; this turns the
 * gun in to meet it. Too close to the muzzle to turn to (inside a metre), it keeps the camera's own look.
 */
export function robotConverge(d: Pick<Drone, 'x' | 'y' | 'z' | 'yaw'> & RobotFields, yaw: number, pitch: number, point: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  let a = yaw;
  let p = pitch;
  for (let i = 0; i < 3; i++) {
    const r = robotGunRay(d, a, p);
    const dx = point.x - r.ox;
    const dy = point.y - r.oy;
    const dz = point.z - r.oz;
    const flat = Math.hypot(dx, dz);
    if (Math.hypot(flat, dy) < 1) return { yaw, pitch };
    a = Math.atan2(-dx, -dz);
    p = Math.atan2(dy, flat);
  }
  return { yaw: a, pitch: p };
}
