import type { Chunk, ChunkKind } from '../../destruction';
import type { Storeys } from '../kit-plan';
import { prismCap, prismRings, type MiamiBlockout } from './blockout';
import { MIAMI_GROUND_DATUM } from './ground';

/**
 * Real Miami's buildings cut into destructible chunks (docs/miami/ARCHITECTURE.md §9, F6): the polygon counterpart of
 * the kit's `fracture()` (destruction.ts). A building is one or more extruded polygons (prisms); it is cut along a grid
 * turned to its own dominant wall direction and laid on its own walls, so a South Beach block standing 37 degrees to the
 * world's axes breaks along its walls, not across them, and an outline that isn't a rectangle leaves no invisible box.
 *
 * Pure and deterministic, and the same on every engine: nothing here decides anything on a trigonometric function
 * (the frame's turn comes from square roots, which IEEE 754 fixes to the last bit; `Math.atan2` only names the angles
 * handed out), and every vertex is put on a 1 mm lattice in the frame before anything is measured, so the server and a
 * browser cut the same building into the same chunks with the same ids.
 *
 * Not in the shared index or `world/miami/index.ts`: it is loaded with the Miami zone, never in the eager bundle.
 */

/** One extruded polygon of a building: rings in world metres (the outline first, then its holes), heights from the building's base. */
export interface PolyPrism {
  bottom: number;
  top: number;
  rings: readonly (readonly (readonly [number, number])[])[];
}

/**
 * A building's own turned frame. Local (u, v) to world: x = ox + u*cos(yaw) + v*sin(yaw), z = oz - u*sin(yaw) + v*cos(yaw).
 * `yaw` is a three.js / Rapier rotation about +Y (quaternion (0, sin(yaw/2), 0, cos(yaw/2))), so a box with that
 * rotation has its local x axis along world (cos yaw, 0, -sin yaw). `yaw` is within (-45, 45] degrees; `cos` and `sin`
 * are the exact pair everything was placed with (use them, not Math.cos(yaw), to stay on the same lattice).
 */
export interface PolyFrame {
  ox: number;
  oz: number;
  yaw: number;
  cos: number;
  sin: number;
}

export interface PolyFracture {
  frame: PolyFrame;
  /** Equal storey bands: ground === floorHeight, floors = bands - 1, parapet 0, roof = the tallest prism's top. `storeyFloor(storeys, s)` gives band s's floor. */
  storeys: Storeys;
  /** Real storeys (of about 3.4 m) in each band: 1 for ordinary buildings, 2 to 4 for the biggest, from the size ladder. */
  bandStoreys: number;
  /** The grid's largest cell size used (m). */
  cell: number;
  /** Stands by the tower storey rule: 4 bands or more. */
  tower: boolean;
  /** The frame-space bounding box of all prisms: centre (x = u, z = v), w along u, d along v, h = roof. */
  footprint: { x: number; z: number; w: number; d: number; h: number };
  /**
   * The chunks as everything outside the rules sees them: WORLD centre (x, y, z; y includes `baseY`), half extents in
   * the chunk's own turn, and that turn in `yaw` (always set). ids firstId, firstId + 1, ... A wall piece's local +x
   * runs along its wall (hx is half its length, hz half its thickness) and its local +z is the wall's outward normal;
   * every other piece has the frame's yaw, hx along u and hz along v.
   */
  chunks: Chunk[];
  /**
   * The same chunks (same ids, kind, storey, `footed`, same order) as boxes in the FRAME: x = u, z = v, axis-aligned
   * half extents (a diagonal wall piece's frame bounding box), no `yaw`. The support rules run on these. Their y is
   * measured from the building's BASE (no `baseY`), because the rules read `y - hy <= 0.05` as standing on the ground.
   */
  rule: Chunk[];
  /**
   * Per chunk (by index): a wall piece's real length along its wall (m), 0 for other kinds. A band's lengths add up to
   * the outline's; a piece's box is up to 0.3 m longer at each end that runs into an inside corner.
   */
  wallLength: Float32Array;
  /** Per chunk: a wall piece's side in the frame by its outward normal (0: +u, 1: -u, 2: +v, 3: -v), 255 for other kinds. Matches `lopsided()`'s side order (+x, -x, +z, -z) with u as x and v as z. */
  wallSide: Uint8Array;
  /**
   * Per chunk: for a slab or roof tile that is not a plain rectangle (a cell a diagonal or curved wall crosses), its
   * exact shape as convex polygons, WORLD [x, z] points, counter-clockwise seen from above (so (b - a) x (c - a) points
   * +y, which is a negative `ringArea2` in (x, z)); undefined for plain boxes and all walls and partitions. The pieces
   * tile the shape without overlap; the chunk's box is their bounding box in the frame.
   */
  pieces: (readonly (readonly [number, number])[][] | undefined)[];
  /** Whether the building went past `maxChunks` (the ladder's last resort: partitions dropped, the coarsest cut still too many pieces). */
  over: boolean;
  /** Whether the partitions were dropped to fit `maxChunks`. */
  bare: boolean;
}

export interface PolyFractureOptions {
  /** The building's id, stamped on every chunk. */
  building: string;
  firstId: number;
  /** The world height of the building's base (ground.ts miamiBaseY; the datum by default): added to every chunk's y (not to `rule`). */
  baseY?: number;
  /** The most chunks to cut the building into (default 1000); see the size ladder. */
  maxChunks?: number;
}

/** A real storey, m: a roof H above the base has max(1, round(H / 3.4)) of them. */
export const POLY_STOREY = 3.4;
/** Exterior wall pieces' thickness (the kit's OUTER_WALL), m: they lie inside the outline, their outer face on it. */
export const POLY_WALL = 0.3;
/** Slab and roof tiles' thickness (the kit's SLAB_THICKNESS), m. */
export const POLY_SLAB = 0.3;
/** Partition panels' thickness (the kit's PARTITION_THICKNESS), m. */
export const POLY_PARTITION = 0.14;
/** The default most chunks a building is cut into. */
export const POLY_MAX_CHUNKS = 1000;
/**
 * The size ladder: [grid cell (m), real storeys a band], tried in order until the building fits `maxChunks`. Past the
 * listed rungs the cell keeps growing with four storeys a band.
 */
