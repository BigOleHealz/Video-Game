/**
 * How far a swimmer's body tips toward where they are going up or down. The swim clips are flat; a diver going
 * down is drawn nose-down and one rising nose-up, worked out on the client from how the drawn position moves
 * (so it needs nothing on the wire, and everyone sees the same lean as the swimmer themselves).
 */

/** Seconds the measured speeds take to close about 63% of a change (steadies the 30 Hz stepping of our own prediction). */
export const SWIM_PITCH_SPEED_TAU = 0.18;
/** Seconds the drawn lean takes to follow its target. */
export const SWIM_PITCH_TAU = 0.15;
/** The steepest lean (rad), 70 degrees: a straight dive on the keys is drawn steep, never on its head. */
export const SWIM_PITCH_MAX = 1.22;
/** Below this speed (m/s) a swimmer is treading water and stays level. */
const MIN_SPEED = 0.5;
/** Half the body's length (m) from the pivot to the head or toes. */
const HALF_BODY = 0.9;
/** Clear space (m) kept between the lowest point of the tipped body and the seabed. */
const FLOOR_MARGIN = 0.12;
/** A jump in position past this (m in one frame) is a teleport or a respawn, not a swim. */
const TELEPORT = 6;

interface Track {
  x: number;
  y: number;
  z: number;
  /** Smoothed climb speed (m/s, up positive) and speed along the ground. */
  vy: number;
  vh: number;
  pitch: number;
}

/** The lean of a swimmer's body, nose-down positive (the rotation about the body's own X axis to draw). */
export function swimPitchTarget(vy: number, vh: number): number {
  const speed = Math.hypot(vy, vh);
  if (speed < MIN_SPEED) return 0;
  const lean = Math.atan2(-vy, vh);
  // Fades in over the first half metre a second so treading water doesn't wobble.
  const fade = Math.min(1, (speed - MIN_SPEED) / 0.5);
  return Math.max(-SWIM_PITCH_MAX, Math.min(SWIM_PITCH_MAX, lean * fade)) + 0;
}

/** The most nose-down lean (rad) that keeps the head clear of the seabed from `pivotY`, `floorY` below. */
export function floorLimit(pivotY: number, floorY: number): number {
  const room = (pivotY - floorY - FLOOR_MARGIN) / HALF_BODY;
  return Math.asin(Math.max(0, Math.min(1, room)));
}

export class SwimPitch {
  private tracks = new Map<number, Track>();

  /**
   * The lean to draw `id` at this frame. `pivot` is where the body's centre is drawn, `active` whether they are
   * swimming; `floorY` the seabed under them. Eases back to level when not swimming.
   */
  update(id: number, dt: number, x: number, y: number, z: number, active: boolean, floorY: number): number {
    let t = this.tracks.get(id);
    if (!t || Math.hypot(x - t.x, y - t.y, z - t.z) > TELEPORT) {
      t = { x, y, z, vy: 0, vh: 0, pitch: 0 };
      this.tracks.set(id, t);
      return 0;
    }
    if (dt > 0) {
      const k = 1 - Math.exp(-dt / SWIM_PITCH_SPEED_TAU);
      t.vy += ((y - t.y) / dt - t.vy) * k;
      t.vh += (Math.hypot(x - t.x, z - t.z) / dt - t.vh) * k;
      let want = active ? swimPitchTarget(t.vy, t.vh) : 0;
      // Nose-down is limited by the seabed; nose-up has the sky above.
      if (want > 0) want = Math.min(want, floorLimit(y, floorY));
      t.pitch += (want - t.pitch) * (1 - Math.exp(-dt / SWIM_PITCH_TAU));
    }
    t.x = x;
    t.y = y;
    t.z = z;
    return Math.abs(t.pitch) < 1e-3 ? 0 : t.pitch;
  }

  /** How fast `id` is going up or down (m/s, either way), smoothed. */
  climbSpeed(id: number): number {
    return Math.abs(this.tracks.get(id)?.vy ?? 0);
  }

  forget(id: number): void {
    this.tracks.delete(id);
  }

  clear(): void {
    this.tracks.clear();
  }
}
