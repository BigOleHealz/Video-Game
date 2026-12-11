import { BEACH_REACH, isleGroundY } from './water';
import { basinBox, type Land } from './world/block';
import { hasBarrier, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, ViaductIndex, viaductRuns, type Viaduct } from './viaduct';

export { ViaductIndex };

/** The index of a world's viaducts. */
export const buildViaductIndex = (viaducts: readonly Viaduct[]): ViaductIndex => new ViaductIndex(viaducts);

/** A static box for a viaduct: its centre, half extents (x along the run, y up, z across) and its turn. */
export interface ViaductCollider {
  kind: 'deck' | 'barrier';
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  q: { x: number; y: number; z: number; w: number };
}

/** The turn that lays a box's +x along plan direction (dx, dz) climbing at `grade`. */
export function runQuat(dx: number, dz: number, grade: number): { x: number; y: number; z: number; w: number } {
  // Yaw about +y takes +x to (cos t, 0, -sin t), so t = atan2(-dz, dx); then pitch about the box's own +z raises +x.
  const t = Math.atan2(-dz, dx) / 2;
  const p = Math.atan(grade) / 2;
  const [cy, sy, cp, sp] = [Math.cos(t), Math.sin(t), Math.cos(p), Math.sin(p)];
  // q = qy(t) * qz(p)
  return { x: sy * sp, y: sy * cp, z: cy * sp, w: cy * cp };
}

/**
 * The colliders of a set of viaducts: along each straight run (viaductRuns), the deck as one tilted slab its structure
 * deep (people stand on its top; shots meet its underside), and a barrier each side where the side has one, split at
 * the gaps where ramps leave and join. A run's pieces overlap a little at the joins so nothing slips between them.
 */
export function viaductColliders(viaducts: readonly Viaduct[]): ViaductCollider[] {
  const out: ViaductCollider[] = [];
  for (const v of viaducts) {
    for (const { i0, i1 } of viaductRuns(v)) {
      const [a, b] = [v.points[i0]!, v.points[i1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) continue;
      const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const grade = (b.h - a.h) / len;
      const q = runQuat(dx, dz, grade);
      const slope = Math.hypot(1, grade);
      // Overlap the next run by a little; a curve's runs are short, so a few centimetres closes the wedge between them.
      const half = (len * slope) / 2 + 0.15;
      const [mx, mz, mh] = [(a.x + b.x) / 2, (a.z + b.z) / 2, (a.h + b.h) / 2];
      // Up, square to the slab (the box's own +y, tilted back by the grade).
      const [ux, uy, uz] = [(-dx * grade) / slope, 1 / slope, (-dz * grade) / slope];
      const deckHalf = v.depth / 2;
      out.push({ kind: 'deck', x: mx - ux * deckHalf, y: mh - uy * deckHalf, z: mz - uz * deckHalf, hx: half, hy: deckHalf, hz: v.width / 2, q });
      const s0 = v.s[i0]!;
      const s1 = v.s[i1]!;
      for (const side of [-1, 1] as const) {
        // Split the run at its gaps: barrier pieces only where the side has one.
        const cuts = [s0, ...v.gaps.filter((g) => g.side === side).flatMap((g) => [g.s0, g.s1]).filter((c) => c > s0 && c < s1), s1].sort((p, r) => p - r);
        for (let k = 0; k + 1 < cuts.length; k++) {
          const [c0, c1] = [cuts[k]!, cuts[k + 1]!];
          if (c1 - c0 < 0.05 || !hasBarrier(v, side, (c0 + c1) / 2)) continue;
          const f0 = (c0 - s0) / (s1 - s0);
          const f1 = (c1 - s0) / (s1 - s0);
          const fm = (f0 + f1) / 2;
          // A median barrier's back reaches across the gap to its twin's (Viaduct.backing).
          const back = v.backing?.side === side ? v.backing.width : 0;
          const off = side * (v.width / 2 - VIADUCT_BARRIER_WIDTH / 2 + back / 2);
          // Right of the direction of travel is (-dz, dx).
          const [cx, cz] = [a.x + (b.x - a.x) * fm - dz * off, a.z + (b.z - a.z) * fm + dx * off];
          const ch = a.h + (b.h - a.h) * fm;
          const bh = VIADUCT_BARRIER / 2;
          out.push({ kind: 'barrier', x: cx + ux * bh, y: ch + uy * bh, z: cz + uz * bh, hx: ((f1 - f0) * len * slope) / 2 + 0.1, hy: bh, hz: (VIADUCT_BARRIER_WIDTH + back) / 2, q });
        }
      }
    }
  }
  return out;
}

/** Grid spacing of an isle's ground heightfield (m). */
export const ISLE_FIELD_STEP = 2;
/**
 * ...and of the finer field laid over a moat cut into an isle (basinField), so the banks' lips and toes stand where
 * they're drawn (within about 0.2 m).
 */
export const BASIN_FIELD_STEP = 0.5;
/** How far the moat's fine field reaches past the moat's own box (m): over every coarse cell lowered under it. */
const BASIN_FIELD_PAD = 3 * ISLE_FIELD_STEP;

/**
 * An isle's ground as a heightfield: street level inside its coast, the beach's profile outside it (water.ts
 * beachProfile, as carGround and seabedY answer), out to where the beach meets the shelf. `rows` samples along x and
 * `cols` along z, centred on (cx, cz), `sizeX` by `sizeZ` metres; stored as Rapier reads a heightfield (its rows run
 * along z, its columns along x, column-major).
 */
export function isleField(l: Land): IsleField {
  let field = ISLE_FIELDS.get(l);
  if (!field) ISLE_FIELDS.set(l, (field = buildIsleField(l)));
  return field;
}

/**
 * The height of an isle's heightfield at (x, z), on the very triangles the collider has (each 2 m cell split along its
 * diagonal from its north-west corner to its south-east one), or undefined outside the field.
 */
export function isleFieldAt(f: IsleField, x: number, z: number): number | undefined {
  const u = (x - (f.cx - f.sizeX / 2)) / f.step;
  const v = (z - (f.cz - f.sizeZ / 2)) / f.step;
  if (u < 0 || v < 0 || u > f.rows - 1 || v > f.cols - 1) return undefined;
  const i = Math.min(f.rows - 2, Math.floor(u));
  const j = Math.min(f.cols - 2, Math.floor(v));
  const [a, b] = [u - i, v - j];
  const h = (di: number, dj: number) => f.heights[(i + di) * f.cols + j + dj]!;
  // The diagonal from (i, j) to (i + 1, j + 1).
  return a >= b ? h(0, 0) + a * (h(1, 0) - h(0, 0)) + b * (h(1, 1) - h(1, 0)) : h(0, 0) + b * (h(0, 1) - h(0, 0)) + a * (h(1, 1) - h(0, 1));
}

export interface IsleField {
  /** Grid spacing (m): ISLE_FIELD_STEP, or BASIN_FIELD_STEP for a moat's field. */
  readonly step: number;
  readonly rows: number;
  readonly cols: number;
  /** Shared by every room on the same land: read it, never write it. */
  readonly heights: Float32Array;
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly cx: number;
  readonly cz: number;
}

/**
 * Each land's field, worked out once per process: a pure function of the land (a constant of the layout), and the
 * slowest part of building a room (about half a second of coast distances for Isla Larga and the airport island), so
 * rooms that come and go don't each pay it.
 */
const ISLE_FIELDS = new WeakMap<Land, IsleField>();

function buildIsleField(l: Land): IsleField {
  const steps = fieldRows(l, Infinity);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/**
 * isleField a few rows at a time (it yields every `rowsPerSlice` rows), so a client can work out a big isle's field over
 * several frames before it's needed (North Point's is about 0.4 s of work at once). The finished field is the one
 * isleField answers from then on, the same numbers as if built at once.
 */
export function* isleFieldBuild(l: Land, rowsPerSlice = 4): Generator<void, IsleField> {
  const done = ISLE_FIELDS.get(l);
  if (done) return done;
  const field = yield* fieldRows(l, rowsPerSlice);
  // (Another caller may have built it meanwhile, all at once: keep theirs, so every user shares the one array.)
  const kept = ISLE_FIELDS.get(l) ?? field;
  ISLE_FIELDS.set(l, kept);
  return kept;
}

function* fieldRows(l: Land, rowsPerSlice: number): Generator<void, IsleField> {
  const pad = BEACH_REACH + 2;
  const step = ISLE_FIELD_STEP;
  const [x0, z0] = [l.west - pad, l.north - pad];
  const rows = Math.ceil((l.east - l.west + 2 * pad) / step) + 1;
  const cols = Math.ceil((l.south - l.north + 2 * pad) / step) + 1;
  const heights = new Float32Array(rows * cols);
  // A moat (Fort Boomer's) is a finer field of its own (basinField): under it this one drops below the moat's floor, so
  // the finer one is the ground there.
  const under = l.basin ? basinBox(l.basin) : null;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const [x, z] = [x0 + i * step, z0 + j * step];
      heights[i * cols + j] = under && l.basin && x > under.west && x < under.east && z > under.north && z < under.south ? l.basin.floor - 1 : isleGroundY(l, x, z);
    }
    if ((i + 1) % rowsPerSlice === 0 && i + 1 < rows) yield;
  }
  const sizeX = (rows - 1) * step;
  const sizeZ = (cols - 1) * step;
  return { step, rows, cols, heights, sizeX, sizeZ, cx: x0 + sizeX / 2, cz: z0 + sizeZ / 2 };
}

