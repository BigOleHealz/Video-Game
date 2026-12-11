import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { MIAMI_LANDS } from './miami/lands';
import { triangulate } from './triangulate';

type Ring = [number, number][];
const area = (ring: Ring): number => Math.abs(ring.reduce((s, [x, z], i) => s + (ring[(i + ring.length - 1) % ring.length]![0] * z - x * ring[(i + ring.length - 1) % ring.length]![1]) / 2, 0));

/** The triangles' area, each one's normal (b - a) x (c - a) pointing up (+Y). */
function check(ring: Ring): { count: number; area: number } {
  const t = triangulate(ring);
  let sum = 0;
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [ring[t[k]!]!, ring[t[k + 1]!]!, ring[t[k + 2]!]!];
    const ny = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    expect(ny).toBeGreaterThan(0);
    sum += ny / 2;
  }
  return { count: t.length / 3, area: sum };
}

describe('ear clipping', () => {
  it('tiles squares, an L, a comb and a star either way round, with at most n - 2 upward triangles', () => {
    const comb: Ring = [[0, 0], [100, 0], [100, 10]];
    for (let k = 9; k >= 0; k--) comb.push([k * 10 + 8, 10], [k * 10 + 8, 60], [k * 10 + 2, 60], [k * 10 + 2, 10]);
    comb.push([0, 10]);
    const rng = createRng(5);
    const star: Ring = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      const r = i % 2 ? 30 + rng.next() * 10 : 80 + rng.next() * 20;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
    const shapes: Ring[] = [
      [[0, 0], [10, 0], [10, 10], [0, 10]],
      [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]],
      comb,
      star,
    ];
    for (const s of shapes) {
      for (const ring of [s, [...s].reverse()]) {
        const { count, area: a } = check(ring);
        // (Fewer where clipping leaves corners in line, which add nothing: the comb's base.)
        expect(count).toBeLessThanOrEqual(ring.length - 2);
        expect(count).toBeGreaterThan(0);
        expect(a).toBeCloseTo(area(ring), 6);
      }
    }
  });

  it("drops vertices in line with their neighbours and still covers the polygon", () => {
    const ring: Ring = [[0, 0], [5, 0], [10, 0], [10, 10], [10, 10], [0, 10]];
    expect(check(ring).area).toBeCloseTo(100, 9);
  });

  it("tiles every one of real Miami's coasts exactly", () => {
    for (const l of MIAMI_LANDS) {
      const ring = l.outline as Ring;
      const { count, area: a } = check(ring);
      expect(count, l.name).toBeLessThanOrEqual(ring.length - 2);
      expect(a / area(ring), l.name).toBeCloseTo(1, 9);
    }
  });
});
