/**
 * Viaducts: roads on structure that follow any plan curve and any height profile, and can pass over or under one
 * another (the Isla Larga highway, its ramps and the airport spur; docs/PLAN.md). Unlike the bay's bascule bridges
 * (bridge.ts), which run straight along a land, a viaduct is a centreline sampled every few metres with a road height
 * at each sample, so a loop ramp and a 4.5 km grade are the same data.
 *
 * Everything here is pure: the server, the client's prediction and the renderer share one deck. Several roads can stand
 * at one (x, z) at different heights, so a query takes a reference height (the car's own) and answers the highest road
 * at or a step above it: a car on a ramp under the highway stays on the ramp, a car on the highway stays up there.
 */

/** Plan spacing of a viaduct's samples (m): fine enough that a 60 m loop reads as a curve to the wheels. */
export const VIADUCT_STEP = 4;
/**
 * How far over the reference height a road may be and still be the one under the wheels (m): a car climbing a ramp
 * at speed rises a fraction of this in a tick, and the lowest road over another clears it by several metres.
 */
export const LEVEL_STEP = 1.5;
/** Barrier height over the road (m): a concrete parapet with a rail, as on the bascule bridges. */
export const VIADUCT_BARRIER = 1.1;
/** A barrier's thickness (m), standing inside the road width's edge. */
export const VIADUCT_BARRIER_WIDTH = 0.45;

export interface ViaductPoint {
  x: number;
  z: number;
  /** Road height at the centreline. */
  h: number;
}

/** A stretch of one side that has no barrier (where a ramp leaves or joins), from s0 to s1 along the viaduct. */
export interface BarrierGap {
  side: -1 | 1;
  s0: number;
  s1: number;
}

export interface Viaduct {
  id: string;
  /** The centreline, VIADUCT_STEP apart (the last gap may be shorter). */
  points: readonly ViaductPoint[];
  /** Cumulative plan distance at each point. */
  s: readonly number[];
  /** Road width between the barriers' outer faces (m). */
  width: number;
  /** Depth of the structure under the road (m): its soffit is what passes under it must clear. */
  depth: number;
  /** Barrier gaps; side -1 is the left of the direction of travel along the points, 1 the right. */
  gaps: readonly BarrierGap[];
  /** Whether the ends have barriers across them (a dead end); joined ends don't. */
  closed?: boolean;
  /**
   * A barrier widened outward past the road's edge by `width` (m) on `side`: a twin carriageway's median, where the two
   * decks' barriers are drawn as one closed median barrier and someone standing on it mustn't drop through the gap.
   * The road's surface reaches across it too (at the road's height), so a tumbling car's corner over the median finds
   * the deck, not the sea under the gap.
   */
  backing?: { side: -1 | 1; width: number };
  /** A tunnel's bore (world/mudshark-tunnel.ts): under the ground and the sea, with no piers and nothing to sail under. */
  tunnel?: true;
}

