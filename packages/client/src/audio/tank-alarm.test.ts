import { describe, expect, it } from 'vitest';
import { tankAlarmAt } from './tank-alarm';

const beeps = (left: number, seconds: number): number => {
  let n = 0;
  let was = false;
  for (let t = 0; t < seconds; t += 0.01) {
    const on = tankAlarmAt(left, 0.2, t);
    if (on && !was) n++;
    was = on;
  }
  return n;
};

describe('the low-air alarm', () => {
  it('is silent with air to spare', () => {
    expect(beeps(1, 10)).toBe(0);
    expect(beeps(0.2, 10)).toBe(0);
  });
  it('double-beeps every two seconds under a fifth of a tank, every second under a tenth', () => {
    expect(beeps(0.15, 10)).toBe(10);
    expect(beeps(0.05, 10)).toBe(20);
    expect(beeps(0, 10)).toBe(20);
  });
});
