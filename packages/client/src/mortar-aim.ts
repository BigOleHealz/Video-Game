import { clampMortarTarget, MORTAR_DEPLOY_TICKS, MORTAR_MAX_RANGE, MORTAR_MIN_RANGE, MORTAR_TUBE_FORWARD, TICK_DT } from '@game/shared';

/** Seconds to set the mortar down (as the server's MORTAR_DEPLOY_TICKS) and to pick it back up (a look only). */
export const MORTAR_SET_TIME = MORTAR_DEPLOY_TICKS * TICK_DT;
export const MORTAR_PACK_TIME = 0.45;
/** How long the ring and readout flash red after a click that couldn't fire (s). */
export const MORTAR_REFUSED_FLASH = 1.2;
/** The spot within this much (m) of the tube's reach counts as at the edge: the readout says MAX or MIN RANGE. */
export const MORTAR_EDGE_SLACK = 0.5;
/** At the edge of the tube's reach: past the farthest or inside the closest it can drop a shell. */
export type MortarEdge = 'far' | 'near' | null;

/** Whether a spot at (sx, sz) is on the edge of the reach of someone standing at (x, z). Pure, for tests. */
export function mortarEdge(x: number, z: number, sx: number, sz: number): MortarEdge {
  const r = Math.hypot(sx - x, sz - z) - MORTAR_TUBE_FORWARD;
  return r >= MORTAR_MAX_RANGE - MORTAR_EDGE_SLACK ? 'far' : r <= MORTAR_MIN_RANGE + MORTAR_EDGE_SLACK ? 'near' : null;
}

/** Where the landing spot starts when it's set down: this far ahead (m). */
export const MORTAR_FIRST_RANGE = 60;
/** The spotter camera: how far from the spot it looks down (m) at zoom 1, and how steeply (rad above the ground). */
export const SPOTTER_DISTANCE = 75;
export const SPOTTER_ELEVATION = (58 * Math.PI) / 180;
export const SPOTTER_ZOOM_MIN = 0.35;
export const SPOTTER_ZOOM_MAX = 2.4;
/** Metres the spot moves for each radian of mouse or drag, per metre of camera distance: the spot keeps up with the hand. */
export const PAN_GAIN = 1.5;
/** How fast the spotter camera catches up with the spot (1/s): the ring moves on screen and the view follows it. */
export const SPOTTER_FOLLOW = 5;

/**
 * The spot moved by a pan of (dx, dy) radians (mouse right and down positive) at `gain` metres a radian, on a map seen
 * facing `heading` (yaw: forward -Z at 0): right moves it right on screen, up moves it away. Then pulled into reach
 * of someone standing at (x, z). Pure, for tests.
 */
export function panSpot(x: number, z: number, spot: { x: number; z: number }, heading: number, dx: number, dy: number, gain: number): { x: number; z: number } {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  // Right of the forward direction (yaw 0 faces -Z, so right is +X).
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);
  const tx = spot.x + (rx * dx - fx * dy) * gain;
  const tz = spot.z + (rz * dx - fz * dy) * gain;
  return clampMortarTarget(x, z, tx, tz, heading);
}

/** Where the spotter camera sits to look at (x, y, z) facing `heading` from `distance` m away. */
export function spotterCamera(x: number, y: number, z: number, heading: number, distance: number): { x: number; y: number; z: number } {
  const back = Math.cos(SPOTTER_ELEVATION) * distance;
  return { x: x + Math.sin(heading) * back, y: y + Math.sin(SPOTTER_ELEVATION) * distance, z: z + Math.cos(heading) * back };
}

/**
 * Our own mortar's set-up and aim. Laid (input.mortarLaid), it holds the landing spot on the ground, picked by moving
 * the mouse (or dragging) over a map seen from above the spot, facing the way the crew faced when they set it down.
 * The spot goes to the server as the usual yaw and pitch (mortar.ts mortarAimAt).
 */
export class MortarAimer {
  /** The landing spot (x, z). */
  readonly spot = { x: 0, z: 0 };
  /** The way the map faces: where the crew faced setting it down. */
  heading = 0;
  /** When it was set down, or picked up (s, the game's clock); -Infinity before the first. */
  private since = -Infinity;
  private on = false;
  /** The spotter camera's zoom (a multiplier on its distance) and where it's looking now (it eases after the spot). */
  zoom = 1;
  readonly look = { x: 0, y: 0, z: 0 };

  get laid(): boolean {
    return this.on;
  }

  /** Called each frame with whether the mortar is laid and where the crew stands: true on the frame it's set down. */
  update(laid: boolean, x: number, y: number, z: number, yaw: number, now: number): boolean {
    if (laid === this.on) return false;
    this.on = laid;
    this.since = now;
    if (!laid) return false;
    this.heading = yaw;
    const s = clampMortarTarget(x, z, x - Math.sin(yaw) * MORTAR_FIRST_RANGE, z - Math.cos(yaw) * MORTAR_FIRST_RANGE, yaw);
    this.spot.x = s.x;
    this.spot.z = s.z;
    this.look.x = s.x;
    this.look.y = y;
    this.look.z = s.z;
    return true;
  }

  /** Slows the set-down animation for screenshots (debug only; the set-up time itself doesn't change). */
  slow = 1;

  /** How far it's set down (0 on the shoulder .. 1 on the ground) at `now`. */
  set(now: number): number {
    const t = (now - this.since) / this.slow;
    return this.on ? Math.min(1, t / MORTAR_SET_TIME) : Math.max(0, 1 - t / MORTAR_PACK_TIME);
  }

  /** Set up and ready to fire at `now`. */
  ready(now: number): boolean {
    return this.on && now - this.since >= MORTAR_SET_TIME;
  }

  /** Moves the spot by a pan (rad) for someone standing at (x, z). */
  pan(x: number, z: number, dx: number, dy: number): void {
    if (!dx && !dy) return;
    const s = panSpot(x, z, this.spot, this.heading, dx, dy, PAN_GAIN * this.distance());
    this.spot.x = s.x;
    this.spot.z = s.z;
  }

  /** Puts the spot at (tx, tz) (pulled into reach), as the free cursor or a test picks it. */
  put(x: number, z: number, tx: number, tz: number): void {
    const s = clampMortarTarget(x, z, tx, tz, this.heading);
    this.spot.x = s.x;
    this.spot.z = s.z;
  }

  /** Whether the spot is held at the edge of the tube's reach for someone standing at (x, z). */
  edge(x: number, z: number): MortarEdge {
    return mortarEdge(x, z, this.spot.x, this.spot.z);
  }

  /** The spotter camera's distance from what it looks at (m). */
  distance(): number {
    return SPOTTER_DISTANCE * this.zoom;
  }

  /** Zooms the spotter camera by a multiplier on its distance (the wheel, a pinch). */
  zoomBy(k: number): void {
    this.zoom = Math.max(SPOTTER_ZOOM_MIN, Math.min(SPOTTER_ZOOM_MAX, this.zoom * k));
  }

  /** Eases the camera's look point after the spot (at ground height `y`) over `dt` s. */
  follow(y: number, dt: number): { x: number; y: number; z: number } {
    const k = 1 - Math.exp(-SPOTTER_FOLLOW * dt);
    this.look.x += (this.spot.x - this.look.x) * k;
    this.look.y += (y - this.look.y) * k;
    this.look.z += (this.spot.z - this.look.z) * k;
    return this.look;
  }
}
