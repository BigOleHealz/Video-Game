import { bankNoise } from './cay-bank';
import {
  GLADE_COAST, GLADE_CREEKS, GLADE_DOMES, GLADE_ENTRY, GLADE_ISLETS, GLADE_LAGOON, GLADE_PONDS, GLADE_SLOUGHS, GLADE_SWAMP_POOLS, GLADE_SWAMPS, GLADE_WRECK_HOLE,
  type GladeChannel,
} from './glades-data';

/**
 * Sawgrass Island's bed (docs/PLAN.md, "Sawgrass Island", model B): the marsh, sloughs, creeks, lagoon and gator holes
 * are sea with a very shallow bed, and only the hammocks and the shell mound are land (glades.ts). This module gives the
 * bed's height everywhere in the island's box: the glades flat round the mangrove coast, the bridge flat down to the
 * keys' bank, the mangrove belt's mud, the sawgrass prairie a hand's breadth under the water, the deeper sloughs, swamps,
 * ponds, lagoon and creeks, and the entry channel dredged to the station.
 *
 * It's worked out once per process on a 2 m grid (a pure function of the drawn shapes in glades-data.ts, about a tenth
 * of a second) and read back bilinearly, so a lookup costs the same anywhere: the walkers' wading, boats and swimmers ask
 * it every tick. Kept free of imports but the drawn data and the bank's noise (water.ts asks it for the bed).
 */

/** The water's surface (water.ts WATER_LEVEL, repeated to keep this module import-free). */
const SURFACE = -0.9;
/** How deep a walker wades before swimming (swim.ts SWIM_DRAFT, repeated here; a test checks they agree). */
export const GLADE_WADE_DEPTH = 1.25;

/** The box the bed is defined in (x west..east, z north..south). Past it the open sea's seabed is the only one. */
export const GLADE_BOX = { west: 480, east: 2340, north: -3340, south: -560 } as const;
/** Grid spacing (m). */
export const GLADE_STEP = 2;
const NX = Math.round((GLADE_BOX.east - GLADE_BOX.west) / GLADE_STEP) + 1;
const NZ = Math.round((GLADE_BOX.south - GLADE_BOX.north) / GLADE_STEP) + 1;

/** What covers the bed at a grid point (the client plants by it, the walk slows by it). */
export const GladeZone = {
  /** The glades flat and the open water round the island. */
  Flat: 0,
  /** The red mangrove belt along the coast, and the islets: impassable thicket. */
  Mangrove: 1,
  /** Sawgrass prairie: 5 to 40 cm of water over marl. */
  Sawgrass: 2,
  /** Cypress swamp and domes: standing water among trunks and knees. */
  Cypress: 3,
  /** Open water inside the coast: sloughs, ponds, the lagoon, creeks. */
  Water: 4,
  /** A pond's or gator hole's mud bank, just out of the water (where alligators bask). */
  Bank: 5,
} as const;
export type GladeZone = (typeof GladeZone)[keyof typeof GladeZone];

export interface GladeField {
  readonly nx: number;
  readonly nz: number;
  /** World y of the bed at each grid point, in centimetres, row-major by z (index = j * nx + i). */
  readonly heights: Int16Array;
  /** GladeZone at each grid point. */
  readonly zones: Uint8Array;
  /** Metres in from the coast (positive inside it, negative out over the flat), whole metres, clamped to ±127. */
  readonly inland: Int8Array;
}

let field: GladeField | null = null;

/** The bed's field, built on first use (once per process: a constant of the world). */
export function gladeField(): GladeField {
  return (field ??= buildField());
}

/** True when (x, z) is inside the glade's box. */
export function inGladeBox(x: number, z: number, pad = 0): boolean {
  return x >= GLADE_BOX.west - pad && x <= GLADE_BOX.east + pad && z >= GLADE_BOX.north - pad && z <= GLADE_BOX.south + pad;
}

