import { describe, expect, it } from 'vitest';
import { splashSize, SplashBudget, surfaceCrossing } from './water-impact';

describe('splash sizing', () => {
  it('grows with weight and speed, and is bounded', () => {
    expect(splashSize(5, 6)).toBeLessThan(splashSize(75, 6));
    expect(splashSize(75, 3)).toBeLessThan(splashSize(75, 10));
    expect(splashSize(100000, 50)).toBe(1.6);
    expect(splashSize(0.001, 1)).toBe(0.12);
  });
});

describe('surfaceCrossing', () => {
  it('finds where a downward shot meets the water', () => {
    const c = surfaceCrossing([0, 1.1, 0], [10, -2.9, 20], -0.9)!;
    expect(c.f).toBeCloseTo(0.5);
    expect(c.x).toBeCloseTo(5);
    expect(c.z).toBeCloseTo(10);
  });
  it('ignores level or rising shots and ones that start under water', () => {
    expect(surfaceCrossing([0, 1, 0], [50, 1, 0], -0.9)).toBeNull();
    expect(surfaceCrossing([0, -2, 0], [5, 4, 0], -0.9)).toBeNull();
    expect(surfaceCrossing([0, -2, 0], [5, -5, 0], -0.9)).toBeNull();
    expect(surfaceCrossing([0, 1, 0], [5, -0.5, 0], -0.9)).toBeNull();
  });
});

describe('SplashBudget', () => {
  it('lets a burst through, then rations by the refill rate', () => {
    const b = new SplashBudget(10, 4);
    expect([1, 2, 3, 4, 5].map(() => b.take(1))).toEqual([true, true, true, true, false]);
    b.refill(0.1);
    expect(b.take(1)).toBe(true);
    expect(b.take(1)).toBe(false);
  });
});

describe('propMass', () => {
  it('makes a palm heavier than a chair', async () => {
    const { propMass } = await import('./water-impact');
    expect(propMass(16)).toBeGreaterThan(propMass(14));
  });
});
