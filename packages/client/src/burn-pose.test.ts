import { describe, expect, it } from 'vitest';
import { flailReach } from './burn-pose';

describe('flailing on fire', () => {
  it('throws both hands about the head and shoulders, each on its own side, never in step', () => {
    let high = 0;
    let low = 0;
    let apart = 0;
    for (let t = 0; t < 4; t += 0.05) {
      const l = flailReach(t, -1, 3);
      const r = flailReach(t, 1, 3);
      expect(l.right).toBeLessThan(0.05);
      expect(r.right).toBeGreaterThan(-0.05);
      high = Math.max(high, l.up, r.up);
      low = Math.min(low, l.up, r.up);
      apart += Math.abs(l.up - r.up);
    }
    expect(high).toBeGreaterThan(0.4);
    expect(low).toBeLessThan(0);
    expect(apart / 80).toBeGreaterThan(0.1);
  });
});
