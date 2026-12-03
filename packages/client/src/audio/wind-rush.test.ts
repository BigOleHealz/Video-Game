import { describe, expect, it } from 'vitest';
import { windLevel } from './wind-rush';

describe('wind rush', () => {
  it('is silent at a run and builds smoothly to a roar at a dive', () => {
    expect(windLevel(0)).toBe(0);
    expect(windLevel(7)).toBe(0);
    expect(windLevel(25)).toBeGreaterThan(0);
    expect(windLevel(45)).toBeGreaterThan(windLevel(25));
    expect(windLevel(60)).toBe(1);
    expect(windLevel(90)).toBe(1);
  });
});
