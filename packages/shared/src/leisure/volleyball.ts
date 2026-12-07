/**
 * Beach volleyball on Harbor Key's sand: proper two-a-side rules, played by players and beach athletes together.
 *
 * One 8 × 16 m court with the net across its middle. Slots 0 and 1 are Surf, 2 and 3 Coral; every slot without a
 * player is filled by a beach athlete, so a lone player always has a partner and opponents. Surf starts on the north
 * half and the teams change ends every 7 points (`swapped`), so a team's half is `halfOf(side, swapped)`.
 *
 * A side gets three touches: the pass (a bump to the partner at the net), the set (a high ball for the attacker) and
 * the attack (a jump spike near the net, or a shot over). Fire plays the next touch; Reload plays it straight over.
 * What makes a touch good is timing: the ball's height above the hitter's feet when they meet it, against the touch's
 * ideal (a bump at the waist, a set above the forehead, a spike at full reach). Perfect touches go where they're
 * meant to; poor ones stray, fall short or sail. A spike is aimed with the hitter's facing, and so is the serve, whose
 * power is how long Fire is held. A jump at the net as the other side spikes is a block. A ball just out of reach can
 * still be dug with a dive.
 *
 * Rally scoring to 21, win by 2. Faults: the ball down in your half, hit out or into the net, a fourth touch, the same
 * player twice in a row (a block doesn't count), or taking too long to serve.
 *
 * The flights are pure functions of the tick, so clients draw the ball the server is judging, exactly.
 */

import type { StaticBox } from '../casino/geometry';
import { athleteLook } from './athlete-look';

export const VOLLEY_COURT = { x: 58, z: -232, halfWidth: 4, halfLength: 8, y: 0 } as const;
export const VOLLEY_BALL_RADIUS = 0.125;
export const VOLLEY_TEAMS = [
  { name: 'Surf', color: '#62dbe3' },
  { name: 'Coral', color: '#ffa87a' },
] as const;
export const ATHLETE_NAMES = ['Mina', 'Rafa', 'Camila', 'Leo'] as const;
/** The athletes' looks: the sports scans in shorts and tops (a woman, a man, a woman, a man), not street clothes (#923). */
export const ATHLETE_LOOKS = [athleteLook(1), athleteLook(0), athleteLook(2), athleteLook(3)] as const;

export const POINTS_TO_WIN = 21;
/** The teams change ends each time this many points have been played. */
export const SWITCH_EVERY = 7;
export const MAX_TOUCHES = 3;
export const VOLLEY_PRIZE = 50;
/** Points a player must have been on the court for to be paid when their side wins. */
export const VOLLEY_PRIZE_EFFORT = 7;
export const LONG_RALLY = 8;
/** Ticks (30/s) between a point and the next serve, after a point that changes ends, and after a game. */
export const POINT_PAUSE = 75;
export const SWITCH_PAUSE = 165;
export const GAME_PAUSE = 180;
/** Ticks an athlete waits on the line before serving, and that a player has before it's a time violation. */
export const NPC_SERVE_DELAY = 62;
export const HUMAN_SERVE_DELAY = 435;
/** A spike's approach jump: the press, then this many ticks later the hand meets the ball. */
export const SPIKE_WINDUP = 9;
export const SPIKE_RECOVERY = 11;
/** A press that comes before the ball is in reach stays ready this many ticks. */
export const HIT_WINDOW = 6;
/** Serve power: Fire held this many input samples is full power (1); held to SERVE_MAX_TICKS it goes by itself. */
export const SERVE_CHARGE_TICKS = 36;
export const SERVE_MAX_TICKS = 45;
/** The perfect release: power in this range is a hard, deep serve. Over 1 lands long. */
export const SERVE_SWEET: readonly [number, number] = [0.74, 0.92];

export type ShotKind = 'serve' | 'pass' | 'dig' | 'set' | 'spike' | 'shot' | 'free' | 'block';
export const SHOT_KINDS: readonly ShotKind[] = ['serve', 'pass', 'dig', 'set', 'spike', 'shot', 'free', 'block'];
/** How well a touch was timed. */
export const Quality = { Perfect: 0, Good: 1, Poor: 2 } as const;
export type Quality = (typeof Quality)[keyof typeof Quality];
export const QUALITY_NAMES = ['Perfect', 'Good', 'Poor'] as const;

