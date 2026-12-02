import { describe, expect, it } from 'vitest';
import { loudest, MAX_SCREAMERS, SCREAM_RANGE, screamGap } from './screams';

const listener = { x: 0, y: 0, z: 0, yaw: 0 };

describe('burning screams', () => {
  it('come from the nearest few in earshot', () => {
    const list = Array.from({ length: 6 }, (_, i) => ({ id: i, x: (6 - i) * 5, y: 1.6, z: 0, female: i % 2 === 0 }));
    list.push({ id: 99, x: SCREAM_RANGE + 5, y: 1.6, z: 0, female: false });
    const near = loudest(list, listener);
    expect(near).toHaveLength(MAX_SCREAMERS);
    expect(near.map((s) => s.id)).toEqual([5, 4, 3]);
  });

  it('leave a short, varied breath between screams', () => {
    const gaps = Array.from({ length: 20 }, (_, n) => screamGap(12, n));
    for (const g of gaps) {
      expect(g).toBeGreaterThan(0.1);
      expect(g).toBeLessThan(0.7);
    }
    expect(new Set(gaps.map((g) => g.toFixed(3))).size).toBeGreaterThan(10);
  });
});