export const POLY_LADDER: readonly (readonly [number, number])[] = [[3.5, 1], [5, 1], [5, 2], [7, 2], [7, 3], [10, 3], [10, 4], [14, 4], [20, 4], [28, 4], [40, 4], [56, 4], [80, 4]];

/**
 * Vertex coordinates (in the frame) this close together are one wall line: they move onto their middle, at most half
 * this far. The blockout is in decimetres, so a turned rectangle's corners are off its lines by up to 0.14 m; measured,
 * 92% of the walls within 4 degrees of a frame axis are within 0.15 m of straight and 94% within 0.2.
 */
const SNAP = 0.2;
/** Grid lines closer than this (m) are merged at the first rung (it grows with the cell: MERGE_PER_CELL). */
const MERGE = 1;
const MERGE_PER_CELL = 2 / 7;
/** A wall piece shorter than this (m) joins its neighbour on the same edge. */
const MIN_WALL = 0.4;
/** A convex piece of a clipped tile under this (m²) is a sliver: dropped. */
const MIN_PIECE = 0.05;
/** A tile under this (m²) is dropped. */
const MIN_TILE = 0.3;
/** A ring of less than twice this area (m²) is no ring. */
const MIN_RING = 0.02;
/** Nothing thinner than this (m) is made. */
const MIN_SIZE = 0.04;
/** A partition panel shorter (m) or lower (m) than this isn't worth a chunk. */
const MIN_PANEL = 0.8;
const MIN_PANEL_HEIGHT = 1;
/** A foot within this of the base stands on the ground (destruction.ts TOUCH). */
const FOOT = 0.05;
/** How far (m) inside a cell an edge must run to count as crossing it. */
const EPS = 1e-6;

type Pt = [number, number];

/** To the millimetre (and never -0, so equal outputs are equal bit for bit). */
const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/** Twice a ring's signed area (positive: counter-clockwise with u right and v up). */
function area2(ring: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return a;
}

/** Twice a flat polygon's signed area ([u0, v0, u1, v1, ...]). */
function flatArea2(p: readonly number[]): number {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += p[j * 2]! * p[i * 2 + 1]! - p[i * 2]! * p[j * 2 + 1]!;
  return a;
}

/** The cosine and sine of half an angle in (-180, 180] degrees, from its own: square roots only. */
function halfAngle(c: number, s: number): [number, number] {
  if (c >= 0) {
    const hc = Math.sqrt((1 + c) / 2);
    return [hc, s / (2 * hc)];
  }
  const hs = Math.sqrt((1 - c) / 2);
  return [Math.abs(s) / (2 * hs), s < 0 ? -hs : hs];
}

interface RawPrism {
  bottom: number;
  top: number;
  rings: Pt[][];
}

/** The prisms worth cutting: finite heights with some height, a finite outline of three points or more with some area; bad holes dropped. */
function sane(prisms: readonly PolyPrism[]): RawPrism[] {
  const out: RawPrism[] = [];
  for (const p of prisms) {
    if (!Number.isFinite(p.bottom) || !Number.isFinite(p.top) || !(p.top - p.bottom >= MIN_SIZE) || !(p.top > 0)) continue;
    const rings: Pt[][] = [];
    for (let k = 0; k < p.rings.length; k++) {
      const ring = p.rings[k]!;
      const ok = ring.length >= 3 && ring.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])) && Math.abs(area2(ring)) >= MIN_RING;
      if (ok) rings.push(ring.map((q) => [q[0], q[1]]));
      else if (k === 0) break;
    }
    // (A bad outline stopped the loop with nothing kept.)
    if (rings.length) out.push({ bottom: Math.max(0, p.bottom), top: p.top, rings });
  }
  return out;
}

/**
 * The frame: turned to the length-weighted dominant wall direction mod 90 degrees (the sum of exp(4i*angle) * length
 * over every edge, a quarter of its angle), its origin the middle of the prisms' bounding box in that turn, to the
 * centimetre. The fourth power and the two half angles are worked out without trigonometry.
 */
function frameOf(prisms: readonly RawPrism[]): PolyFrame {
  let sc = 0;
  let ss = 0;
  let total = 0;
  for (const p of prisms) {
    for (const ring of p.rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const l2 = dx * dx + dz * dz;
        if (!(l2 > 1e-12)) continue;
        const l = Math.sqrt(l2);
        // The edge's angle as a turn about +Y: (cos, sin) = (dx, -dz) / l.
        const c = dx / l;
        const s = -dz / l;
        const c2 = c * c;
        sc += (8 * c2 * c2 - 8 * c2 + 1) * l;
        ss += 4 * s * c * (2 * c2 - 1) * l;
        total += l;
      }
    }
  }
  let cos = 1;
  let sin = 0;
  const m = Math.sqrt(sc * sc + ss * ss);
  // No direction to speak of (a round tower): the world's axes.
  if (total > 0 && m > 1e-9 * total) {
    // A dead heat between +45 and -45 degrees (walls on the world's diagonals) goes to +45, whatever the rounding.
    const s4 = Math.abs(ss) < 1e-9 * total ? 0 : ss / m;
    const [c2, s2] = halfAngle(sc / m, s4);
    const [c1, s1] = halfAngle(c2, s2);
    const n = Math.sqrt(c1 * c1 + s1 * s1);
    cos = c1 / n;
    sin = s1 / n;
  }
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of prisms) {
    for (const q of p.rings[0]!) {
      const u = q[0] * cos - q[1] * sin;
      const v = q[0] * sin + q[1] * cos;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
  }
  if (!prisms.length) u0 = u1 = v0 = v1 = 0;
  const [uc, vc] = [(u0 + u1) / 2, (v0 + v1) / 2];
  const cm = (v: number): number => Math.round(v * 100) / 100 + 0;
  return { ox: cm(uc * cos + vc * sin), oz: cm(-uc * sin + vc * cos), yaw: Math.atan2(sin, cos) + 0, cos: cos + 0, sin: sin + 0 };
}