/** What a press asks for: the next touch in the sequence (Fire), or the ball straight over the net (Reload). */
export type Intent = 'play' | 'over';

export const slotSide = (slot: number): number => slot >> 1;
export const teamSlots = (side: number): number[] => [2 * side, 2 * side + 1];
export const partnerOf = (slot: number): number => slot ^ 1;
/** The half a side plays on: 0 north (-z), 1 south. */
export const halfOf = (side: number, swapped: boolean): number => side ^ (swapped ? 1 : 0);
/** Which way a half lies from the net: -1 north, +1 south. */
export const halfSign = (half: number): number => (half === 0 ? -1 : 1);
/** Which half a point is in. */
export const courtSide = (z: number): number => (z < VOLLEY_COURT.z ? 0 : 1);
/** Whether the teams have changed ends, after `played` points. */
export const swappedAt = (played: number): boolean => Math.floor(played / SWITCH_EVERY) % 2 === 1;

/** The net's top at x: 2.4 m at the posts, sagging 8 cm in the middle. */
export const netTop = (x: number): number => VOLLEY_COURT.y + 2.4 - 0.078 * (1 - ((x - VOLLEY_COURT.x) / 4.28) ** 2);

export function atVolleyCourt(x: number, y: number, z: number, margin = 0): boolean {
  return Math.abs(x - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth + margin && Math.abs(z - VOLLEY_COURT.z) <= VOLLEY_COURT.halfLength + margin && Math.abs(y - VOLLEY_COURT.y) < 1.6;
}

/** A point `depth` metres from the net into `half`, `lane` metres east of the centre line. */
export function courtPoint(half: number, depth: number, lane: number): { x: number; z: number } {
  return { x: VOLLEY_COURT.x + lane, z: VOLLEY_COURT.z + halfSign(half) * depth };
}

/** Where a slot waits to receive: side by side, 5 m back. */
export function restSpot(slot: number, swapped = false): { x: number; z: number } {
  return courtPoint(halfOf(slotSide(slot), swapped), 5.1, slot % 2 ? 1.9 : -1.9);
}

/** Where a slot stands to serve: just behind its baseline. */
export function serviceSpot(slot: number, swapped = false): { x: number; z: number } {
  return courtPoint(halfOf(slotSide(slot), swapped), 8.6, slot % 2 ? 1.2 : -1.2);
}

/** A slot may serve from behind its own baseline, between the sidelines (stretched a little). */
export function canServe(slot: number, x: number, y: number, z: number, swapped = false): boolean {
  return atVolleyCourt(x, y, z, 2.2) && courtSide(z) === halfOf(slotSide(slot), swapped) && Math.abs(x - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth + 0.5 && Math.abs(z - VOLLEY_COURT.z) >= VOLLEY_COURT.halfLength - 0.15;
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
  /** How well it was hit. */
  quality: Quality;
  /** Played off a dive. */
  dive: boolean;
}

export interface VolleyBall {
  x: number;
  y: number;
  z: number;
  descending: boolean;
}

/** Where a flight's ball is at `tick` (fractional ticks are fine: clients draw between them). */
export function sampleFlight(f: Pick<VolleyFlight, 'tick' | 'duration' | 'from' | 'to' | 'lift'>, tick: number): VolleyBall {
  const t = Math.max(0, Math.min(1, (tick - f.tick) / f.duration));
  const [x, y, z] = f.from;
  const [dx, dy, dz] = f.to;
  return { x: x + (dx - x) * t, y: y + (dy - y) * t + 4 * f.lift * t * (1 - t), z: z + (dz - z) * t, descending: dy - y + 4 * f.lift * (1 - 2 * t) < 0 };
}

/**
 * The first whole tick at or after `from` when a flight's ball, coming down, is at or below `height`: when a hitter
 * with feet at y 0 meets it at that height. Null if it never comes down that low before it lands.
 */
export function tickAtHeight(f: VolleyFlight, height: number, from = f.tick): number | null {
  const end = f.tick + f.duration;
  for (let t = Math.max(Math.ceil(from), f.tick); t <= end; t++) {
    const b = sampleFlight(f, t);
    if (b.descending && b.y <= height) return t;
  }
  return null;
}

/** The touches' ideal contact heights above the feet: a bump at the waist, an overhead set, a spike at full reach. */
export const IDEAL = { pass: 0.8, set: 2.05, shot: 2.2, spike: 3.0 } as const;
/** Normal reach: the ball this high above the feet and this far away. A dive reaches further, for a low ball. */
export const VOLLEY_REACH = { low: 0.12, high: 2.8, gap: 1.75, diveGap: 3.4, diveHigh: 1.25 } as const;
/** A spike: the ball this high above the feet, this close, and this close to the net. */
export const SPIKE_REACH = { low: 2.5, high: 3.45, gap: 1.5, net: 3.1 } as const;

const qualityOf = (err: number): Quality => (err <= 0.3 ? Quality.Perfect : err <= 0.75 ? Quality.Good : Quality.Poor);
/** Timing: a press this many ticks off the ideal moment (when the ball reaches the touch's ideal height). */
export const TIMING = { perfect: 2, good: 5 } as const;
export const qualityFromTiming = (ticksOff: number): Quality => (Math.abs(ticksOff) <= TIMING.perfect ? Quality.Perfect : Math.abs(ticksOff) <= TIMING.good ? Quality.Good : Quality.Poor);
/** The ideal height above the feet to meet the ball at for a touch of this kind. */
export function idealHeight(kind: ShotKind): number {
  return kind === 'set' ? IDEAL.set : kind === 'shot' ? IDEAL.shot : kind === 'spike' ? IDEAL.spike : IDEAL.pass;
}
/** The tick a hitter with feet at `feetY` should meet a flight at for a touch of `kind`, or null if it never comes down that low. */
export function idealTick(f: VolleyFlight, kind: ShotKind, feetY: number): number | null {
  return tickAtHeight(f, feetY + idealHeight(kind));
}

export interface VolleyContact {
  kind: Exclude<ShotKind, 'serve' | 'block'>;
  quality: Quality;
  dive: boolean;
}

/** Whether a ball can be spiked by a hitter with feet at (x, y, z) on `half`. */
export function spikeable(half: number, x: number, y: number, z: number, ball: VolleyBall): boolean {
  const h = ball.y - y;
  return courtSide(ball.z) === half && courtSide(z) === half && h >= SPIKE_REACH.low && h <= SPIKE_REACH.high && Math.hypot(x - ball.x, z - ball.z) <= SPIKE_REACH.gap && Math.abs(ball.z - VOLLEY_COURT.z) <= SPIKE_REACH.net;
}

/**
 * The touch a hitter with feet at (x, y, z) on `half` makes on `ball`, having made `touches` of their side's touches
 * so far, and `incoming` the kind of ball they're meeting. Null when they can't reach it (it's rising, too high, too
 * far, over the net or down). A spike is judged at the moment the hand meets the ball, after the approach jump.
 */
export function contactFor(intent: Intent, touches: number, half: number, x: number, y: number, z: number, ball: VolleyBall, incoming: ShotKind): VolleyContact | null {
  if (!ball.descending || courtSide(ball.z) !== half || courtSide(z) !== half || !atVolleyCourt(x, y, z, 2.4)) return null;
  if (ball.y <= VOLLEY_COURT.y + VOLLEY_BALL_RADIUS + 0.02) return null;
  const h = ball.y - y;
  const gap = Math.hypot(x - ball.x, z - ball.z);
  const attack = intent === 'over' || touches >= 2;
  if (attack && spikeable(half, x, y, z, ball)) return { kind: 'spike', quality: qualityOf(Math.abs(h - IDEAL.spike)), dive: false };
  const inReach = h >= VOLLEY_REACH.low && h <= VOLLEY_REACH.high && gap <= VOLLEY_REACH.gap;
  const dive = !inReach && h >= VOLLEY_REACH.low && h <= VOLLEY_REACH.diveHigh && gap <= VOLLEY_REACH.diveGap;
  if (!inReach && !dive) return null;
  const cap = (q: Quality): Quality => (dive ? (Math.max(q, Quality.Good) as Quality) : q);
  if (attack) {
    // A ball too low to play over with the hands is bumped over: a free ball.
    if (h < 1.3) return { kind: 'free', quality: cap(qualityOf(Math.abs(h - IDEAL.pass))), dive };
    return { kind: 'shot', quality: cap(qualityOf(Math.abs(h - IDEAL.shot))), dive };
  }
  if (touches === 1) return { kind: 'set', quality: cap(qualityOf(Math.min(Math.abs(h - IDEAL.set), Math.abs(h - IDEAL.pass) + 0.15))), dive };
  return { kind: incoming === 'spike' ? 'dig' : 'pass', quality: cap(qualityOf(Math.abs(h - IDEAL.pass))), dive };
}

/** The height above the feet a hitter should meet the ball at for their next touch, and whether it's a spike. */
export function idealFor(intent: Intent, touches: number): number {
  return intent === 'over' || touches >= 2 ? IDEAL.spike : touches === 1 ? IDEAL.set : IDEAL.pass;
}

/** Whether a flight lands inside the lines. */
export const landsIn = (f: Pick<VolleyFlight, 'to'>): boolean => Math.abs(f.to[0] - VOLLEY_COURT.x) <= VOLLEY_COURT.halfWidth && Math.abs(f.to[2] - VOLLEY_COURT.z) <= VOLLEY_COURT.halfLength;

/** The tick a flight crosses the net's plane, or null if it doesn't. */
export function netTick(f: Pick<VolleyFlight, 'tick' | 'duration' | 'from' | 'to'>): number | null {
  const fraction = (VOLLEY_COURT.z - f.from[2]) / (f.to[2] - f.from[2]);
  return fraction > 0 && fraction < 1 ? f.tick + fraction * f.duration : null;
}

/** Bend an arc so it clears the net tape with a few centimetres to spare (at most 5.5 m of lift). */
export function clearNet(from: readonly [number, number, number], to: readonly [number, number, number], lift: number, spare = 0.075): number {
  const crossing = (VOLLEY_COURT.z - from[2]) / (to[2] - from[2]);
  if (!(crossing > 0.005 && crossing < 0.995)) return lift;
  const netX = from[0] + (to[0] - from[0]) * crossing;
  const base = from[1] + (to[1] - from[1]) * crossing;
  return Math.min(5.5, Math.max(lift, (netTop(netX) + VOLLEY_BALL_RADIUS + spare - base) / (4 * crossing * (1 - crossing))));
}

/** Whether a flight hits the net: it crosses between the posts below the tape. */
export function hitsNet(f: Pick<VolleyFlight, 'tick' | 'duration' | 'from' | 'to' | 'lift'>): VolleyBall | null {
  const at = netTick(f);
  if (at === null) return null;
  const b = sampleFlight(f, at);
  return Math.abs(b.x - VOLLEY_COURT.x) <= 4.28 && b.y - VOLLEY_BALL_RADIUS < netTop(b.x) ? b : null;
}

/** The facing direction for a yaw (yaw 0 faces -z). */
const facing = (yaw: number): [number, number] => [-Math.sin(yaw), -Math.cos(yaw)];

/**
 * Where a ball hit from (x, z) facing `yaw` comes down `depth` metres past the net in the other half: along the
 * facing, so a hitter aims by turning. Facing away from the net (or along it) aims straight across. Clamped to a
 * metre and a half outside the sidelines, so a wild aim lands out but stays near the court.
 */
export function aimAcross(x: number, z: number, yaw: number, half: number, depth: number): { x: number; z: number } {
  const target = VOLLEY_COURT.z - halfSign(half) * depth;
  let [dx, dz] = facing(yaw);
  // Turned more than ~70° off straight across: aim straight across.
  if (dz * -halfSign(half) < 0.34) [dx, dz] = [0, -halfSign(half)];
  const t = (target - z) / dz;
  return { x: Math.max(VOLLEY_COURT.x - VOLLEY_COURT.halfWidth - 1.5, Math.min(VOLLEY_COURT.x + VOLLEY_COURT.halfWidth + 1.5, x + dx * t)), z: target };
}

/** The yaw that faces from (x, z) towards (tx, tz). */
export const volleyYaw = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** Where a pass is aimed: the setter's spot, 1.6 m off the net, a little to the passer's partner's side. */
export function passTarget(slot: number, half: number): { x: number; z: number } {
  return courtPoint(half, 1.7, partnerOf(slot) % 2 ? 0.7 : -0.7);
}

/** Where a set is aimed: in front of the attacker, a metre off the net in their lane (from where they stand). */
export function setTarget(attackerX: number, half: number): { x: number; z: number } {
  return courtPoint(half, 1.0, Math.max(-2.9, Math.min(2.9, attackerX - VOLLEY_COURT.x)));
}

/** How far a touch strays (m) for its quality. */
export const SPREAD: Record<Quality, number> = [0.25, 0.9, 2.1];

/** Each kind's flight time (ticks) and arc above the straight line (m), for a good touch. */
export const SHOTS: Record<ShotKind, readonly [number, number]> = {
  serve: [50, 2.4],
  pass: [46, 3.3],
  dig: [48, 3.6],
  set: [40, 2.9],
  spike: [24, 0.2],
  shot: [42, 2.1],
  free: [56, 3.6],
  block: [44, 2.6],
};

/** A serve's flight for its power (0..1.25), aimed by the server's yaw. `rand` is a seeded 0..1. */
export function serveShot(x: number, y: number, z: number, yaw: number, half: number, power: number, rand: () => number): Omit<VolleyFlight, 'tick' | 'slot'> {
  const p = Math.max(0, Math.min(1.25, power));
  const quality: Quality = p >= SERVE_SWEET[0] && p <= SERVE_SWEET[1] ? Quality.Perfect : p >= 0.5 && p <= 1 ? Quality.Good : Quality.Poor;
  // Deeper the longer it's held: the baseline at full power, long past it.
  const depth = 1.4 + p * 6.55;
  const aim = aimAcross(x, z, yaw, half, depth);
  const spread = quality === Quality.Perfect ? 0.2 : quality === Quality.Good ? 0.7 : 1.2;
  const to: [number, number, number] = [aim.x + (rand() * 2 - 1) * spread, VOLLEY_COURT.y + VOLLEY_BALL_RADIUS, aim.z + (rand() * 2 - 1) * spread * 0.6];
  const from: [number, number, number] = [x, y + 2.35, z];
  const duration = quality === Quality.Perfect ? 38 : quality === Quality.Good ? 50 : 60;
  let lift = quality === Quality.Perfect ? 1.1 : quality === Quality.Good ? 2.3 : 3.0;
  lift = clearNet(from, to, lift, quality === Quality.Perfect ? 0.05 : 0.12);
  // A soft serve dribbled off the hand catches the tape now and then.
  if (quality === Quality.Poor && p < 0.5 && rand() < 0.35) lift *= 0.7;
  return { duration, from, to, lift, kind: 'serve', quality, dive: false };
}
/** Spare a spike can leave over the tape: none to speak of when it's poor. */
export const spikeSpare = (q: Quality): number => (q === Quality.Poor ? -0.05 : 0.06);

/** The side one point from taking the game, or -1. */
export function gamePoint([a, b]: readonly [number, number]): number {
  for (const [side, us, them] of [[0, a, b], [1, b, a]] as const) if (us + 1 >= POINTS_TO_WIN && us + 1 - them >= 2) return side;
  return -1;
}

/** Whether `score` ends the game: first to 21, win by 2. */
export function gameOver([a, b]: readonly [number, number]): boolean {
  return Math.max(a, b) >= POINTS_TO_WIN && Math.abs(a - b) >= 2;
}

/** The two net posts, just outside the sidelines. */
export const VOLLEY_POSTS: readonly StaticBox[] = [-1, 1].map((s) => ({ x: VOLLEY_COURT.x + s * 4.5, y: 1.25, z: VOLLEY_COURT.z, hx: 0.06, hy: 1.25, hz: 0.06 }));

export const POINT_REASONS = ['Ball down', 'Out', 'Into the net', 'Time violation', 'Four hits', 'Double hit'] as const;
export type PointReason = (typeof POINT_REASONS)[number];
