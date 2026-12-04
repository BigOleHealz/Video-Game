import { aimRay, type Ray } from './combat';
import { TICK_HZ } from './constants';
import type { PlayerState } from './movement';
import { isSwimming, SWIM_DRAFT, swimDepth } from './swim';
import { SHELF_BOUNDS, WATER_LEVEL } from './water';

/**
 * Spearfishing: schools of reef fish loop over the East Quay reef and its neighbours, and a diver with the speargun
 * (Fire, while swimming with their head under) spears them for points that pay into the wallet. From the old game's
 * reef-fish.js and spearfishing.js.
 *
 * Fish aren't simulated: every fish's pose is a pure function of the tick and its school's last startle, so the
 * server's hit test and every client's drawing agree without sending a single fish. The wire carries only which
 * fish are speared (and when they come back), the schools' startles, recent spear shots and each diver's tally.
 */

/** How often a species turns up: the rarer, the fewer and the further out. */
export type Rarity = 'common' | 'uncommon' | 'rare';

/**
 * A species. `length`, `height` and `width` are the body drawn and speared, in metres (`height` and `width` are the
 * model's own proportions, fins included, so the picture isn't squashed); `value` turns a speared fish's length in
 * centimetres into points. The rest describes the species as a catch, for spearfishing now and the boat fishing
 * mini-game later: where it lives, how big it grows and what it weighs and sells for.
 */
export interface FishSpecies {
  /** Stable id, kebab-case: for saves, the fishing game and the manifest (`model` is the manifest id of its body). */
  id: string;
  name: string;
  model: string;
  length: number;
  height: number;
  width: number;
  value: number;
  /** Reef fish live over the coral; pelagics cruise the open sea past the drop-off. */
  habitat: 'reef' | 'pelagic';
  /** Water depth (m below the surface) the species is found at, shallowest to deepest. */
  depth: readonly [number, number];
  rarity: Rarity;
  /** Smallest and biggest fish of the species, centimetres: a school's fish are 0.84..1.08 of `length`, a record fish is the top. */
  sizeCm: readonly [number, number];
  /** Weight in kilograms is `a * lengthCm ** b` (length-weight relationship; see fishWeightKg). */
  weight: readonly [a: number, b: number];
  /** What a kilogram sells for, dollars (the fishing game's market; spearfishing pays by points). */
  pricePerKg: number;
  /** How fast its school loops, radians a second (cruisers are slow turners). */
  pace: number;
}

export const FishKind = {
  Coral: 0,
  Spadefish: 1,
  Barracuda: 2,
  YellowfinTuna: 3,
  BluefinTuna: 4,
  Marlin: 5,
  SpanishMackerel: 6,
  Amberjack: 7,
  GiantTrevally: 8,
  Grouper: 9,
  Snapper: 10,
} as const;
export type FishKind = (typeof FishKind)[keyof typeof FishKind];

/**
 * Every species, in FishKind order (the wire sends the index). The scarce, fast barracuda and the big open-sea fish
 * are the prizes; the grouper and snapper of the patch reefs sit between them and the common coral fish.
 */
