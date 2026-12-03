import { describe, expect, it } from 'vitest';
import { turbineWhine, whineLevel, whineRate } from './jet-wing-sound';

describe('jet wing turbines', () => {
  it('loops without a click and stays within full scale', () => {
    const s = turbineWhine(16000);
    expect(s.length).toBe(32000);
    expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
    const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!));
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    expect(Math.abs(s[0]! - s[s.length - 1]!)).toBeLessThan(mean * 4);
  });
  it('spools up in pitch and loudness with the throttle, and idles above silence', () => {
    expect(whineRate(1)).toBeGreaterThan(whineRate(0));
    expect(whineLevel(1)).toBeGreaterThan(whineLevel(0));
    expect(whineLevel(0)).toBeGreaterThan(0);
  });
});
