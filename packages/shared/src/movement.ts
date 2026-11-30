import type { InputCommand } from './input';

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Facing, radians. 0 looks down -Z. */
  yaw: number;
  /** On foot, swimming, partway over a seawall, jumping, on the high-dive or falling (MoveMode). Missing means walking. */
  mode?: number;
  /** Seconds of breath left (swim.ts). Missing means full. */
  air?: number;
  /** Out of breath: rising to the surface whatever the input, until breath is back. */
  surfacing?: boolean;
  /** Wearing a scuba set (gear.ts): under water the tank breathes, so air never runs down. */
  scuba?: boolean;
  /** Ticks left in a vault into the water or a climb out of it; ticks into the phase on the high-dive. */
  move?: number;
  /** Which side of its land the shore being vaulted or climbed faces (0 north, 1 south, 2 west, 3 east); the high-dive's DivePhase. */
  side?: number;
  /** Ticks spent pressing into a seawall: a short push vaults it, or climbs out over it. */
  push?: number;
  /** On a skateboard or bicycle (ride.ts): the ride's id. Missing on foot. The rest are missing unless riding. */
  ride?: number;
  /** Rolling speed along the travel heading, m/s (never negative), and the bars or the lean, -1..1. */
  speed?: number;
  steer?: number;
  /** Off the ground: rising or falling at `vy` m/s. */
  airborne?: boolean;
  vy?: number;
  /** Rolling tail first (a board's fakie): travelling opposite the way the rider faces. */
  fakie?: boolean;
  /** Grinding a rail: 1 + its index in PARK_RAILS. */
  grind?: number;
  /** A board trick in the air (Trick) and the ticks it has been going. */
  trick?: number;
  trickTicks?: number;
  /** Facing when an ollie popped: the turn in the air is measured from it (at most a half-turn either way). */
  takeoff?: number;
}

export const MoveMode = { Walk: 0, Swim: 1, Vault: 2, Climb: 3, Jump: 4, Dive: 5, Fall: 6 } as const;

export const WALK_SPEED = 1.6;
export const RUN_SPEED = 3.4;
export const SPRINT_SPEED = 7.14;
/** How quickly velocity reaches its target, per second. Higher feels snappier. */
const ACCELERATION = 12;

export const Buttons = {
  Sprint: 1 << 0,
  Walk: 1 << 1,
  /** Edge event: set only on the sample where the use key went down. */
  Use: 1 << 2,
  /** Held while the trigger is down. */
  Fire: 1 << 3,
  /** Edge event, like Use. */
  Reload: 1 << 4,
  /** Edge event: switch to the next weapon. */
  Switch: 1 << 5,
  /** Edge event: switch police heat on or off for yourself. */
  Police: 1 << 6,
  /** Held: the handbrake (Space, or the touch DRIFT button). */
  Handbrake: 1 << 7,
  /** Held: the same key as the handbrake (Space). Swimming, it rises; at a seawall, it vaults or climbs out. */
  Rise: 1 << 7,
  /** Held: dive down while swimming (C, or the touch DIVE button). */
  Dive: 1 << 8,
  /** Edge event: Space or the touch JUMP button went down. On foot it jumps (jump.ts); at the water it vaults in. */
  Jump: 1 << 9,
  /** Held: aiming (right mouse, or the touch SCOPE button). On foot the body faces where the camera aims, as it does while firing. */
  Aim: 1 << 10,
} as const;

/** Firing or aiming on foot: the body turns to face the aim instead of the direction of travel, so the gun points where the shots go. */
export const FACE_AIM = Buttons.Fire | Buttons.Aim;

const wrapAngle = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export function createPlayerState(x = 0, z = 0): PlayerState {
  return { x, y: 0, z, vx: 0, vz: 0, yaw: 0 };
}

/**
 * Advances one player by one input. Pure and deterministic: the server runs it
 * authoritatively and the client runs the same code to predict itself.
 * M0 moves on a flat plane; collision against the world arrives with Rapier in M1.
 */
export function stepPlayer(state: PlayerState, input: InputCommand, dt: number, speedScale = 1): PlayerState {
  const length = Math.hypot(input.moveX, input.moveZ);
  const scale = length > 1 ? 1 / length : 1;
  const speed = speedScale * (input.buttons & Buttons.Sprint ? SPRINT_SPEED : input.buttons & Buttons.Walk ? WALK_SPEED : RUN_SPEED);
  // Move input is relative to the camera yaw.
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const localX = input.moveX * scale;
  const localZ = input.moveZ * scale;
  const targetVx = (localX * cos + localZ * sin) * speed;
  const targetVz = (-localX * sin + localZ * cos) * speed;
  const blend = 1 - Math.exp(-ACCELERATION * dt);
  const vx = state.vx + (targetVx - state.vx) * blend;
  const vz = state.vz + (targetVz - state.vz) * blend;
  const moving = Math.hypot(vx, vz) > 0.05;
  // Shots and swings leave along the camera yaw (combat.aimRay), so while firing or aiming the body faces that
  // way too. Facing the direction of travel instead let a strafing player shoot sideways out of their shoulder.
  const aiming = (input.buttons & FACE_AIM) !== 0;
  return {
    x: state.x + vx * dt,
    y: state.y,
    z: state.z + vz * dt,
    vx,
    vz,
    yaw: aiming ? wrapAngle(input.yaw) : moving ? Math.atan2(-vx, -vz) : state.yaw,
  };
}
