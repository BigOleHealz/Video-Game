import { TICK_HZ } from './constants';
import { SEAWALL_THICKNESS, SEAWALL_TOP, WATER_LEVEL } from './water';
import { GLADE_BIRD_SPOTS } from './world/glades-birds';
import { MANGROVE_BIRD_SPOTS } from './world/mangrove-birds';

/**
 * Birds: flocks of gulls over the bay, the beach and the docks. Like the reef fish, a bird is never simulated
 * or streamed: where it is is a pure function of the world tick and its flock's last scare, so the server (which
 * judges shots, rewound to the shooter's view) and every client agree without sending a single bird.
 *
 * Each bird spends part of its cycle resting at one of its flock's perches (on the water, a quay edge or a
 * pier end), takes off, soars a loop over the flock's home, and comes down at the next perch. A gunshot near a
 * flock scares it: every bird bursts up and away from the shot, wheels, and settles back into its routine.
 * A shot bird bursts in a puff of feathers; it is gone until the flock restocks it.
 *
 * Sawgrass Island's and Mangrove Key's wading birds (great egrets and great blue herons) keep the same rules on a slower clock: they stand
 * in the shallows at their spots, stalking a step at a time, and only now and then fly a low loop to another spot. A
 * shot, or anyone coming close (Birds.disturb on the server), flushes them: they fly to the spot farthest from it, stand
 * there a while, and come back.
 */

export const BirdKind = { Gull: 0, Egret: 1, Heron: 2 } as const;
export type BirdKind = (typeof BirdKind)[keyof typeof BirdKind];

/** A place to rest: standing on stone at `y`, or floating on the water. */
export interface Perch {
  x: number;
  z: number;
  y: number;
}

export interface Flock {
  kind: BirdKind;
  /** The middle of the soaring loops. */
  x: number;
  z: number;
  count: number;
  /** Loop radii and heights above the water (m), smallest to largest. */
  radius: [number, number];
  height: [number, number];
  perches: readonly Perch[];
}

const QUAY = 0.02;
const FLOAT = WATER_LEVEL + 0.04;
const water = (x: number, z: number): Perch => ({ x, z, y: FLOAT });
const stone = (x: number, z: number): Perch => ({ x, z, y: QUAY });
/** On the mainland seawall's parapet, along its centre line (the wall stands just outside the shore edge at z -60). */
const WALL_Z = -60 - SEAWALL_THICKNESS / 2;
const wall = (x: number): Perch => ({ x, z: WALL_Z, y: SEAWALL_TOP + 0.02 });

/**
 * The flocks, placed by the world's own edges (shared/world/city.ts): the bay between the mainland's seawall
 * (z -60) and Harbor Key (z -152) either side of the causeway (x -10..10), the water off Harbor Key's beach
 * (x 76), the channel by the Lantern Bridge, and the East Quay marina, where gulls sit on the finger ends and
 * the jetty head.
 */
const GULL_FLOCKS: readonly Flock[] = [
  { kind: BirdKind.Gull, x: 30, z: -100, count: 10, radius: [10, 26], height: [7, 18], perches: [wall(26), wall(36), water(28, -92), water(40, -110), water(20, -118)] },
  { kind: BirdKind.Gull, x: -38, z: -104, count: 8, radius: [10, 24], height: [6, 16], perches: [wall(-30), wall(-50), water(-40, -96), water(-28, -122)] },
  { kind: BirdKind.Gull, x: 92, z: -212, count: 10, radius: [12, 28], height: [6, 17], perches: [water(86, -196), water(90, -224), water(98, -206), water(84, -240)] },
  { kind: BirdKind.Gull, x: 30, z: -318, count: 6, radius: [9, 20], height: [8, 20], perches: [water(24, -306), water(36, -330), water(18, -334)] },
  { kind: BirdKind.Gull, x: 96, z: -428, count: 12, radius: [10, 24], height: [6, 16], perches: [stone(88.6, -446), stone(88.6, -433), stone(88.6, -420), stone(89.6, -409.6), water(100, -438), water(104, -418)] },
];

/** Egrets and herons: they wade, flush and stand rather than soar. */
export const isWader = (kind: BirdKind): boolean => kind !== BirdKind.Gull;

