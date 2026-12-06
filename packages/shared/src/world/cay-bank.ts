/**
 * The Cays bank (docs/PLAN.md, "Tropical islands"): the shallow sandy bank that Palm Cay, Mangrove Key and Turtle Rocks
 * stand on, north of the Isla Larga highway and west of the cruise channel. Out past the bay's plateau the sea is open
 * deep water (about 59 m); the keys rise from a bank 7 to 11 m down, as the real Florida Keys stand on theirs, and the
 * bank falls away into the deep well short of the ship channel.
 *
 * Kept free of imports but the spur-and-groove relief's own import-free module (water.ts asks it for the bank's height,
 * and everything else imports water.ts), with the few numbers it shares written here.
 */
import { turtleSpurRelief, withSpurs } from './spur-groove';

/** The water's surface (water.ts WATER_LEVEL, repeated here to keep this module import-free). */
const SURFACE = -0.9;

/** The bank's top: a rounded box (centre, half sizes, corner radius), its edge wandering by up to WOBBLE metres. */
export const CAY_BANK = { x: 1532.5, z: -347.5, hx: 702.5, hz: 252.5, round: 150 } as const;
const WOBBLE = 22;
/** Metres out past the bank's edge over which it falls away to the deep. */
export const BANK_FALL = 120;
/** Depth of the bank's top (m below the surface), give or take BANK_SWELL. */
const BANK_DEPTH = 9;
const BANK_SWELL = 1.6;

/** The box the bank and its fall stay inside (quick rejection, and the client's bank mesh). */
export const CAY_BANK_BOUNDS = {
  west: CAY_BANK.x - CAY_BANK.hx - WOBBLE - BANK_FALL,
  east: CAY_BANK.x + CAY_BANK.hx + WOBBLE + BANK_FALL,
  north: CAY_BANK.z - CAY_BANK.hz - WOBBLE - BANK_FALL,
  south: CAY_BANK.z + CAY_BANK.hz + WOBBLE + BANK_FALL,
} as const;

/**
 * Shallow flats on the bank, each a round patch (centre, radius) at `top` (world y), falling over `fall` metres to the
 * bank: Turtle Rocks' snorkel reef, and Palm Cay's cove and its north-shore reef.
 */
export interface CayFlat {
  x: number;
  z: number;
  r: number;
  top: number;
  fall: number;
}
export const CAY_FLATS: readonly CayFlat[] = [
  // North-west of Turtle Rocks' small lobe, out of the ship route's way: the snorkel reef's sand grooves about 3.8 m
  // down, its spurs (spur-groove.ts) rising to 2 m under the surface.
  { x: 2092, z: -386, r: 30, top: SURFACE - 3.8, fall: 22 },
  // Palm Cay's cove: a white-sand flat about 2 m down inside the horns, shoaling to the beach, so the cove reads
  // turquoise from a boat or the air (as a real cay's lagoon does) and the landing's jetty stands in wading water's
  // edge rather than over the bank's 9 m. It falls away to the bank through the cove's mouth to the west.
  { x: 1046, z: -312, r: 58, top: SURFACE - 2.1, fall: 42 },
  // Off the north horn's outer shore, under the tide pools: the fore-reef flat the Palm Cay reef grows on, 2.5 to 4 m.
  { x: 1062, z: -489, r: 22, top: SURFACE - 2.7, fall: 20 },
];

function hash(i: number, j: number, seed: number): number {
  let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 0x27d4eb2d);
  n = Math.imul(n ^ (n >>> 13), 1103515245);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth seeded value noise in the plane (-1..1), features about 1 unit apart. */
export function bankNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Signed distance (m) from the bank's wandering edge: negative on the bank. */
export function bankEdge(x: number, z: number): number {
  const b = CAY_BANK;
  const qx = Math.abs(x - b.x) - b.hx + b.round;
  const qz = Math.abs(z - b.z) - b.hz + b.round;
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - b.round;
  return d + WOBBLE * (bankNoise(x / 170, z / 170, 31) * 0.7 + bankNoise(x / 60, z / 60, 32) * 0.3);
}

/**
 * The bank's seabed at (x, z), world y: its sandy top with a gentle swell, falling into the deep past its edge (the
 * caller takes the higher of this and the open seabed), the flats on it and the snorkel reef's spurs. -Infinity well
 * clear of it.
 */
export function cayBankY(x: number, z: number): number {
  const box = CAY_BANK_BOUNDS;
  if (x < box.west || x > box.east || z < box.north || z > box.south) return -Infinity;
  const top = SURFACE - BANK_DEPTH + BANK_SWELL * (bankNoise(x / 90, z / 90, 33) * 0.65 + bankNoise(x / 23, z / 23, 34) * 0.35);
  // Down the fall at about 1 in 3 at its steepest, then on into the deep (the open seabed takes over below).
  let y = top - 60 * smooth(0, BANK_FALL, bankEdge(x, z));
  for (const f of CAY_FLATS) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d > f.r + f.fall) continue;
    const swell = 0.35 * bankNoise(x / 7, z / 7, 35);
    y = Math.max(y, f.top + swell + (SURFACE - BANK_DEPTH - f.top) * smooth(f.r, f.r + f.fall, d));
  }
  // Turtle Rocks' spur-and-groove reef stands on its flat.
  return withSpurs(y, turtleSpurRelief(x, z));
}
