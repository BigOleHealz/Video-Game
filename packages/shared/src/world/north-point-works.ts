import { beachProfile } from '../water';
import { cayHeight, cayInland } from './cays';
import { NORTH_POINT } from './north-point';
import { northPointBankY } from './north-point-bank';

/**
 * North Point's timber works (docs/PLAN.md, "Isla Larga barrier island"): three dune walkovers carrying the park's paths
 * over the fore-dune to the Atlantic beach, and the fishing pier, whose walk climbs the dune the same way and runs on
 * level out over the surf to a T-head 200 m offshore. Pure data and pure functions: the physics stands walkers on the
 * decks through `northPointStand` (the controller doesn't snap downhill) and builds the solids from
 * `northPointStatics`; the client (north-point-works-view.ts) draws the same decks, piles and rails.
 *
 * Each walk is a straight leg due east along its z. Its deck rides over the dune's crest a clear 0.8 m above the highest
 * sand, comes down the park side in ramps of 1 in 10 with a level landing after each 9 m of run (as a beach walkover's
 * ramps are built), and down a stair onto the beach (a ramp at 1 in 10 would run out past the high-water line). The pier's
 * leg has no stair: it stays at the crest's level, about 4.6 m over the water at the T-head.
 */

/** The water's surface (water.ts WATER_LEVEL). */
const SURFACE = -0.9;
/** How high a walker steps up without a jump (as on the other keys' decks). */
const STEP_UP = 0.4;

/** A walkover's deck: its width, the boards' thickness, the rail's height, its ramps. */
export const NP_WALK = {
  width: 2.4,
  deck: 0.1,
  rail: 1.07,
  /** The ramps' slope, and the run (m) between level landings `landing` long. */
  slope: 1 / 10,
  run: 9,
  landing: 1.5,
  /** The deck's top over the highest sand under its crest. */
  clear: 0.8,
  /** Where the crest's level top runs (x), over the fore-dune. */
  crestWest: 4944,
  crestEast: 4974,
  /** The beach side's stair: each riser and tread (m). */
  rise: 0.18,
  tread: 0.28,
} as const;

/** The pier: its walk's width, where it ends, the T-head across its end, and how far apart its bents stand. */
export const NP_PIER = {
  width: 4.2,
  /** The T-head's box: x from west to east, z either side of the walk's line. */
  head: { west: 5214, east: 5242, half: 9 },
  bent: 6,
} as const;

/** A walk: its line (z), its deck's extent (x) and its deck profile's knots [x, top], west to east. */
export interface NpWalk {
  id: string;
  z: number;
  pier: boolean;
  west: number;
  east: number;
  top: number;
  /** The park side's ramps and the crest: knots [x, top], west to east. */
  knots: readonly (readonly [number, number])[];
  /** The stair down onto the beach (not the pier's): from x0 at the crest's top, `steps` risers down. */
  stair?: { x0: number; steps: number };
}

/** The walks' lines: the south path's, the park walk's (the pier), the hammock loop's, the spit trail's. */
const LINES: readonly { id: string; z: number; pier?: true }[] = [
  { id: 'south', z: -2428 },
  { id: 'pier', z: -2545, pier: true },
  { id: 'dune', z: -2680 },
  { id: 'north', z: -2790 },
];

/** North Point's ground at (x, z): the dunes and park inland, the beach's slope and the bank's sand out under the water. */
export function northPointGround(x: number, z: number): number {
  const inland = cayInland(NORTH_POINT, x, z);
  return inland > 0 ? cayHeight(NORTH_POINT, x, z) : Math.max(beachProfile(-inland), northPointBankY(x, z));
}

/** The highest ground across a walk's width at x (its middle and both edges). */
function groundAcross(x: number, z: number, half: number): number {
  return Math.max(northPointGround(x, z - half), northPointGround(x, z), northPointGround(x, z + half));
}

