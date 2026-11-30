import type { StaticBox } from '../casino/geometry';

/**
 * Pickup basketball on Harbor Key's beach, ported from the old game's basketball-game.js and basketball-layout.js.
 *
 * A half court with one hoop at its north end. Two sides (Tide and Sunset) take turns with the ball: the side in
 * possession holds Fire to charge a shot and lets go inside the gold window, which narrows and moves up with
 * distance. A make scores 2, or 3 from 5.8 m out. Three makes in a row heat a shooter up: each make after that is
 * worth a bonus point until they miss. First to 11 wins. A side with no player is played by a court regular (Maya
 * for Tide, Nico for Sunset), who shoots, guards the ball and can steal it. A human who wins, having scored at least
 * 6 of their own points, is paid $40 against a regular and $60 against another player.
 *
 * The old game also had dunks (a hand-authored arc on the old rig). They need a clip we don't have yet, so a shot
 * from under the rim is an ordinary layup here.
 *
 * Everything here is deterministic: the server resolves shots with it, and clients replay a shot's flight from its
 * launch with the same functions, so everyone sees the ball the server scored.
 */

/** The court's centre, size (x across, z along) and floor height. On the sand, so the floor is at 0. */
export const COURT = { x: 48.5, z: -258, width: 14.6, length: 14.8, y: 0 } as const;
/** The rim's centre and radius, and the backboard's face (z), 0.5 m behind the rim. The pole stands behind that. */
export const HOOP = { x: COURT.x, z: COURT.z - 5.7, y: COURT.y + 3.05, radius: 0.229, boardZ: COURT.z - 6.2, postZ: COURT.z - 7.05 } as const;
export const BALL_RADIUS = 0.119;
/** Charge per second while Fire is held (0..1). */
export const CHARGE_RATE = 0.66;
/** A make from this far out (m, feet to rim) scores 3. */
export const LONG_SHOT = 5.8;
export const GAME_TO = 11;
export const HOT_STREAK = 3;
export const PRIZE = { npc: 40, human: 60 } as const;
/** Points a winner must have scored themselves to be paid. */
export const PRIZE_EFFORT = 6;
export const BALL_GRAVITY = 11.8;
/** Seconds the final score shows before a rematch. */
export const FINAL_SECONDS = 4.5;
/** Seconds a holder may keep the ball without shooting before it goes to the other side. */
export const HOLD_SECONDS = 15;
/** Join from within this far outside the court's lines (m). */
export const JOIN_PAD = 1;
/** A player who wanders this far off the court leaves the game. */
export const LEAVE_PAD = 2;

export const SIDES = [
  { name: 'Tide', regular: 'Maya', color: '#6edbd5', look: 4 },
  { name: 'Sunset', regular: 'Nico', color: '#ffc17c', look: 9 },
] as const;

export const TIMINGS = ['Perfect', 'Early', 'Late'] as const;
export type Timing = (typeof TIMINGS)[number];

/** The pole, the only part of the hoop that blocks players (the backboard is above head height). */
export const COURT_STATICS: readonly StaticBox[] = [{ x: HOOP.x, y: 1.6, z: HOOP.postZ, hx: 0.12, hy: 1.6, hz: 0.12 }];

export function onCourt(x: number, z: number, pad = 0): boolean {
  return Math.abs(x - COURT.x) <= COURT.width / 2 + pad && Math.abs(z - COURT.z) <= COURT.length / 2 + pad;
}

/** The yaw that faces the hoop from (x, z). Yaw 0 faces -Z, as everywhere in the game. */
export function hoopHeading(x: number, z: number): number {
  return Math.atan2(-(HOOP.x - x), -(HOOP.z - z));
}

/** The gold window for a shot from (x, z): its centre (0..1 charge) and half width. Further out is harder. */
export function shotWindow(x: number, z: number): { center: number; halfWidth: number } {
  const distance = Math.hypot(HOOP.x - x, HOOP.z - z);
  return { center: Math.max(0.28, Math.min(0.81, 0.29 + distance * 0.04)), halfWidth: Math.max(0.078, 0.12 - distance * 0.0027) };
}

