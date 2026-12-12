import { TICK_HZ } from './constants';
import type { Footprint } from './world/block';
import type { Storeys } from './world/kit-plan';

/**
 * A tower toppling (DESTRUCTION.md phase 5b): when the storey that fails is lopsided, the block above it doesn't drop
 * straight but tips over the weak side's foot like a felled tree, and lands on whatever is there. Everything here is a
 * pure function of the building, the failed storey, the direction and ticks since the start, so the server, the
 * clients and late joiners agree without sending the fall.
 */

/** Which way a block falls: toward +x, -x, +z or -z (buildings are axis-aligned, so falls snap to the axes). */
export type ToppleDir = 0 | 1 | 2 | 3;

/** A topple as the server decides it and sends it (topple-codec.ts). */
export interface Topple {
  /** Its building's index among the destructible buildings. */
  building: number;
  /** The storey that failed: it and everything above it fall. */
  storey: number;
  dir: ToppleDir;
  /** For the clients' wobble and debris. */
  seed: number;
  /** The tick it started to fall. */
  start: number;
  /** The angle it lands at (degrees from upright): where its top first meets the ground or another building. */
  stop: number;
}

/** A failing storey whose standing walls' centre sits more than this share of its half-width off centre topples. */
export const TOPPLE_OFFSET = 0.25;
/** The lean (rad) a block starts from: its weak side's foot has already crushed down a little. */
export const TOPPLE_LEAN = 0.1;
/** Gravity the fall uses (m/s²). */
const G = 9.81;
/** Substeps per tick of the fall's integration (it is integrated, the same way everywhere, not solved). */
const SUB = 4;
/** The fall never goes past this (degrees): a block hinged high up swings down past flat until its top meets the street. */
export const TOPPLE_MAX = 150;

/** Unit vector along a direction, in plan. */
export function toppleAxis(dir: ToppleDir): { ax: number; az: number } {
  return dir === 0 ? { ax: 1, az: 0 } : dir === 1 ? { ax: -1, az: 0 } : dir === 2 ? { ax: 0, az: 1 } : { ax: 0, az: -1 };
}

/**
 * The falling block in its own frame: `u` runs from the hinge along the fall, `v` across it. The hinge is the weak
 * side's foot at the failed storey's floor; the block is `width` deep (back from the hinge, against the fall), `height`
 * tall and spans `v0..v1` across.
 */
export interface ToppleBlock {
  dir: ToppleDir;
  /** The hinge's place in plan: x for a fall along x, z for one along z. */
  hinge: number;
  /** The hinge's height (the failed storey's floor). */
  y0: number;
  width: number;
  height: number;
  /** Across the fall, in world coordinates (z for a fall along x, x for one along z). */
  v0: number;
  v1: number;
}

/** A storey's floor height. */
export function storeyFloor(s: Storeys, storey: number): number {
  return storey === 0 ? 0 : s.ground + (storey - 1) * s.floorHeight;
}

export function toppleBlock(f: Footprint, s: Storeys, storey: number, dir: ToppleDir): ToppleBlock {
  const alongX = dir < 2;
  const sign = dir === 0 || dir === 2 ? 1 : -1;
  const y0 = storeyFloor(s, storey);
  return {
    dir,
    hinge: alongX ? f.x + (sign * f.w) / 2 : f.z + (sign * f.d) / 2,
    y0,
    width: alongX ? f.w : f.d,
    height: Math.max(1, f.h - y0),
    v0: alongX ? f.z - f.d / 2 : f.x - f.w / 2,
    v1: alongX ? f.z + f.d / 2 : f.x + f.w / 2,
  };
}

/** The block's four corners at angle `theta` (rad) in its (u, y) plane, y measured from the ground. */
export function toppleCorners(b: ToppleBlock, theta: number): [number, number][] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  // Turning toward +u sends a point (u, y) above the hinge to (u cos + y sin, y cos - u sin).
  const at = (u: number, y: number): [number, number] => [u * c + y * s, b.y0 + y * c - u * s];
  return [at(0, 0), at(-b.width, 0), at(-b.width, b.height), at(0, b.height)];
}