/**
 * The wading flocks, one per feeding place (world/glades-birds.ts): egrets in small groups, herons alone or in twos,
 * which is how they feed. Their loops (when one changes spots) are low and short.
 */
const WADING_FLOCKS: Flock[] = GLADE_BIRD_SPOTS.map((spots, k) => {
  const heron = k % 3 === 1;
  return {
    kind: heron ? BirdKind.Heron : BirdKind.Egret,
    x: spots.reduce((s, p) => s + p[0], 0) / spots.length,
    z: spots.reduce((s, p) => s + p[1], 0) / spots.length,
    count: heron ? 1 + (k % 2) : 3 + (k % 3),
    radius: [14, 30],
    height: [3, 7],
    perches: spots.map(([x, z, y]) => ({ x, z, y })),
  };
});
/** Mangrove Key's (world/mangrove-birds.ts), after Sawgrass's so their birds keep their keys: the same, a heron alone. */
const KEY_WADING_FLOCKS: Flock[] = MANGROVE_BIRD_SPOTS.map(({ heron, spots }, k) => ({
  kind: heron ? BirdKind.Heron : BirdKind.Egret,
  x: spots.reduce((s, p) => s + p[0], 0) / spots.length,
  z: spots.reduce((s, p) => s + p[1], 0) / spots.length,
  count: heron ? 1 : 3 + (k % 2),
  radius: [12, 24],
  height: [3, 7],
  perches: spots.map(([x, z, y]) => ({ x, z, y })),
}));
export const FLOCKS: readonly Flock[] = [...GULL_FLOCKS, ...WADING_FLOCKS, ...KEY_WADING_FLOCKS];

export const BIRD_TOTAL = FLOCKS.reduce((n, f) => n + f.count, 0);
const FLOCK_START = FLOCKS.map((_, i) => FLOCKS.slice(0, i).reduce((n, f) => n + f.count, 0));
export const birdKey = (flock: number, bird: number): number => FLOCK_START[flock]! + bird;

/** A gull's soaring speed (m/s), and how long a takeoff or a landing takes (s). */
export const GULL_SPEED = 9;
const TRANSITION = 7;
/** How long a scare lasts (s), and how far up and away the birds burst (m). */
export const SCARE_SECONDS = 9;
export const SCARE_TICKS = SCARE_SECONDS * TICK_HZ;
const SCARE_RISE = 11;
const SCARE_OUT = 18;
/** A shot fired this close to a flock's home or perches scares it. */
export const SCARE_RADIUS = 45;
/** A shot bird is back this long after (a new one joins the flock). */
export const BIRD_RESTOCK_TICKS = 90 * TICK_HZ;
/** A bullet within this of a bird's centre hits it (a gull's body and the inner wings). */
export const BIRD_RADIUS = 0.38;

/** A scare: the tick and where the shot was. */
export interface Scare {
  tick: number;
  x: number;
  z: number;
}

/** How long a flushed wader stays away from where it was put up (s), and how fast it flies (m/s). */
export const WADER_SCARE_SECONDS = 75;
const WADER_SPEED = 8;
/** How long a flock's scare lasts (ticks): a gull's burst, or a wader's flight away and back. */
export const scareTicksOf = (flock: Flock): number => (isWader(flock.kind) ? WADER_SCARE_SECONDS : SCARE_SECONDS) * TICK_HZ;

/** The scare still playing at `tick`, if any (for `flock`'s length; a gull's when no flock is named). */
export const liveScare = (scare: Scare | null | undefined, tick: number, flock?: Flock): Scare | null =>
  scare && tick >= scare.tick && tick - scare.tick < (flock ? scareTicksOf(flock) : SCARE_TICKS) ? scare : null;

/** A bird's pose: where, which way it faces (0 looks down -Z), its bank, how hard it flaps (0 gliding, 1 beating), and whether it's resting. */
export interface BirdPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  bank: number;
  flap: number;
  perched: boolean;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A fixed fraction in [0, 1) per bird and salt: the bird's own variety, the same everywhere. */