/** Where each coordinate goes: values within SNAP of the lowest of their run move onto the run's middle. */
function snapper(values: number[]): Map<number, number> {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const map = new Map<number, number>();
  for (let i = 0; i < sorted.length; ) {
    let k = i;
    while (k + 1 < sorted.length && sorted[k + 1]! - sorted[i]! <= SNAP) k++;
    const at = mm((sorted[i]! + sorted[k]!) / 2);
    for (let q = i; q <= k; q++) map.set(sorted[q]!, at);
    i = k + 1;
  }
  return map;
}

/** A ring without doubled points, points in line with their neighbours, or spikes of no width. */
function tidy(ring: Pt[]): Pt[] {
  let r = ring;
  for (let pass = 0; pass < 8 && r.length >= 3; pass++) {
    // Doubled points first: beside its twin a point is in line with anything, and both would go.
    const single = r.filter((b, i) => {
      const c = r[(i + 1) % r.length]!;
      return b[0] !== c[0] || b[1] !== c[1];
    });
    const n = single.length;
    const out = single.filter((b, i) => {
      const a = single[(i + n - 1) % n]!;
      const c = single[(i + 1) % n]!;
      return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) >= 1e-7;
    });
    if (out.length === r.length) return r;
    r = out;
  }
  return r;
}

/** A prism ready to cut, in the frame: rings wound so the solid is on the left of every edge (outline counter-clockwise, holes clockwise). */
interface Prepared {
  bottom: number;
  top: number;
  rings: Pt[][];
  /** Its plan area, holes out (m²), and each of its edges' length (m). */
  area: number;
  edges: number[];
  /** Its triangles, holes bridged in: flat [au, av, bu, bv, cu, cv], counter-clockwise. */
  tris: number[];
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function prepare(raw: readonly RawPrism[], f: PolyFrame): Prepared[] {
  // Into the frame, on a 1 mm lattice; then nearly-equal coordinates onto one line, over the whole building, so prisms
  // that share a wall (a tower on its podium) still share it.
  const framed = raw.map((p) => p.rings.map((ring) => ring.map((q): Pt => [mm((q[0] - f.ox) * f.cos - (q[1] - f.oz) * f.sin), mm((q[0] - f.ox) * f.sin + (q[1] - f.oz) * f.cos)])));
  const us: number[] = [];
  const vs: number[] = [];
  for (const rings of framed) {
    for (const ring of rings) {
      for (const q of ring) {
        us.push(q[0]);
        vs.push(q[1]);
      }
    }
  }
  const su = snapper(us);
  const sv = snapper(vs);
  const out: Prepared[] = [];
  raw.forEach((p, k) => {
    const rings: Pt[][] = [];
    let area = 0;
    framed[k]!.forEach((ring, r) => {
      if (r > 0 && !rings.length) return;
      const t = tidy(ring.map((q): Pt => [su.get(q[0])!, sv.get(q[1])!]));
      const a = t.length >= 3 ? area2(t) : 0;
      if (Math.abs(a) < MIN_RING) return;
      // Outline counter-clockwise, holes clockwise.
      if (a > 0 !== (r === 0)) t.reverse();
      rings.push(t);
      area += ((r === 0 ? 1 : -1) * Math.abs(a)) / 2;
    });
    if (!rings.length || !(area > 0.01)) return;
    const cap = prismCap(rings);
    const tris: number[] = [];
    for (let i = 0; i + 2 < cap.tris.length; i += 3) {
      const a = cap.ring[cap.tris[i]!]!;
      const b = cap.ring[cap.tris[i + 1]!]!;
      const c = cap.ring[cap.tris[i + 2]!]!;
      const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(turn) < 1e-9) continue;
      if (turn > 0) tris.push(a[0], a[1], b[0], b[1], c[0], c[1]);
      else tris.push(a[0], a[1], c[0], c[1], b[0], b[1]);
    }
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const q of rings[0]!) {
      u0 = Math.min(u0, q[0]);
      u1 = Math.max(u1, q[0]);
      v0 = Math.min(v0, q[1]);
      v1 = Math.max(v1, q[1]);
    }
    const edges: number[] = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        edges.push(Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])));
      }
    }
    out.push({ bottom: p.bottom, top: p.top, rings, area, edges, tris, u0, u1, v0, v1 });
  });
  return out;
}

/**
 * Grid lines across one axis of a prism: its two extremes, then the lines its straight walls lie on, the longest walls
 * first, each kept only if no kept line is within `merge`; then every gap wider than `cell` split evenly.
 */
function gridLines(lo: number, hi: number, walls: Map<number, number>, merge: number, cell: number): number[] {
  const kept = [lo, hi];
  const order = [...walls.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [at] of order) {
    let clear = true;
    for (let k = 0; k < kept.length && clear; k++) clear = Math.abs(kept[k]! - at) >= merge - 1e-9;
    if (clear) kept.push(at);
  }
  kept.sort((a, b) => a - b);
  const out: number[] = [];
  for (let k = 0; k + 1 < kept.length; k++) {
    const a = kept[k]!;
    const b = kept[k + 1]!;
    const n = Math.max(1, Math.ceil((b - a) / cell - 1e-9));
    for (let i = 0; i < n; i++) out.push(i === 0 ? a : a + ((b - a) * i) / n);
  }
  out.push(hi);
  return out;
}