/** The glade's bed at (x, z), world y, or -Infinity outside its box (the caller takes the highest of the seabeds). */
export function gladesBedY(x: number, z: number): number {
  if (x < GLADE_BOX.west || x > GLADE_BOX.east || z < GLADE_BOX.north || z > GLADE_BOX.south) return -Infinity;
  const f = gladeField();
  const u = (x - GLADE_BOX.west) / GLADE_STEP;
  const v = (z - GLADE_BOX.north) / GLADE_STEP;
  const i = Math.min(NX - 2, Math.floor(u));
  const j = Math.min(NZ - 2, Math.floor(v));
  const a = u - i;
  const b = v - j;
  const h = f.heights;
  const k = j * NX + i;
  const top = h[k]! + (h[k + 1]! - h[k]!) * a;
  const bottom = h[k + NX]! + (h[k + NX + 1]! - h[k + NX]!) * a;
  return (top + (bottom - top) * b) / 100;
}

/** The zone at the grid point nearest (x, z), or Flat outside the box. */
export function gladeZoneAt(x: number, z: number): GladeZone {
  if (!inGladeBox(x, z)) return GladeZone.Flat;
  const i = Math.round((x - GLADE_BOX.west) / GLADE_STEP);
  const j = Math.round((z - GLADE_BOX.north) / GLADE_STEP);
  return gladeField().zones[j * NX + i] as GladeZone;
}

/** Metres in from the island's coast at (x, z) (to the nearest metre, ±127), or -127 outside the box. */
export function gladeInland(x: number, z: number): number {
  if (!inGladeBox(x, z)) return -127;
  const i = Math.round((x - GLADE_BOX.west) / GLADE_STEP);
  const j = Math.round((z - GLADE_BOX.north) / GLADE_STEP);
  return gladeField().inland[j * NX + i]!;
}

/**
 * The bed where a walker wades: inside the glade's box, where the bed is less than GLADE_WADE_DEPTH under the water
 * (and so the walker's chest is out of it), its height; undefined where it's deep enough to swim, or outside the box.
 */
export function gladeWadeY(x: number, z: number): number | undefined {
  const y = gladesBedY(x, z);
  return y > SURFACE - GLADE_WADE_DEPTH ? y : undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Building the field

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Noise 0..1 at a scale (m). */
const n01 = (x: number, z: number, scale: number, seed: number): number => bankNoise(x / scale, z / scale, seed) * 0.5 + 0.5;

/** Fills `mask` with `value` inside a flat-listed polygon (even-odd, sampled at grid points). */
function fillPolygon(mask: Uint8Array, poly: readonly number[], value: number): void {
  const n = poly.length / 2;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let k = 0; k < n; k++) {
    zMin = Math.min(zMin, poly[k * 2 + 1]!);
    zMax = Math.max(zMax, poly[k * 2 + 1]!);
  }
  const j0 = Math.max(0, Math.ceil((zMin - GLADE_BOX.north) / GLADE_STEP));
  const j1 = Math.min(NZ - 1, Math.floor((zMax - GLADE_BOX.north) / GLADE_STEP));
  const xs: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const z = GLADE_BOX.north + j * GLADE_STEP;
    xs.length = 0;
    for (let k = 0; k < n; k++) {
      const ax = poly[k * 2]!;
      const az = poly[k * 2 + 1]!;
      const bx = poly[((k + 1) % n) * 2]!;
      const bz = poly[((k + 1) % n) * 2 + 1]!;
      if (az <= z === bz <= z) continue;
      xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
    }
    xs.sort((p, q) => p - q);
    for (let m = 0; m + 1 < xs.length; m += 2) {
      const i0 = Math.max(0, Math.ceil((xs[m]! - GLADE_BOX.west) / GLADE_STEP));
      const i1 = Math.min(NX - 1, Math.floor((xs[m + 1]! - GLADE_BOX.west) / GLADE_STEP));
      for (let i = i0; i <= i1; i++) mask[j * NX + i] = value;
    }
  }
}

/** One dimension of the exact squared Euclidean distance transform (Felzenszwalb and Huttenlocher). */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, zb: Float64Array): void {
  let k = 0;
  v[0] = 0;
  zb[0] = -Infinity;
  zb[1] = Infinity;
  for (let q = 1; q < n; q++) {
    if (f[q] === Infinity) continue;
    let s: number;
    for (;;) {
      const p = v[k]!;
      if (f[p] === Infinity) {
        // No parabola yet: this one starts the envelope.
        v[k] = q;
        zb[k] = -Infinity;
        zb[k + 1] = Infinity;
        s = NaN;
        break;
      }
      s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p);
      if (s <= zb[k]! && k > 0) k--;
      else break;
    }
    if (Number.isNaN(s)) continue;
    if (s <= zb[k]!) {
      v[k] = q;
      zb[k + 1] = Infinity;
      continue;
    }
    k++;
    v[k] = q;
    zb[k] = s;
    zb[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (zb[k + 1]! < q) k++;
    const p = v[k]!;
    d[q] = f[p] === Infinity ? Infinity : (q - p) * (q - p) + f[p]!;
  }
}

