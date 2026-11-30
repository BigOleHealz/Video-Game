import { describe, expect, it } from 'vitest';
import { sirenPitch } from './sirens';

describe('siren pitch', () => {
  it('wails slowly between its low and high notes, rising slower than it falls', () => {
    const samples = Array.from({ length: 421 }, (_, i) => sirenPitch(i / 100, false));
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(649);
    expect(Math.max(...samples)).toBeLessThanOrEqual(1451);
    const top = samples.indexOf(Math.max(...samples));
    // Peak about 60% of the way through the 4.2 s cycle.
    expect(top / 100).toBeGreaterThan(2.3);
    expect(top / 100).toBeLessThan(2.9);
  });

  it('yelps fast: a full sweep in about a third of a second', () => {
    const lows = Array.from({ length: 200 }, (_, i) => sirenPitch(i / 200, true));
    let cycles = 0;
    // Count upward crossings of the middle of the range over one second.
    for (let i = 1; i < lows.length; i++) if (lows[i - 1]! < 1100 && lows[i]! >= 1100) cycles++;
    expect(cycles).toBeGreaterThanOrEqual(3);
    expect(cycles).toBeLessThanOrEqual(4);
    expect(sirenPitch(0, true)).toBeCloseTo(700, 0);
  });
});
