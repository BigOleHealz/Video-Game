import { describe, expect, it } from 'vitest';
import { planeDrone } from './plane-drone';

describe('plane drone', () => {
  it('loops without a click and stays within full scale', () => {
    const s = planeDrone(8000);
    expect(s.length).toBe(16000);
    expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
    const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!));
    // Every partial is periodic in the loop, so the wrap is no bigger a step than the signal's own steepest one.
    const steepest = Math.max(...steps);
    expect(Math.abs(s[0]! - s[s.length - 1]!)).toBeLessThanOrEqual(steepest * 1.001);
  });
});
