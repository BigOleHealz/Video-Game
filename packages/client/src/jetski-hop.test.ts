import { describe, expect, it } from 'vitest';
import { chop, chopReach, newHop, stepHop } from './jetski-hop';

const run = (speed: number, seconds: number, hz = 60) => {
  const h = newHop();
  let airTime = 0;
  let landings = 0;
  let biggest = 0;
  let maxY = -Infinity;
  const dt = 1 / hz;
  for (let i = 0; i < seconds * hz; i++) {
    const t = i * dt;
    const y = stepHop(h, dt, chop(-speed * t * 0.8, speed * t * 0.6, t) * chopReach(speed));
    maxY = Math.max(maxY, y);
    if (h.air) airTime += dt;
    if (h.impact > 0) biggest = Math.max(biggest, h.impact);
    // Only the hard landings splash.
    if (h.impact > 0.8) landings++;
  }
  return { airTime, landings, biggest, maxY };
};

describe('jet ski hop', () => {
  it('rides without leaving the water when slow', () => {
    expect(run(3, 20).landings).toBe(0);
    expect(run(3, 20).airTime).toBe(0);
  });
  it('skips at speed, in bursts, and lands with an impact', () => {
    const r = run(34, 30);
    expect(r.landings).toBeGreaterThan(3);
    expect(r.airTime).toBeGreaterThan(1);
    expect(r.airTime).toBeLessThan(30 * 0.7);
    expect(r.biggest).toBeGreaterThan(0.5);
    expect(r.maxY).toBeLessThan(1.2);
  });
  it('hops the same at any frame rate, roughly', () => {
    const a = run(34, 60, 60);
    const b = run(34, 60, 30);
    expect(Math.abs(a.landings - b.landings)).toBeLessThanOrEqual(Math.max(4, a.landings * 0.5));
    expect(Math.abs(a.airTime - b.airTime)).toBeLessThan(60 * 0.15);
  });
  it('never flies more than a metre above the chop', () => {
    expect(run(36, 60).maxY).toBeLessThan(1.1);
  });
});
