import { describe, expect, it } from 'vitest';
import type { MergedPart } from './assemble';
import { cutOut } from './chunk-skin';

/** A flat 10 x 10 m square at y = 5, two triangles. */
function square(): MergedPart {
  return {
    position: new Float32Array([0, 5, 0, 10, 5, 0, 10, 5, 10, 0, 5, 10]),
    normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    color: new Float32Array(12).fill(1),
    index: new Uint32Array([0, 2, 1, 0, 3, 2]),
  };
}

function area(p: MergedPart): number {
  let a = 0;
  for (let t = 0; t < p.index.length; t += 3) {
    const [i, j, k] = [p.index[t]!, p.index[t + 1]!, p.index[t + 2]!];
    const ux = p.position[j * 3]! - p.position[i * 3]!;
    const uz = p.position[j * 3 + 2]! - p.position[i * 3 + 2]!;
    const vx = p.position[k * 3]! - p.position[i * 3]!;
    const vz = p.position[k * 3 + 2]! - p.position[i * 3 + 2]!;
    a += Math.abs(ux * vz - uz * vx) / 2;
  }
  return a;
}

describe('cutOut (the stairwell opening through an intact tower roof)', () => {
  it('removes exactly the area inside the box and keeps the rest', () => {
    const out = cutOut(square(), [{ x0: 2, x1: 5, y0: 4.6, y1: 5.1, z0: 3, z1: 7 }]);
    expect(area(out)).toBeCloseTo(100 - 12, 6);
    // Nothing is left inside the opening.
    for (let t = 0; t < out.index.length; t += 3) {
      const c = [0, 2].map((a) => (out.position[out.index[t]! * 3 + a]! + out.position[out.index[t + 1]! * 3 + a]! + out.position[out.index[t + 2]! * 3 + a]!) / 3);
      expect(c[0]! > 2 && c[0]! < 5 && c[1]! > 3 && c[1]! < 7).toBe(false);
    }
  });

  it('leaves a part alone when no box reaches it (by height too)', () => {
    const part = square();
    expect(cutOut(part, [{ x0: 2, x1: 5, y0: 6, y1: 7, z0: 3, z1: 7 }])).toBe(part);
    expect(cutOut(part, [])).toBe(part);
  });
});
