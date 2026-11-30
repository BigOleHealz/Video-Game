import type { InputCommand } from './input';

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Facing, radians. 0 looks down -Z. */
  yaw: number;
}

export const WALK_SPEED = 1.6;
export const RUN_SPEED = 3.4;
export const SPRINT_SPEED = 5.6;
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
} as const;

export function createPlayerState(x = 0, z = 0): PlayerState {
  return { x, y: 0, z, vx: 0, vz: 0, yaw: 0 };
}

/**
 * Advances one player by one input. Pure and deterministic: the server runs it
 * authoritatively and the client runs the same code to predict itself.
 * M0 moves on a flat plane; collision against the world arrives with Rapier in M1.
 */
export function stepPlayer(state: PlayerState, input: InputCommand, dt: number): PlayerState {
  const length = Math.hypot(input.moveX, input.moveZ);
  const scale = length > 1 ? 1 / length : 1;
  const speed = input.buttons & Buttons.Sprint ? SPRINT_SPEED : input.buttons & Buttons.Walk ? WALK_SPEED : RUN_SPEED;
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
  return {
    x: state.x + vx * dt,
    y: state.y,
    z: state.z + vz * dt,
    vx,
    vz,
    yaw: moving ? Math.atan2(-vx, -vz) : state.yaw,
  };
}
