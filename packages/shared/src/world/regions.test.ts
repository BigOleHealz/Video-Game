import { describe, expect, it } from 'vitest';
import { BAY_BOUNDS } from '../water';
import { FAR_BRIDGES, FAR_REGIONS, insidePolygon, regionCoast } from './regions';

const insideBay = (x: number, z: number, pad: number) => x > BAY_BOUNDS.west - pad && x < BAY_BOUNDS.east + pad && z > BAY_BOUNDS.north - pad && z < BAY_BOUNDS.south + pad;

function segmentsCross(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]): boolean {
  const o = (p: readonly number[], q: readonly number[], r: readonly number[]) => Math.sign((q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

describe('the land beyond the bay', () => {
  it('has unique ids, and none is opened up yet', () => {
    expect(new Set(FAR_REGIONS.map((r) => r.id)).size).toBe(FAR_REGIONS.length);
    for (const r of FAR_REGIONS) expect(r.playable).toBe(false);
  });

  it('keeps every coast outside the bay, with water to spare, at every level of detail', () => {
    for (const r of FAR_REGIONS) for (const spacing of [30, 200]) for (const [x, z] of regionCoast(r, spacing)) expect(insideBay(x, z, 25), `${r.id} at ${x.toFixed(0)},${z.toFixed(0)}`).toBe(false);
  });

  it('draws the same shore at every level of detail: coarse points are fine points', () => {
    for (const r of FAR_REGIONS) {
      const fine = new Set(regionCoast(r, 30).map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`));
      for (const [x, z] of regionCoast(r, 200)) expect(fine.has(`${x.toFixed(3)},${z.toFixed(3)}`), r.id).toBe(true);
    }
  });

  it('wanders like a real coast: much longer than its outline, never crossing itself', () => {
    for (const r of FAR_REGIONS) {
      const coast = regionCoast(r, 30);
      const length = (pts: readonly (readonly number[])[]) => pts.reduce((a, p, i) => a + Math.hypot(pts[(i + 1) % pts.length]![0]! - p[0]!, pts[(i + 1) % pts.length]![1]! - p[1]!), 0);
      expect(length(coast), r.id).toBeGreaterThan(length(r.outline) * 1.02);
      for (let i = 0; i < coast.length; i++) {
        for (let j = i + 2; j < coast.length; j++) {
          if (i === 0 && j === coast.length - 1) continue;
          expect(segmentsCross(coast[i]!, coast[(i + 1) % coast.length]!, coast[j]!, coast[(j + 1) % coast.length]!), `${r.id} edges ${i}, ${j}`).toBe(false);
        }
      }
    }
  });

  it('keeps every region apart: water between each island and its neighbours', () => {
    const coasts = FAR_REGIONS.map((r) => regionCoast(r, 30));
    for (let a = 0; a < coasts.length; a++) for (let b = 0; b < coasts.length; b++) if (a !== b) for (const [x, z] of coasts[a]!) expect(insidePolygon(coasts[b]!, x, z), `${FAR_REGIONS[a]!.id} in ${FAR_REGIONS[b]!.id}`).toBe(false);
  });

  it('lands both ends of every bridge on (or at the edge of) land', () => {
    const coasts = FAR_REGIONS.map((r) => regionCoast(r, 30));
    const near = (x: number, z: number) => coasts.some((c) => insidePolygon(c, x, z) || c.some(([px, pz]) => Math.hypot(px - x, pz - z) < 60));
    for (const b of FAR_BRIDGES) {
      expect(near(...b.from), `${b.from}`).toBe(true);
      expect(near(...b.to), `${b.to}`).toBe(true);
    }
  });
});