/** Something a falling block can land on: a building's box. */
export interface ToppleObstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  /** A destructible building well under the block: it smashes through this one (breaking it) instead of stopping on it. */
  soft?: boolean;
  /**
   * Its real outline, when it isn't its box: rings of [x, z] points in the block's coordinates (a Miami polygon
   * building's prisms in the toppler's frame, topple-obstacles.ts). What is in the block's way is then what of these
   * lies in the swath, not the box (an L or a turned neighbour's box covers ground the building doesn't).
   */
  outline?: readonly (readonly (readonly [number, number])[])[];
}

/** Whether a ring of [s, c] points holds a point (even-odd). */
function ringHolds(ring: readonly (readonly [number, number])[], s: number, c: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [si, ci] = ring[i]!;
    const [sj, cj] = ring[j]!;
    if (ci > c !== cj > c && s < ((sj - si) * (c - ci)) / (cj - ci) + si) inside = !inside;
  }
  return inside;
}

/** What is left of an outline in the swath in a box smaller than this (m²) isn't in the block's way (a corner's tip). */
const SWATH_MIN_AREA = 0.01;

/**
 * An outline's span along the fall: what of each ring lies in the swath strip (the block's across-span shrunk by 0.3 m
 * a side, beyond the hinge), and the nearest and furthest of it. Null when nothing is. Exact for any simple ring, an L
 * or a U included: the ends of what is left are on the ring's own edges inside the strip, or at the strip's two corners
 * by the hinge when the ring holds them.
 */
function outlineSpan(b: ToppleBlock, rings: readonly (readonly (readonly [number, number])[])[]): { u0: number; u1: number } | null {
  const alongX = b.dir < 2;
  const sign = b.dir === 0 || b.dir === 2 ? 1 : -1;
  const lo = b.v0 + 0.3;
  const hi = b.v1 - 0.3;
  const near = 0.05;
  if (hi <= lo) return null;
  let u0 = Infinity;
  let u1 = -Infinity;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    // (s, c): metres beyond the hinge along the fall, and across it.
    const at: [number, number][] = ring.map(([x, z]) => (alongX ? [sign * (x - b.hinge), z] : [sign * (z - b.hinge), x]));
    let [s0, s1, c0, c1] = [Infinity, -Infinity, Infinity, -Infinity];
    const take = (s: number, c: number): void => {
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
    };
    for (let i = 0; i < at.length; i++) {
      // Each edge cut to the strip (Liang-Barsky): what is left of it, both ends.
      const [ps, pc] = at[i]!;
      const [qs, qc] = at[(i + 1) % at.length]!;
      const ds = qs - ps;
      const dc = qc - pc;
      let t0 = 0;
      let t1 = 1;
      let out = false;
      for (const [p, q] of [[-dc, pc - lo], [dc, hi - pc], [-ds, ps - near]] as const) {
        if (p === 0) {
          if (q < 0) out = true;
        } else if (p < 0) t0 = Math.max(t0, q / p);
        else t1 = Math.min(t1, q / p);
      }
      if (out || t0 > t1) continue;
      take(ps + ds * t0, pc + dc * t0);
      take(ps + ds * t1, pc + dc * t1);
    }
    for (const c of [lo, hi]) if (ringHolds(at, near, c)) take(near, c);
    if (s0 > s1 || (s1 - s0) * (c1 - c0) < SWATH_MIN_AREA) continue;
    u0 = Math.min(u0, s0);
    u1 = Math.max(u1, s1);
  }
  if (u1 <= near) return null;
  return { u0: Math.max(u0, near), u1 };
}

/** Whether a convex quad (corners in order) and a box overlap in the (u, y) plane: separating axes. */
function quadMeetsBox(q: readonly [number, number][], u0: number, u1: number, y0: number, y1: number): boolean {
  const box: [number, number][] = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];
  const axes: [number, number][] = [[1, 0], [0, 1]];
  for (let i = 0; i < 2; i++) {
    const [ax, ay] = q[i]!;
    const [bx, by] = q[i + 1]!;
    axes.push([by - ay, ax - bx]);
  }
  for (const [nx, ny] of axes) {
    let qa = Infinity;
    let qb = -Infinity;
    for (const [x, y] of q) {
      const d = x * nx + y * ny;
      qa = Math.min(qa, d);
      qb = Math.max(qb, d);
    }
    let ba = Infinity;
    let bb = -Infinity;
    for (const [x, y] of box) {
      const d = x * nx + y * ny;
      ba = Math.min(ba, d);
      bb = Math.max(bb, d);
    }
    if (qb <= ba + 1e-6 || bb <= qa + 1e-6) return false;
  }
  return true;
}