const hash = (i: number, salt: number): number => {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Where the bird is on its loop at `seconds` (no perching, no scare). */
function loop(flock: Flock, index: number, seconds: number, out: { x: number; y: number; z: number }): void {
  const r = flock.radius[0] + (flock.radius[1] - flock.radius[0]) * hash(index, 1);
  const h = flock.height[0] + (flock.height[1] - flock.height[0]) * hash(index, 2);
  const dir = hash(index, 3) < 0.5 ? 1 : -1;
  const a = (dir * (isWader(flock.kind) ? WADER_SPEED : GULL_SPEED) * seconds) / r + hash(index, 4) * Math.PI * 2;
  // A wobbly loop: gulls drift with the wind rather than flying circles.
  const wob = 1 + 0.12 * Math.sin(a * 2 + hash(index, 5) * 6);
  out.x = flock.x + Math.cos(a) * r * wob + 6 * Math.sin(seconds * 0.05 + index);
  out.z = flock.z + Math.sin(a) * r * wob;
  out.y = WATER_LEVEL + h + 1.6 * Math.sin(seconds * 0.4 + index * 1.3);
}

function perchAt(flock: Flock, index: number, cycle: number, out: { x: number; y: number; z: number }): void {
  const p = flock.perches[(index * 7 + cycle * 3) % flock.perches.length]!;
  // Spread along the perch: a row on a quay edge, a raft on the water.
  const spread = p.y > WATER_LEVEL + 0.5 ? 1.8 : 3;
  out.x = p.x + (hash(index, 6) - 0.5) * spread * 2;
  out.z = p.z + (hash(index, 7) - 0.5) * (p.y > WATER_LEVEL + 0.5 ? 0.4 : spread * 2);
  out.y = p.y;
}

const a0 = { x: 0, y: 0, z: 0 };
const a1 = { x: 0, y: 0, z: 0 };

/** A wader's stalk: it stands still a while, then takes a few slow steps to a new place near its spot (m, s). */
const STALK_EVERY = 16;
const STALK_REACH = 1.8;
const stalkPoint = (index: number, k: number): [number, number] => {
  const a = hash(index * 31 + k, 16) * Math.PI * 2;
  const r = STALK_REACH * Math.sqrt(hash(index * 31 + k, 17));
  return [Math.cos(a) * r, Math.sin(a) * r];
};
function stalk(index: number, seconds: number): { x: number; z: number; yaw: number } {
  const s = seconds / STALK_EVERY + hash(index, 18) * 7;
  const k = Math.floor(s);
  const f = s - k;
  const [x0, z0] = stalkPoint(index, k);
  const [x1, z1] = stalkPoint(index, k + 1);
  const [xp, zp] = stalkPoint(index, k - 1);
  // Still for the first half, turning to face the way it'll go, then the steps (about 0.4 m/s at most).
  const u = smooth(0.55, 1, f);
  const was = Math.atan2(-(x0 - xp), -(z0 - zp));
  const next = Math.atan2(-(x1 - x0), -(z1 - z0));
  const turn = smooth(0.35, 0.55, f);
  return { x: x0 + (x1 - x0) * u, z: z0 + (z1 - z0) * u, yaw: was + Math.atan2(Math.sin(next - was), Math.cos(next - was)) * turn };
}
function wander(index: number, seconds: number, out: { x: number; z: number }): void {
  const w = stalk(index, seconds);
  out.x += w.x;
  out.z += w.z;
}

/** Where bird `index` of `flock` is, with no scare: on its perch, taking off, soaring or coming in to land. */
function routine(flock: Flock, index: number, seconds: number, out: BirdPose): void {
  const wader = isWader(flock.kind);
  // A gull rests a third to half of a one- or two-minute round; a wader stands nine tenths of four to eight minutes.
  const period = wader ? 240 + 240 * hash(index, 8) : 70 + 50 * hash(index, 8);
  const rest = period * (wader ? 0.9 + 0.06 * hash(index, 9) : 0.3 + 0.25 * hash(index, 9));
  const s = seconds + period * hash(index, 10);
  const cycle = Math.floor(s / period);
  const c = s - cycle * period;
  loop(flock, index, seconds, a1);
  if (c < rest) {
    perchAt(flock, index, cycle, a0);
    if (wader) wander(index, seconds, a0);
    out.x = a0.x;
    out.y = a0.y;
    out.z = a0.z;
    out.perched = true;
    out.flap = 0;
    return;
  }
  out.perched = false;
  // Up off this cycle's perch, round the loop, and down onto the next cycle's.
  // A wader's spots lie farther from its loop than a gull's perches do: it takes longer over each.
  const ease = wader ? 12 : TRANSITION;
  const up = smooth(rest, rest + ease, c);
  const down = smooth(period - ease, period, c);
  if (down > 0) perchAt(flock, index, cycle + 1, a0);
  else perchAt(flock, index, cycle, a0);
  if (wader) wander(index, seconds, a0);
  const w = down > 0 ? 1 - down : up;
  out.x = a0.x + (a1.x - a0.x) * w;
  out.z = a0.z + (a1.z - a0.z) * w;
  // Climb out steeply, flare in gently: the height leads the ground track on the way up.
  const lift = down > 0 ? w * w : 1 - (1 - w) * (1 - w);
  out.y = a0.y + (a1.y - a0.y) * lift;
  out.flap = Math.max(1 - smooth(0, 0.6, w) * 0.85, 0.15 * (0.5 + 0.5 * Math.sin(seconds * 0.7 + index)));
}

const p1: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };
const p2: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };
const STEP = 0.25;

