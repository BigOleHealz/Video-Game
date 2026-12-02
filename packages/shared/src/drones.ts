import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { Buttons } from './movement';

/**
 * Drones, flown from a handheld remote while the pilot's body stands where it is.
 *
 * The camera drone is a consumer quadcopter (a generic white four-rotor camera drone, no brand): stable and easy, with a
 * camera on a gimbal under it. The bomb drone is a military FPV quad with a charge strapped under it: fast and
 * twitchy, flying where its camera looks, and Fire sets it off. Both are server-authoritative entities the room owns
 * (server drones.ts); the pilot's own client predicts its drone from its inputs with `stepDrone`, the same code the
 * server runs, and draws everyone else's from the snapshot (`drones`).
 *
 * While someone pilots a drone their inputs steer it instead of their body (sim.ts holds the body still while
 * `pilot` is set), so no new input message is needed. Any gun can shoot a drone down: a camera drone loses lift, spins
 * and falls, then breaks up where it lands; a bomb drone's charge goes off where it is hit.
 */

export const DroneKind = { Camera: 0, Bomb: 1 } as const;
export type DroneKind = (typeof DroneKind)[keyof typeof DroneKind];

/**
 * Flying: someone is piloting it. Landing: let go (the pilot came back to their body, the battery ran out or the link
 * dropped), so it lets itself down where it is. Landed: sitting on the ground, for its owner to pick up (walk up to it)
 * or fly again. Falling: shot, out of control. Wrecked: broken up where it came down, gone shortly.
 */
export const DroneState = { Flying: 0, Landing: 1, Landed: 2, Falling: 3, Wrecked: 4 } as const;
export type DroneState = (typeof DroneState)[keyof typeof DroneState];

