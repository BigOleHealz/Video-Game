import { describe, expect, it } from 'vitest';
import { flash } from './police-lights';

describe('police light bar', () => {
  it('alternates red and blue double-flashes, never both at once', () => {
    let red = 0;
    let blue = 0;
    let edges = 0;
    let prev = flash(0);
    for (let t = 0; t < 0.72; t += 0.005) {
      const f = flash(t);
      expect(f.red && f.blue).toBeFalsy();
      red += f.red;
      blue += f.blue;
      if (f.red && !prev.red) edges++;
      prev = f;
    }
    expect(red).toBeGreaterThan(20);
    expect(Math.abs(red - blue)).toBeLessThan(4);
    // Red comes on twice per cycle (counting the start).
    expect(edges + (flash(0).red ? 1 : 0)).toBe(2);
  });

  it('offsets shift the pattern so cruisers do not flash in lockstep', () => {
    expect(flash(0.1, 0.3)).toEqual(flash(0.4));
  });
});
