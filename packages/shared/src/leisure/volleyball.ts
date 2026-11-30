/**
 * Beach volleyball on Harbor Key's sand, ported from the old game's harbor-volleyball.js and volleyball-court.js.
 *
 * One 8 × 16 m court with the net across its middle. Two a side: slots 0 and 1 play the north half (Surf), 2 and 3
 * the south half (Coral). Every slot without a player is filled by a beach athlete, so a lone player always has a
 * partner and opponents. A rally is a chain of parabolic flights (serve, return, dig, spike): a player hits by
 * pressing Fire as the ball comes down to them, and what they play depends on how high it is when they meet it. A
 * point is won when the ball lands in (or the other side hits it out or into the net, or takes too long to serve).
 * First to 11, win by 2 (capped at 15). Each player on the winning side who played at least 5 points is paid $30.
 *
 * The flights are pure functions of the tick, so clients draw the ball the server is judging, exactly.
 */

import type { StaticBox } from '../casino/geometry';

export const VOLLEY_COURT = { x: 58, z: -232, halfWidth: 4, halfLength: 8, y: 0 } as const;
export const VOLLEY_BALL_RADIUS = 0.125;
export const VOLLEY_TEAMS = [
  { name: 'Surf', color: '#62dbe3' },
  { name: 'Coral', color: '#ffa87a' },
] as const;
export const ATHLETE_NAMES = ['Mina', 'Rafa', 'Camila', 'Lea'] as const;
/** The athletes' looks, an index into the street cast. */
export const ATHLETE_LOOKS = [2, 6, 11, 13] as const;

export const POINTS_TO_WIN = 11;
export const POINTS_CAP = 15;
export const VOLLEY_PRIZE = 30;
export const VOLLEY_PRIZE_EFFORT = 5;
export const LONG_RALLY = 8;
/** Ticks (30/s) between a point and the next serve, and after a game. */
export const POINT_PAUSE = 66;
export const GAME_PAUSE = 150;
/** Ticks an athlete waits on the line before serving, and that a player has before it's a time violation. */
export const NPC_SERVE_DELAY = 62;
export const HUMAN_SERVE_DELAY = 435;
export const SPIKE_WINDUP = 6;
export const SPIKE_RECOVERY = 11;
/** Ticks ahead a hitter looks for the ball coming within reach. */
export const RETURN_CUE_LEAD = 5;
/** A pressed hit stays ready this many ticks, in case the ball arrives just after. */
export const HIT_WINDOW = 9;

export type ShotKind = 'serve' | 'return' | 'dig' | 'spike';
export const SHOT_KINDS: readonly ShotKind[] = ['serve', 'return', 'dig', 'spike'];
/** Each shot's flight time (ticks) and how high it arcs above the straight line (m). */
export const SHOTS: Record<ShotKind, readonly [number, number]> = { serve: [62, 3.25], return: [51, 2.24], dig: [68, 3.55], spike: [32, 0.28] };

export const slotSide = (slot: number): number => slot >> 1;
/** Which way a side's half lies from the net: north (-z) for side 0. */
export const sideSign = (side: number): number => (side === 0 ? -1 : 1);
export const courtSide = (z: number): number => (z < VOLLEY_COURT.z ? 0 : 1);
export const teamSlots = (side: number): number[] => [2 * side, 2 * side + 1];

/** The net's top at x: 2.4 m at the posts, sagging 8 cm in the middle. */
export const netTop = (x: number): number => VOLLEY_COURT.y + 2.4 - 0.078 * (1 - ((x - VOLLEY_COURT.x) / 4.28) ** 2);