/** One ramp from the crest's edge `from` (at `top`) outward `dir` (±1) until it meets the sand: its knots, crest first. */
function ramp(from: number, top: number, dir: number, z: number, half: number): [number, number][] {
  const out: [number, number][] = [[from, top]];
  let [x, y] = [from, top];
  for (let leg = 0; leg < 12; leg++) {
    // A run down at the slope, stopped where it meets the sand (checked every half metre).
    let s = 0;
    let met = false;
    while (s < NP_WALK.run) {
      s = Math.min(NP_WALK.run, s + 0.5);
      const h = y - s * NP_WALK.slope;
      if (h <= groundAcross(x + dir * s, z, half) + 0.04) {
        met = true;
        break;
      }
    }
    x += dir * s;
    y -= s * NP_WALK.slope;
    if (met) {
      out.push([x, Math.max(y, northPointGround(x, z))]);
      break;
    }
    out.push([x, y]);
    // A level landing, unless the sand comes up to it.
    const lx = x + dir * NP_WALK.landing;
    if (groundAcross(lx, z, half) >= y - 0.04) break;
    x = lx;
    out.push([x, y]);
  }
  return out;
}

function planWalk(line: (typeof LINES)[number]): NpWalk {
  const half = (line.pier ? NP_PIER.width : NP_WALK.width) / 2;
  let high = -Infinity;
  for (let x = NP_WALK.crestWest - 6; x <= NP_WALK.crestEast + 6; x += 1) high = Math.max(high, groundAcross(x, line.z, half));
  const top = Math.ceil((high + NP_WALK.clear) * 20) / 20;
  const west = ramp(NP_WALK.crestWest, top, -1, line.z, half).reverse();
  const x0 = NP_WALK.crestEast;
  if (line.pier) return { id: line.id, z: line.z, pier: true, west: west[0]![0], east: NP_PIER.head.west, top, knots: [...west, [x0, top], [NP_PIER.head.west, top]] };
  // Down the stair until the next riser would put the foot on the sand.
  let steps = 1;
  while (steps < 40 && top - steps * NP_WALK.rise > groundAcross(x0 + (steps + 1) * NP_WALK.tread, line.z, half) + NP_WALK.rise) steps++;
  return { id: line.id, z: line.z, pier: false, west: west[0]![0], east: x0 + steps * NP_WALK.tread, top, knots: [...west, [x0, top]], stair: { x0, steps } };
}

let WALKS: readonly NpWalk[] | undefined;

/** The walks, planned once (from the island's ground: the same everywhere). */
export function northPointWalks(): readonly NpWalk[] {
  return (WALKS ??= LINES.map(planWalk));
}

/** The pier's walk. */
export function northPointPier(): NpWalk {
  return northPointWalks().find((w) => w.pier)!;
}

/** A walk's deck top at x (clamped to its ends): the stair's treads stepping down. */
export function walkTop(w: NpWalk, x: number): number {
  if (w.stair && x > w.stair.x0) return w.top - Math.min(w.stair.steps, Math.ceil((x - w.stair.x0) / NP_WALK.tread - 1e-9)) * NP_WALK.rise;
  return rampTop(w, x);
}

/** The deck's top at x as a smooth slope (the stair's nosings' line: what the solids follow). */
export function walkSlope(w: NpWalk, x: number): number {
  if (w.stair && x > w.stair.x0) return w.top - (Math.min(x, w.east) - w.stair.x0) * (NP_WALK.rise / NP_WALK.tread);
  return rampTop(w, x);
}

function rampTop(w: NpWalk, x: number): number {
  const k = w.knots;
  if (x <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [x1, y1] = k[i]!;
    if (x <= x1) {
      const [x0, y0] = k[i - 1]!;
      return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1;
    }
  }
  return k[k.length - 1]![1];
}

/** Half a walk's width. */
export function walkHalf(w: NpWalk): number {
  return (w.pier ? NP_PIER.width : NP_WALK.width) / 2;
}

/** The box round everything (a quick test before the walks'). */
export const NP_WORKS_BOUNDS = { west: 4880, east: NP_PIER.head.east + 1, north: -2800, south: -2418 } as const;

/** The deck's top over (x, z), or undefined off every deck. */
export function northPointDeck(x: number, z: number): number | undefined {
  const b = NP_WORKS_BOUNDS;
  if (x < b.west || x > b.east || z < b.north || z > b.south) return undefined;
  for (const w of northPointWalks()) {
    if (w.pier) {
      const h = NP_PIER.head;
      if (x >= h.west && x <= h.east && Math.abs(z - w.z) <= h.half) return w.top;
    }
    if (x < w.west || x > w.east || Math.abs(z - w.z) > walkHalf(w)) continue;
    return walkTop(w, x);
  }
  return undefined;
}