/** An obstacle in the block's frame: its span along the fall from the hinge, or null when it isn't in the block's way. */
function obstacleSpan(b: ToppleBlock, o: ToppleObstacle): { u0: number; u1: number } | null {
  if (o.outline) return outlineSpan(b, o.outline);
  const alongX = b.dir < 2;
  const sign = b.dir === 0 || b.dir === 2 ? 1 : -1;
  const [a0, a1, c0, c1] = alongX ? [o.x0, o.x1, o.z0, o.z1] : [o.z0, o.z1, o.x0, o.x1];
  // Across: it has to overlap the block's span (a little inside, so a neighbour flush beside it isn't hit).
  if (c1 <= b.v0 + 0.3 || c0 >= b.v1 - 0.3) return null;
  const u0 = sign > 0 ? a0 - b.hinge : b.hinge - a1;
  const u1 = sign > 0 ? a1 - b.hinge : b.hinge - a0;
  // Only what stands out past the hinge (the building itself and its own stump are behind it).
  if (u1 <= 0.05) return null;
  return { u0: Math.max(u0, 0.05), u1 };
}

/** An obstacle's span along a block's fall (metres from the hinge), or null when it isn't in the block's way: what `toppleStop` tests. */
export function toppleSpan(b: ToppleBlock, o: ToppleObstacle): { u0: number; u1: number } | null {
  return obstacleSpan(b, o);
}

/**
 * The angle (whole degrees) the block lands at: the first where it meets the ground or a hard obstacle, stepping a
 * degree at a time. Also which obstacle (index), or -1 for the ground, and the soft obstacles it smashed through on the
 * way with the angle it first met each.
 */
export function toppleStop(b: ToppleBlock, obstacles: readonly ToppleObstacle[]): { stop: number; hit: number; through: { index: number; deg: number }[] } {
  const spans = obstacles.map((o) => obstacleSpan(b, o));
  const through: { index: number; deg: number }[] = [];
  const met = new Set<number>();
  for (let deg = 1; deg <= TOPPLE_MAX; deg++) {
    const q = toppleCorners(b, (deg * Math.PI) / 180);
    for (let i = 0; i < spans.length; i++) {
      const s = spans[i];
      if (!s || met.has(i) || !quadMeetsBox(q, s.u0, s.u1, -1, obstacles[i]!.top)) continue;
      if (!obstacles[i]!.soft) return { stop: deg, hit: i, through };
      met.add(i);
      through.push({ index: i, deg });
    }
    // (Its top meeting the street: the hinge's own corner stands on it from the start.)
    if (q[2]![1] <= 0.01 || q[3]![1] <= 0.01) return { stop: deg, hit: -1, through };
  }
  return { stop: TOPPLE_MAX, hit: -1, through };
}

/** An obstacle is soft (smashed through) when it stands under this share of the falling block's height above the street. */
export const TOPPLE_SOFT = 0.6;

/**
 * The block's angle (rad) `ticks` after it starts to fall, never past `stop` (degrees): a felled tree, θ'' = 3g/2L sin θ,
 * from TOPPLE_LEAN at rest.
 */
export function toppleAngle(height: number, ticks: number, stop: number): number {
  const end = (stop * Math.PI) / 180;
  const k = (3 * G) / (2 * height);
  const dt = 1 / (TICK_HZ * SUB);
  let theta = TOPPLE_LEAN;
  let w = 0;
  const steps = Math.max(0, ticks) * SUB;
  for (let i = 0; i < steps && theta < end; i++) {
    w += k * Math.sin(theta) * dt;
    theta += w * dt;
  }
  return Math.min(theta, end);
}

/** Ticks from the start until the block lands at `stop` (degrees). */
export function toppleLandTicks(height: number, stop: number): number {
  const end = (stop * Math.PI) / 180;
  const k = (3 * G) / (2 * height);
  const dt = 1 / (TICK_HZ * SUB);
  let theta = TOPPLE_LEAN;
  let w = 0;
  let i = 0;
  // (A safety cap: no fall takes more than 20 s.)
  while (theta < end && i < TICK_HZ * SUB * 20) {
    w += k * Math.sin(theta) * dt;
    theta += w * dt;
    i++;
  }
  return Math.ceil(i / SUB);
}