export const FISH: readonly FishSpecies[] = [
  { id: 'coral-fish', name: 'Coral fish', model: 'coral_fish', length: 0.58, height: 0.4, width: 0.12, value: 1, habitat: 'reef', depth: [0.5, 8], rarity: 'common', sizeCm: [30, 70], weight: [2.4e-5, 3], pricePerKg: 4, pace: 0.26 },
  { id: 'atlantic-spadefish', name: 'Atlantic spadefish', model: 'bream-fish', length: 0.52, height: 0.37, width: 0.103, value: 1.4, habitat: 'reef', depth: [1, 10], rarity: 'common', sizeCm: [25, 90], weight: [4.6e-5, 2.95], pricePerKg: 6, pace: 0.26 },
  { id: 'great-barracuda', name: 'Great barracuda', model: 'barracuda-fish', length: 1.2, height: 0.18, width: 0.139, value: 2.2, habitat: 'reef', depth: [1, 25], rarity: 'uncommon', sizeCm: [60, 170], weight: [1.0e-6, 3.3], pricePerKg: 9, pace: 0.18 },
  { id: 'yellowfin-tuna', name: 'Yellowfin tuna', model: 'fish/yellowfin-tuna', length: 1.25, height: 0.375, width: 0.46, value: 2.6, habitat: 'pelagic', depth: [3, 40], rarity: 'uncommon', sizeCm: [60, 200], weight: [2.15e-5, 2.98], pricePerKg: 22, pace: 0.12 },
  { id: 'bluefin-tuna', name: 'Bluefin tuna', model: 'fish/bluefin-tuna', length: 1.6, height: 0.59, width: 0.42, value: 3.4, habitat: 'pelagic', depth: [5, 60], rarity: 'rare', sizeCm: [80, 300], weight: [1.9e-5, 3.0], pricePerKg: 60, pace: 0.1 },
  { id: 'marlin', name: 'Marlin', model: 'fish/marlin', length: 3, height: 0.93, width: 0.69, value: 4.2, habitat: 'pelagic', depth: [2, 40], rarity: 'rare', sizeCm: [150, 450], weight: [2.1e-6, 3.2], pricePerKg: 14, pace: 0.085 },
  { id: 'spanish-mackerel', name: 'Spanish mackerel', model: 'fish/spanish-mackerel', length: 0.8, height: 0.192, width: 0.12, value: 1.8, habitat: 'pelagic', depth: [1, 20], rarity: 'common', sizeCm: [35, 110], weight: [8e-6, 3.05], pricePerKg: 11, pace: 0.16 },
  { id: 'amberjack', name: 'Greater amberjack', model: 'fish/amberjack', length: 1, height: 0.31, width: 0.23, value: 2.3, habitat: 'reef', depth: [3, 60], rarity: 'uncommon', sizeCm: [40, 160], weight: [1.5e-5, 3.0], pricePerKg: 13, pace: 0.14 },
  { id: 'giant-trevally', name: 'Giant trevally', model: 'fish/giant-trevally', length: 0.9, height: 0.432, width: 0.387, value: 2.1, habitat: 'reef', depth: [1, 40], rarity: 'uncommon', sizeCm: [30, 150], weight: [2.0e-5, 3.0], pricePerKg: 10, pace: 0.2 },
  { id: 'grouper', name: 'Grouper', model: 'fish/grouper', length: 0.8, height: 0.296, width: 0.192, value: 2.4, habitat: 'reef', depth: [2, 60], rarity: 'uncommon', sizeCm: [25, 150], weight: [1.6e-5, 3.0], pricePerKg: 18, pace: 0.2 },
  { id: 'snapper', name: 'Snapper', model: 'fish/snapper', length: 0.45, height: 0.225, width: 0.243, value: 1.6, habitat: 'reef', depth: [1, 40], rarity: 'common', sizeCm: [20, 70], weight: [2.0e-5, 2.95], pricePerKg: 14, pace: 0.24 },
];

/** A species by its stable id. */
export const fishById = (id: string): FishSpecies | undefined => FISH.find((f) => f.id === id);

/** What a fish of `kind` and `lengthCm` weighs, kilograms (one decimal). */
export function fishWeightKg(kind: FishKind, lengthCm: number): number {
  const [a, b] = FISH[kind]!.weight;
  return Math.round(a * lengthCm ** b * 10) / 10;
}

export interface School {
  kind: FishKind;
  /** Centre of the school's loop and its depth below the surface, metres. */
  x: number;
  z: number;
  depth: number;
  /** The loop's half-widths along x and z. */
  rx: number;
  rz: number;
  count: number;
}

/**
 * The schools: coral fish and a barracuda patrol over the East Quay reef (about 115, -448), spadefish off the ends
 * of the marina fingers and the jetty, and barracuda out past the reef. Every fish keeps 0.6 m of water under its
 * centre and clears the seawalls (spearfish.test.ts walks every fish for five minutes, calm and startled, to check).
 */