/** Bird `index` of `flock` at `seconds` of world time, bursting from `scare` if one is live. */
export function birdPose(flock: Flock, index: number, seconds: number, scare?: Scare | null, out: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false }): BirdPose {
  place(flock, index, seconds, scare, out);
  // A wader on its feet faces the way it stalks.
  if (out.perched && isWader(flock.kind)) {
    out.yaw = stalk(index, seconds).yaw;
    out.bank = 0;
    return out;
  }
  // Heading from the motion a moment ago, and the bank from how fast that heading turns. A resting bird keeps a heading of its own.
  place(flock, index, seconds - STEP, scare, p1);
  const dx = out.x - p1.x;
  const dz = out.z - p1.z;
  if (Math.hypot(dx, dz) < 0.05) {
    out.yaw = hash(index, 11) * Math.PI * 2;
    out.bank = 0;
    return out;
  }
  out.yaw = Math.atan2(-dx, -dz);
  place(flock, index, seconds - 2 * STEP, scare, p2);
  const was = Math.atan2(-(p1.x - p2.x), -(p1.z - p2.z));
  const turn = Math.atan2(Math.sin(out.yaw - was), Math.cos(out.yaw - was));
  // Turning left (yaw increasing) banks the left wing down.
  out.bank = Math.max(-0.75, Math.min(0.75, turn * 2.5));
  return out;
}

const heard: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };

function place(flock: Flock, index: number, seconds: number, scare: Scare | null | undefined, out: BirdPose): void {
  routine(flock, index, seconds, out);
  if (!scare) return;
  if (isWader(flock.kind)) {
    flush(flock, index, seconds, scare, out);
    return;
  }
  const age = seconds - scare.tick / TICK_HZ;
  if (!(age > 0 && age < SCARE_SECONDS)) return;
  // Away from the shot, from where the bird was when it heard it: the escape heading holds for the whole scare.
  routine(flock, index, scare.tick / TICK_HZ, heard);
  let ax = heard.x - scare.x;
  let az = heard.z - scare.z;
  let len = Math.hypot(ax, az);
  if (len < 0.1) {
    ax = Math.cos(index * 2.39996);
    az = Math.sin(index * 2.39996);
    len = 1;
  }
  const spread = (hash(index, 12) - 0.5) * 1.4;
  const c = Math.cos(spread);
  const s = Math.sin(spread);
  const ux = (ax * c - az * s) / len;
  const uz = (ax * s + az * c) / len;
  // Each bird jumps a beat after the shot, bursts out, and eases back to its routine by the end.
  const go = smooth(0.05 + 0.3 * hash(index, 13), 2.2, age) * (1 - smooth(SCARE_SECONDS * 0.55, SCARE_SECONDS, age));
  const out1 = SCARE_OUT * (0.6 + 0.4 * hash(index, 14)) * (1 - Math.exp(-age * 0.6));
  out.x += ux * out1 * go;
  out.z += uz * out1 * go;
  out.y += SCARE_RISE * (0.6 + 0.4 * hash(index, 15)) * go;
  if (go > 0.02) {
    out.perched = false;
    out.flap = Math.max(out.flap, 1 - smooth(1.5, 4, age) * 0.7);
  }
}

const home: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };

