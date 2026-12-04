/**
 * The photo-mode camera (docs/PLAN.md, "Photo mode and kill cam"): a free camera that starts where the game camera was,
 * flies on its own and stays on a leash around where the player stood, so it can't scout the map for a rival. Pure
 * numbers, no DOM or Three.js: photo-mode.ts reads the keys and fingers, main.ts puts the result on the camera.
 */

/** How far the camera may stray from the player (m), sideways and up or down. */
export const PHOTO_LEASH = 40;
export const PHOTO_FOV_MIN = 12;
export const PHOTO_FOV_MAX = 90;
/** Roll either way (rad). */
export const PHOTO_ROLL_MAX = Math.PI / 6;
const BASE_SPEED = 6;
const FAST = 4;
const SLOW = 0.25;
const PITCH_MAX = 1.55;

export interface PhotoAxes {
  /** -1..1: along the view (+1 forward). */
  forward: number;
  /** -1..1: sideways (+1 right). */
  right: number;
  /** -1..1: straight up (+1 up). */
  up: number;
  /** Shift on a keyboard, the FAST toggle on a phone. */
  fast: boolean;
  /** Ctrl on a keyboard. */
  slow: boolean;
}

export class PhotoCamera {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  fov = 60;
  /** The player's place: the centre of the leash. */
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;

  /** Starts from the game camera's pose, leashed to the player. */
  start(pose: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number }, origin: { x: number; y: number; z: number }): void {
    this.x = pose.x;
    this.y = pose.y;
    this.z = pose.z;
    this.yaw = pose.yaw;
    this.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pose.pitch));
    this.roll = 0;
    this.fov = Math.max(PHOTO_FOV_MIN, Math.min(PHOTO_FOV_MAX, pose.fov));
    this.ox = origin.x;
    this.oy = origin.y;
    this.oz = origin.z;
    this.vx = this.vy = this.vz = 0;
    this.leash();
  }

  /** A look, in radians (right and down positive, as mouse and finger movement). Slower the more it is zoomed. */
  look(dx: number, dy: number): void {
    const k = this.fov / 60;
    this.yaw -= dx * k;
    this.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, this.pitch - dy * k));
  }

  /** Multiplies the field of view (wheel or pinch: above 1 zooms out). */
  zoom(factor: number): void {
    if (!(factor > 0)) return;
    this.fov = Math.max(PHOTO_FOV_MIN, Math.min(PHOTO_FOV_MAX, this.fov * factor));
  }

  setRoll(roll: number): void {
    this.roll = Math.max(-PHOTO_ROLL_MAX, Math.min(PHOTO_ROLL_MAX, roll));
  }

  /** Flies for `dt` seconds. The velocity eases, so a stop is a glide and not a jolt. */
  step(dt: number, a: PhotoAxes): void {
    if (!(dt > 0)) return;
    const speed = BASE_SPEED * (a.fast ? FAST : 1) * (a.slow ? SLOW : 1);
    const cp = Math.cos(this.pitch);
    const fx = -Math.sin(this.yaw) * cp;
    const fy = Math.sin(this.pitch);
    const fz = -Math.cos(this.yaw) * cp;
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const len = Math.hypot(a.forward, a.right, a.up);
    const n = len > 1 ? 1 / len : 1;
    const tx = (fx * a.forward + rx * a.right) * n * speed;
    const ty = (fy * a.forward + a.up) * n * speed;
    const tz = (fz * a.forward + rz * a.right) * n * speed;
    const ease = Math.min(1, dt * 8);
    this.vx += (tx - this.vx) * ease;
    this.vy += (ty - this.vy) * ease;
    this.vz += (tz - this.vz) * ease;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.leash();
  }

  /** Pulls the camera back inside the leash (a cylinder of PHOTO_LEASH round the player, PHOTO_LEASH up and down). */
  private leash(): void {
    const dx = this.x - this.ox;
    const dz = this.z - this.oz;
    const d = Math.hypot(dx, dz);
    if (d > PHOTO_LEASH) {
      this.x = this.ox + (dx / d) * PHOTO_LEASH;
      this.z = this.oz + (dz / d) * PHOTO_LEASH;
    }
    this.y = Math.max(this.oy - PHOTO_LEASH, Math.min(this.oy + PHOTO_LEASH, this.y));
  }
}

/** The file name a photo is saved under: game-photo-20261204-051349.png (the local time, so photos sort by when they were taken). */
export function photoFileName(at: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `game-photo-${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}.png`;
}

/**
 * Whether photo mode must end: the player is hurt (health below what it was when they opened it or last was), dead, or
 * gone. Healing is fine and raises the bar, so a hit after it still counts.
 */
export function photoShouldEnd(health: number | undefined, bar: number): boolean {
  return health === undefined || health <= 0 || health < bar - 0.01;
}