/**
 * What a walker at (x, z) with their feet at `ref` stands on among North Point's works: the deck under them, where it
 * stands over the sand and is within a step up of their feet (or `ref` isn't known); undefined off the decks and under
 * them (on the beach under the pier, or swimming among its piles).
 */
export function northPointStand(x: number, z: number, ref: number | undefined): number | undefined {
  const top = northPointDeck(x, z);
  if (top === undefined) return undefined;
  if (northPointGround(x, z) > top - 0.05) return undefined;
  return ref === undefined || ref >= top - STEP_UP ? top : undefined;
}

/** A solid: a box centred at (x, y, z) with half sizes, pitched `pitch` about its own z (a ramp: its +x end up); `ground` when it's stood on. */
export interface NpBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  pitch?: number;
  ground?: boolean;
}

/** Under this much headroom (m, sand to the deck's underside) the space under a deck is solid; over it, only piles. */
export const NP_HEADROOM = 1.9;
/** The pier's piles: square-sawn timber this wide (m), two to a bent, set this far in from the deck's edge. */
export const NP_PILE = { size: 0.32, inset: 0.35 } as const;

/** Cuts [a, b] at every knot and into pieces at most `step` long. */
export function walkPieces(w: NpWalk, a: number, b: number, step: number): [number, number][] {
  const cuts = new Set<number>([a, b]);
  for (const [x] of w.knots) if (x > a + 0.01 && x < b - 0.01) cuts.add(x);
  if (w.stair && w.stair.x0 > a + 0.01 && w.stair.x0 < b - 0.01) cuts.add(w.stair.x0);
  const sorted = [...cuts].sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = [sorted[i - 1]!, sorted[i]!];
    const n = Math.max(1, Math.ceil((e - s) / step - 1e-9));
    for (let k = 0; k < n; k++) out.push([s + ((e - s) * k) / n, s + ((e - s) * (k + 1)) / n]);
  }
  return out;
}

/** The pier's bents (x), every NP_PIER.bent from the beach out, where the sand is far enough under the deck. */
export function pierBents(w: NpWalk = northPointPier()): number[] {
  const out: number[] = [];
  for (let x = NP_WALK.crestEast + 4; x < NP_PIER.head.east - 0.5; x += NP_PIER.bent) {
    if (w.top - 0.3 - northPointGround(x, w.z) < NP_HEADROOM) continue;
    out.push(x);
  }
  return out;
}

/** The T-head's bents across it (z offsets from the walk's line), at each of its bents along x. */
export function headBents(): { xs: number[]; zs: number[] } {
  const h = NP_PIER.head;
  const xs: number[] = [];
  for (let x = h.west + 1; x <= h.east - 0.5; x += NP_PIER.bent) xs.push(x);
  const zs = [-h.half + NP_PILE.inset, -h.half / 3, h.half / 3, h.half - NP_PILE.inset];
  return { xs, zs };
}