/** A road under the wheels: which viaduct, where along it, its height and the slope along it. */
export interface ViaductSurface {
  viaduct: number;
  /** Index of the segment (points[seg] to points[seg + 1]) and how far along it, 0..1. */
  seg: number;
  t: number;
  /** Plan distance along the viaduct. */
  along: number;
  /** Road height. */
  h: number;
  /** Rise per metre along the direction of the points. */
  grade: number;
  /** Unit plan direction of the points there. */
  dx: number;
  dz: number;
  /** Signed distance right of the centreline (m). */
  lateral: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Plan paths

/** A plan path piece: a straight run, or an arc turning right (positive) or left (negative) by `turn` radians. */
export type PathPiece = { line: number } | { radius: number; turn: number } | { to: [number, number] };

/**
 * Samples a plan path from (x, z) heading `heading` (rad: 0 is +x, positive turns toward +z, i.e. clockwise seen from
 * above with north up) through its pieces, every VIADUCT_STEP metres or less. `to` runs straight to a point.
 */
export function planPath(x: number, z: number, heading: number, pieces: readonly PathPiece[]): { x: number; z: number; heading: number }[] {
  const out = [{ x, z, heading }];
  let [cx, cz, hd] = [x, z, heading];
  for (const p of pieces) {
    if ('to' in p) {
      const [tx, tz] = p.to;
      const len = Math.hypot(tx - cx, tz - cz);
      hd = Math.atan2(tz - cz, tx - cx);
      const n = Math.max(1, Math.ceil(len / VIADUCT_STEP));
      for (let i = 1; i <= n; i++) out.push({ x: cx + ((tx - cx) * i) / n, z: cz + ((tz - cz) * i) / n, heading: hd });
      [cx, cz] = [tx, tz];
    } else if ('line' in p) {
      const n = Math.max(1, Math.ceil(p.line / VIADUCT_STEP));
      const [ux, uz] = [Math.cos(hd), Math.sin(hd)];
      for (let i = 1; i <= n; i++) out.push({ x: cx + (ux * p.line * i) / n, z: cz + (uz * p.line * i) / n, heading: hd });
      [cx, cz] = [cx + ux * p.line, cz + uz * p.line];
    } else {
      const len = Math.abs(p.turn) * p.radius;
      const n = Math.max(1, Math.ceil(len / VIADUCT_STEP));
      const side = Math.sign(p.turn);
      // The arc's centre is a radius to the turning side (right of heading is heading + 90 degrees).
      const [ox, oz] = [cx + Math.cos(hd + (side * Math.PI) / 2) * p.radius, cz + Math.sin(hd + (side * Math.PI) / 2) * p.radius];
      const a0 = Math.atan2(cz - oz, cx - ox);
      for (let i = 1; i <= n; i++) {
        const a = a0 + (p.turn * i) / n;
        out.push({ x: ox + Math.cos(a) * p.radius, z: oz + Math.sin(a) * p.radius, heading: hd + (p.turn * i) / n });
      }
      hd += p.turn;
      [cx, cz] = [out[out.length - 1]!.x, out[out.length - 1]!.z];
    }
  }
  // Drop zero-length steps where pieces meet.
  return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1]!.x, p.z - out[i - 1]!.z) > 1e-6);
}

// ---------------------------------------------------------------------------------------------------------------
// Height profiles

/**
 * A road profile through points of intersection (distance along, height), with a parabolic vertical curve of at least
 * `radius` metres at each change of grade (shortened to fit half of each neighbouring tangent). Under a car at speed v
 * a curve of radius R pushes v²/R: 8 km keeps 89 m/s under 0.1 g.
 */