/** The cell of `lines` holding x: the last i (up to the last cell) with lines[i] <= x. */
function cellOf(lines: readonly number[], x: number): number {
  let lo = 0;
  let hi = lines.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Whether `lines` has a line exactly at x. */
function onLine(lines: readonly number[], x: number): boolean {
  const i = cellOf(lines, x);
  return lines[i] === x || lines[i + 1] === x;
}

/** Whether segment a-b runs through the inside of the rectangle (more than a touch of its edge or corner). */
function crosses(au: number, av: number, bu: number, bv: number, u0: number, u1: number, v0: number, v1: number): boolean {
  const du = bu - au;
  const dv = bv - av;
  let t0 = 0;
  let t1 = 1;
  // Liang-Barsky against the rectangle drawn in by EPS: p * t <= q on each of its four sides.
  for (let side = 0; side < 4; side++) {
    const p = side === 0 ? -du : side === 1 ? du : side === 2 ? -dv : dv;
    const q = side === 0 ? au - (u0 + EPS) : side === 1 ? u1 - EPS - au : side === 2 ? av - (v0 + EPS) : v1 - EPS - av;
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return (t1 - t0) * Math.sqrt(du * du + dv * dv) > EPS;
}

/** Whether a point is in the prism's solid (inside its outline, outside its holes). */
function inSolid(rings: readonly Pt[][], u: number, v: number): boolean {
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r]!;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a[1] > v !== b[1] > v && u < ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    if (inside !== (r === 0)) return false;
  }
  return true;
}

/** Sutherland-Hodgman, one side: the part of a convex polygon with sign * (coordinate - bound) >= 0. */
function clipSide(p: number[], axis: 0 | 1, bound: number, sign: 1 | -1): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const au = p[i * 2]!;
    const av = p[i * 2 + 1]!;
    const bu = p[j * 2]!;
    const bv = p[j * 2 + 1]!;
    const da = sign * ((axis ? av : au) - bound);
    const db = sign * ((axis ? bv : bu) - bound);
    if (da >= 0) out.push(au, av);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      // Worked out from the same end whichever way the edge runs, so two triangles sharing it get the same point.
      const swap = au > bu || (au === bu && av > bv);
      const [pu, pv, qu, qv, dp, dq] = swap ? [bu, bv, au, av, db, da] : [au, av, bu, bv, da, db];
      const t = dp / (dp - dq);
      if (axis) out.push(pu + (qu - pu) * t, bound);
      else out.push(bound, pv + (qv - pv) * t);
    }
  }
  return out;
}

/** A convex polygon without doubled points or points in line (flat, counter-clockwise); empty if nothing is left. */
function tidyFlat(p: number[]): number[] {
  let r = p;
  for (let pass = 0; pass < 4; pass++) {
    // Doubled points first: beside its twin a point is in line with anything, and both would go.
    const single: number[] = [];
    for (let i = 0, n = r.length / 2; i < n; i++) {
      const j = (i + 1) % n;
      if (Math.abs(r[i * 2]! - r[j * 2]!) >= 1e-7 || Math.abs(r[i * 2 + 1]! - r[j * 2 + 1]!) >= 1e-7) single.push(r[i * 2]!, r[i * 2 + 1]!);
    }
    const n = single.length / 2;
    if (n < 3) return [];
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const h = (i + n - 1) % n;
      const j = (i + 1) % n;
      const [au, av, bu, bv, cu, cv] = [single[h * 2]!, single[h * 2 + 1]!, single[i * 2]!, single[i * 2 + 1]!, single[j * 2]!, single[j * 2 + 1]!];
      if (Math.abs((bu - au) * (cv - av) - (bv - av) * (cu - au)) >= 1e-9) out.push(bu, bv);
    }
    if (out.length === r.length) return r;
    r = out;
  }
  return r.length >= 6 ? r : [];
}

/** Two convex polygons sharing a whole edge, as one, if that one is convex too; else null. */
function joined(p: number[], q: number[]): number[] | null {
  const np = p.length / 2;
  const nq = q.length / 2;
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-7;
  for (let a = 0; a < np; a++) {
    const a1 = (a + 1) % np;
    for (let b = 0; b < nq; b++) {
      const b1 = (b + 1) % nq;
      if (!near(p[a * 2]!, q[b1 * 2]!) || !near(p[a * 2 + 1]!, q[b1 * 2 + 1]!) || !near(p[a1 * 2]!, q[b * 2]!) || !near(p[a1 * 2 + 1]!, q[b * 2 + 1]!)) continue;
      // p from the shared edge's end all the way round to its start, then q's other points.
      const out: number[] = [];
      for (let k = 0; k < np; k++) out.push(p[((a1 + k) % np) * 2]!, p[((a1 + k) % np) * 2 + 1]!);
      for (let k = 2; k < nq; k++) out.push(q[((b + k) % nq) * 2]!, q[((b + k) % nq) * 2 + 1]!);
      const n = out.length / 2;
      for (let i = 0; i < n; i++) {
        const h = (i + n - 1) % n;
        const j = (i + 1) % n;
        if ((out[i * 2]! - out[h * 2]!) * (out[j * 2 + 1]! - out[h * 2 + 1]!) - (out[i * 2 + 1]! - out[h * 2 + 1]!) * (out[j * 2]! - out[h * 2]!) < -1e-9) return null;
      }
      const t = tidyFlat(out);
      return t.length ? t : null;
    }
  }
  return null;
}

/** One slab or roof tile in the frame: its box, and its convex pieces when it isn't that whole box. */
interface Tile {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  pieces: number[][] | null;
}

/** One straight wall piece in the frame: from a to b along its edge, the solid on its left. */
interface WallPiece {
  au: number;
  av: number;
  bu: number;
  bv: number;
  length: number;
  /** Lies along a frame axis. */
  straight: boolean;
  /** How far its box runs on past a and past b (m): into an inside corner, to meet the wall round it. */
  ext0: number;
  ext1: number;
}

