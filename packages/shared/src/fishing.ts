import { FISH, FishKind, fishPose, fishWeightKg, SCHOOLS } from './spearfish';
import type { Rng } from './rng';
import type { PlayerState } from './movement';
import { inWater } from './swim';
import { isDiving } from './dive';
import { isRiding } from './ride';
import { DEEP_WRECK_SITE, onLandOrWall, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import { WRECKS } from './reefs';

/**
 * Rod and reel fishing (docs/PLAN.md, "Boat rod fishing"). A player with a rod out casts from a boat, a pier or the
 * shore, waits for a bite, sets the hook and fights the fish on a tension bar: hold Fire to reel, let go to give line.
 * Too much tension snaps the line, too little lets the hook fall out.
 *
 * Rod fish are not the reef's school fish: a bite draws a new fish from the fishing ground under the lure (its
 * species table, the cast's depth and whether the boat is trolling), so nothing about spearfishing changes and a lure
 * can hook a tuna where no school happens to be. A school near the lure raises the odds for its species. Lengths reach
 * the top of each species' `sizeCm`, which school fish never do, so the record fish come from the rod.
 *
 * The fight is a pure function of the fish (species, length, seed) and the reel button each tick: the server runs
 * it for every hooked angler and tells the angler where it stands.
 */

/** What the rod costs at the dive and rental desk (gear.ts). */
export { ROD_PRICE } from './gear';

/**
 * Whether a player in state `p` could fish (with a rod out): alive, on their feet or in a boat (`inBoat`: the vehicle
 * they're in is one), not swimming, diving or on a ride. The server's test, and the client's for its own prediction.
 */
export function fishable(p: Pick<PlayerState, 'mode' | 'ride'> & { vehicle?: number; health?: number }, inBoat: boolean): boolean {
  if ((p.health !== undefined && p.health <= 0) || inWater(p as unknown as PlayerState) || isDiving(p) || isRiding(p)) return false;
  return !p.vehicle || inBoat;
}

/** A cast lands this far ahead, at no and at full charge (m). */
export const CAST_MIN = 6;
export const CAST_MAX = 32;
/** Holding Fire this long charges a cast fully (s). */
export const CAST_CHARGE_SECONDS = 1.2;
/** The lure needs at least this much water under it, or the cast is refused (m). */
export const LURE_MIN_WATER = 1.5;
/** A mid-water rig stops this far down (m). A bottom rig goes to the seabed, as far as BOTTOM_REACH. */
export const MID_DEPTH = 8;
export const BOTTOM_REACH = 60;

/** Where an angler is in the loop. */
export const FishingPhase = { Idle: 0, Out: 1, Strike: 2, Fight: 3 } as const;
export type FishingPhase = (typeof FishingPhase)[keyof typeof FishingPhase];

/** The rig picked before a cast. */
export const CastMode = { Bottom: 0, Mid: 1 } as const;
export type CastMode = (typeof CastMode)[keyof typeof CastMode];

/** Client → server action codes. */
export const FishingActionCode = { Cast: 1, ReelIn: 2, Mode: 3 } as const;

/** Replies to the angler. Index 0 is none; append only (the wire sends the index). */
export const FISHING_NOTICES = [
  '',
  'Cast into open water.',
  'You need a rod. Buy one at the dive desk.',
  'Can’t fish from here.',
  'Fish on! Hold to reel.',
  'Too slow: the fish spat the hook.',
  'The line snapped.',
  'The hook pulled free: keep the line tight.',
  'It stripped the reel. Line gone.',
  'Landed!',
  'Bag full: you let it go. Sell your catch.',
  'Lost the fish.',
  'Bottom rig: for reef and wreck fish.',
  'Mid-water rig: for tuna, mackerel and marlin. Troll it behind a moving boat.',
] as const;
export type FishingNotice = (typeof FISHING_NOTICES)[number];
export const fishingNotice = (text: FishingNotice): number => FISHING_NOTICES.indexOf(text);

/** How a species fights: its top swim speed against the line (m/s), seconds between runs and how long a run lasts, and whether it jumps. */
export interface FightStyle {
  speed: number;
  runEvery: readonly [number, number];
  runFor: readonly [number, number];
  leaps: boolean;
}

/** One row per FishKind, in FishKind order (append only). */
export const FIGHT: readonly FightStyle[] = [
  { speed: 1.6, runEvery: [4, 7], runFor: [0.8, 1.4], leaps: false }, // coral fish
  { speed: 1.8, runEvery: [4, 7], runFor: [0.8, 1.4], leaps: false }, // spadefish
  { speed: 3.6, runEvery: [3, 6], runFor: [1.2, 2.2], leaps: true }, // barracuda
  { speed: 4.2, runEvery: [4, 7], runFor: [1.6, 2.8], leaps: true }, // yellowfin
  { speed: 4.8, runEvery: [4, 8], runFor: [2, 3.4], leaps: false }, // bluefin
  { speed: 5.6, runEvery: [4, 8], runFor: [2, 3.6], leaps: true }, // marlin
  { speed: 3.2, runEvery: [3, 6], runFor: [1, 2], leaps: true }, // mackerel
  { speed: 3.4, runEvery: [3, 6], runFor: [1.4, 2.4], leaps: true }, // amberjack
  { speed: 3.4, runEvery: [3, 6], runFor: [1.2, 2.2], leaps: false }, // trevally
  { speed: 2.4, runEvery: [4, 7], runFor: [1, 2], leaps: false }, // grouper
  { speed: 2.2, runEvery: [3, 6], runFor: [0.8, 1.6], leaps: false }, // snapper
];

/** How fast the reel brings line in with nothing pulling (m/s). */
export const REEL_SPEED = 3;
/** Line on the spool (m): a fish that takes it all is gone. */
export const SPOOL = 200;
/** Within this much line the fish is at the boat and is gaffed (m). */
export const LAND_LINE = 3;
/** Tension at the top for this long snaps the line (s). */
export const SNAP_SECONDS = 0.4;
/** Tension under SLACK_TENSION for this long lets the hook fall out (s). */
export const SLACK_TENSION = 0.1;
export const SLACK_SECONDS = 2.5;
/** After a strike, Fire must go down within this to set the hook (s). */
export const STRIKE_SECONDS = 1.5;
/** A run is telegraphed (the rod shakes) this long before the fish surges (s). */
export const RUN_WARN = 0.6;
/** Tension moves toward where the fight puts it at this rate (per second). */
const TENSION_RATE = 3;

/** A fish on the line. Mutable; fightStep updates it. */
export interface Fight {
  kind: FishKind;
  lengthCm: number;
  kg: number;
  seed: number;
  /** Seconds since the hook was set. */
  t: number;
  lineOut: number;
  /** 0 slack .. 1 breaking. */
  tension: number;
  /** 1 fresh .. 0 spent. */
  stamina: number;
  /** Seconds left in the current run (0: not running), and until the next one starts (its warning included). */
  run: number;
  nextRun: number;
  runs: number;
  /** Seconds the tension has sat at the top, and under the slack mark. */
  over: number;
  slack: number;
  /** Which way the fish is from the angler (radians, world yaw), drifting as it swims. */
  bearing: number;
}

export type FightResult = 'on' | 'landed' | 'snapped' | 'thrown' | 'spooled';

/** A repeatable 0..1 from a seed and a counter (no state, so server and client agree). */
export function hash01(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

export function startFight(kind: FishKind, lengthCm: number, seed: number, lineOut: number, bearing: number): Fight {
  const style = FIGHT[kind]!;
  return {
    kind,
    lengthCm,
    kg: Math.max(0.2, fishWeightKg(kind, lengthCm)),
    seed: seed >>> 0,
    t: 0,
    lineOut,
    tension: 0.35,
    stamina: 1,
    run: 0,
    nextRun: lerp(style.runEvery[0], style.runEvery[1], hash01(seed, 0)) * 0.6,
    runs: 0,
    over: 0,
    slack: 0,
    bearing,
  };
}

/** Whether the rod is shaking for a run about to start. */
export const runWarning = (f: Fight): boolean => f.run <= 0 && f.nextRun <= RUN_WARN;

/** How hard the fish pulls now, 0..1 (over 1 for a big fish on a run). */
export function fightEffort(f: Fight): number {
  const tired = 0.25 + 0.75 * f.stamina;
  return (f.run > 0 ? 1 : 0.42) * fightWeight(f) * tired;
}

/** Heavier fish pull harder: 0.5 for a small reef fish up to 1.2 for a marlin. */
const fightWeight = (f: Fight): number => clamp(0.55 + Math.log10(f.kg) * 0.25, 0.5, 1.2);

/**
 * One step of the fight. `reel` is Fire held. Reeling against a fish that is running drives the tension up (snap);
 * not reeling lets it take line at a light drag, and a tired fish on a loose line shakes the hook. Stamina drains
 * with tension, slower for a heavier fish: a snapper lasts seconds, a marlin a minute and a half.
 */
export function fightStep(f: Fight, reel: boolean, dt: number): FightResult {
  const style = FIGHT[f.kind]!;
  f.t += dt;
  // Runs: a warning, then a surge, then the gap before the next.
  if (f.run > 0) {
    f.run -= dt;
    if (f.run <= 0) {
      f.run = 0;
      f.runs++;
      f.nextRun = lerp(style.runEvery[0], style.runEvery[1], hash01(f.seed, f.runs * 2)) * (0.6 + 0.4 * f.stamina);
    }
  } else {
    f.nextRun -= dt;
    if (f.nextRun <= 0) {
      f.run = lerp(style.runFor[0], style.runFor[1], hash01(f.seed, f.runs * 2 + 1)) * (0.5 + 0.5 * f.stamina);
      f.nextRun = 0;
    }
  }
  const effort = fightEffort(f);
  const speed = style.speed * (0.5 + 0.5 * f.stamina);
  let target: number;
  if (reel) {
    // Cranking against a run is the classic way to lose a fish: the surge alone nearly breaks the line.
    target = 0.22 + effort * 0.9 + (f.run > 0 ? 0.5 * fightWeight(f) : 0);
    f.lineOut += (effort * speed - REEL_SPEED * (1 - effort * 0.5)) * dt;
  } else {
    target = effort * 0.38;
    f.lineOut += effort * speed * 0.9 * dt;
  }
  f.tension += (target - f.tension) * Math.min(1, TENSION_RATE * dt);
  f.tension = clamp(f.tension, 0, 1);
  // Tension tires it, faster on a run; a heavy fish tires slowly. Slack lets it get its breath back a little.
  const drain = (f.tension * (f.run > 0 ? 1.6 : 1) * 0.3) / f.kg ** 0.42;
  f.stamina = clamp(f.stamina - drain * dt + (f.tension < 0.2 ? 0.01 * dt : 0), 0, 1);
  // The fish wanders off to either side as it swims.
  f.bearing += (hash01(f.seed, 1000 + Math.floor(f.t)) - 0.5) * 0.5 * dt * (f.run > 0 ? 2 : 1);
  f.over = f.tension >= 0.999 ? f.over + dt : 0;
  f.slack = f.tension < SLACK_TENSION ? f.slack + dt : 0;
  if (f.over >= SNAP_SECONDS) return 'snapped';
  if (f.slack >= SLACK_SECONDS) return 'thrown';
  if (f.lineOut >= SPOOL) return 'spooled';
  if (f.lineOut <= LAND_LINE) {
    f.lineOut = LAND_LINE;
    return 'landed';
  }
  return 'on';
}

/** How far a cast charged to `power` (0..1) lands. */
export const castDistance = (power: number): number => CAST_MIN + (CAST_MAX - CAST_MIN) * clamp(power, 0, 1);

/** Where a cast from (x, z) along `yaw` at `power` lands. Forward is (-sin yaw, -cos yaw), as everywhere. */
export function lurePoint(x: number, z: number, yaw: number, power: number): { x: number; z: number } {
  const d = castDistance(power);
  return { x: x - Math.sin(yaw) * d, z: z - Math.cos(yaw) * d };
}

/** The fishing grounds: what lives under the lure, by where it is and how deep the water is. */
export const Ground = { Shallows: 0, Reef: 1, Wreck: 2, Rim: 3, BlueWater: 4 } as const;
export type Ground = (typeof Ground)[keyof typeof Ground];
export const GROUND_NAMES: readonly string[] = ['Shallows', 'Reef', 'Wreck grounds', 'Shelf rim', 'Blue water'];

/** Water within this of a wreck is wreck ground (m). */
const WRECK_GROUND = 45;

/** The ground at (x, z) with `water` metres of water there. */
export function groundAt(x: number, z: number, water: number): Ground {
  if (Math.hypot(x - DEEP_WRECK_SITE.x, z - DEEP_WRECK_SITE.z) < WRECK_GROUND) return Ground.Wreck;
  for (const w of WRECKS) if (Math.hypot(x - w.x, z - w.z) < WRECK_GROUND * 0.6) return Ground.Wreck;
  if (water < 4) return Ground.Shallows;
  if (water < 14) return Ground.Reef;
  if (water < 35) return Ground.Rim;
  return Ground.BlueWater;
}

const K = FishKind;
/** Each ground's fish and their weights, for a bottom rig and a mid-water rig. */
export const GROUND_FISH: Record<Ground, { bottom: readonly (readonly [FishKind, number])[]; mid: readonly (readonly [FishKind, number])[] }> = {
  [Ground.Shallows]: {
    bottom: [[K.Snapper, 5], [K.Coral, 5], [K.Spadefish, 4], [K.Grouper, 1]],
    mid: [[K.SpanishMackerel, 3], [K.Spadefish, 3], [K.Barracuda, 1], [K.Coral, 2]],
  },
  [Ground.Reef]: {
    bottom: [[K.Snapper, 6], [K.Grouper, 4], [K.Coral, 3], [K.GiantTrevally, 1]],
    mid: [[K.SpanishMackerel, 4], [K.Barracuda, 3], [K.GiantTrevally, 3], [K.Amberjack, 1]],
  },
  [Ground.Wreck]: {
    bottom: [[K.Grouper, 6], [K.Amberjack, 4], [K.Snapper, 3], [K.Barracuda, 2]],
    mid: [[K.Amberjack, 4], [K.Barracuda, 4], [K.GiantTrevally, 2], [K.YellowfinTuna, 1]],
  },
  [Ground.Rim]: {
    bottom: [[K.Grouper, 4], [K.Amberjack, 4], [K.Snapper, 3], [K.GiantTrevally, 2]],
    mid: [[K.SpanishMackerel, 5], [K.Amberjack, 3], [K.Barracuda, 3], [K.YellowfinTuna, 2]],
  },
  [Ground.BlueWater]: {
    // Too deep for most bottom rigs: what a bottom rig finds out here is whatever cruises past it.
    bottom: [[K.Amberjack, 3], [K.Grouper, 2], [K.YellowfinTuna, 1]],
    mid: [[K.YellowfinTuna, 6], [K.SpanishMackerel, 3], [K.BluefinTuna, 2], [K.Marlin, 1.4]],
  },
};

/** Trolling: a mid-water lure dragged behind a boat moving this fast (m/s). */
export const TROLL_MIN = 3;
export const TROLL_MAX = 9;
/** Faster than this nothing bites at all. */
export const TOO_FAST = 12;
export const isTrolling = (mode: CastMode, speed: number): boolean => mode === CastMode.Mid && speed >= TROLL_MIN && speed <= TROLL_MAX;

/** The big pelagics: the ones a trolled lure favours. */
const PELAGIC = new Set<FishKind>([K.YellowfinTuna, K.BluefinTuna, K.Marlin]);

/** The chance a waiting lure gets a bite in one second. */
export function biteChance(ground: Ground, mode: CastMode, speed: number, water: number, shore: boolean): number {
  if (speed > TOO_FAST) return 0;
  // A bottom rig that can't reach the bottom is a mid-water rig in disguise (and a poor one).
  let p = 0.08;
  if (mode === CastMode.Bottom && water > BOTTOM_REACH) p *= 0.4;
  if (isTrolling(mode, speed)) p *= ground === Ground.BlueWater || ground === Ground.Rim ? 2.2 : 1.4;
  else if (speed > 1.5) p *= 0.3;
  if (shore) p *= 0.6;
  return p;
}

/** A school of `kind` this close to the lure (m) makes that species three times as likely. */
export const SCHOOL_PULL = 25;

/** The species of the nearest school within SCHOOL_PULL of (x, z) at `seconds`, or null. */
export function schoolNear(x: number, z: number, seconds: number): FishKind | null {
  let best: FishKind | null = null;
  let bestD = SCHOOL_PULL;
  const pose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };
  for (const s of SCHOOLS) {
    if (Math.abs(s.x - x) > SCHOOL_PULL + s.rx + 3 || Math.abs(s.z - z) > SCHOOL_PULL + s.rz + 3) continue;
    fishPose(s, 0, seconds, null, pose);
    const d = Math.hypot(pose.x - x, pose.z - z);
    if (d < bestD) {
      bestD = d;
      best = s.kind;
    }
  }
  return best;
}

/** A bite: the species (from the ground's table, trolling and any school near) and its length (cm), skewed small. */
export function rollCatch(rng: Rng, ground: Ground, mode: CastMode, trolling: boolean, school: FishKind | null): { kind: FishKind; lengthCm: number } {
  const table = mode === CastMode.Bottom ? GROUND_FISH[ground].bottom : GROUND_FISH[ground].mid;
  const weights = table.map(([kind, w]) => w * (trolling && PELAGIC.has(kind) ? 3 : 1) * (school === kind ? 3 : 1));
  let r = rng.next() * weights.reduce((a, b) => a + b, 0);
  let kind = table[0]![0];
  for (let i = 0; i < table.length; i++) {
    r -= weights[i]!;
    if (r <= 0) {
      kind = table[i]![0];
      break;
    }
  }
  const [lo, hi] = FISH[kind]!.sizeCm;
  const lengthCm = Math.round(lo + (hi - lo) * rng.next() ** 1.8);
  return { kind, lengthCm };
}

/** A fish within 3% of its species' top size is a record. Only a rod finds them. */
export const isRecord = (kind: FishKind, lengthCm: number): boolean => lengthCm >= FISH[kind]!.sizeCm[1] * 0.97;

/** How much water a lure at (x, z) sits in (m): none on land or a seawall (a bridge or a beach's wet sand doesn't count as land). */
export function lureWater(lands: readonly Land[], x: number, z: number): number {
  if (onLandOrWall(lands.filter((l) => l.kind !== 'sand' && l.kind !== 'bridge'), x, z)) return 0;
  return Math.max(0, WATER_LEVEL - seabedY(lands, x, z));
}

/**
 * What a rod catch pays until the fish market's catch bag takes it over: weight times the species' price per kilo,
 * scaled so a typical yellowfin pays about $150 and a marlin a few hundred.
 */
export const ROD_PAY_RATE = 0.18;
export const rodCatchValue = (kind: FishKind, lengthCm: number): number => Math.max(1, Math.round(fishWeightKg(kind, lengthCm) * FISH[kind]!.pricePerKg * ROD_PAY_RATE));

/** Seconds a lure waits at most before a bite is forced on any ground (so nobody waits forever). */
export const BITE_CAP_SECONDS = 45;