/** Distance (m) from each point of an nx by nz grid to the nearest point where `mask` equals `target`. */
function distanceTo(mask: Uint8Array, target: number, nx = NX, nz = NZ): Float32Array {
  const g = new Float64Array(nx * nz);
  for (let k = 0; k < g.length; k++) g[k] = mask[k] === target ? 0 : Infinity;
  const n = Math.max(nx, nz);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const zb = new Float64Array(n + 1);
  // Columns (along z), then rows (along x).
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) f[j] = g[j * nx + i]!;
    edt1(f, nz, d, v, zb);
    for (let j = 0; j < nz; j++) g[j * nx + i] = d[j]!;
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) f[i] = g[j * nx + i]!;
    edt1(f, nx, d, v, zb);
    for (let i = 0; i < nx; i++) g[j * nx + i] = d[i]!;
  }
  const out = new Float32Array(nx * nz);
  for (let k = 0; k < out.length; k++) out[k] = Math.sqrt(g[k]!) * GLADE_STEP;
  return out;
}

/**
 * A polygon's signed distance (m, positive inside) over the grid points round it, padded by `pad` metres: rasterised
 * and measured on a little grid of its own. Calls `each(k, x, z, signed)` for every point (k the main grid's index).
 */
function polygonField(poly: readonly number[], pad: number, each: (k: number, x: number, z: number, signed: number) => void): void {
  const [i0, i1, j0, j1] = gridRange(poly, pad);
  const nx = i1 - i0 + 1;
  const nz = j1 - j0 + 1;
  if (nx < 1 || nz < 1) return;
  const mask = new Uint8Array(nx * nz);
  const n = poly.length / 2;
  const xs: number[] = [];
  for (let j = 0; j < nz; j++) {
    const z = GLADE_BOX.north + (j0 + j) * GLADE_STEP;
    xs.length = 0;
    for (let k = 0; k < n; k++) {
      const [ax, az] = [poly[k * 2]!, poly[k * 2 + 1]!];
      const m = ((k + 1) % n) * 2;
      const [bx, bz] = [poly[m]!, poly[m + 1]!];
      if (az <= z === bz <= z) continue;
      xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
    }
    xs.sort((p, q) => p - q);
    for (let m = 0; m + 1 < xs.length; m += 2) {
      const a = Math.max(0, Math.ceil((xs[m]! - GLADE_BOX.west) / GLADE_STEP) - i0);
      const b = Math.min(nx - 1, Math.floor((xs[m + 1]! - GLADE_BOX.west) / GLADE_STEP) - i0);
      for (let i = a; i <= b; i++) mask[j * nx + i] = 1;
    }
  }
  const toIn = distanceTo(mask, 1, nx, nz);
  const toOut = distanceTo(mask, 0, nx, nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const q = j * nx + i;
      // Half a cell either way, so the boundary sits between the points.
      const signed = mask[q] ? toOut[q]! - GLADE_STEP / 2 : -(toIn[q]! - GLADE_STEP / 2);
      each((j0 + j) * NX + i0 + i, GLADE_BOX.west + (i0 + i) * GLADE_STEP, GLADE_BOX.north + (j0 + j) * GLADE_STEP, signed);
    }
  }
}

/** Distance from (x, z) to segment a-b, and how far along it (0..1). */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}

/** Box (grid index range) round a flat-listed shape, padded by `pad` metres. */
function gridRange(pts: readonly number[], pad: number): [number, number, number, number] {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < pts.length; k += 2) {
    x0 = Math.min(x0, pts[k]!);
    x1 = Math.max(x1, pts[k]!);
    z0 = Math.min(z0, pts[k + 1]!);
    z1 = Math.max(z1, pts[k + 1]!);
  }
  return [
    Math.max(0, Math.floor((x0 - pad - GLADE_BOX.west) / GLADE_STEP)),
    Math.min(NX - 1, Math.ceil((x1 + pad - GLADE_BOX.west) / GLADE_STEP)),
    Math.max(0, Math.floor((z0 - pad - GLADE_BOX.north) / GLADE_STEP)),
    Math.min(NZ - 1, Math.ceil((z1 + pad - GLADE_BOX.north) / GLADE_STEP)),
  ];
}