/** One partition panel in the frame: on a grid line, a cell's edge long. */
interface Panel {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** One storey band of a prism: its walls' span, its floor's slab (if it has one) and its partitions' span. */
interface Row {
  storey: number;
  y0: number;
  y1: number;
  /** The slab under it: its bottom and top, or top <= bottom for none. */
  slab0: number;
  slab1: number;
  /** Its partitions' foot and head. */
  part0: number;
  part1: number;
}

interface PrismPlan {
  rows: Row[];
  walls: WallPiece[];
  tiles: Tile[];
  panels: Panel[];
  roof0: number;
  roof1: number;
}

/** A prism's storey bands, clipped to its bottom and top; an end under MIN_ROW of a band joins the band beside it. */
function rowsOf(p: Prepared, bands: number, bandH: number): Row[] {
  // storeyFloor's own arithmetic, so the rules' floors and these agree to the bit.
  const floorOf = (s: number): number => (s === 0 ? 0 : bandH + (s - 1) * bandH);
  const minRow = Math.min(1, 0.4 * bandH);
  let s0 = Math.min(bands - 1, Math.max(0, Math.floor(p.bottom / bandH + 1e-9)));
  if (s0 + 1 < bands && floorOf(s0 + 1) - p.bottom < minRow) s0++;
  let s1 = Math.min(bands - 1, Math.max(0, Math.ceil(p.top / bandH - 1e-9) - 1));
  if (s1 > 0 && p.top - floorOf(s1) < minRow) s1--;
  if (s1 < s0) s1 = s0;
  const floating = p.bottom > FOOT;
  const rows: Row[] = [];
  for (let s = s0; s <= s1; s++) {
    const y0 = s === s0 ? p.bottom : floorOf(s);
    const y1 = s === s1 ? p.top : floorOf(s + 1);
    let slab0 = 0;
    let slab1 = 0;
    if (s > s0) {
      // The floor of its band: its top at the band's floor, like the kit's.
      slab1 = y0;
      slab0 = Math.max(p.bottom, y0 - POLY_SLAB);
    } else if (floating && p.top - p.bottom >= 2 * POLY_SLAB + MIN_SIZE) {
      // A prism that starts above the base has a floor at its bottom (thinner than two slabs, its roof is that floor).
      slab0 = p.bottom;
      slab1 = p.bottom + POLY_SLAB;
    }
    const part0 = s === s0 && slab1 > slab0 ? slab1 : y0;
    rows.push({ storey: s, y0, y1, slab0, slab1, part0, part1: y1 - POLY_SLAB });
  }
  return rows;
}

/** Cuts one prism at one rung: its grid, its wall pieces, its tiles and its partition panels (all in the frame). */
function planPrism(p: Prepared, cell: number, rows: Row[]): PrismPlan {
  const merge = Math.max(MERGE, cell * MERGE_PER_CELL);
  // The lines its straight walls lie on, by their walls' length.
  const wallsU = new Map<number, number>();
  const wallsV = new Map<number, number>();
  for (const ring of p.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a[0] === b[0]) wallsU.set(a[0], (wallsU.get(a[0]) ?? 0) + Math.abs(b[1] - a[1]));
      else if (a[1] === b[1]) wallsV.set(a[1], (wallsV.get(a[1]) ?? 0) + Math.abs(b[0] - a[0]));
    }
  }
  const us = gridLines(p.u0, p.u1, wallsU, merge, cell);
  const vs = gridLines(p.v0, p.v1, wallsV, merge, cell);
  const nu = us.length - 1;
  const nv = vs.length - 1;

  // Walls, and the cells an edge runs through (every edge not on a grid line).
  const crossed = new Uint8Array(nu * nv);
  const walls: WallPiece[] = [];
  for (const ring of p.rings) {
    // At an inside corner (the outline turns right, the solid being on its left) two wall boxes only meet along their
    // outer faces' corner, leaving the corner post out: both run on by up to their thickness to close it.
    const reach = ring.map((v, i) => {
      const a = ring[(i + ring.length - 1) % ring.length]!;
      const c = ring[(i + 1) % ring.length]!;
      const [pu, pv, qu, qv] = [v[0] - a[0], v[1] - a[1], c[0] - v[0], c[1] - v[1]];
      const scale = Math.sqrt((pu * pu + pv * pv) * (qu * qu + qv * qv));
      const turn = (pu * qv - pv * qu) / scale;
      const along = (pu * qu + pv * qv) / scale;
      // tan(half the turn), at most 1 (a right angle or sharper).
      return turn < -1e-9 ? POLY_WALL * (1 + along > -turn ? -turn / (1 + along) : 1) : 0;
    });
    for (let e = 0; e < ring.length; e++) {
      const a = ring[e]!;
      const b = ring[(e + 1) % ring.length]!;
      const du = b[0] - a[0];
      const dv = b[1] - a[1];
      const length = Math.sqrt(du * du + dv * dv);
      const straight = du === 0 || dv === 0;
      const onGrid = du === 0 ? onLine(us, a[0]) : dv === 0 ? onLine(vs, a[1]) : false;
      if (!onGrid) {
        const i0 = cellOf(us, Math.min(a[0], b[0]));
        const i1 = cellOf(us, Math.max(a[0], b[0]));
        const j0 = cellOf(vs, Math.min(a[1], b[1]));
        const j1 = cellOf(vs, Math.max(a[1], b[1]));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            if (!crossed[i + j * nu] && crosses(a[0], a[1], b[0], b[1], us[i]!, us[i + 1]!, vs[j]!, vs[j + 1]!)) crossed[i + j * nu] = 1;
          }
        }
      }
      if (length < MIN_SIZE) continue;
      // Where it is cut, as distances along it: a wall along a frame axis at the grid lines it crosses, so its pieces
      // line up with the tiles and partitions behind them; any other evenly, a cell at most.
      const cuts: number[] = [0];
      if (straight) {
        const lines = du === 0 ? vs : us;
        const from = du === 0 ? a[1] : a[0];
        const to = du === 0 ? b[1] : b[0];
        const [lo, hi] = from < to ? [from, to] : [to, from];
        const at: number[] = [];
        for (const line of lines) if (line > lo + 1e-9 && line < hi - 1e-9) at.push(Math.abs(line - from));
        at.sort((x, y) => x - y);
        for (const d of at) if (d - cuts[cuts.length - 1]! >= MIN_WALL) cuts.push(d);
        if (cuts.length > 1 && length - cuts[cuts.length - 1]! < MIN_WALL) cuts.pop();
      } else {
        const n = Math.max(1, Math.ceil(length / cell - 1e-9));
        for (let k = 1; k < n; k++) cuts.push((length * k) / n);
      }
      cuts.push(length);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const t0 = cuts[k]! / length;
        const t1 = cuts[k + 1]! / length;
        walls.push({
          au: k === 0 ? a[0] : a[0] + du * t0,
          av: k === 0 ? a[1] : a[1] + dv * t0,
          bu: k + 2 === cuts.length ? b[0] : a[0] + du * t1,
          bv: k + 2 === cuts.length ? b[1] : a[1] + dv * t1,
          length: cuts[k + 1]! - cuts[k]!,
          straight,
          ext0: k === 0 ? reach[e]! : 0,
          ext1: k + 2 === cuts.length ? reach[(e + 1) % ring.length]! : 0,
        });
      }
    }
  }

  // Tiles: a cell no edge runs through is wholly in or out; the others get the outline's triangles clipped to them.
  const full = new Uint8Array(nu * nv);
  const clipped = new Map<number, number[][]>();
  for (let t = 0; t + 5 < p.tris.length; t += 6) {
    const [au, av, bu, bv, cu, cv] = [p.tris[t]!, p.tris[t + 1]!, p.tris[t + 2]!, p.tris[t + 3]!, p.tris[t + 4]!, p.tris[t + 5]!];
    const i0 = cellOf(us, Math.min(au, bu, cu));
    const i1 = cellOf(us, Math.max(au, bu, cu));
    const j0 = cellOf(vs, Math.min(av, bv, cv));
    const j1 = cellOf(vs, Math.max(av, bv, cv));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = i + j * nu;
        if (!crossed[k]) continue;
        let poly = clipSide([au, av, bu, bv, cu, cv], 0, us[i]!, 1);
        if (poly.length >= 6) poly = clipSide(poly, 0, us[i + 1]!, -1);
        if (poly.length >= 6) poly = clipSide(poly, 1, vs[j]!, 1);
        if (poly.length >= 6) poly = clipSide(poly, 1, vs[j + 1]!, -1);
        poly = tidyFlat(poly);
        if (poly.length < 6 || flatArea2(poly) < 1e-8) continue;
        const list = clipped.get(k);
        if (list) list.push(poly);
        else clipped.set(k, [poly]);
      }
    }
  }
  const tiles: Tile[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const k = i + j * nu;
      const [u0, u1, v0, v1] = [us[i]!, us[i + 1]!, vs[j]!, vs[j + 1]!];
      if (!crossed[k]) {
        if (!inSolid(p.rings, (u0 + u1) / 2, (v0 + v1) / 2)) continue;
        full[k] = 1;
        if ((u1 - u0) * (v1 - v0) >= MIN_TILE) tiles.push({ u0, u1, v0, v1, pieces: null });
        continue;
      }
      const list = clipped.get(k);
      if (!list) continue;
      // Triangles' fragments back into as few convex pieces as join up (a cell one wall crosses is one piece).
      for (let again = true; again; ) {
        again = false;
        for (let a = 0; a < list.length && !again; a++) {
          for (let b = a + 1; b < list.length && !again; b++) {
            const one = joined(list[a]!, list[b]!);
            if (!one) continue;
            list[a] = one;
            list.splice(b, 1);
            again = true;
          }
        }
      }
      const pieces = list.filter((q) => flatArea2(q) / 2 >= MIN_PIECE);
      let area = 0;
      let [pu0, pu1, pv0, pv1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const q of pieces) {
        area += flatArea2(q) / 2;
        for (let n = 0; n < q.length; n += 2) {
          pu0 = Math.min(pu0, q[n]!);
          pu1 = Math.max(pu1, q[n]!);
          pv0 = Math.min(pv0, q[n + 1]!);
          pv1 = Math.max(pv1, q[n + 1]!);
        }
      }
      if (area < MIN_TILE) continue;
      // One piece that is a rectangle on the frame's axes (a wall along an axis, off the grid's lines): a plain box.
      const box = pieces.length === 1 && Math.abs(area - (pu1 - pu0) * (pv1 - pv0)) < 1e-6;
      if (box && pu0 - u0 < EPS && u1 - pu1 < EPS && pv0 - v0 < EPS && v1 - pv1 < EPS) {
        full[k] = 1;
        tiles.push({ u0, u1, v0, v1, pieces: null });
      } else tiles.push({ u0: pu0, u1: pu1, v0: pv0, v1: pv1, pieces: box ? null : pieces });
    }
  }

  // Partitions: on every other inner line, a panel a cell edge, between two whole cells; every third left out as a doorway.
  const panels: Panel[] = [];
  const half = POLY_PARTITION / 2;
  if (rows.some((r) => r.part1 - r.part0 >= MIN_PANEL_HEIGHT)) {
    for (let i = 2; i < nu; i += 2) {
      for (let j = 0; j < nv; j++) {
        if ((i + j) % 3 === 0 || !full[i - 1 + j * nu] || !full[i + j * nu] || vs[j + 1]! - vs[j]! < MIN_PANEL) continue;
        panels.push({ u0: us[i]! - half, u1: us[i]! + half, v0: vs[j]!, v1: vs[j + 1]! });
      }
    }
    for (let j = 2; j < nv; j += 2) {
      for (let i = 0; i < nu; i++) {
        if ((i + j) % 3 === 0 || !full[i + (j - 1) * nu] || !full[i + j * nu] || us[i + 1]! - us[i]! < MIN_PANEL) continue;
        panels.push({ u0: us[i]!, u1: us[i + 1]!, v0: vs[j]! - half, v1: vs[j]! + half });
      }
    }
  }
  return { rows, walls, tiles, panels, roof0: Math.max(p.bottom, p.top - POLY_SLAB), roof1: p.top };
}

