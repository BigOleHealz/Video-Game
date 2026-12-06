import type { Chunk, ChunkFixture } from './destruction';
import type { BlockLayout, Footprint } from './world/block';
import { MODULE, plannedPieces } from './world/kit-plan';

/**
 * The kit's balconies (`wall-balcony` in tools/assets/src/kit.ts) on a walk-in building's floors as solid fixtures: the
 * slab to walk out on through the shot-out balcony door, and its rails as solid low walls, which the ledge climb vaults
 * for a real fall to the street. Each belongs to the wall panel it hangs off, and goes when that panel falls.
 */

/** The balcony's parts in the piece's own frame: x along the facade from its start, y up, z out from the wall face. */
const PARTS: readonly [number, number, number, number, number, number][] = [
  // Slab.
  [0.05, MODULE - 0.05, -0.02, 0.16, 0, 1.25],
  // Front rail, filled in down to the slab and thick enough for a ledge grab to find its top (the pipes are 4 cm).
  [0.1, MODULE - 0.1, 0.16, 1.09, 1.01, 1.21],
  // Side rails.
  [0.1, 0.26, 0.16, 1.09, 0, 1.01],
  [MODULE - 0.26, MODULE - 0.1, 0.16, 1.09, 0, 1.01],
];

/** How far from a wall panel (m) the point just inside the balcony's wall may be and still hang off it. */
const ON_WALL = 0.2;

export function balconyFixtures(b: Footprint, layout: BlockLayout, chunks: readonly Chunk[]): ChunkFixture[] {
  const walls = chunks.filter((c) => c.kind === 'wall');
  if (!walls.length) return [];
  const out: ChunkFixture[] = [];
  for (const p of plannedPieces(b, layout)) {
    if (p.piece !== 'wall-balcony') continue;
    const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
    // Piece frame to world: x runs (cos, -sin), z (out of the wall) runs (sin, cos).
    const world = (x: number, z: number): [number, number] => [p.x + x * p.sx * c + z * s, p.z - x * p.sx * s + z * c];
    const [mx, mz] = world(MODULE / 2, -0.15);
    const my = p.y + 1.2 * p.sy;
    let owner: Chunk | null = null;
    let best = ON_WALL;
    for (const w of walls) {
      const d = Math.max(Math.abs(mx - w.x) - w.hx, Math.abs(my - w.y) - w.hy, Math.abs(mz - w.z) - w.hz, 0);
      if (d <= best) {
        best = d;
        owner = w;
        if (d === 0) break;
      }
    }
    // On a floor with no wall panels (a tower's solid lower block): nobody gets out there, so no collision either.
    if (!owner) continue;
    for (const [x0, x1, y0, y1, z0, z1] of PARTS) {
      const [ax, az] = world(x0, z0);
      const [bx, bz] = world(x1, z1);
      const r = (n: number): number => Math.fround(n);
      out.push({
        owner: owner.id,
        building: b.id,
        x: r((ax + bx) / 2),
        y: r(p.y + ((y0 + y1) / 2) * p.sy),
        z: r((az + bz) / 2),
        hx: r(Math.abs(bx - ax) / 2),
        hy: r(((y1 - y0) / 2) * p.sy),
        hz: r(Math.abs(bz - az) / 2),
      });
    }
  }
  return out;
}
