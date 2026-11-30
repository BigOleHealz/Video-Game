import { describe, expect, it } from 'vitest';
import { hornNotes } from './horns';

describe('car horns', () => {
  it('sound two notes a major third apart, pitched a little differently from car to car', () => {
    const [low, high] = hornNotes(7);
    expect(high / low).toBeCloseTo(1.26, 2);
    expect(low).toBeGreaterThanOrEqual(380);
    expect(low).toBeLessThanOrEqual(380 + 8 * 11);
    const lows = new Set(Array.from({ length: 30 }, (_, i) => hornNotes(i)[0]));
    expect(lows.size).toBeGreaterThan(5);
  });
});