/** Where the ball sits in a holder's hands: in front of the chest. */
export function ballInHand(x: number, y: number, z: number, yaw: number): { x: number; y: number; z: number } {
  return { x: x - 0.43 * Math.sin(yaw), y: y + 1.34, z: z - 0.43 * Math.cos(yaw) };
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface Launch extends Ball {
  /** 2 or 3. */
  points: number;
  timing: Timing;
}

/**
 * The ball leaving a shooter at (x, y, z) facing `yaw` with `power` (0..1 charge). Inside the window it drops
 * through the rim (a little off centre the further it is from the window's middle); outside it, it falls short or
 * long by more the further out. Facing more than about 11° off the hoop pulls it sideways. `assist` (the regulars)
 * aims straight at the hoop.
 */
export function launch(x: number, y: number, z: number, yaw: number, power: number, assist = false): Launch {
  const { center, halfWidth } = shotWindow(x, z);
  const error = power - center;
  const rate = Math.abs(error) / halfWidth;
  const forward = hoopHeading(x, z);
  const angle = assist ? 0 : Math.atan2(Math.sin(yaw - forward), Math.cos(yaw - forward));
  const aimError = Math.max(0, Math.abs(angle) - 0.19) * Math.sign(angle);
  const dist = Math.hypot(HOOP.x - x, HOOP.z - z);
  const flight = 1.08 + dist * 0.055;
  const hand = ballInHand(x, y, z, forward + angle);
  const by = y + 1.96;
  const longError = rate <= 1 ? error * 0.5 : Math.sign(error) * (0.07 + (rate - 1) * 0.36);
  const toX = (HOOP.x - x) / Math.max(0.35, dist);
  const toZ = (HOOP.z - z) / Math.max(0.35, dist);
  // Turning by +yaw swings the facing towards (toZ, -toX), so that's where an aim error pulls the ball.
  const side = aimError * Math.max(1, dist);
  const missX = toX * longError + toZ * side;
  const missZ = toZ * longError - toX * side;
  return {
    x: hand.x,
    y: by,
    z: hand.z,
    vx: (HOOP.x + missX - hand.x) / flight,
    vz: (HOOP.z + missZ - hand.z) / flight,
    vy: (HOOP.y - by) / flight + BALL_GRAVITY * flight * 0.5,
    points: dist >= LONG_SHOT ? 3 : 2,
    timing: rate <= 1 ? 'Perfect' : error < 0 ? 'Early' : 'Late',
  };
}

export type Contact = 'backboard' | 'rim' | 'swish' | 'floor';

/** A shot in the air: the ball, and whether it has dropped past the rim yet (and if it went in). */
export interface Flight {
  ball: Ball;
  /** null until the ball first comes down through the rim's height, then whether it went in. */
  made: boolean | null;
  age: number;
}

export const startFlight = (l: Ball): Flight => ({ ball: { x: l.x, y: l.y, z: l.z, vx: l.vx, vy: l.vy, vz: l.vz }, made: null, age: 0 });

/** Seconds after which an unresolved shot is a miss, and after which the play is over. */
export const FLIGHT_RESOLVE = 2;
export const FLIGHT_END = 2.75;

/**
 * Advances a shot by `dt`: gravity, the backboard, the rim and the court floor. Returns the contacts it made this
 * step (for sounds). The server and every client call this with the same fixed step, so they agree exactly.
 */
export function stepFlight(f: Flight, dt: number): Contact[] {
  const contacts: Contact[] = [];
  const b = f.ball;
  const { x, y, z } = b;
  f.age += dt;
  // Near the hoop, in small steps so the ball can't pass through the rim's thin ring between ticks.
  const near = Math.hypot(x - HOOP.x, z - HOOP.z) < 1.6 && Math.abs(y - HOOP.y) < 1.6;
  const n = near ? RIM_SUBSTEPS : 1;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    b.x += b.vx * h;
    b.z += b.vz * h;
    b.y += b.vy * h - BALL_GRAVITY * h * h * 0.5;
    b.vy -= BALL_GRAVITY * h;
    if (near && f.made !== true && rimBounce(b, f.made === null)) {
      if (!contacts.includes('rim')) contacts.push('rim');
      // Off the iron is a miss, whatever it does next (no rattling in).
      f.made = false;
    }
  }
  const board = HOOP.boardZ + BALL_RADIUS;
  if (z > board && b.z <= board && Math.abs(b.x - HOOP.x) < 0.92 && b.y > HOOP.y - 0.19 && b.y < HOOP.y + 1.06) {
    b.z = board;
    b.vz *= -0.56;
    contacts.push('backboard');
  }
  if (f.made === null && y >= HOOP.y && b.y < HOOP.y) {
    const t = (y - HOOP.y) / (y - b.y);
    const dx = x + (b.x - x) * t - HOOP.x;
    const dz = z + (b.z - z) * t - HOOP.z;
    const crossing = Math.hypot(dx, dz);
    f.made = crossing <= HOOP.radius - BALL_RADIUS + 0.024;
    if (f.made) {
      contacts.push('swish');
      b.vx *= 0.3;
      b.vz *= 0.3;
      b.vy *= 0.5;
    }
  }
  if (b.y < COURT.y + BALL_RADIUS) {
    b.y = COURT.y + BALL_RADIUS;
    if (b.vy < -1.1) {
      b.vy *= -0.72; // a basketball on a hard court
      b.vx *= 0.77;
      b.vz *= 0.77;
      contacts.push('floor');
    } else {
      b.vy = 0;
      const k = Math.exp(-3 * dt);
      b.vx *= k;
      b.vz *= k;
    }
  }
  if (f.made === null && f.age > FLIGHT_RESOLVE) f.made = false;
  return contacts;
}

