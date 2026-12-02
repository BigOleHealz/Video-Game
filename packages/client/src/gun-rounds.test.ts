import { describe, expect, it } from 'vitest';
import { roundSpan } from './gun-rounds';

describe('aircraft gun rounds', () => {
  // Regression: the head stopped at the impact and the tail stayed a streak's length behind it, so no round ever
  // finished: every streak froze on screen where it hit (the Apache's gun at the runway) until 64 more rounds pushed it out.
  it('a round finishes once its whole streak has reached where it landed', () => {
    for (const dist of [2.6, 20, 450]) {
      let age = 0;
      while (!roundSpan(age, dist).done) {
        age += 1 / 60;
        expect(age, `a ${dist} m round never finishes`).toBeLessThan(2);
      }
      const end = roundSpan(age, dist);
      expect(end.tail).toBe(dist);
      expect(end.head).toBe(dist);
    }
  });

  it('the streak flies out, stops at the impact and shrinks into it', () => {
    expect(roundSpan(-0.1, 100)).toEqual({ head: 0, tail: 0, done: false });
    const early = roundSpan(0.01, 100);
    expect(early.head).toBeGreaterThan(0);
    expect(early.tail).toBe(0);
    const landed = roundSpan(100 / 650 + 0.01, 100);
    expect(landed.head).toBe(100);
    expect(landed.tail).toBeGreaterThan(80);
    expect(landed.tail).toBeLessThan(100);
    expect(landed.done).toBe(false);
  });
});