/** How many chunks a plan makes: without its partitions, and their count. */
function countOf(plans: readonly PrismPlan[]): { frame: number; panels: number } {
  let frame = 0;
  let panels = 0;
  for (const plan of plans) {
    frame += plan.tiles.length;
    for (const row of plan.rows) {
      if (row.y1 - row.y0 >= MIN_SIZE) frame += plan.walls.length;
      if (row.slab1 - row.slab0 >= MIN_SIZE) frame += plan.tiles.length;
      if (row.part1 - row.part0 >= MIN_PANEL_HEIGHT) panels += plan.panels.length;
    }
  }
  return { frame, panels };
}

/**
 * Cuts a building into chunks. Never throws: a ring of fewer than three points or no area is skipped, and a building
 * with nothing left gives no chunks.
 *
 * - **Frame:** see PolyFrame and frameOf. Every vertex goes onto a 1 mm lattice in the frame, and coordinates within
 *   SNAP (0.2 m) of each other onto one line, so a wall the decimetre data leaves a few centimetres off straight is
 *   straight (the outline moves by 0.1 m at most each way).
 * - **Storey bands:** max(1, round(H / 3.4)) real storeys for roof height H, in bands of `bandStoreys`, all H / bands
 *   tall. A prism's end that would leave under a metre of a band joins the band beside it.
 * - **Grid, per prism:** lines at its bounding box's ends and on its walls that lie along a frame axis (the longest
 *   first, none within a metre of one already kept, or 2/7 of the cell if more), then gaps wider than the cell split evenly. A right-angled
 *   building's walls are then all on lines, and every cell wholly inside or outside.
 * - **Walls:** one chunk per straight piece per band: each edge along an axis cut at the grid lines it crosses (pieces
 *   under 0.4 m join their neighbour), any other edge cut evenly into pieces a cell long at most. An oriented box 0.3 m
 *   thick lying in the solid, its outer face on the edge. At an inside corner both boxes run on by up to their thickness,
 *   so the corner is closed; at an outside corner sharper than a right angle their inner ends reach past the outline
 *   (by up to their thickness).
 * - **Slabs and the roof:** one tile per grid cell in the solid: a band's floor for every band of the prism above its
 *   first, 0.3 m thick with its top at the band's floor; a floor at the bottom of a prism that starts above the base;
 *   the roof with its top at the prism's top. A cell an edge runs through is clipped exactly (the outline's triangles
 *   against the cell, joined back into as few convex pieces as possible, slivers under 0.05 m² dropped): `pieces`.
 * - **Partitions:** panels on every other inner grid line, 0.14 m thick, from each band's floor to the slab over it,
 *   one in three left out as a doorway, only between two whole cells.
 * - **Size ladder:** POLY_LADDER's rungs in order, the first whose chunk count fits `maxChunks`; failing that the first
 *   that fits without partitions (`bare`); failing that the coarsest without partitions (`over`).
 * - **Order:** prism by prism; in each, band by band: its walls, its floor's tiles, its partitions; the roof last.
 */
