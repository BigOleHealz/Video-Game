import type { StaticBox } from '../casino/geometry';
import { TICK_DT } from '../constants';

/**
 * Pickup basketball on Harbor Key's beach, ported from the old game's basketball-game.js and basketball-layout.js,
 * and grown to two a side.
 *
 * A half court with one hoop at its north end. Two sides (Tide and Sunset) take turns with the ball, two players
 * each: a slot without a person in it is played by a court regular. Whoever has the ball holds Fire to charge a shot
 * and lets go inside the gold window, which narrows and moves up with distance, or passes to their teammate. A make
 * scores 2, or 3 from 5.8 m out; from under the rim the shot is a dunk, worth 2. Three makes in a row heat a side
 * up: each make after that is worth a bonus point until they miss. First to 11 wins. The regulars shoot, pass, drive
 * to the rim, guard the ball and can steal it. A person who wins, having scored (or assisted) at least 6 points, is
 * paid $40 against the regulars and $60 if a person played on the other side.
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

/** Each side's two court regulars (pedestrian looks), in slot order. */
export const SIDES = [
  { name: 'Tide', regulars: ['Maya', 'Andre'], color: '#6edbd5', looks: [4, 3] },
  { name: 'Sunset', regulars: ['Nico', 'Lena'], color: '#ffc17c', looks: [9, 8] },
] as const;

/** Two a side: slot `side * 2 + k`. A slot nobody has joined is played by its court regular. */
export const SLOTS = 4;
export const teamOf = (slot: number): number => slot >> 1;
export const teammateOf = (slot: number): number => slot ^ 1;
export const regularName = (slot: number): string => SIDES[teamOf(slot)]!.regulars[slot & 1]!;

/** Seconds a pass takes to leave the hands (the pass clip's push), and its speed through the air (m/s). */
export const PASS_WINDUP = 0.25;
export const PASS_SPEED = 10;
/** Ticks from a pass to the catch, for passer and receiver `distance` m apart. */
export const passTicks = (distance: number): number => Math.max(1, Math.round((PASS_WINDUP + Math.max(1, distance) / PASS_SPEED) / TICK_DT));

/** A shot from within this far of the rim (feet, in front of the board) is a dunk. */
export const DUNK_RANGE = 1.85;
/** Seconds from letting go of Fire to the ball leaving the hand over the rim, and to the landing. */
export const DUNK_RELEASE = 0.46;
export const DUNK_LANDING = 0.96;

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

/** True when a shot from (x, y, z) would be a dunk: on the floor, in front of the board, close to the rim. */
export function inDunkRange(x: number, y: number, z: number): boolean {
  return Math.abs(y - COURT.y) < 0.45 && z > HOOP.boardZ + 0.15 && Math.hypot(x - HOOP.x, z - HOOP.z) <= DUNK_RANGE;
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

/**
 * A dunk from (x, z) with `power`: the ball leaves the hand just over the rim, DUNK_RELEASE after the dunker lets go,
 * and is thrown down. Inside the gold window it goes through (a little off centre the further from the middle);
 * outside it the hand comes in off to the side and the ball catches the rim, as in the old game.
 */
export function dunkLaunch(x: number, z: number, power: number, assist = false): Launch {
  const { center, halfWidth } = shotWindow(x, z);
  const error = assist ? Math.max(-halfWidth, Math.min(halfWidth, power - center)) : power - center;
  const rate = Math.abs(error) / halfWidth;
  const offset = rate <= 1 ? error * 0.4 : Math.sign(error) * Math.min(0.32, 0.18 + (rate - 1) * 0.065);
  const yaw = hoopHeading(x, z);
  // Sideways across the dunker's line, as the old game's tip.
  return {
    x: HOOP.x + offset * Math.cos(yaw),
    y: HOOP.y + BALL_RADIUS + 0.06,
    z: HOOP.z - offset * Math.sin(yaw),
    vx: 0,
    vy: -3.9,
    vz: 0,
    points: 2,
    timing: rate <= 1 ? 'Perfect' : error < 0 ? 'Early' : 'Late',
  };
}

/**
 * Where a dunker is at `age` s into a dunk (0 at the moment they let go) from `base` toward the ball's release point:
 * the share of the way (rising and coming back down to where they took off) and the extra height their feet are
 * lifted by (on top of the clip's own jump). The server and every client use it, so the ball in the hand and the
 * body agree.
 */
export function dunkPath(age: number): { stride: number; lift: number } {
  const rise = age <= DUNK_RELEASE;
  const t = Math.max(0, Math.min(1, rise ? age / DUNK_RELEASE : (age - DUNK_RELEASE) / (DUNK_LANDING - DUNK_RELEASE)));
  const smooth = t * t * (3 - 2 * t);
  return { stride: rise ? smooth : 1 - smooth, lift: rise ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2) };
}

/**
 * Where a dunker's feet go `age` s into their dunk, from `base` (where they took off) toward the ball's release point
 * (x, z): to just short of it and back, and how much higher than the clip's own jump (m) they rise.
 */
export function dunkFeet(base: { x: number; z: number }, release: { x: number; z: number }, age: number): { x: number; z: number; lift: number } {
  const { stride, lift } = dunkPath(age);
  const d = Math.max(0.01, Math.hypot(release.x - base.x, release.z - base.z));
  const reach = Math.max(0, d - 0.32) * stride;
  return { x: base.x + ((release.x - base.x) / d) * reach, z: base.z + ((release.z - base.z) / d) * reach, lift: lift * DUNK_LIFT };
}

/** How much higher than the lay-up clip's own jump (m) a dunker rises, so the hand gets over the rim. */
export const DUNK_LIFT = 0.8;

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

/** Where a regular drives to for a dunk, relative to the court's centre: just in front of the rim, a little to the side. */
export const DRIVE_SPOT = [0.55, -4.45] as const;
/** Where the court regulars wait for their shot, relative to the court's centre. */
export const REGULAR_SPOTS: readonly (readonly [number, number])[] = [[-1.6, -1.3], [2.1, 0.6], [-2.9, 2.6], [3.2, -1.6], [1, 1.9], [-2.9, -0.34]];
/** How far off the window's centre a regular's shots land, in turn: mostly in, some early or late. */
export const REGULAR_OFFSETS = [0.016, -0.205, -0.025, 0.045, 0.183, 0.012] as const;
