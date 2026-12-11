import { frameToWorld, POLY_INDEX, worldToFrame, type DestructibleBuilding, type Destruction } from './destruction';
import { toppleAxis, toppleBlock, toppleLanding, toppleMove, type ToppleBlock, type ToppleDir, type ToppleObstacle } from './topple';
import type { Footprint } from './world/block';

/**
 * What a toppling block (destructible building `self`) can land on: every other building's box, as tall as it stands
 * now (a destructible one's standing pieces), a destructible one lower than `soft` (m) smashed through instead.
 * `owners`: each obstacle's destructible building index, or -1. The server's (topples.ts), and the client's debug break.
 *
 * A Miami polygon building topples in its own frame (toppleBlockOf), so its obstacles are boxes in that frame: the
 * polygon source's buildings round it (within its height plus its footprint's reach), each the box of its outline in
 * the toppler's frame, as tall as its standing chunks if it is cut, else its roof top; `soft` when it may be destroyed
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
    for (const prism of source.prisms(b)) {
      for (const [x, z] of prism.rings[0] ?? []) {
        const p = worldToFrame(frame, x, z);
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        z0 = Math.min(z0, p.z);
        z1 = Math.max(z1, p.z);
      }
    }
    if (x0 > x1) continue;
    const breakable = source.destructible[b] === 1;
    obstacles.push({ x0, x1, z0, z1, top, ...(breakable && top < soft && { soft: true }) });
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