export interface Drone {
  id: number;
  owner: number;
  kind: DroneKind;
  state: DroneState;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Heading (radians, the camera's yaw while flown). */
  yaw: number;
  /** Ticks of battery used. */
  battery: number;
  health: number;
  /** The tick it entered its state. */
  tick: number;
}

export interface DroneSpec {
  /** Top speed across the ground (m/s), and while holding sprint. */
  speed: number;
  boost: number;
  /** Climb and descent rate (m/s). */
  climb: number;
  /** How quickly it reaches the speed asked for (1/s): low is floaty, high is twitchy. */
  response: number;
  /** Farthest from its pilot (m): the signal holds it in a sphere this big. */
  range: number;
  /** From here out the feed breaks up (m). */
  fade: number;
  /** Ticks of flight on a charge. */
  battery: number;
  health: number;
  /** Its hit sphere for rounds (m). */
  radius: number;
  /** The camera's field of view (degrees) in the pilot's feed. */
  fov: number;
}

export const DRONE_SPECS: Readonly<Record<DroneKind, DroneSpec>> = {
  // About a Phantom's numbers, toned down for a city: 16 m/s (20 sprinting), 4 minutes in the air.
  [DroneKind.Camera]: { speed: 16, boost: 20, climb: 6, response: 2.4, range: 300, fade: 240, battery: Math.round(240 / TICK_DT), health: 30, radius: 0.38, fov: 78 },
  // A racing FPV quad: 32 m/s (42 sprinting) where its camera looks, and a short battery.
  [DroneKind.Bomb]: { speed: 32, boost: 42, climb: 12, response: 4.5, range: 400, fade: 320, battery: Math.round(100 / TICK_DT), health: 12, radius: 0.32, fov: 100 },
};

/** It leaves the hands this far in front of the pilot (m) and this high over their feet. */
export const DRONE_LAUNCH_AHEAD = 0.9;
export const DRONE_LAUNCH_HEIGHT = 1.1;
/** It keeps this far off anything it flies into (m): its arms and rotors. */
export const DRONE_CLEARANCE = 0.3;
/** Lowest it flies over open water (m). */
export const DRONE_SEA_SKIM = 0.15;
/** Highest it will climb (m): well over the towers. */
export const DRONE_CEILING = 160;
/** Let go, it lets itself down at this rate (m/s). */
export const DRONE_LANDING_RATE = 2.5;
/** Shot down, it falls with this gravity and spins this fast (rad/s). */
export const DRONE_GRAVITY = 9.81;
export const DRONE_FALL_SPIN = 9;
/** A wreck lies this long before it's gone (ticks). */
export const DRONE_WRECK_TICKS = Math.round(6 / TICK_DT);
/** Its owner picks a landed drone up by walking within this of it (m). */
export const DRONE_PICKUP_REACH = 1.4;
/** A landed drone nobody comes back for is gone after this (ticks). */
export const DRONE_LANDED_TICKS = Math.round(180 / TICK_DT);
/** A bomb drone that hits something faster than this (m/s) goes off. */
export const DRONE_IMPACT_FUSE = 9;
/** The bomb drone's charge: a fraction of a rocket's blast (combat BLAST_*). */
export const DRONE_BLAST_POWER = 0.9;
/** A blast destroys any drone within this (m). */
export const DRONE_BLAST_REACH = 7;
/** Most drones in one snapshot. */
export const MAX_DRONES = 64;

/** Where a launched drone starts: in front of the pilot at chest height, facing the way they look. */
export function droneLaunch(x: number, y: number, z: number, yaw: number): { x: number; y: number; z: number } {
  return { x: x - Math.sin(yaw) * DRONE_LAUNCH_AHEAD, y: y + DRONE_LAUNCH_HEIGHT, z: z - Math.cos(yaw) * DRONE_LAUNCH_AHEAD };
}

/**
 * One tick of piloted flight. Pure: the server runs it on the pilot's input, and the pilot's client runs the same to
 * predict. W/S/A/D fly it across (the camera drone level, the bomb drone along where it looks), Space climbs and C
 * descends, and it turns to the camera's heading. The signal keeps it within its range of the pilot at (px, py, pz).
 * Collisions are the server's (drones.ts); the floor here is only the water.
 */
export function stepDrone(d: Drone, input: InputCommand, dt: number, px: number, py: number, pz: number): void {
  const spec = DRONE_SPECS[d.kind];
  const length = Math.hypot(input.moveX, input.moveZ);
  const scale = length > 1 ? 1 / length : 1;
  const mx = input.moveX * scale;
  const forward = -input.moveZ * scale;
  const top = input.buttons & Buttons.Sprint ? spec.boost : spec.speed;
  const sy = Math.sin(input.yaw);
  const cy = Math.cos(input.yaw);
  let wx = (cy * mx - sy * forward) * top;
  let wz = (-sy * mx - cy * forward) * top;
  let wy = 0;
  if (d.kind === DroneKind.Bomb) {
    // An FPV quad flies where its camera points: forward carries the look's climb or dive.
    const pitch = input.pitch ?? 0;
    const cp = Math.cos(pitch);
    wx = (cy * mx) * top - sy * cp * forward * top;
    wz = (-sy * mx) * top - cy * cp * forward * top;
    wy = Math.sin(pitch) * forward * top;
  }
  if (input.buttons & Buttons.Rise) wy += spec.climb;
  if (input.buttons & Buttons.Dive) wy -= spec.climb;
  const k = Math.min(1, spec.response * dt);
  d.vx += (wx - d.vx) * k;
  d.vy += (wy - d.vy) * k;
  d.vz += (wz - d.vz) * k;
  d.yaw = input.yaw;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  d.z += d.vz * dt;
  keepInRange(d, spec.range, px, py, pz);
  if (d.y > DRONE_CEILING) {
    d.y = DRONE_CEILING;
    if (d.vy > 0) d.vy = 0;
  }
  // The sea: it skims the water at most (the server stops it at anything solid).
  if (d.y < DRONE_SEA_SKIM) {
    d.y = DRONE_SEA_SKIM;
    if (d.vy < 0) d.vy = 0;
  }
  d.battery++;
  snapDrone(d);
}

/** Holds a drone inside the sphere its signal reaches, sliding along its edge. */
function keepInRange(d: Drone, range: number, px: number, py: number, pz: number): void {
  const dx = d.x - px;
  const dy = d.y - py;
  const dz = d.z - pz;
  const r = Math.hypot(dx, dy, dz);
  if (r <= range) return;
  const nx = dx / r;
  const ny = dy / r;
  const nz = dz / r;
  d.x = px + nx * range;
  d.y = py + ny * range;
  d.z = pz + nz * range;
  const out = d.vx * nx + d.vy * ny + d.vz * nz;
  if (out > 0) {
    d.vx -= out * nx;
    d.vy -= out * ny;
    d.vz -= out * nz;
  }
}

/** One tick with nobody flying it: let down gently (Landing), or falling out of control and spinning (Falling). */
export function stepLooseDrone(d: Drone, dt: number): void {
  if (d.state === DroneState.Landing) {
    const k = Math.min(1, 2 * dt);
    d.vx -= d.vx * k;
    d.vz -= d.vz * k;
    d.vy += (-DRONE_LANDING_RATE - d.vy) * k;
  } else if (d.state === DroneState.Falling) {
    d.vy -= DRONE_GRAVITY * dt;
    const k = Math.min(1, 0.3 * dt);
    d.vx -= d.vx * k;
    d.vz -= d.vz * k;
    d.yaw += DRONE_FALL_SPIN * dt;
  } else return;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  d.z += d.vz * dt;
}

/** How far the pilot's link reaches, 1 (full) to 0 (gone), for the feed's signal bars and its break-up. */
export function droneSignal(kind: DroneKind, distance: number): number {
  const spec = DRONE_SPECS[kind];
  if (distance <= spec.fade) return 1;
  return Math.max(0, 1 - (distance - spec.fade) / (spec.range - spec.fade));
}

/** Battery left, 1 to 0. */
export function droneBattery(d: Pick<Drone, 'kind' | 'battery'>): number {
  return Math.max(0, 1 - d.battery / DRONE_SPECS[d.kind].battery);
}

/**
 * Rounds a drone's motion to what the wire carries (velocity to 1 cm/s, position to float32), so the pilot's replay from
 * a snapshot matches what the server stepped.
 */
export function snapDrone(d: Drone): void {
  d.vx = Math.round(d.vx * 100) / 100;
  d.vy = Math.round(d.vy * 100) / 100;
  d.vz = Math.round(d.vz * 100) / 100;
  d.x = Math.fround(d.x);
  d.y = Math.fround(d.y);
  d.z = Math.fround(d.z);
}

/** The point a round meets a drone's hit sphere along a unit ray, or null. */
export function droneRayT(cx: number, cy: number, cz: number, radius: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number | null {
  const lx = cx - ox;
  const ly = cy - oy;
  const lz = cz - oz;
  const along = lx * dx + ly * dy + lz * dz;
  if (along < 0 || along > max + radius) return null;
  const d2 = lx * lx + ly * ly + lz * lz - along * along;
  if (d2 > radius * radius) return null;
  const t = along - Math.sqrt(radius * radius - d2);
  return t >= 0 && t <= max ? t : null;
}
