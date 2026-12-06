/**
 * Spur-and-groove reef relief (Turtle Rocks' snorkel reef, reefs.ts): long rounded ridges of reef framework standing a
 * metre or two off the sand, running in toward the shore a few metres apart, with narrow sand grooves between them.
 * Each spur's crest meanders, its width and height wander along it, its ends break up and it has the odd gap a swimmer
 * can drop through. The relief is part of the seabed itself (cay-bank.ts adds it to the bank's height), so every
 * client draws it, the swimmer's floor follows it and boats ground on it.
 *
 * Kept free of imports, as cay-bank.ts is (it asks this module for the relief), with its own copy of the noise.
 */

/** How a site's spurs lie: `count` spurs heading `yaw` (toward the shore), `gap` metres apart, about `length` long. */
export interface SpurLayout {
  count: number;
  yaw: number;
  gap: number;
  length: number;
}

/** One spur: its seaward end `a`, shoreward end `b`, and its index (seeds its shape). */
export interface ReefSpur {
  a: readonly [number, number];
  b: readonly [number, number];
  i: number;
}

/** Turtle Rocks' snorkel reef: its centre and spurs (reefs.ts REEF_SITES takes them from here). */
export const TURTLE_REEF = { x: 2088, z: -391, spurs: { count: 6, yaw: 0.72, gap: 7.6, length: 38 } } as const;

/** How high (m) a spur's framework stands over the groove sand, at the most (before the shallow cap). */
export const SPUR_RISE = 1.75;
/** The shallowest a spur's crest comes (m under the surface): a swimmer passes over and a skiff floats clear. */
export const SPUR_CREST_DEPTH = 2.05;
/** The water's surface (water.ts WATER_LEVEL, repeated to keep this module import-free). */
const SURFACE = -0.9;

/** A site's spurs, side by side across its centre, fanning a little and each a little longer or shorter. */
export function spurLines(cx: number, cz: number, sp: SpurLayout): ReefSpur[] {
  const out: ReefSpur[] = [];
  for (let i = 0; i < sp.count; i++) {
    const across = (i - (sp.count - 1) / 2) * sp.gap;
    // They fan out a little, as spurs square to a curving shore do, and each is bent off true by a few degrees.
    const yaw = sp.yaw + (i - (sp.count - 1) / 2) * 0.05 + Math.sin(i * 2.3) * 0.06;
    const [dx, dz] = [Math.cos(yaw), Math.sin(yaw)];
    const [ox, oz] = [cx - Math.sin(sp.yaw) * across, cz + Math.cos(sp.yaw) * across];
    const half = (sp.length / 2) * (0.82 + 0.22 * Math.cos(i * 1.7));
    // Each starts a little further in or out.
    const shift = Math.sin(i * 3.1) * 3.5;
    out.push({ a: [ox + dx * (shift - half), oz + dz * (shift - half)], b: [ox + dx * (shift + half), oz + dz * (shift + half)], i });
  }
  return out;
}

/** Turtle Rocks' spurs, worked out once (a constant of the layout). */
export const TURTLE_SPURS: readonly ReefSpur[] = spurLines(TURTLE_REEF.x, TURTLE_REEF.z, TURTLE_REEF.spurs);

/** The box (with a margin) the Turtle Rocks spurs' relief stays inside. */
export const TURTLE_SPUR_BOUNDS = (() => {
  const pad = 8;
  const xs = TURTLE_SPURS.flatMap((s) => [s.a[0], s.b[0]]);
  const zs = TURTLE_SPURS.flatMap((s) => [s.a[1], s.b[1]]);
  return { west: Math.min(...xs) - pad, east: Math.max(...xs) + pad, north: Math.min(...zs) - pad, south: Math.max(...zs) + pad };
})();

function hash(i: number, j: number, seed: number): number {
  let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 0x27d4eb2d);
  n = Math.imul(n ^ (n >>> 13), 1103515245);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth seeded value noise in the plane (-1..1), features about 1 unit apart. */