export function verticalProfile(pvis: readonly (readonly [number, number])[], radius: number): (s: number) => number {
  const n = pvis.length;
  const grades = pvis.slice(1).map(([s, h], i) => (h - pvis[i]![1]) / (s - pvis[i]![0]));
  // Each interior point's curve: half length L/2 = R |g2 - g1| / 2, at most half of each tangent beside it.
  const half = pvis.map(([s], i) => {
    if (i === 0 || i === n - 1) return 0;
    const want = (radius * Math.abs(grades[i]! - grades[i - 1]!)) / 2;
    return Math.min(want, (s - pvis[i - 1]![0]) / 2, (pvis[i + 1]![0] - s) / 2);
  });
  return (s: number): number => {
    if (s <= pvis[0]![0]) return pvis[0]![1];
    if (s >= pvis[n - 1]![0]) return pvis[n - 1]![1];
    // Inside a vertical curve?
    for (let i = 1; i < n - 1; i++) {
      const [si, hi] = pvis[i]!;
      const L = half[i]!;
      if (L > 0 && s > si - L && s < si + L) {
        const [g1, g2] = [grades[i - 1]!, grades[i]!];
        const u = s - (si - L);
        return hi - g1 * L + g1 * u + ((g2 - g1) * u * u) / (4 * L);
      }
    }
    // On a tangent.
    let i = 0;
    while (i < n - 2 && s > pvis[i + 1]![0]) i++;
    return pvis[i]![1] + grades[i]! * (s - pvis[i]![0]);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Building and querying

export interface ViaductSpec {
  id: string;
  path: readonly { x: number; z: number }[];
  /** Road height from the distance along the path and the plan position. */
  height: (s: number, x: number, z: number) => number;
  width: number;
  depth: number;
  gaps?: readonly BarrierGap[];
  closed?: boolean;
  backing?: { side: -1 | 1; width: number };
  /**
   * The distance along at each path point, when it isn't the path's own (a road moved sideways off the line its data
   * is measured along keeps that line's distances): rising, and within a fraction of a percent of the plan distances.
   */
  along?: readonly number[];
}

export function buildViaduct(spec: ViaductSpec): Viaduct {
  const s: number[] = [];
  let run = 0;
  const points = spec.path.map((p, i) => {
    if (i > 0) run += Math.hypot(p.x - spec.path[i - 1]!.x, p.z - spec.path[i - 1]!.z);
    if (spec.along) run = spec.along[i]!;
    s.push(run);
    return { x: p.x, z: p.z, h: spec.height(run, p.x, p.z) };
  });
  return { id: spec.id, points, s, width: spec.width, depth: spec.depth, gaps: spec.gaps ?? [], ...(spec.closed ? { closed: true } : {}), ...(spec.backing ? { backing: spec.backing } : {}) };
}

/** The index's cell size (m). */
const CELL = 16;

/**
 * The viaducts of a world, indexed for the per-tick question "what road is under this wheel": a grid of the segments
 * near each cell, so a query reads a handful of segments wherever it is.
 */
export class ViaductIndex {
  private readonly cells = new Map<number, number[]>();
  /** The cells' extent: a query outside it (the whole city, most of the time) needn't hash its cell at all. */
  private c0 = Infinity;
  private c1 = -Infinity;
  private r0 = Infinity;
  private r1 = -Infinity;
  /**
   * Each viaduct's segments worked out once (per segment: direction dx dz, plan length, and the start and end cut
   * planes' normals), so the per-tick query is arithmetic only and allocates nothing until it finds a road.
   */
  private readonly geometry: Float64Array[];

  constructor(readonly viaducts: readonly Viaduct[]) {
    this.geometry = viaducts.map(segmentGeometry);
    viaducts.forEach((v, vi) => {
      const pad = v.width / 2 + (v.backing?.width ?? 0) + 1;
      for (let i = 0; i + 1 < v.points.length; i++) {
        const [a, b] = [v.points[i]!, v.points[i + 1]!];
        const c0 = Math.floor((Math.min(a.x, b.x) - pad) / CELL);
        const c1 = Math.floor((Math.max(a.x, b.x) + pad) / CELL);
        const r0 = Math.floor((Math.min(a.z, b.z) - pad) / CELL);
        const r1 = Math.floor((Math.max(a.z, b.z) + pad) / CELL);
        this.c0 = Math.min(this.c0, c0);
        this.c1 = Math.max(this.c1, c1);
        this.r0 = Math.min(this.r0, r0);
        this.r1 = Math.max(this.r1, r1);
        for (let c = c0; c <= c1; c++)
          for (let r = r0; r <= r1; r++) {
            const key = cellKey(c, r);
            let list = this.cells.get(key);
            if (!list) this.cells.set(key, (list = []));
            list.push(vi * 65536 + i);
          }
      }
    });
  }

  /** The segments listed for (x, z)'s cell, if any. */
  private listAt(x: number, z: number): number[] | undefined {
    const c = Math.floor(x / CELL);
    const r = Math.floor(z / CELL);
    if (c < this.c0 || c > this.c1 || r < this.r0 || r > this.r1) return undefined;
    return this.cells.get(cellKey(c, r));
  }

  get empty(): boolean {
    return this.viaducts.length === 0;
  }

  /** Every road at (x, z), whatever its height. */
  surfacesAt(x: number, z: number): ViaductSurface[] {
    const list = this.listAt(x, z);
    if (!list) return [];
    const out: ViaductSurface[] = [];
    for (const code of list) {
      const vi = Math.floor(code / 65536);
      const seg = code % 65536;
      const s = segmentSurface(this.viaducts[vi]!, this.geometry[vi]!, vi, seg, x, z);
      if (s) out.push(s);
    }
    return out;
  }

  /**
   * The road under something at height `ref` at (x, z): the highest whose surface is at most LEVEL_STEP over `ref`.
   * Infinity (the default) asks for the topmost road there. Undefined where no viaduct is.
   */
  surfaceAt(x: number, z: number, ref = Infinity): ViaductSurface | undefined {
    const list = this.listAt(x, z);
    if (!list) return undefined;
    let best: ViaductSurface | undefined;
    for (const code of list) {
      const vi = Math.floor(code / 65536);
      const seg = code % 65536;
      const s = segmentSurface(this.viaducts[vi]!, this.geometry[vi]!, vi, seg, x, z);
      if (!s || s.h > ref + LEVEL_STEP) continue;
      if (!best || s.h > best.h) best = s;
    }
    return best;
  }
}

const cellKey = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);

/** Floats per segment in {@link segmentGeometry}: dx, dz, len, start plane (sx, sz), end plane (fx, fz). */
const GEO = 7;

/**
 * A viaduct's segments for {@link segmentSurface}: each one's direction and plan length, and the planes square to the
 * path at each end (bisecting the corner with the neighbours, so consecutive segments tile a curve without gaps; on
 * the first or last segment the road stops square at the end point). A zero-length segment has len 0.
 */
function segmentGeometry(v: Viaduct): Float64Array {
  const n = Math.max(0, v.points.length - 1);
  const dirs = new Float64Array(n * 2);
  const out = new Float64Array(n * GEO);
  for (let i = 0; i < n; i++) {
    const a = v.points[i]!;
    const b = v.points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const l = len || 1;
    dirs[i * 2] = (b.x - a.x) / l;
    dirs[i * 2 + 1] = (b.z - a.z) / l;
    out[i * GEO + 2] = len;
  }
  for (let i = 0; i < n; i++) {
    const len = out[i * GEO + 2]!;
    const dx = len < 1e-9 ? 0 : dirs[i * 2]!;
    const dz = len < 1e-9 ? 0 : dirs[i * 2 + 1]!;
    const [px, pz] = i > 0 ? [dirs[(i - 1) * 2]!, dirs[(i - 1) * 2 + 1]!] : [dx, dz];
    const [nx, nz] = i + 1 < n ? [dirs[(i + 1) * 2]!, dirs[(i + 1) * 2 + 1]!] : [dx, dz];
    out.set([dx, dz, len, dx + px, dz + pz, dx + nx, dz + nz], i * GEO);
  }
  return out;
}

/**
 * Where (x, z) falls on segment `seg`, if it's on the road there: inside the width, and between the planes square to
 * the path at each end (see {@link segmentGeometry}).
 */
function segmentSurface(v: Viaduct, geo: Float64Array, vi: number, seg: number, x: number, z: number): ViaductSurface | undefined {
  const o = seg * GEO;
  const len = geo[o + 2]!;
  if (len < 1e-9) return undefined;
  const a = v.points[seg]!;
  const ax = x - a.x;
  const az = z - a.z;
  const startSide = ax * geo[o + 3]! + az * geo[o + 4]!;
  if (startSide < 0 || (startSide === 0 && seg > 0)) return undefined;
  const b = v.points[seg + 1]!;
  if ((x - b.x) * geo[o + 5]! + (z - b.z) * geo[o + 6]! > 0) return undefined;
  const dx = geo[o]!;
  const dz = geo[o + 1]!;
  const lateral = ax * -dz + az * dx;
  // A backed (median) side reaches across its half of the gap to the twin deck: no hole between them to fall into.
  const reach = v.backing && Math.sign(lateral) === v.backing.side ? v.width / 2 + v.backing.width : v.width / 2;
  if (Math.abs(lateral) > reach) return undefined;
  const t = Math.max(0, Math.min(1, (ax * dx + az * dz) / len));
  const grade = (b.h - a.h) / len;
  return { viaduct: vi, seg, t, along: v.s[seg]! + t * (v.s[seg + 1]! - v.s[seg]!), h: a.h + (b.h - a.h) * t, grade, dx, dz, lateral };
}

/** A position on a viaduct's centreline (or `offset` right of it) at plan distance `along`, with its heading. */
export function viaductPose(v: Viaduct, along: number, offset = 0): { x: number; z: number; h: number; dx: number; dz: number } {
  const n = v.points.length;
  let i = 0;
  let hi = n - 1;
  // Binary search for the segment.
  while (hi - i > 1) {
    const mid = (i + hi) >> 1;
    if (v.s[mid]! <= along) i = mid;
    else hi = mid;
  }
  const a = v.points[i]!;
  const b = v.points[Math.min(i + 1, n - 1)]!;
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  // By distance along (`s`, which a path built with `along` keeps apart from the plan's own length).
  const t = Math.max(0, Math.min(1, (along - v.s[i]!) / (v.s[Math.min(i + 1, n - 1)]! - v.s[i]! || 1)));
  const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
  return { x: a.x + (b.x - a.x) * t - dz * offset, z: a.z + (b.z - a.z) * t + dx * offset, h: a.h + (b.h - a.h) * t, dx, dz };
}

/** Whether side `side` of viaduct `v` has a barrier at `along`. */
export const hasBarrier = (v: Viaduct, side: -1 | 1, along: number): boolean => !v.gaps.some((g) => g.side === side && along > g.s0 && along < g.s1);

/**
 * Straight runs of a viaduct to stand colliders on: consecutive segments merged while the plan heading turns less than
 * `maxTurn` and the road stays within `tolerance` of the run's straight line, so a straight grade is a few long pieces
 * and a loop many short ones. Each run is points[i0]..points[i1].
 */
export function viaductRuns(v: Viaduct, maxTurn = 0.02, tolerance = 0.04): { i0: number; i1: number }[] {
  const runs: { i0: number; i1: number }[] = [];
  let i0 = 0;
  const fits = (a: number, b: number): boolean => {
    const [p, q] = [v.points[a]!, v.points[b]!];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len < 1e-9) return true;
    const [dx, dz] = [(q.x - p.x) / len, (q.z - p.z) / len];
    for (let k = a + 1; k < b; k++) {
      const m = v.points[k]!;
      const along = (m.x - p.x) * dx + (m.z - p.z) * dz;
      const off = Math.abs((m.x - p.x) * -dz + (m.z - p.z) * dx);
      const dh = Math.abs(p.h + ((q.h - p.h) * along) / len - m.h);
      if (off > tolerance || dh > tolerance) return false;
      const [ux, uz] = [v.points[k + 1]!.x - m.x, v.points[k + 1]!.z - m.z];
      if (Math.abs(Math.atan2(ux * dz - uz * dx, ux * dx + uz * dz)) > maxTurn) return false;
    }
    return true;
  };
  for (let i = 1; i < v.points.length; i++) {
    if (i - i0 > 1 && !fits(i0, i)) {
      runs.push({ i0, i1: i - 1 });
      i0 = i - 1;
    }
  }
  runs.push({ i0, i1: v.points.length - 1 });
  return runs;
}

/**
 * A car's lean on a viaduct's road heading `yaw` (forward (-sin, -cos), right (cos, -sin)): nose-up pitch from the grade
 * along its heading, right-side-up roll from the grade across it.
 */
export function viaductTilt(s: ViaductSurface, yaw: number): { pitch: number; roll: number } {
  const along = -Math.sin(yaw) * s.dx - Math.cos(yaw) * s.dz;
  const across = Math.cos(yaw) * s.dx - Math.sin(yaw) * s.dz;
  return { pitch: Math.atan(s.grade * along), roll: Math.atan(s.grade * across) };
}
