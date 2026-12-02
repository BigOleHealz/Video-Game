import { describe, expect, it } from 'vitest';
import { buzzRate, droneBuzz } from './drone-buzz';

describe('drone buzz', () => {
  it('loops without a click, stays within full scale, and the racing quad is higher-pitched', () => {
    for (const kind of [0, 1]) {
      const s = droneBuzz(8000, kind);
      expect(s.length).toBe(16000);
      expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
      // The tonal part wraps: the jump from the last sample to the first is no bigger than a typical step.
      const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!));
      const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
      expect(Math.abs(s[0]! - s[s.length - 1]!)).toBeLessThan(mean * 4);
    }
    expect(buzzRate(18, 0)).toBeGreaterThan(buzzRate(0, 0));
    expect(buzzRate(0, 0, true)).toBeGreaterThan(buzzRate(0, 0));
  });
});
