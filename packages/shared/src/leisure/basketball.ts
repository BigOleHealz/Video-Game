import type { StaticBox } from '../casino/geometry';
import { TICK_DT } from '../constants';
import { athleteLook } from './athlete-look';

/**
 * Pickup basketball on Harbor Key's beach: three on three on a half court, the street game's rules.
 *
 * Two sides (Tide and Sunset), three a side: a slot without a person in it is played by a court regular. Whoever has
 * the ball can move, pass (to the teammate they face) or hold Fire to charge a shot and let go inside the gold window,
 * which narrows with distance and with a defender in their face. A make scores 2, or 3 from beyond the arc
 * (LONG_SHOT); from under the rim the shot is a dunk, worth 2. First to 21 wins.
 *
 * The ball is live. A miss comes off the rim and whoever gets to it first has it (an offensive rebound keeps the
 * possession and resets the shot clock). After a make, a defensive rebound, a steal or an interception the new side
 * has to take the ball back past the arc before it can shoot. The defence guards: standing between a shooter and the
 * rim contests the shot (a smaller window), jumping into it can block it, Fire reaches for a steal, and standing in a
 * passing lane intercepts. The shot clock (SHOT_CLOCK) turns the ball over if nobody shoots.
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
/** A make from this far out (m, feet to rim) scores 3. The arc a new possession has to take the ball back past. */
export const LONG_SHOT = 5.8;
export const GAME_TO = 21;
export const PRIZE = { npc: 40, human: 60 } as const;
/** Points a winner must have scored themselves (or passed for) to be paid. */
export const PRIZE_EFFORT = 8;
export const BALL_GRAVITY = 11.8;
/** Seconds the final score shows before a rematch. */
export const FINAL_SECONDS = 4.5;
/** Seconds a side has to get a shot up (off the rim resets it). */
export const SHOT_CLOCK = 14;
/** Join from within this far outside the court's lines (m). */
export const JOIN_PAD = 1;
/** A player who wanders this far off the court leaves the game. */
export const LEAVE_PAD = 2;

/** Each side's three court regulars (pedestrian looks), in slot order. */
export const SIDES = [
  { name: 'Tide', regulars: ['Maya', 'Andre', 'Jules'], color: '#6edbd5', looks: [athleteLook(1), athleteLook(0), athleteLook(3)] },
  { name: 'Sunset', regulars: ['Nico', 'Lena', 'Rosa'], color: '#ffc17c', looks: [athleteLook(0), athleteLook(2), athleteLook(1)] },
] as const;

/** Players a side. */
export const PER_SIDE = 3;
/** Three a side: slot `side * 3 + k`. A slot nobody has joined is played by its court regular. */
export const SLOTS = PER_SIDE * 2;
export const teamOf = (slot: number): number => (slot >= PER_SIDE ? 1 : 0);
/** The slots of a side. */
export const sideSlots = (side: number): number[] => [side * PER_SIDE, side * PER_SIDE + 1, side * PER_SIDE + 2];
/** A slot's two teammates. */
export const teammatesOf = (slot: number): number[] => sideSlots(teamOf(slot)).filter((s) => s !== slot);
export const regularName = (slot: number): string => SIDES[teamOf(slot)]!.regulars[slot % PER_SIDE]!;

/** Seconds a pass takes to leave the hands (the pass clip's push), and its speed through the air (m/s). */
export const PASS_WINDUP = 0.25;
export const PASS_SPEED = 10;
/** Ticks from a pass to the catch, for passer and receiver `distance` m apart. */
export const passTicks = (distance: number): number => Math.max(1, Math.round((PASS_WINDUP + Math.max(1, distance) / PASS_SPEED) / TICK_DT));

/** True from (x, z) when the feet are beyond the arc: a new possession's ball is cleared, and a make there scores 3. */
export const beyondArc = (x: number, z: number): boolean => Math.hypot(HOOP.x - x, HOOP.z - z) >= LONG_SHOT;

/** A defender within this far (m) of a shooter, between them and the rim, contests the shot. */
export const CONTEST_RANGE = 1.8;
/** How much a full contest (0..1) narrows the gold window: at 1 it is this share narrower. */
export const CONTEST_SHRINK = 0.5;
/** A defender in the air adds this to their contest. */
export const CONTEST_JUMP = 0.3;

/**
 * How hard a shot from `shooter` is contested (0..1) by defenders at `defenders`: the closest one squarely between
 * the shooter and the rim counts most; one off to the side or behind barely counts. `air` is how high a defender's
 * feet are off the floor (a jump in their face adds CONTEST_JUMP).
 */