/** Sub-steps per tick near the hoop: at 9 m/s a 30 Hz tick moves the ball 30 cm, more than the ring is thick. */
const RIM_SUBSTEPS = 6;
/** The rim's tube radius (m): the ring the ball bounces off. */
export const RIM_TUBE = 0.01;
/** Share of the speed into the rim that comes back out, and of the speed along it that's kept. */
const RIM_RESTITUTION = 0.6;
const RIM_GRIP = 0.85;

/** Where the ball would come down through the rim's height on its own, as a distance from the rim's centre (Infinity if it won't). */
function dropPoint(b: Ball): number {
  const a = BALL_GRAVITY / 2;
  const disc = b.vy * b.vy + 4 * a * (b.y - HOOP.y);
  if (disc < 0) return Infinity;
  const t = (b.vy + Math.sqrt(disc)) / (2 * a);
  if (t < 0) return Infinity;
  return Math.hypot(b.x + b.vx * t - HOOP.x, b.z + b.vz * t - HOOP.z);
}

/**
 * The ball against the rim, a ring of tube radius RIM_TUBE: where they touch, the speed into the ring reflects (with
 * some lost) and the speed along it is damped, so a miss comes off the front, the back or the side the way it hit.
 * A ball on its way cleanly through (dropping inside the swish zone, as stepFlight scores it) never touches it, so
 * the shot window decides makes exactly as before. Returns true on a bounce.
 */
export function rimBounce(b: Ball, pending: boolean): boolean {
  if (pending && dropPoint(b) <= HOOP.radius - BALL_RADIUS + 0.024) return false;
  const hx = b.x - HOOP.x;
  const hz = b.z - HOOP.z;
  const hd = Math.hypot(hx, hz);
  const [ux, uz] = hd > 1e-6 ? [hx / hd, hz / hd] : [1, 0];
  let nx = b.x - (HOOP.x + ux * HOOP.radius);
  let ny = b.y - HOOP.y;
  let nz = b.z - (HOOP.z + uz * HOOP.radius);
  const d = Math.hypot(nx, ny, nz);
  const reach = BALL_RADIUS + RIM_TUBE;
  if (d >= reach || d < 1e-6) return false;
  nx /= d;
  ny /= d;
  nz /= d;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  // Out of the iron, even when it's already moving away (no sinking into it).
  b.x += nx * (reach - d);
  b.y += ny * (reach - d);
  b.z += nz * (reach - d);
  if (vn >= 0) return false;
  const [tx, ty, tz] = [b.vx - vn * nx, b.vy - vn * ny, b.vz - vn * nz];
  b.vx = tx * RIM_GRIP - vn * RIM_RESTITUTION * nx;
  b.vy = ty * RIM_GRIP - vn * RIM_RESTITUTION * ny;
  b.vz = tz * RIM_GRIP - vn * RIM_RESTITUTION * nz;
  return true;
}

/** The play is over: long enough after the release, or the ball has rolled off the court. */
export const flightOver = (f: Flight): boolean => f.age > FLIGHT_END || (f.age > 1.4 && !onCourt(f.ball.x, f.ball.z, 1.2));

/** Where the court regulars wait for their shot, relative to the court's centre. */
export const REGULAR_SPOTS: readonly (readonly [number, number])[] = [[-1.6, -1.3], [2.1, 0.6], [-2.9, 2.6], [3.2, -1.6], [1, 1.9], [-2.9, -0.34]];
/** How far off the window's centre a regular's shots land, in turn: mostly in, some early or late. */
export const REGULAR_OFFSETS = [0.016, -0.205, -0.025, 0.045, 0.183, 0.012] as const;