/** The plateau's east edge: where the eastern drop-off begins. */
const EAST = SHELF_BOUNDS.east;
export const SCHOOLS: readonly School[] = [
  { kind: FishKind.Spadefish, x: 102, z: -456, depth: 1.64, rx: 3, rz: 1.8, count: 7 },
  { kind: FishKind.Coral, x: 108, z: -440, depth: 1.34, rx: 3, rz: 2, count: 9 },
  { kind: FishKind.Coral, x: 122, z: -458, depth: 1.39, rx: 3.5, rz: 2.4, count: 10 },
  { kind: FishKind.Barracuda, x: 135, z: -430, depth: 1.83, rx: 5.6, rz: 3, count: 3 },
  { kind: FishKind.Coral, x: 116, z: -472, depth: 1.23, rx: 3.4, rz: 1.8, count: 8 },
  { kind: FishKind.Spadefish, x: 103, z: -414, depth: 1.56, rx: 4.5, rz: 2.4, count: 6 },
  { kind: FishKind.Barracuda, x: 150, z: -488, depth: 1.71, rx: 6.4, rz: 3.2, count: 3 },
  { kind: FishKind.Coral, x: 92, z: -388, depth: 1.12, rx: 4, rz: 2.3, count: 8 },
  // Groupers and snappers sit over the patch reefs and the wreck (the wreck at 196, -392 holds the big ones).
  { kind: FishKind.Grouper, x: 192, z: -392, depth: 4.2, rx: 3, rz: 2, count: 3 },
  { kind: FishKind.Snapper, x: 188, z: -340, depth: 3.4, rx: 4, rz: 2.4, count: 7 },
  { kind: FishKind.Grouper, x: -150, z: -482, depth: 4.6, rx: 3.4, rz: 2.2, count: 3 },
  { kind: FishKind.Snapper, x: -152, z: -470, depth: 3.6, rx: 4.4, rz: 2.4, count: 7 },
  { kind: FishKind.Snapper, x: -208, z: -420, depth: 3.5, rx: 3.6, rz: 2, count: 6 },
  { kind: FishKind.Grouper, x: 205, z: -212, depth: 4, rx: 3, rz: 2, count: 2 },
  // Trevally and amberjack patrol the reef edges and the shelf's rim; Spanish mackerel streak along the rim.
  { kind: FishKind.GiantTrevally, x: 150, z: -460, depth: 3.4, rx: 8, rz: 4.5, count: 4 },
  { kind: FishKind.GiantTrevally, x: -80, z: -525, depth: 3.2, rx: 8, rz: 4.5, count: 3 },
  { kind: FishKind.Amberjack, x: 10, z: -552, depth: 5.6, rx: 9, rz: 5, count: 4 },
  { kind: FishKind.Amberjack, x: 230, z: -520, depth: 5.4, rx: 9, rz: 5, count: 3 },
  { kind: FishKind.SpanishMackerel, x: -60, z: -566, depth: 2.6, rx: 10, rz: 5, count: 6 },
  { kind: FishKind.SpanishMackerel, x: 150, z: -566, depth: 3, rx: 10, rz: 5, count: 5 },
  // The open sea past the drop-off (the lip is at the shelf's edge, z -580 to the north, EAST to the east: the three
  // eastern schools are placed from it, so they stayed past the wall when the plateau was widened for the islands): the
  // tuna run in tight packs, the marlin cruise alone on wide loops. Kept clear of the wreck site at (-60, -680).
  { kind: FishKind.YellowfinTuna, x: 150, z: -700, depth: 7, rx: 16, rz: 9, count: 5 },
  { kind: FishKind.YellowfinTuna, x: -200, z: -720, depth: 9, rx: 14, rz: 8, count: 4 },
  { kind: FishKind.YellowfinTuna, x: EAST + 100, z: -300, depth: 8, rx: 14, rz: 8, count: 4 },
  { kind: FishKind.BluefinTuna, x: 40, z: -780, depth: 11, rx: 18, rz: 10, count: 3 },
  { kind: FishKind.BluefinTuna, x: EAST + 150, z: -120, depth: 12, rx: 16, rz: 9, count: 2 },
  { kind: FishKind.Marlin, x: -120, z: -780, depth: 6, rx: 30, rz: 14, count: 2 },
  { kind: FishKind.Marlin, x: 260, z: -780, depth: 7, rx: 28, rz: 14, count: 1 },
  { kind: FishKind.Marlin, x: EAST + 130, z: -250, depth: 6.5, rx: 26, rz: 12, count: 1 },
];

