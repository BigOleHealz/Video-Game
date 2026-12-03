import { describe, expect, it } from 'vitest';
import { CITY, Destruction } from '@game/shared';
import { VERTEX_STRIDE, type ChunkedPart } from './chunk-skin';
import { buildInteriors } from './interior';

type V3 = [number, number, number];

/** The nearest front face (as the GPU culls: counter-clockwise from the viewer) along a ray, or Infinity. */
function firstFront(parts: Iterable<ChunkedPart>, o: V3, d: V3): number {
  let best = Infinity;
  for (const p of parts) {
    const v = p.vertices;
    for (let tri = 0; tri < v.length / VERTEX_STRIDE / 3; tri++) {
      const at = (i: number): V3 => {
        const k = (tri * 3 + i) * VERTEX_STRIDE;
        return [v[k]!, v[k + 1]!, v[k + 2]!];
      };
      const [a, b, c] = [at(0), at(1), at(2)];
      const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const dn = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
      // Facing away from the viewer: culled.
      if (dn >= 0) continue;
      const t = ((a[0] - o[0]) * n[0] + (a[1] - o[1]) * n[1] + (a[2] - o[2]) * n[2]) / dn;
      if (t <= 0 || t >= best) continue;
      const q: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      const side = (p0: V3, p1: V3): number => {
        const ed: V3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const w: V3 = [q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]];
        return (ed[1] * w[2] - ed[2] * w[1]) * n[0] + (ed[2] * w[0] - ed[0] * w[2]) * n[1] + (ed[0] * w[1] - ed[1] * w[0]) * n[2];
      };
      if (side(a, b) < -1e-9 || side(b, c) < -1e-9 || side(c, a) < -1e-9) continue;
      best = t;
    }
  }
  return best;
}

// The camera can rise up a stairwell (walkInRoomAt), so it can sit level with a slab, inside the opening cut out of it.
// From there the slab's edge round the opening is all that hides the storey below: seen from the opening it must face
// the camera, or the lower floor shows through a slot (the see-through floor reported in 810 Brickell).
describe('the edge of every slab round a stairwell faces into the opening', () => {
  const d = new Destruction(CITY);
  const buildings = d.buildings.filter((b) => b.plan.stairwell);
  it('has stairwells to check', () => {
    expect(buildings.some((b) => b.plan.base > 0)).toBe(true);
    expect(buildings.some((b) => b.plan.base === 0)).toBe(true);
  });
  for (const b of buildings) {
    it(b.id, () => {
      // Without the furniture: a stair tread in the way would hide a missing edge.
      const parts = [...buildInteriors([{ plan: { ...b.plan, furniture: [] }, index: b.index }], d.chunks.filter((c) => c.building === b.id)).values()];
      const { hole } = b.plan.stairwell!;
      const r = b.plan.inner;
      const mx = (hole.x0 + hole.x1) / 2;
      const mz = (hole.z0 + hole.z1) / 2;
      const misses: string[] = [];
      // Every slab with the opening in it (the roof deck's opening is the bulkhead's, walled all round).
      for (let f = 1; f < b.plan.levels.length; f++) {
        const y = b.plan.levels[f]!.floor - 0.15;
        // Toward each edge of the opening that is a slab's (not the exterior wall's), along the floor.
        const edges: [V3, number, boolean][] = [
          [[-1, 0, 0], mx - hole.x0, hole.x0 > r.x0 + 0.05],
          [[1, 0, 0], hole.x1 - mx, hole.x1 < r.x1 - 0.05],
          [[0, 0, -1], mz - hole.z0, hole.z0 > r.z0 + 0.05],
          [[0, 0, 1], hole.z1 - mz, hole.z1 < r.z1 - 0.05],
        ];
        for (const [dir, dist, slab] of edges) {
          if (!slab) continue;
          const t = firstFront(parts, [mx, y, mz], dir);
          if (t > dist + 0.05) misses.push(`storey ${f} toward ${dir.join(',')}: ${t.toFixed(2)} m, edge at ${dist.toFixed(2)} m`);
        }
      }
      expect(misses).toEqual([]);
    });
  }
});