export function atVolleyCourt(x: number, y: number, z: number, margin = 0): boolean {
  return Math.abs(x - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth + margin && Math.abs(z - VOLLEY_COURT.z) <= VOLLEY_COURT.halfLength + margin && Math.abs(y - VOLLEY_COURT.y) < 0.6;
}

/** Where a slot waits between points: its quarter of the court. */
export function restSpot(slot: number): { x: number; z: number } {
  return { x: VOLLEY_COURT.x + (slot % 2 ? 1.93 : -1.93), z: VOLLEY_COURT.z + sideSign(slotSide(slot)) * 4.45 };
}

/** Where a slot stands to serve: just behind its baseline. */
export function serviceSpot(slot: number): { x: number; z: number } {
  return { x: VOLLEY_COURT.x + (slot % 2 ? 0.93 : -0.93), z: VOLLEY_COURT.z + sideSign(slotSide(slot)) * 8.34 };
}

/** A player may serve from behind their own baseline, between the sidelines. */
export function canServe(slot: number, x: number, y: number, z: number): boolean {
  return atVolleyCourt(x, y, z, 1.6) && courtSide(z) === slotSide(slot) && Math.abs(x - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth && Math.abs(z - VOLLEY_COURT.z) >= VOLLEY_COURT.halfLength;
}

/** A ball in the air: from one point to another over `duration` ticks, arcing `lift` metres above the line. */
export interface VolleyFlight {
  tick: number;
  duration: number;
  from: [number, number, number];
  to: [number, number, number];
  lift: number;
  /** The slot that hit it. */
  slot: number;
  kind: ShotKind;
}

export interface VolleyBall {
  x: number;
  y: number;
  z: number;
  descending: boolean;
}

/** Where a flight's ball is at `tick` (fractional ticks are fine: clients draw between them). */
export function sampleFlight(f: VolleyFlight, tick: number): VolleyBall {
  const t = Math.max(0, Math.min(1, (tick - f.tick) / f.duration));
  const [x, y, z] = f.from;
  const [dx, dy, dz] = f.to;
  return { x: x + (dx - x) * t, y: y + (dy - y) * t + 4 * f.lift * t * (1 - t), z: z + (dz - z) * t, descending: dy - y + 4 * f.lift * (1 - 2 * t) < 0 };
}

/**
 * What a hitter on `side` standing at (x, y, z) plays on the ball: a spike when it's high and close by the net, a
 * return (a set or a pass) at head height, a dig when it's low. Null when they can't reach it, it's still rising, or
 * it's on the other side of the net.
 */
export function strikeKind(side: number, x: number, y: number, z: number, ball: VolleyBall): Exclude<ShotKind, 'serve'> | null {
  if (!ball.descending || courtSide(z) !== side || courtSide(ball.z) !== side || !atVolleyCourt(x, y, z, 1.65) || ball.y <= VOLLEY_COURT.y + VOLLEY_BALL_RADIUS + 0.02) return null;
  const height = ball.y - y;
  const gap = Math.hypot(x - ball.x, z - ball.z);
  if (height >= 2.72 && height <= 3.28 && gap < 1.38 && Math.abs(ball.z - VOLLEY_COURT.z) <= 2.65) return 'spike';
  if (height >= 1.02 && height <= 3.04 && gap < 1.74) return 'return';
  if (height >= 0.19 && height < 1.02 && gap < 1.88) return 'dig';
  return null;
}

/** The contact a hitter at (x, y, z) can make on a flight in the next few ticks: a spike first, then a dig, then a return. */
export function rallyContact(side: number, x: number, y: number, z: number, f: VolleyFlight, tick: number): { kind: Exclude<ShotKind, 'serve'>; ball: VolleyBall } | null {
  const spike = sampleFlight(f, tick + SPIKE_WINDUP);
  if (strikeKind(side, x, y, z, spike) === 'spike') return { kind: 'spike', ball: spike };
  let first: { kind: Exclude<ShotKind, 'serve'>; ball: VolleyBall } | null = null;
  for (let lead = 0; lead <= RETURN_CUE_LEAD; lead++) {
    const ball = sampleFlight(f, tick + lead);
    const kind = strikeKind(side, x, y, z, ball);
    if (kind === 'dig') return { kind, ball };
    if (kind === 'return' && !first) first = { kind, ball };
  }
  return first;
}

/** Whether a flight lands inside the lines. */
export const landsIn = (f: VolleyFlight): boolean => Math.abs(f.to[0] - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth && Math.abs(f.to[2] - VOLLEY_COURT.z) <= VOLLEY_COURT.halfLength;

/** The tick a flight crosses the net's plane, or null if it doesn't. */
export function netTick(f: VolleyFlight): number | null {
  const fraction = (VOLLEY_COURT.z - f.from[2]) / (f.to[2] - f.from[2]);
  return fraction > 0 && fraction < 1 ? f.tick + fraction * f.duration : null;
}

/** Bend a dig's or spike's arc so it clears the net tape with a few centimetres to spare (at most 4.8 m of lift). */
export function clearNet(from: readonly [number, number, number], to: readonly [number, number, number], lift: number): number {
  const crossing = (VOLLEY_COURT.z - from[2]) / (to[2] - from[2]);
  if (!(crossing > 0.005 && crossing < 0.995)) return lift;
  const netX = from[0] + (to[0] - from[0]) * crossing;
  const base = from[1] + (to[1] - from[1]) * crossing;
  return Math.min(4.8, Math.max(lift, (netTop(netX) + VOLLEY_BALL_RADIUS + 0.075 - base) / (4 * crossing * (1 - crossing))));
}

/** Whether a flight hits the net: it crosses between the posts below the tape. */
export function hitsNet(f: VolleyFlight): VolleyBall | null {
  const at = netTick(f);
  if (at === null) return null;
  const b = sampleFlight(f, at);
  return Math.abs(b.x - VOLLEY_COURT.x) <= 4.28 && b.y - VOLLEY_BALL_RADIUS < netTop(b.x) ? b : null;
}

/** The side one point from taking the game, or -1. */
export function gamePoint([a, b]: readonly [number, number]): number {
  for (const [side, us, them] of [[0, a, b], [1, b, a]] as const) if (us + 1 >= POINTS_TO_WIN && (us + 1 - them >= 2 || us + 1 >= POINTS_CAP)) return side;
  return -1;
}

/** Whether `score` ends the game: first to 11, win by 2, capped at 15. */
export function gameOver([a, b]: readonly [number, number]): boolean {
  const high = Math.max(a, b);
  return high >= POINTS_TO_WIN && (Math.abs(a - b) >= 2 || high >= POINTS_CAP);
}

/** The two net posts, just outside the sidelines. */
export const VOLLEY_POSTS: readonly StaticBox[] = [-1, 1].map((s) => ({ x: VOLLEY_COURT.x + s * 4.5, y: 1.25, z: VOLLEY_COURT.z, hx: 0.06, hy: 1.25, hz: 0.06 }));

export const POINT_REASONS = ['Ball down', 'Out', 'Into the net', 'Time violation'] as const;
export type PointReason = (typeof POINT_REASONS)[number];