/** Every solid of the works, for the physics: the decks (ground), what's under them, the piles and the rails. */
export function northPointStatics(): NpBox[] {
  const out: NpBox[] = [];
  const { deck, rail } = NP_WALK;
  for (const w of northPointWalks()) {
    const half = walkHalf(w);
    for (const [s, e0] of walkPieces(w, w.west, w.east, 3)) {
      // Each piece runs a hair into the next (no seam) unless the slope changes there.
      const e = w.knots.some(([x]) => Math.abs(x - e0) < 0.01) || Math.abs((w.stair?.x0 ?? NaN) - e0) < 0.01 ? e0 : Math.min(w.east, e0 + 0.05);
      const [y0, y1] = [walkSlope(w, s), walkSlope(w, e)];
      const pitch = Math.atan2(y1 - y0, e - s);
      const hl = Math.hypot(e - s, y1 - y0) / 2;
      const [cx, cy] = [(s + e) / 2, (y0 + y1) / 2];
      const tilt = pitch ? { pitch } : {};
      out.push({ x: cx, y: cy - deck / 2, z: w.z, hx: hl, hy: deck / 2, hz: half, ...tilt, ground: true });
      // Low over the sand, the space under the deck is closed (its skirt boards): nobody crawls under a walkover.
      const sand = Math.max(groundAcross(s, w.z, half), groundAcross(e0, w.z, half), groundAcross(cx, w.z, half));
      const under = Math.min(y0, y1) - deck - 0.02;
      if (under - sand < NP_HEADROOM) {
        const floor = sand - 1;
        if (under > floor) out.push({ x: cx, y: (under + floor) / 2, z: w.z, hx: (e0 - s) / 2, hy: (under - floor) / 2, hz: half });
      }
      // The rails, a panel each side following the deck (the pier's stop where the T-head's start).
      for (const side of [-1, 1]) out.push({ x: cx, y: cy + rail / 2, z: w.z + side * (half - 0.05), hx: hl, hy: rail / 2, hz: 0.05, ...tilt });
    }
    if (!w.pier) continue;
    // The pier's piles, two to a bent.
    for (const x of pierBents(w)) {
      for (const side of [-1, 1]) {
        const z = w.z + side * (half - NP_PILE.inset);
        const [lo, hi] = [northPointGround(x, z) - 1.5, w.top - 0.3];
        out.push({ x, y: (lo + hi) / 2, z, hx: NP_PILE.size / 2, hy: (hi - lo) / 2, hz: NP_PILE.size / 2 });
      }
    }
    // The T-head: its deck, its piles and its rails round three sides and either side of where the walk comes in.
    const h = NP_PIER.head;
    const [hcx, hhx] = [(h.west + h.east) / 2, (h.east - h.west) / 2];
    out.push({ x: hcx, y: w.top - deck / 2, z: w.z, hx: hhx, hy: deck / 2, hz: h.half, ground: true });
    const hb = headBents();
    for (const x of hb.xs) {
      for (const dz of hb.zs) {
        const [lo, hi] = [northPointGround(x, w.z + dz) - 1.5, w.top - 0.3];
        out.push({ x, y: (lo + hi) / 2, z: w.z + dz, hx: NP_PILE.size / 2, hy: (hi - lo) / 2, hz: NP_PILE.size / 2 });
      }
    }
    const ry = w.top + rail / 2;
    out.push({ x: h.east - 0.05, y: ry, z: w.z, hx: 0.05, hy: rail / 2, hz: h.half });
    for (const side of [-1, 1]) {
      out.push({ x: hcx, y: ry, z: w.z + side * (h.half - 0.05), hx: hhx, hy: rail / 2, hz: 0.05 });
      const [z0, z1] = [half, h.half];
      out.push({ x: h.west + 0.05, y: ry, z: w.z + side * ((z0 + z1) / 2), hx: 0.05, hy: rail / 2, hz: (z1 - z0) / 2 });
    }
  }
  return out;
}

/** The pier's lamp posts (on its rails, alternating sides, every 18 m from the beach out) and the T-head's corners. */
export function pierLamps(w: NpWalk = northPointPier()): { x: number; z: number; y: number }[] {
  const out: { x: number; z: number; y: number }[] = [];
  const half = walkHalf(w);
  let side = 1;
  for (let x = NP_WALK.crestEast + 6; x < NP_PIER.head.west - 4; x += 18, side = -side) out.push({ x, z: w.z + side * (half - 0.05), y: w.top });
  const h = NP_PIER.head;
  for (const x of [h.west + 0.05, h.east - 0.05]) for (const s of [-1, 1]) out.push({ x, z: w.z + s * (h.half - 0.05), y: w.top });
  return out;
}

/** Benches on the T-head, along its rails facing in (yaw: the way the sitter faces, 0 = +z). */
export function pierBenches(w: NpWalk = northPointPier()): { x: number; z: number; y: number; yaw: number }[] {
  const h = NP_PIER.head;
  const out: { x: number; z: number; y: number; yaw: number }[] = [];
  for (const x of [h.west + 7, h.east - 7]) for (const s of [-1, 1]) out.push({ x, z: w.z + s * (h.half - 1.0), y: w.top, yaw: s > 0 ? Math.PI : 0 });
  return out;
}

/** The pier's line, for the map: from the walk's head on the park side to the T-head. */
export function pierMapPoint(): { x: number; z: number } {
  const w = northPointPier();
  return { x: (NP_PIER.head.west + NP_PIER.head.east) / 2, z: w.z };
}

/** The deck's top is never under the water's surface plus this (tests). */
export const NP_DECK_OVER_WATER = SURFACE + 4;