export function contestOf(shooter: { x: number; z: number }, defenders: readonly { x: number; z: number; air?: number }[]): number {
  const toRim = Math.atan2(HOOP.x - shooter.x, HOOP.z - shooter.z);
  let best = 0;
  for (const d of defenders) {
    const gap = Math.hypot(d.x - shooter.x, d.z - shooter.z);
    if (gap > CONTEST_RANGE) continue;
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(d.x - shooter.x, d.z - shooter.z) - toRim), Math.cos(Math.atan2(d.x - shooter.x, d.z - shooter.z) - toRim)));
    // Square on: full weight; 90° to the side: a quarter; behind: nothing.
    const facing = gap < 0.35 ? 1 : Math.max(0, Math.cos(off) * 0.75 + 0.25);
    const near = Math.min(1, (CONTEST_RANGE - gap) / (CONTEST_RANGE - 0.5));
    const c = near * facing + ((d.air ?? 0) > 0.15 && facing > 0.3 ? CONTEST_JUMP : 0);
    best = Math.max(best, c);
  }
  return Math.min(1, best);
}

/** How high (m over the feet) a hand reaches to take a rebound or block a shot: standing, and on top of a jump. */
export const REACH = 2.45;
/** A rebound is taken by whoever's hands come within this far (m, across the floor) of the ball. */
export const GRAB_RANGE = 0.75;
/** A pass is taken by a defender this close (m) to the ball in the air. */
export const INTERCEPT_RANGE = 0.6;
/** A defender reaching for the ball takes it from this close (m, hand to ball). */
export const STEAL_RANGE = 0.95;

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

/** The gold window for a shot from (x, z): its centre (0..1 charge) and half width. Further out is harder, and a contest (0..1) narrows it. */
export function shotWindow(x: number, z: number, contest = 0): { center: number; halfWidth: number } {
  const distance = Math.hypot(HOOP.x - x, HOOP.z - z);
  const open = Math.max(0.078, 0.12 - distance * 0.0027);
  return { center: Math.max(0.28, Math.min(0.81, 0.29 + distance * 0.04)), halfWidth: open * (1 - CONTEST_SHRINK * Math.max(0, Math.min(1, contest))) };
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
 * aims straight at the hoop. `contest` narrows the window (shotWindow).
 */
export function launch(x: number, y: number, z: number, yaw: number, power: number, assist = false, contest = 0): Launch {
  const { center, halfWidth } = shotWindow(x, z, contest);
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
export function dunkLaunch(x: number, z: number, power: number, assist = false, contest = 0): Launch {
  const { center, halfWidth } = shotWindow(x, z, contest);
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

/** A flight from a launch; a loose ball (a block, a tip) can't score, so it starts as a miss. */
export const startFlight = (l: Ball, loose = false): Flight => ({ ball: { x: l.x, y: l.y, z: l.z, vx: l.vx, vy: l.vy, vz: l.vz }, made: loose ? false : null, age: 0 });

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
    // Off the court it lands in the sand: a dead bounce, and it soon stops.
    const sand = !onCourt(b.x, b.z);
    if (b.vy < -1.1) {
      b.vy *= sand ? -0.3 : -0.72; // a basketball on a hard court
      b.vx *= sand ? 0.45 : 0.77;
      b.vz *= sand ? 0.45 : 0.77;
      contacts.push('floor');
    } else {
      b.vy = 0;
      const k = Math.exp(-(sand ? 9 : 3) * dt);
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

/** Seconds a loose ball (off the rim or a block) can stay live before the nearest player is given it. */
export const LOOSE_SECONDS = 6;

/** The ball is out of bounds: past the lines and low enough to have landed there. */
export const outOfBounds = (b: Ball): boolean => !onCourt(b.x, b.z, OUT_PAD) && b.y < 1.2;
/** How far past the lines (m) a loose ball can roll and still be chased down: the court sits on open sand. */
export const OUT_PAD = 1.2;

/** The play is over for drawing it: a long time after the release, or the ball has rolled off the court. */
export const flightOver = (f: Flight): boolean => f.age > LOOSE_SECONDS + 0.5 || (f.age > 0.6 && !onCourt(f.ball.x, f.ball.z, 1.2));

/**
 * The ball after a block: knocked back out from the rim the way it came (and to one side by `side`, -1..1), and down.
 * Deterministic for the same inputs, so every client replays the same deflection.
 */
export function blockedBall(b: Ball, side: number): Ball {
  const dx = b.x - HOOP.x;
  const dz = b.z - HOOP.z;
  const d = Math.max(0.3, Math.hypot(dx, dz));
  const [ux, uz] = [dx / d, dz / d];
  return { x: b.x, y: b.y, z: b.z, vx: ux * 3.6 + uz * side * 1.6, vy: -0.6, vz: uz * 3.6 - ux * side * 1.6 };
}

/** Where a regular drives to for a dunk, relative to the court's centre: just in front of the rim, a little to the side. */
export const DRIVE_SPOT = [0.55, -4.45] as const;
/**
 * Where the regulars spread out on offence, relative to the court's centre: the top and a wing beyond the arc, both
 * elbows and both blocks inside it. Each possession deals them out differently.
 */
export const OFFENSE_SPOTS: readonly (readonly [number, number])[] = [
  [0, 1.2],
  [3.4, -3.9],
  [-5.2, -1.6],
  [2.4, -2.3],
  [-2.2, -2.6],
  [-3.4, -4.6],
];
