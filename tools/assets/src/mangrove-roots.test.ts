import { describe, expect, it } from 'vitest';
import { buildRoots } from './mangrove-roots';

const opts = { seed: 0x51ab, cut: { y: 3.2, x: -0.11, z: 0.05, radius: 0.19 }, hangers: [[1.2, 3.8, 0.4], [-0.9, 3.9, -1], [0.2, 4, 1.4]] as [number, number, number][], radial: 7, along: 18 };

describe('mangrove roots', () => {
  const r = buildRoots(opts);

  it('is the same for the same seed', () => {
    const again = buildRoots(opts);
    expect(again.position).toEqual(r.position);
    expect(again.index).toEqual(r.index);
  });

  it('stays in budget and in range', () => {
    expect(r.index.length / 3).toBeLessThan(9000);
    for (const i of r.index) expect(i).toBeLessThan(r.position.length / 3);
    for (const v of r.color) {
      expect(v).toBeGreaterThanOrEqual(0.29);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('roots go into the mud, spread round the trunk, and meet the kept bark at the cut', () => {
    let lowest = Infinity;
    let highest = -Infinity;
    let reach = 0;
    const sectors = new Set<number>();
    for (let i = 0; i < r.position.length; i += 3) {
      const [x, y, z] = [r.position[i]!, r.position[i + 1]!, r.position[i + 2]!];
      lowest = Math.min(lowest, y);
      highest = Math.max(highest, y);
      const d = Math.hypot(x, z);
      reach = Math.max(reach, d);
      if (y < 0.3 && d > 0.8) sectors.add(Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8));
    }
    // Buried a little (no cut ends on show), up past the cut into the kept trunk, a skirt a couple of metres out.
    expect(lowest).toBeLessThan(-0.1);
    expect(highest).toBeGreaterThan(opts.cut.y);
    expect(reach).toBeGreaterThan(1.8);
    expect(reach).toBeLessThan(4.5);
    // Feet all the way round the tree.
    expect(sectors.size).toBe(8);
  });

  it('faces outward (counter-clockwise from outside)', () => {
    // Every triangle's face normal agrees with its vertices' normals.
    let agree = 0;
    const tris = r.index.length / 3;
    for (let t = 0; t < r.index.length; t += 3) {
      const [a, b, c] = [r.index[t]! * 3, r.index[t + 1]! * 3, r.index[t + 2]! * 3];
      const p = (k: number) => [r.position[k]!, r.position[k + 1]!, r.position[k + 2]!];
      const [pa, pb, pc] = [p(a), p(b), p(c)];
      const e1 = [pb[0]! - pa[0]!, pb[1]! - pa[1]!, pb[2]! - pa[2]!];
      const e2 = [pc[0]! - pa[0]!, pc[1]! - pa[1]!, pc[2]! - pa[2]!];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const vn = [r.normal[a]! + r.normal[b]! + r.normal[c]!, r.normal[a + 1]! + r.normal[b + 1]! + r.normal[c + 1]!, r.normal[a + 2]! + r.normal[b + 2]! + r.normal[c + 2]!];
      if (n[0]! * vn[0]! + n[1]! * vn[1]! + n[2]! * vn[2]! > 0) agree++;
    }
    expect(agree / tris).toBeGreaterThan(0.98);
  });
});