/** Points along the landed block's middle and the radius round each: what it breaks and crushes where it lands (world). */
export function toppleLanding(b: ToppleBlock, stop: number): { x: number; y: number; z: number; r: number }[] {
  const q = toppleCorners(b, (stop * Math.PI) / 180);
  const { ax, az } = toppleAxis(b.dir);
  const v = (b.v0 + b.v1) / 2;
  const half = (b.v1 - b.v0) / 2;
  const r = Math.min(b.width, b.v1 - b.v0) / 2;
  // From the middle of the hinge's face to the middle of the top's face, through the block's middle.
  const [bu, by] = [(q[0]![0] + q[1]![0]) / 2, (q[0]![1] + q[1]![1]) / 2];
  const [tu, ty] = [(q[2]![0] + q[3]![0]) / 2, (q[2]![1] + q[3]![1]) / 2];
  const len = Math.hypot(tu - bu, ty - by);
  const out: { x: number; y: number; z: number; r: number }[] = [];
  const n = Math.max(1, Math.ceil(len / Math.max(2, r)));
  // Across a wide block, a row of points either side as well, so its whole face lands.
  const rows = half > r * 1.5 ? [-half + r, 0, half - r] : [0];
  for (let i = 0; i <= n; i++) {
    const u = bu + ((tu - bu) * i) / n;
    const y = Math.max(0, by + ((ty - by) * i) / n);
    for (const dv of rows) {
      const along = b.hinge + (ax + az) * u;
      out.push(ax !== 0 ? { x: along, y, z: v + dv, r } : { x: v + dv, y, z: along, r });
    }
  }
  return out;
}

/** The debris field a topple leaves along the line it fell, as a mound (destruction.ts Mound) on the ground. */
export interface ToppleField {
  x: number;
  z: number;
  hx: number;
  hz: number;
  h: number;
  spread: number;
}

/** A field this tall at most (m), however much fell into it, and no lower than this when it makes one at all. */
const FIELD_CAP = 4;
const FIELD_MIN = 1;
/** How much of the block's volume ends up in the heap (the rest is air and dust). */
const FIELD_PACK = 0.25;
const FIELD_SLOPE = 1.5;

/**
 * The field: from the hinge's face (or the footprint's middle, when the whole tower went) out to where the block's top
 * came down, across the building's width. Steps of 20 cm, like the mounds, so it rebuilds only when it really changes.
 */
export function toppleField(b: ToppleBlock, stop: number): ToppleField {
  const q = toppleCorners(b, (stop * Math.PI) / 180);
  const reach = Math.max(4, Math.max(q[2]![0], q[3]![0]));
  const start = b.y0 < 0.5 ? -b.width / 2 : 0.4;
  const len = reach - start;
  const across = b.v1 - b.v0;
  const step = (n: number): number => Math.floor(n / 0.2) * 0.2;
  const h = Math.max(FIELD_MIN, Math.min(FIELD_CAP, step((FIELD_PACK * b.width * b.height) / len)));
  const spread = h * FIELD_SLOPE;
  const { ax, az } = toppleAxis(b.dir);
  const mid = b.hinge + (ax + az) * (start + len / 2);
  const v = (b.v0 + b.v1) / 2;
  const halfLen = Math.max(0.5, len / 2 - spread / 2);
  const halfAcross = Math.max(0.5, across / 2 - 0.4 - spread / 2);
  const r = (n: number): number => Math.round(n * 100) / 100;
  return ax !== 0 ? { x: r(mid), z: r(v), hx: r(halfLen), hz: r(halfAcross), h: r(h), spread: r(spread) } : { x: r(v), z: r(mid), hx: r(halfAcross), hz: r(halfLen), h: r(h), spread: r(spread) };
}

/** Where a point of the block (world, as it stood) is once the block has turned to `theta` (rad) about its hinge. */
export function toppleMove(b: ToppleBlock, theta: number, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const { ax, az } = toppleAxis(b.dir);
  // Along the fall from the hinge, and up from it.
  const u = ax !== 0 ? (x - b.hinge) * ax : (z - b.hinge) * az;
  const h = y - b.y0;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const u2 = u * c + h * s;
  const y2 = b.y0 + h * c - u * s;
  return ax !== 0 ? { x: b.hinge + u2 * ax, y: y2, z } : { x, y: y2, z: b.hinge + u2 * az };
}