/**
 * The ground over a moat cut into an isle (Land.basin) as a finer heightfield of its own: the moat's banks and floor
 * and the grass round them (water.ts isleGroundY), reaching past the moat's box over the coarse cells isleField drops
 * out of the way. Worked out once per process, like isleField. Undefined for an isle without a moat.
 */
export function basinField(l: Land): IsleField | undefined {
  if (!l.basin) return undefined;
  let field = BASIN_FIELDS.get(l);
  if (!field) {
    const box = basinBox(l.basin);
    const step = BASIN_FIELD_STEP;
    const [x0, z0] = [box.west - BASIN_FIELD_PAD, box.north - BASIN_FIELD_PAD];
    const rows = Math.ceil((box.east - box.west + 2 * BASIN_FIELD_PAD) / step) + 1;
    const cols = Math.ceil((box.south - box.north + 2 * BASIN_FIELD_PAD) / step) + 1;
    const heights = new Float32Array(rows * cols);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) heights[i * cols + j] = isleGroundY(l, x0 + i * step, z0 + j * step);
    const sizeX = (rows - 1) * step;
    const sizeZ = (cols - 1) * step;
    BASIN_FIELDS.set(l, (field = { step, rows, cols, heights, sizeX, sizeZ, cx: x0 + sizeX / 2, cz: z0 + sizeZ / 2 }));
  }
  return field;
}

const BASIN_FIELDS = new WeakMap<Land, IsleField>();

/** An isle's ground on its colliders' own triangles at (x, z): its moat's fine field where that reaches, else isleField. */
export function isleSurfaceAt(l: Land, x: number, z: number): number | undefined {
  const fine = l.basin ? basinField(l) : undefined;
  return (fine && isleFieldAt(fine, x, z)) ?? isleFieldAt(isleField(l), x, z);
}