export function polyFracture(prisms: readonly PolyPrism[], options: PolyFractureOptions): PolyFracture {
  const baseY = options.baseY ?? MIAMI_GROUND_DATUM;
  const max = options.maxChunks ?? POLY_MAX_CHUNKS;
  const raw = sane(prisms);
  const frame = frameOf(raw);
  const prepared = prepare(raw, frame);
  let roof = 0;
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of prepared) {
    roof = Math.max(roof, p.top);
    u0 = Math.min(u0, p.u0);
    u1 = Math.max(u1, p.u1);
    v0 = Math.min(v0, p.v0);
    v1 = Math.max(v1, p.v1);
  }
  if (!prepared.length) u0 = u1 = v0 = v1 = 0;
  const real = Math.max(1, Math.round(roof / POLY_STOREY));
  const banding = (per: number): { bands: number; bandH: number } => {
    const bands = Math.max(1, Math.ceil(real / per));
    return { bands, bandH: (roof || POLY_STOREY) / bands };
  };

  // The ladder: the first rung that fits; else the first that fits without its partitions; else the last, without.
  let chosen: { plans: PrismPlan[]; cell: number; per: number; panels: boolean } | undefined;
  let bare: { plans: PrismPlan[]; cell: number; per: number; panels: boolean } | undefined;
  let last: { plans: PrismPlan[]; cell: number; per: number; panels: boolean } | undefined;
  let before = '';
  for (let r = 0; r < POLY_LADDER.length && !chosen; r++) {
    const cell = POLY_LADDER[r]![0];
    const per = POLY_LADDER[r]![1];
    const { bands, bandH } = banding(per);
    // (A low building has as many bands at two storeys a band as at one: the same cut, not worth making twice.)
    const same = before === `${cell}:${bands}`;
    before = `${cell}:${bands}`;
    if (same) continue;
    const rows = prepared.map((p) => rowsOf(p, bands, bandH));
    // A rung that can't fit isn't worth cutting: no tile is bigger than a cell (less a tenth for slivers dropped), and
    // every edge is a wall piece at least, none much longer than a cell.
    if (r + 1 < POLY_LADDER.length) {
      let least = 0;
      prepared.forEach((p, k) => {
        const levels = 1 + rows[k]!.filter((row) => row.slab1 - row.slab0 >= MIN_SIZE).length;
        let walls = 0;
        for (const length of p.edges) if (length >= MIN_SIZE) walls += Math.max(1, Math.ceil(length / (cell + 2 * MIN_WALL) - 1e-9));
        least += (0.9 * levels * p.area) / (cell * cell) + rows[k]!.length * walls;
      });
      if (least > max) continue;
    }
    const plans = prepared.map((p, k) => planPrism(p, cell, rows[k]!));
    const count = countOf(plans);
    last = { plans, cell, per, panels: false };
    if (count.frame + count.panels <= max) chosen = { plans, cell, per, panels: true };
    else if (!bare && count.frame <= max) bare = last;
  }
  const pick = chosen ?? bare ?? last ?? { plans: [], cell: POLY_LADDER[0]![0], per: 1, panels: true };
  const { bands, bandH } = banding(pick.per);

  const chunks: Chunk[] = [];
  const rule: Chunk[] = [];
  const lengths: number[] = [];
  const sides: number[] = [];
  const pieces: (readonly (readonly [number, number])[][] | undefined)[] = [];
  const { ox, oz, cos, sin } = frame;
  /** One chunk: its box in the frame (centre and half extents), its own turn and half extents, and its span in height. */
  const add = (kind: ChunkKind, storey: number, cu: number, cv: number, hu: number, hv: number, y0: number, y1: number, yaw: number, hx: number, hz: number, length: number, side: number, shape: number[][] | null): void => {
    const id = options.firstId + chunks.length;
    const hy = mm((y1 - y0) / 2);
    const y = mm((y0 + y1) / 2);
    const world: Chunk = { id, building: options.building, x: mm(ox + cu * cos + cv * sin), y: mm(baseY + (y0 + y1) / 2), z: mm(oz - cu * sin + cv * cos), hx: mm(hx), hy, hz: mm(hz), kind, storey, yaw };
    const framed: Chunk = { id, building: options.building, x: mm(cu), y, z: mm(cv), hx: mm(hu), hy, hz: mm(hv), kind, storey };
    if (y0 <= FOOT) {
      world.footed = true;
      framed.footed = true;
    }
    chunks.push(world);
    rule.push(framed);
    lengths.push(length);
    sides.push(side);
    // Counter-clockwise in the frame is clockwise seen from above (v runs with +z): reversed, so each piece's top faces up.
    pieces.push(shape?.map((q) => {
      const out: [number, number][] = [];
      for (let n = q.length - 2; n >= 0; n -= 2) out.push([mm(ox + q[n]! * cos + q[n + 1]! * sin), mm(oz - q[n]! * sin + q[n + 1]! * cos)]);
      return out;
    }));
  };
  const tiles = (plan: PrismPlan, kind: ChunkKind, storey: number, y0: number, y1: number): void => {
    if (y1 - y0 < MIN_SIZE) return;
    for (const t of plan.tiles) add(kind, storey, (t.u0 + t.u1) / 2, (t.v0 + t.v1) / 2, (t.u1 - t.u0) / 2, (t.v1 - t.v0) / 2, y0, y1, frame.yaw, (t.u1 - t.u0) / 2, (t.v1 - t.v0) / 2, 0, 255, t.pieces);
  };
  const halfWall = POLY_WALL / 2;
  for (const plan of pick.plans) {
    for (const row of plan.rows) {
      if (row.y1 - row.y0 >= MIN_SIZE) {
        for (const w of plan.walls) {
          const du = (w.bu - w.au) / w.length;
          const dv = (w.bv - w.av) / w.length;
          // The solid is on the edge's left: (-dv, du) points in, (dv, -du) out.
          const long = w.length + w.ext0 + w.ext1;
          const shift = (w.ext1 - w.ext0) / 2;
          const cu = (w.au + w.bu) / 2 + du * shift - dv * halfWall;
          const cv = (w.av + w.bv) / 2 + dv * shift + du * halfWall;
          const hu = (Math.abs(du) * long) / 2 + Math.abs(dv) * halfWall;
          const hv = (Math.abs(dv) * long) / 2 + Math.abs(du) * halfWall;
          const side = Math.abs(dv) >= Math.abs(du) ? (dv > 0 ? 0 : 1) : -du > 0 ? 2 : 3;
          // Its own turn puts local +z on the outward normal: in the frame that is a turn of atan2(out.u, out.v).
          const turn = w.straight ? (dv > 0 ? Math.PI / 2 : dv < 0 ? -Math.PI / 2 : du > 0 ? Math.PI : 0) : Math.atan2(dv, -du);
          let yaw = frame.yaw + turn;
          if (yaw > Math.PI) yaw -= 2 * Math.PI;
          else if (yaw <= -Math.PI) yaw += 2 * Math.PI;
          add('wall', row.storey, cu, cv, hu, hv, row.y0, row.y1, yaw, long / 2, halfWall, w.length, side, null);
        }
      }
      tiles(plan, 'slab', row.storey, row.slab0, row.slab1);
      if (pick.panels && row.part1 - row.part0 >= MIN_PANEL_HEIGHT) {
        for (const q of plan.panels) add('partition', row.storey, (q.u0 + q.u1) / 2, (q.v0 + q.v1) / 2, (q.u1 - q.u0) / 2, (q.v1 - q.v0) / 2, row.part0, row.part1, frame.yaw, (q.u1 - q.u0) / 2, (q.v1 - q.v0) / 2, 0, 255, null);
      }
    }
    if (plan.rows.length) tiles(plan, 'roof', plan.rows[plan.rows.length - 1]!.storey, plan.roof0, plan.roof1);
  }
  return {
    frame,
    storeys: { ground: bandH, floors: bands - 1, floorHeight: bandH, parapet: 0, roof },
    bandStoreys: pick.per,
    cell: pick.cell,
    tower: bands >= 4,
    footprint: { x: mm((u0 + u1) / 2), z: mm((v0 + v1) / 2), w: mm(u1 - u0), d: mm(v1 - v0), h: roof },
    chunks,
    rule,
    wallLength: Float32Array.from(lengths),
    wallSide: Uint8Array.from(sides),
    pieces,
    over: chunks.length > max,
    bare: !pick.panels,
  };
}

/** The building's prisms from the decoded blockout (heights from prismBottom / prismTop, to the millimetre; rings from prismRings). */
export function blockoutPrisms(d: Pick<MiamiBlockout, 'buildingPrism' | 'prismBottom' | 'prismTop' | 'prismRing' | 'ringStart' | 'xz'>, b: number): PolyPrism[] {
  const out: PolyPrism[] = [];
  for (let p = d.buildingPrism[b] ?? 0; p < (d.buildingPrism[b + 1] ?? 0); p++) out.push({ bottom: mm(d.prismBottom[p]!), top: mm(d.prismTop[p]!), rings: prismRings(d, p) });
  return out;
}