/** The flat's depth (m) `out` metres out from the coast (positive), at (x, z). */
function flatY(x: number, z: number, out: number): number {
  const wander = 30 * (bankNoise(x / 140, z / 140, 61) * 0.7 + bankNoise(x / 45, z / 45, 62) * 0.3);
  // Milky green flats 0.5 to 2 m deep out to about 120 m, with a few mud banks that all but dry; then a fall to 4 m
  // and on into the deep (the open seabed takes over below the bed), all inside the box.
  const marl = 0.5 + 1.4 * smooth(0, 120, out) + 0.3 * bankNoise(x / 33, z / 33, 63);
  const mudBank = 0.6 * smooth(0.55, 0.85, n01(x, z, 70, 64)) * (1 - smooth(50, 110, out));
  let depth = Math.max(0.12, marl - mudBank);
  depth += 2 * smooth(100 + wander, 150 + wander, out) + 70 * smooth(150 + wander, 240 + wander, out);
  // The bridge flat south to the keys' bank: about 3 m, deepening to the bank's 9 m at its north edge, then let down
  // under the bank's top (cay-bank.ts takes over there, before the box's south edge).
  const sideWander = 40 * bankNoise(z / 90, x / 400, 81);
  const bridgeX = 1 - smooth(0, 90, Math.max(980 + sideWander - x, x - 2130 + sideWander, 0));
  if (bridgeX > 0 && z > -1080) {
    const bridge = 3 + 6 * smooth(-900, -650, z) + 8 * smooth(-650, -585, z) + 0.5 * bankNoise(x / 60, z / 60, 65);
    depth = Math.min(depth, bridge + (1 - bridgeX) * 40);
  }
  return SURFACE - depth;
}

/** Applies a channel to the bed: its floor, flat over the middle, with sloping banks into what's round it. */
function stampChannel(heights: Float32Array, zones: Uint8Array, c: GladeChannel, inside: Uint8Array | null, keepZone = false): void {
  const half = c.width / 2;
  const bank = Math.max(3, c.width * 0.35);
  const reach = half + bank;
  const p = c.points;
  for (let s = 0; s + 3 < p.length; s += 2) {
    const [ax, az, bx, bz] = [p[s]!, p[s + 1]!, p[s + 2]!, p[s + 3]!];
    const [i0, i1, j0, j1] = gridRange([ax, az, bx, bz], reach + 2);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = GLADE_BOX.west + i * GLADE_STEP;
        const z = GLADE_BOX.north + j * GLADE_STEP;
        // The banks wander a little, so a creek isn't ruled.
        const d = segDist(x, z, ax, az, bx, bz) + 1.6 * bankNoise(x / 9, z / 9, 66);
        if (d > reach) continue;
        const k = j * NX + i;
        const floor = SURFACE - c.depth * (1.04 + 0.06 * bankNoise(x / 15, z / 15, 67));
        const w = 1 - smooth(half * 0.55, reach, d);
        const y = heights[k]! + (floor - heights[k]!) * w;
        if (y < heights[k]!) {
          heights[k] = y;
          if (!keepZone && d < half && (!inside || inside[k])) zones[k] = GladeZone.Water;
        }
      }
    }
  }
}