/** Every fish in the bay, in key order: school by school. */
export const FISH_TOTAL = SCHOOLS.reduce((n, s) => n + s.count, 0);
/** A fish's key: its index over all schools (0..FISH_TOTAL-1), stable on the server and every client. */
export const fishKey = (school: number, fish: number): number => SCHOOL_START[school]! + fish;
const SCHOOL_START: readonly number[] = SCHOOLS.reduce<number[]>((acc, _s, i) => [...acc, i ? acc[i - 1]! + SCHOOLS[i - 1]!.count : 0], []);
/** The school and index of a fish key. */
export function fishOf(key: number): { school: number; fish: number } | null {
  if (!Number.isInteger(key) || key < 0 || key >= FISH_TOTAL) return null;
  let school = SCHOOLS.length - 1;
  while (SCHOOL_START[school]! > key) school--;
  return { school, fish: key - SCHOOL_START[school]! };
}

/** The largest fish of each species (top of the size range) are trophies, worth half as much again. */
export const TROPHY_SCALE = 1.06;

/** A startle: the school bolts away from (x, z), fanning out, then drifts back to its loop over STARTLE_SECONDS. */
export interface Startle {
  tick: number;
  x: number;
  z: number;
}
export const STARTLE_SECONDS = 4;
export const STARTLE_TICKS = STARTLE_SECONDS * TICK_HZ;
/** A spear passing this close to a school's loop (beyond its half-widths) startles it. */
export const STARTLE_RADIUS = 3.5;
const BOLT_DISTANCE = 1.5;

/** A fish's pose: position, depth below the surface, heading (0 faces -Z), roll and size. */
export interface FishPose {
  x: number;
  z: number;
  depth: number;
  yaw: number;
  roll: number;
  scale: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Where fish `index` of `school` is at `seconds` of world time, bolting from `startle` if one is recent. */
export function fishPose(school: School, index: number, seconds: number, startle?: Startle | null, out: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 }): FishPose {
  const phase = index * 2.39996 + school.z * 0.13;
  const t = seconds * FISH[school.kind]!.pace + school.x * 0.18 + index * 0.14;
  const rx = school.rx * (1 + 0.19 * Math.cos(phase));
  const rz = school.rz * (1 + 0.22 * Math.sin(phase));
  out.x = school.x + rx * Math.cos(t) + 0.36 * Math.sin(phase);
  out.z = school.z + rz * Math.sin(t) + 0.3 * Math.cos(phase);
  out.depth = school.depth + 0.29 * Math.sin(phase) + 0.11 * Math.sin(1.9 * t + phase);
  // Facing along the loop: its velocity is (-rx sin t, rz cos t).
  out.yaw = Math.atan2(rx * Math.sin(t), -rz * Math.cos(t));
  out.roll = 0.08 * Math.cos(t + phase);
  out.scale = 0.84 + 0.24 * (0.5 + 0.5 * Math.sin(phase));
  if (startle) bolt(out, school, index, seconds, startle);
  return out;
}

function bolt(out: FishPose, school: School, index: number, seconds: number, startle: Startle): void {
  const age = seconds - startle.tick / TICK_HZ;
  if (!(age > 0 && age < STARTLE_SECONDS)) return;
  let ax = out.x - startle.x;
  let az = out.z - startle.z;
  let len = Math.hypot(ax, az);
  if (len < 0.05) {
    ax = Math.cos(index * 2.39996);
    az = Math.sin(index * 2.39996);
    len = 1;
  }
  // Each fish's escape heading is jittered so the school fans out instead of sliding as one.
  const spread = Math.sin(index * 1.7 + school.x) * 0.6;
  const c = Math.cos(spread);
  const s = Math.sin(spread);
  const ux = (ax * c - az * s) / len;
  const uz = (ax * s + az * c) / len;
  const reach = BOLT_DISTANCE * (1 - Math.exp(-age * 3.2)) * (1 - smooth(1.4, STARTLE_SECONDS, age));
  out.x += ux * reach;
  out.z += uz * reach;
  // Face the escape while darting out, then turn back to the loop.
  const away = Math.atan2(-ux, -uz);
  const turn = (1 - smooth(0.15, 1.6, age)) * smooth(0, 0.12, age);
  out.yaw = wrapAngle(out.yaw + wrapAngle(away - out.yaw) * turn);
  out.roll += 0.35 * turn * Math.sin(age * 14 + index);
}

/** A startle still in effect at `tick` (null once the school is back on its loop). */
export const liveStartle = (startle: Startle | undefined | null, tick: number): Startle | null => (startle && tick - startle.tick < STARTLE_TICKS ? startle : null);

