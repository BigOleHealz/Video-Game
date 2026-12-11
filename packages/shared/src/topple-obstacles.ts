import { footprintPoint, frameToWorld, POLY_INDEX, worldToFrame, type DestructibleBuilding, type Destruction } from './destruction';
import { toppleAxis, toppleBlock, toppleCorners, toppleLanding, toppleMove, type ToppleBlock, type ToppleDir, type ToppleObstacle } from './topple';
import type { Footprint } from './world/block';

/**
 * What a toppling block (destructible building `self`) can land on: every other building's box, as tall as it stands
 * now (a destructible one's standing pieces), a destructible one lower than `soft` (m) smashed through instead.
 * `owners`: each obstacle's destructible building index, or -1. The server's (topples.ts), and the client's debug break.
 *
 * A Miami polygon building topples in its own frame (toppleBlockOf), so its obstacles are in that frame: the polygon
 * source's buildings round it (within its height plus its footprint's reach), each with its real outline there
 * (`outline`: its prisms' outer rings, so only what of it lies in the swath is in the way; its box is given too), as
 * tall as its standing chunks if it is cut, else its roof top; `soft` when it may be destroyed
 * and stands lower than `soft`; `owners` its building index (POLY_INDEX + its blockout index) whether or not it is cut
 * yet (breaking at the landing spots through `Destruction.near` cuts it), -1 for one that may not be destroyed.
 * `buildings` (the layout's) are not looked at for a polygon toppler.
 */
export function toppleObstacles(d: Destruction, buildings: readonly Footprint[], self: number, soft: number): { obstacles: ToppleObstacle[]; owners: number[] } {
  const me = d.building(self)!;
  if (me.poly) return polyObstacles(d, me, soft);
  const own = me.footprint.id;
  const tops = new Map<string, { top: number; index: number }>();
  for (const b of d.loadedBuildings()) {
    if (b.index === self) continue;
    let top = 0;
    for (let id = b.first; id < b.first + b.count; id++) {
      if (!d.isAlive(id)) continue;
      const c = d.chunk(id)!;
      top = Math.max(top, c.y + c.hy);
    }
    tops.set(b.footprint.id, { top, index: b.index });
  }
  const obstacles: ToppleObstacle[] = [];
  const owners: number[] = [];
  for (const f of buildings) {
    if (f.id === own) continue;
    const known = tops.get(f.id);
    const top = known?.top ?? f.h;
    if (top < 0.5) continue;
    obstacles.push({ x0: f.x - f.w / 2, x1: f.x + f.w / 2, z0: f.z - f.d / 2, z1: f.z + f.d / 2, top, ...(known && top < soft && { soft: true }) });
    owners.push(known?.index ?? -1);
  }
  return { obstacles, owners };
}

/** A polygon toppler's obstacles: the source's buildings round it, as boxes in its frame (x is u, z is v). */
function polyObstacles(d: Destruction, me: DestructibleBuilding, soft: number): { obstacles: ToppleObstacle[]; owners: number[] } {
  const obstacles: ToppleObstacle[] = [];
  const owners: number[] = [];
  const source = d.polys;
  const frame = me.poly!.frame;
  if (!source) return { obstacles, owners };
  const f = me.footprint;
  const centre = frameToWorld(frame, f.x, f.z);
  for (const b of source.near(centre.x, centre.z, f.h + Math.hypot(f.w, f.d) / 2, true)) {
    if (b === me.poly!.b) continue;
    const cut = d.building(POLY_INDEX + b);
    let top = cut ? 0 : source.top[b]!;
    if (cut) {
      for (let id = cut.first; id < cut.first + cut.count; id++) {
        if (!d.isAlive(id)) continue;
        const c = d.chunk(id)!;
        top = Math.max(top, c.y + c.hy);
      }
    }
    if (top < 0.5) continue;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    const outline: [number, number][][] = [];
    for (const prism of source.prisms(b)) {
      const ring: [number, number][] = [];
      for (const [x, z] of prism.rings[0] ?? []) {
        const p = worldToFrame(frame, x, z);
        ring.push([p.x, p.z]);
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        z0 = Math.min(z0, p.z);
        z1 = Math.max(z1, p.z);
      }
      if (ring.length >= 3) outline.push(ring);
    }
    if (x0 > x1) continue;
    const breakable = source.destructible[b] === 1;
    obstacles.push({ x0, x1, z0, z1, top, outline, ...(breakable && top < soft && { soft: true }) });
    owners.push(breakable ? POLY_INDEX + b : -1);
  }
  return { obstacles, owners };
}

/**
 * The block of a building's topple (toppleBlock), in the coordinates of its `footprint`: the world for a kit building,
 * **its own frame for a Miami polygon building** (the hinge and `v0..v1` are u or v there). What `toppleStop`,
 * `toppleAngle`, `toppleLandTicks` and `toppleField` take as it is; use `toppleSpots`, `toppleHinge` and `toppleMoveOf`
 * for anything in the world.
 */
export function toppleBlockOf(b: DestructibleBuilding, storey: number, dir: ToppleDir): ToppleBlock {
  return toppleBlock(b.footprint, b.plan.storeys, storey, dir);
}

/** Where a building's landed block breaks and crushes (toppleLanding), in the world: a polygon building's spots turned out of its frame. */
export function toppleSpots(b: DestructibleBuilding, block: ToppleBlock, stop: number): { x: number; y: number; z: number; r: number }[] {
  const spots = toppleLanding(block, stop);
  const frame = b.poly?.frame;
  if (!frame) return spots;
  return spots.map((s) => ({ ...frameToWorld(frame, s.x, s.z), y: s.y, r: s.r }));
}