function buildField(): GladeField {
  const N = NX * NZ;
  // Land (the coast and the islets) and the coast alone.
  const land = new Uint8Array(N);
  fillPolygon(land, GLADE_COAST, 1);
  for (const islet of GLADE_ISLETS) fillPolygon(land, islet, 1);
  const toLand = distanceTo(land, 1);
  const toSea = distanceTo(land, 0);
  const heights = new Float32Array(N);
  const zones = new Uint8Array(N);
  const inland = new Int8Array(N);
  // The base: the flat outside, the mangrove belt's mud just inside, the sawgrass prairie past it.
  for (let j = 0; j < NZ; j++) {
    const z = GLADE_BOX.north + j * GLADE_STEP;
    for (let i = 0; i < NX; i++) {
      const x = GLADE_BOX.west + i * GLADE_STEP;
      const k = j * NX + i;
      const signed = land[k] ? toSea[k]! : -toLand[k]!;
      inland[k] = Math.max(-127, Math.min(127, Math.round(signed)));
      if (!land[k]) {
        heights[k] = toLand[k]! > 300 && (z < -1100 || x < 880 || x > 2230) ? SURFACE - 75 : flatY(x, z, toLand[k]!);
        zones[k] = GladeZone.Flat;
        continue;
      }
      const d = toSea[k]!;
      // The belt is 45 to 125 m deep, wandering.
      const belt = 85 + 40 * bankNoise(x / 120, z / 120, 68);
      // Mud under the roots: 25 to 50 cm, the flat's depth blended in over the first metres from the edge.
      const mud = 0.38 + 0.12 * bankNoise(x / 11, z / 11, 69);
      // Sawgrass: 5 to 40 cm, in broad swales and smaller hummocks.
      const grass = 0.05 + 0.3 * n01(x, z, 55, 70) + 0.07 * bankNoise(x / 9, z / 9, 71);
      const inner = smooth(belt - 12, belt + 12, d);
      let depth = mud + (Math.max(0.05, grass) - mud) * inner;
      const edge = smooth(0, 12, d);
      depth = depth * edge + (0.55 + 0.1 * bankNoise(x / 20, z / 20, 72)) * (1 - edge);
      heights[k] = SURFACE - depth;
      zones[k] = inner > 0.5 ? GladeZone.Sawgrass : GladeZone.Mangrove;
    }
  }
  const coastInside = land;
  // Cypress swamps: 0.3 to 1 m among the trunks, blended in over their edges.
  for (const poly of GLADE_SWAMPS) {
    polygonField(poly, 14, (k, x, z, signed) => {
      if (!coastInside[k]) return;
      const w = smooth(-12, 12, signed);
      if (w <= 0) return;
      const depth = 0.3 + 0.55 * n01(x, z, 18, 73) + 0.1 * bankNoise(x / 5, z / 5, 74);
      heights[k] = heights[k]! + (Math.min(heights[k]!, SURFACE - depth) - heights[k]!) * w;
      if (signed > 0 && zones[k] !== GladeZone.Mangrove) zones[k] = GladeZone.Cypress;
    });
  }
  // Cypress domes: a bowl, wettest (and the trees tallest) in the middle, round an alligator hole.
  for (const [cx, cz, r] of GLADE_DOMES) {
    const [i0, i1, j0, j1] = gridRange([cx - r, cz - r, cx + r, cz + r], 10);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * NX + i;
        const x = GLADE_BOX.west + i * GLADE_STEP;
        const z = GLADE_BOX.north + j * GLADE_STEP;
        const d = Math.hypot(x - cx, z - cz) * (1 + 0.12 * bankNoise(x / 14, z / 14, 75));
        if (d > r + 10) continue;
        const bowl = 0.35 + 0.4 * (1 - smooth(0, r, d)) + 0.08 * bankNoise(x / 6, z / 6, 76);
        const w = 1 - smooth(r - 4, r + 10, d);
        heights[k] = heights[k]! + (Math.min(heights[k]!, SURFACE - bowl) - heights[k]!) * w;
        if (d < r && zones[k] !== GladeZone.Mangrove) zones[k] = GladeZone.Cypress;
      }
    }
  }
  // The gator holes and ponds: a muddy bank just out of the water round each, then down to 1 to 1.5 m.
  const holes: [readonly number[], number][] = GLADE_PONDS.map((p, n) => [p, 1.0 + 0.5 * ((n * 0.618) % 1)]);
  for (const [cx, cz, r] of GLADE_DOMES) holes.push([circle(cx, cz, r * 0.2, 14), 1.3]);
  for (const [cx, cz, r] of GLADE_SWAMP_POOLS) holes.push([circle(cx, cz, r, 10), 1.1]);
  // The wreck's hole by the smuggler's camp: deep enough for a plane to stand on its nose.
  holes.push([circle(GLADE_WRECK_HOLE[0], GLADE_WRECK_HOLE[1], GLADE_WRECK_HOLE[2], 12), 2.6]);
  for (const [poly, deep] of holes) {
    polygonField(poly, 8, (k, x, z, e) => {
      // Only inside the coast (a drawn pool reaching past it stops at the mangroves).
      if (!coastInside[k]) return;
      if (e > 0) {
        const floor = SURFACE - deep * (0.85 + 0.15 * n01(x, z, 6, 77));
        const w = smooth(0, 7, e);
        heights[k] = Math.min(heights[k]!, SURFACE + 0.04 + (floor - SURFACE - 0.04) * w);
        zones[k] = GladeZone.Water;
      } else if (e > -6) {
        // The bank: 0 to 8 cm out of the water at the hole's lip, patchy, falling back into the marsh.
        const out = -e;
        const lip = (0.04 + 0.05 * n01(x, z, 4, 78)) * (1 - smooth(1, 6, out));
        if (zones[k] !== GladeZone.Water && SURFACE + lip > heights[k]!) {
          heights[k] = Math.max(heights[k]!, SURFACE + lip - 0.12 * smooth(0, 6, out));
          if (out < 3 && zones[k] !== GladeZone.Water) zones[k] = GladeZone.Bank;
        }
      }
    });
  }
  // The lagoon: 1.2 to 2 m, its shores shelving over 10 m.
  polygonField(GLADE_LAGOON, 12, (k, x, z, e) => {
    if (e < -10) return;
    const floor = SURFACE - (1.2 + 0.8 * smooth(0, 60, Math.max(0, e)) * n01(x, z, 40, 79));
    const y = heights[k]! + (floor - heights[k]!) * smooth(-10, 10, e);
    if (y < heights[k]!) heights[k] = y;
    if (e > 0) zones[k] = GladeZone.Water;
  });
  // Sloughs, then creeks and the entry channel (each deeper than what it cuts through).
  for (const c of GLADE_SLOUGHS) stampChannel(heights, zones, c, coastInside);
  for (const c of GLADE_CREEKS) stampChannel(heights, zones, c, coastInside);
  stampChannel(heights, zones, GLADE_ENTRY, null, true);
  // Soften every step the stamps left (a creek's bank, a pond's lip, a pool's rim into the swamp): two passes of a 3 by 3
  // blur over the shallows, so a hull or a wader meets a slope, never a ledge.
  const tmp = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    tmp.set(heights);
    for (let j = 1; j < NZ - 1; j++) {
      for (let i = 1; i < NX - 1; i++) {
        const k = j * NX + i;
        if (tmp[k]! < SURFACE - 4) continue;
        heights[k] = (tmp[k - NX - 1]! + tmp[k - NX]! + tmp[k - NX + 1]! + tmp[k - 1]! + tmp[k]! + tmp[k + 1]! + tmp[k + NX - 1]! + tmp[k + NX]! + tmp[k + NX + 1]!) / 9;
      }
    }
  }
  // Toward the cruise channel the bed falls away steeply past x 2290, so the channel keeps its full depth (15 m under
  // reserved low water from 50 m outside it).
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const x = GLADE_BOX.west + i * GLADE_STEP;
      if (x <= 2290) continue;
      const k = j * NX + i;
      heights[k] = Math.min(heights[k]!, SURFACE - 2 - (x - 2290) * 0.45);
    }
  }
  const cm = new Int16Array(N);
  for (let k = 0; k < N; k++) cm[k] = Math.max(-32000, Math.round(heights[k]! * 100));
  return { nx: NX, nz: NZ, heights: cm, zones, inland };
}

/** A roughly round outline, flat-listed. */
function circle(cx: number, cz: number, r: number, n: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const rr = r * (1 + 0.18 * bankNoise(cx / 7 + Math.cos(a) * 1.3, cz / 7 + Math.sin(a) * 1.3, 80));
    out.push(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
  }
  return out;
}

/** Walking speed through standing sawgrass, as a share of what the water's depth alone allows (owner: about 60%). */
export const SAWGRASS_DRAG = 0.65;

/**
 * The sawgrass's hold on a walker with feet at `y` at (x, z): SAWGRASS_DRAG in the prairie at marsh level (not up on a
 * boardwalk or a hammock), 1 everywhere else.
 */
export function sawgrassDrag(x: number, z: number, y: number): number {
  if (!inGladeBox(x, z) || y > SURFACE + 0.35) return 1;
  return gladeZoneAt(x, z) === GladeZone.Sawgrass ? SAWGRASS_DRAG : 1;
}
