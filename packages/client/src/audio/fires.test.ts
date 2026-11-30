import { describe, expect, it } from 'vitest';
import { fireLevel } from './fires';

describe('fireLevel', () => {
  it('is silent for healthy and merely damaged cars', () => {
    expect(fireLevel({ health: 250, wrecked: false })).toBe(0);
    expect(fireLevel({ health: 40, wrecked: false })).toBe(0);
  });

  it('crackles loudly while a car burns and quietly once it is a wreck', () => {
    expect(fireLevel({ health: 0, wrecked: false })).toBe(1);
    expect(fireLevel({ health: 0, wrecked: true })).toBeGreaterThan(0);
    expect(fireLevel({ health: 0, wrecked: true })).toBeLessThan(1);
  });

  it('ignores cars whose health is not known', () => {
    expect(fireLevel({ wrecked: false })).toBe(0);
  });
});
