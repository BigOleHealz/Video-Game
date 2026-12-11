import { describe, expect, it } from 'vitest';
import { hypotLess } from './near';
import { createRng } from './rng';

describe('hypotLess', () => {
  it('agrees with Math.hypot(dx, dz) < r everywhere, the circle\'s edge included', () => {
    const rng = createRng(7);
    const rand = (): number => rng.next();
    for (let i = 0; i < 200_000; i++) {
      const r = rand() * 300;
      const a = rand() * Math.PI * 2;
      // Half the points within a few ulps of the edge, the rest anywhere.
      const d = i % 2 ? r * (1 + (rand() - 0.5) * 1e-12) : rand() * 600;
      const dx = Math.cos(a) * d;
      const dz = Math.sin(a) * d;
      expect(hypotLess(dx, dz, r)).toBe(Math.hypot(dx, dz) < r);
    }
  });

  it('is false for NaN, like hypot', () => {
    expect(hypotLess(NaN, 0, 5)).toBe(false);
    expect(hypotLess(0, 0, NaN)).toBe(false);
  });
});