/** The speargun's reach, and the ticks between shots. */
export const SPEAR_RANGE = 9;
export const SPEAR_RELOAD_TICKS = 30;
/** A speared fish's place in its school is empty this long. */
export const RESTOCK_TICKS = 45 * TICK_HZ;
/** What a spear does to a shark, dolphin or manatee. */
export const SPEAR_ANIMAL_DAMAGE = 40;
/** The spear leaves from the diver's chest, at the waterline when floating (`y` is the feet). */
export const SPEAR_HEIGHT = SWIM_DRAFT;
/**
 * The spear's line: from the point the camera orbits (over the right shoulder, as for every gun) along the camera's
 * forward vector, so it runs through the crosshair. Leaving from the chest centre instead, parallel to the view, put
 * every shot `SHOULDER_OFFSET` left of where the crosshair pointed.
 */
export const spearRay = (x: number, y: number, z: number, yaw: number, pitch: number): Ray => aimRay(x, y, z, yaw, pitch, SPEAR_HEIGHT);
/** Head under (deeper than this below floating), the Fire button fires the speargun. */
export const SPEAR_DEPTH = 0.42;

/** Whether a player can fire the speargun: swimming, head under, with breath left. */
export function canSpearfish(p: PlayerState): boolean {
  return isSwimming(p) && swimDepth(p) > SPEAR_DEPTH && (p.air ?? 1) > 0 && !p.surfacing;
}

/**
 * Distance along a unit ray from (ox, oy, oz) to a fish's body (an ellipsoid a little bigger than the fish, so a
 * near miss counts), or Infinity. A ray starting inside it misses: the spear leaves from the diver's chest.
 */
export function fishContact(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, pose: FishPose, kind: FishKind): number {
  const spec = FISH[kind]!;
  const w = spec.width * pose.scale * 0.5 + 0.15;
  const h = spec.height * pose.scale * 0.5 + 0.15;
  const l = spec.length * pose.scale * 0.5 + 0.15;
  const fy = WATER_LEVEL - pose.depth;
  // Into the fish's frame: forward (-sin yaw, -cos yaw), right (cos yaw, -sin yaw).
  const s = Math.sin(pose.yaw);
  const c = Math.cos(pose.yaw);
  const rx = ox - pose.x;
  const rz = oz - pose.z;
  const x = (c * rx - s * rz) / w;
  const y = (oy - fy) / h;
  const z = (-s * rx - c * rz) / l;
  const vx = (c * dx - s * dz) / w;
  const vy = dy / h;
  const vz = (-s * dx - c * dz) / l;
  const a = vx * vx + vy * vy + vz * vz;
  const b = x * vx + y * vy + z * vz;
  const k = x * x + y * y + z * z - 1;
  if (k <= 0) return Infinity;
  const disc = b * b - a * k;
  return b < 0 && disc >= 0 ? (-b - Math.sqrt(disc)) / a : Infinity;
}

/** One species at a time is the reef's bounty, worth double, rotating every three minutes. */
export const BOUNTY_TICKS = 180 * TICK_HZ;
export const bountyKind = (tick: number): FishKind => (Math.floor(Math.max(0, tick) / BOUNTY_TICKS) % FISH.length) as FishKind;
/** Catches in a row without a miss raise the points by a quarter each, up to double. */
export const streakMultiplier = (streak: number): number => 1 + 0.25 * Math.min(4, Math.max(0, streak - 1));
/** Points pay into the wallet at a dollar for every ten. */
export const catchCash = (points: number): number => Math.max(1, Math.round(points / 10));

/** A fish landed, as its diver is told. */
export interface Catch {
  kind: FishKind;
  lengthCm: number;
  points: number;
  cash: number;
  trophy: boolean;
  bounty: boolean;
  /** The diver's longest of that species so far (beating an earlier best). */
  best: boolean;
  /** The streak this catch extended (1 for a first catch). */
  streak: number;
}

/** Points for a fish of `lengthCm`: value per centimetre, half again for a trophy, the streak and the bounty. */
export function catchPoints(kind: FishKind, lengthCm: number, trophy: boolean, streak: number, bounty: boolean): number {
  return Math.round(lengthCm * FISH[kind]!.value * (trophy ? 1.5 : 1) * streakMultiplier(streak) * (bounty ? 2 : 1));
}