/**
 * A building's falling block in the world: the middle of its hinge line (x, y, z: the weak side's foot at the failed
 * storey's floor), the way it falls as a unit vector in plan (ax, az), and the turn of the frame it falls in (`yaw`, 0
 * for a kit building). The block turns by `toppleAngle` about the horizontal axis through the hinge at right angles to
 * the fall, (az, 0, -ax), right-handed: a group at the hinge with that rotation carries the block's pieces over.
 */
export function toppleHinge(b: DestructibleBuilding, block: ToppleBlock): { x: number; y: number; z: number; ax: number; az: number; yaw: number } {
  const { ax, az } = toppleAxis(block.dir);
  const mid = (block.v0 + block.v1) / 2;
  const [u, v] = ax !== 0 ? [block.hinge, mid] : [mid, block.hinge];
  const frame = b.poly?.frame;
  if (!frame) return { x: u, y: block.y0, z: v, ax, az, yaw: 0 };
  // The frame's u axis is world (cos, -sin) and its v axis (sin, cos).
  return { ...frameToWorld(frame, u, v), y: block.y0, ax: ax * frame.cos + az * frame.sin, az: -ax * frame.sin + az * frame.cos, yaw: frame.yaw };
}

/** Where a WORLD point of a building's block (as it stood) is once the block has turned to `theta` (toppleMove, through a polygon building's frame). */
export function toppleMoveOf(b: DestructibleBuilding, block: ToppleBlock, theta: number, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const frame = b.poly?.frame;
  if (!frame) return toppleMove(block, theta, x, y, z);
  const p = worldToFrame(frame, x, z);
  const moved = toppleMove(block, theta, p.x, y, p.z);
  return { ...frameToWorld(frame, moved.x, moved.z), y: moved.y };
}

/** A point of the world in a block's own terms: metres beyond its hinge along the fall (`s`) and its place across it (`c`, as `v0..v1`). */
function inSwath(b: DestructibleBuilding, block: ToppleBlock, x: number, z: number): { s: number; c: number } {
  const p = footprintPoint(b, x, z);
  const sign = block.dir === 0 || block.dir === 2 ? 1 : -1;
  return block.dir < 2 ? { s: sign * (p.x - block.hinge), c: p.z } : { s: sign * (p.z - block.hinge), c: p.x };
}

/** A chunk within this (m) of the block is broken by it, or within its own largest half extent if that is less. */
const TOPPLE_BREAK_PAD = 1.75;

/**
 * The standing chunks of building `target` (its index) that the block of `b`'s topple has reached once it has turned
 * to `deg` degrees: those whose middle lies across the swath's whole width (`v0..v1`, no further: a neighbour flush
 * beside the swath is not touched), beyond the hinge, and inside the turned block (or within a chunk's own reach of
 * it, so a roof the block's face has only just come down on breaks). In id order. Cuts `target` if it is a polygon
 * building that isn't cut yet. The landing and smash-through of a **polygon** toppler (the server's topples.ts and the
 * client's debug break): a kit toppler keeps `toppleLanding`'s spots.
 */
export function toppleBreaks(d: Destruction, b: DestructibleBuilding, block: ToppleBlock, deg: number, target: number): number[] {
  const t = d.ensureBuilding(target);
  if (!t || t.index === b.index) return [];
  const theta = (deg * Math.PI) / 180;
  const sin = Math.sin(theta);
  const cos = Math.cos(theta);
  const out: number[] = [];
  for (let id = t.first; id < t.first + t.count; id++) {
    if (!d.isAlive(id)) continue;
    const c = d.chunk(id)!;
    const at = inSwath(b, block, c.x, c.z);
    if (at.c < block.v0 || at.c > block.v1 || at.s <= 0) continue;
    // In the turned block's own axes from the hinge: up its height (h) and back through its depth (w).
    const y = c.y - block.y0;
    const h = at.s * sin + y * cos;
    const w = -at.s * cos + y * sin;
    const off = Math.hypot(Math.max(0, -h, h - block.height), Math.max(0, -w, w - block.width));
    if (off <= Math.min(TOPPLE_BREAK_PAD, Math.max(c.hx, c.hy, c.hz))) out.push(id);
  }
  return out;
}

/**
 * Whether a world point is under a landed block (`stop` degrees), for the crush: within `reach` of the block's shadow
 * in plan (the swath's whole width, from the block's rearmost corner to its furthest) and no more than 3 m under its
 * underside there or 2 m over its top. For a **polygon** toppler; a kit toppler's crush is `toppleLanding`'s spots.
 */
export function toppleUnder(b: DestructibleBuilding, block: ToppleBlock, stop: number): (x: number, y: number, z: number, reach: number) => boolean {
  const q = toppleCorners(block, (stop * Math.PI) / 180);
  const s0 = Math.min(...q.map((p) => p[0]));
  const s1 = Math.max(...q.map((p) => p[0]));
  return (x, y, z, reach) => {
    const at = inSwath(b, block, x, z);
    if (at.c < block.v0 - reach || at.c > block.v1 + reach || at.s < s0 - reach || at.s > s1 + reach) return false;
    // The block's underside and top over that spot: where the upright line through it crosses the turned block.
    const s = Math.max(s0, Math.min(s1, at.s));
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 4; i++) {
      const [as, ay] = q[i]!;
      const [bs, by] = q[(i + 1) % 4]!;
      if ((as - s) * (bs - s) > 0) continue;
      const y1 = Math.abs(bs - as) < 1e-9 ? [ay, by] : [ay + ((by - ay) * (s - as)) / (bs - as)];
      for (const v of y1) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    return y < hi + 2 && y > Math.max(0, lo) - 3;
  };
}