function noise(x: number, z: number, seed: number): number {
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

/** A spur's frame and shape `s` metres along it from its seaward end: where its crest runs, how wide and high it stands. */
export interface SpurSection {
  /** The crest's point in the world. */
  x: number;
  z: number;
  /** Half its width at the foot (m). */
  half: number;
  /** Its crest's height over the groove sand (m), with its ends broken off and its gaps let down. */
  height: number;
}

/** Unit vector along spur `sp` (seaward to shoreward), and its length. */
function axis(sp: ReefSpur): { dx: number; dz: number; len: number } {
  const [ex, ez] = [sp.b[0] - sp.a[0], sp.b[1] - sp.a[1]];
  const len = Math.hypot(ex, ez);
  return { dx: ex / len, dz: ez / len, len };
}

/** The crest's sideways wander (m) at `s` along spur `i`. */
function meander(i: number, s: number): number {
  return 1.5 * noise(s / 11, i * 7.3, 41) + 0.5 * noise(s / 3.8, i * 5.1, 42);
}

/** Half width (m) at `s` along spur `i`: 1.6 to 3.3 m, knobbly. */
function halfWidth(i: number, s: number): number {
  return 2.4 + 0.7 * noise(s / 6.5, i * 3.7, 43) + 0.3 * noise(s / 2.2, i * 9.1, 44);
}

/** Crest height (m) at `s` along spur `i` of length `len`: wandering, broken at the ends, with the odd gap. */
function crestHeight(i: number, s: number, len: number): number {
  const h = SPUR_RISE * (0.78 + 0.22 * noise(s / 7, i * 4.9, 45));
  // The ends break up into lower knolls over a few metres, ragged.
  const ends = smooth(-2 + 2.2 * noise(s / 3, i, 46), 5, s) * smooth(len + 1.5 + 2 * noise(s / 3, i, 47), len - 6, s);
  // Gaps: here and there a spur is broken through to the sand (a channel a few metres across).
  const gap = smooth(-0.84, -0.68, noise(s / 4.5 + 0.5, i * 13.7, 48));
  return h * ends * (0.12 + 0.88 * gap);
}

/** Spur `sp`'s section `s` metres along it (may run a little past either end). */
export function spurSection(sp: ReefSpur, s: number): SpurSection {
  const { dx, dz, len } = axis(sp);
  const m = meander(sp.i, s);
  return { x: sp.a[0] + dx * s - dz * m, z: sp.a[1] + dz * s + dx * m, half: halfWidth(sp.i, s), height: crestHeight(sp.i, s, len) };
}

/**
 * How high (m) the spurs' framework stands over the groove sand at (x, z), before the shallow cap: rounded tops on
 * steep flanks (the profile is nearly flat across the crest, then drops away), lumpy with coral heads and boulders of
 * framework, and a low apron of rubble at the foot. 0 in the grooves and off the reef.
 */
export function spurRelief(spurs: readonly ReefSpur[], x: number, z: number): number {
  let h = 0;
  for (const sp of spurs) {
    const { dx, dz, len } = axis(sp);
    const s = (x - sp.a[0]) * dx + (z - sp.a[1]) * dz;
    if (s < -5 || s > len + 5) continue;
    const v = -(x - sp.a[0]) * dz + (z - sp.a[1]) * dx;
    const off = Math.abs(v - meander(sp.i, s));
    const half = halfWidth(sp.i, s);
    if (off > half + 1.5) continue;
    const top = crestHeight(sp.i, s, len);
    if (top <= 0.01) continue;
    const u = off / half;
    // Nearly flat over the crest, steep at the flanks (a metre and more of near-wall), then the rubble apron.
    const body = u < 1 ? Math.pow(1 - Math.pow(u, 5), 0.32) : 0;
    const apron = 0.1 * smooth(1 + 1.5 / half, 1, u) * Math.min(1, top);
    // Lumps of framework and coral heads on the crest and flanks.
    const lumps = (0.2 * noise(x / 3.4, z / 3.4, 51) + 0.26 * noise(x / 1.5, z / 1.5, 49) + 0.12 * noise(x / 0.8, z / 0.8, 50)) * Math.min(1, top / 0.6);
    h = Math.max(h, (top + lumps) * body + apron);
  }
  return h;
}

/** The seabed's height with the spurs on it: `base` (the sand's y) raised by the relief, capped short of the surface. */
export function withSpurs(base: number, rise: number): number {
  if (rise <= 0) return base;
  const y = base + rise;
  // A soft cap: crests ease off as they near SPUR_CREST_DEPTH under the surface, never past it.
  const cap = SURFACE - SPUR_CREST_DEPTH;
  const knee = cap - 0.5;
  return y <= knee ? y : knee + 0.5 * (1 - Math.exp(-(y - knee) / 0.5));
}

/** The Turtle Rocks spurs' height over the groove sand at (x, z) (0 off the reef). */
export function turtleSpurRelief(x: number, z: number): number {
  const b = TURTLE_SPUR_BOUNDS;
  if (x < b.west || x > b.east || z < b.north || z > b.south) return 0;
  return spurRelief(TURTLE_SPURS, x, z);
}