/**
 * A wader put up by `scare`: from where it stood when it heard it, a low flight to the flock's spot farthest from the
 * scare, a stand there, and (once the scare is nearly over) the flight back to where its routine has got to. `out`
 * holds that routine pose on entry.
 */
function flush(flock: Flock, index: number, seconds: number, scare: Scare, out: BirdPose): void {
  const t0 = scare.tick / TICK_HZ;
  const age = seconds - t0;
  if (!(age > 0 && age < WADER_SCARE_SECONDS)) return;
  let refuge = flock.perches[0]!;
  for (const p of flock.perches) if (Math.hypot(p.x - scare.x, p.z - scare.z) > Math.hypot(refuge.x - scare.x, refuge.z - scare.z)) refuge = p;
  // Each its own place at the refuge, stalking there as at home.
  const w = stalk(index, seconds);
  const rx = refuge.x + (hash(index, 19) - 0.5) * 6 + w.x;
  const rz = refuge.z + (hash(index, 20) - 0.5) * 6 + w.z;
  // Up a beat after the alarm, one after another.
  const start = 0.2 + 0.9 * hash(index, 21);
  routine(flock, index, t0, heard);
  const legOut = Math.max(4, Math.hypot(rx - heard.x, rz - heard.z) / WADER_SPEED);
  // Home again: leave the refuge in time to land where the routine is when the scare ends.
  routine(flock, index, t0 + WADER_SCARE_SECONDS, home);
  const legBack = Math.max(4, Math.hypot(home.x - rx, home.z - rz) / WADER_SPEED);
  const back = WADER_SCARE_SECONDS - legBack - 0.1;
  const fly = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, u: number): void => {
    const e = u * u * (3 - 2 * u);
    const d = Math.hypot(bx - ax, bz - az);
    out.x = ax + (bx - ax) * e;
    out.z = az + (bz - az) * e;
    // A low arc, higher for a longer flight; it beats hard off the water and glides in.
    out.y = ay + (by - ay) * e + Math.sin(Math.PI * u) * Math.min(9, 2.5 + d * 0.12);
    out.perched = false;
    out.flap = Math.max(0.2, 1 - smooth(0.25, 0.8, u) * 0.75);
  };
  if (age < start) {
    out.x = heard.x;
    out.y = heard.y;
    out.z = heard.z;
    out.perched = heard.perched;
    out.flap = heard.flap;
  } else if (age < start + legOut) fly(heard.x, heard.y, heard.z, rx, refuge.y, rz, (age - start) / legOut);
  else if (age < back) {
    out.x = rx;
    out.y = refuge.y;
    out.z = rz;
    out.perched = true;
    out.flap = 0;
  } else fly(rx, refuge.y, rz, out.x, out.y, out.z, Math.min(1, (age - back) / legBack));
}

/** Where a standing wader's body is above its feet (m): what a shot aims at. */
const WADER_BODY: Readonly<Record<number, number>> = { [BirdKind.Egret]: 0.62, [BirdKind.Heron]: 0.75 };
/** A wader's body and neck, at the size a player aims at (m). */
export const WADER_RADIUS = 0.3;

/**
 * How far along a unit ray (ox, oy, oz)+(dx, dy, dz) it meets a bird at `pose`, or Infinity. Birds are spheres of
 * BIRD_RADIUS: a gull's body and inner wings, at the size a player aims at.
 */
export function birdContact(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, pose: BirdPose, kind: BirdKind = BirdKind.Gull): number {
  const wader = isWader(kind);
  const r = wader ? WADER_RADIUS : BIRD_RADIUS;
  const px = pose.x - ox;
  const py = pose.y + (pose.perched ? (wader ? WADER_BODY[kind]! : 0.18) : 0) - oy;
  const pz = pose.z - oz;
  const t = px * dx + py * dy + pz * dz;
  if (t < 0) return Infinity;
  const d2 = px * px + py * py + pz * pz - t * t;
  if (d2 > r * r) return Infinity;
  return Math.max(0, t - Math.sqrt(r * r - d2));
}

/** How far out from its home a flock's birds can be (the loop, its drift, a scare's burst), for cheap rejects. */
export const flockReach = (f: Flock): number => f.radius[1] * 1.18 + 6 + SCARE_OUT + Math.max(...f.perches.map((p) => Math.hypot(p.x - f.x, p.z - f.z)));
