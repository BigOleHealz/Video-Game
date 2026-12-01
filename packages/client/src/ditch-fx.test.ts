import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@game/shared';
import { DitchTracker, splashSize } from './ditch-fx';

const DT = 1 / 60;

describe('ditching effects', () => {
  it('a bigger, faster aircraft makes a bigger splash', () => {
    expect(splashSize(5, 3.8)).toBeLessThan(splashSize(5, 8));
    expect(splashSize(10, 8)).toBeLessThan(splashSize(80, 8));
    expect(splashSize(200, 20)).toBeLessThanOrEqual(3.2);
  });

  it('one splash as it hits the water, sized by how fast it was coming in, then churn and bubbles as it sinks, and a gulp as it goes under', () => {
    const t = new DitchTracker();
    let y = WATER_LEVEL + 10;
    let x = 0;
    const events: string[] = [];
    let hit = 0;
    t.step(1, x, y, 0, 8, true, DT);
    // Coming in at 20 m/s down and 40 m/s across.
    while (y > WATER_LEVEL) {
      y = Math.max(WATER_LEVEL, y - 20 * DT);
      x += 40 * DT;
      for (const e of t.step(1, x, y, 0, 8, true, DT)) {
        events.push(e.kind);
        if (e.kind === 'hit') hit = e.speed;
      }
    }
    expect(events.filter((k) => k === 'hit').length).toBe(1);
    expect(events[0]).toBe('hit');
    expect(hit).toBeCloseTo(Math.hypot(20, 40), 0);
    // Wallowing, then sinking at 0.65 m/s.
    const later: string[] = [];
    for (let i = 0; i < 60 * 8; i++) {
      y -= (i < 120 ? 0.18 : 0.65) * DT;
      for (const e of t.step(1, x, y, 0, 8, true, DT)) later.push(e.kind);
    }
    expect(later).toContain('churn');
    expect(later).toContain('sinking');
    expect(later.filter((k) => k === 'under').length).toBe(1);
    expect(later).not.toContain('hit');
  });

  it('no splash landing on dry ground, nor for one first seen already in the water', () => {
    const t = new DitchTracker();
    t.step(1, 0, 5, 0, 8, false, DT);
    expect(t.step(1, 0, 0, 0, 8, false, DT)).toEqual([]);
    t.step(2, 0, WATER_LEVEL - 2, 0, 8, true, DT);
    expect(t.step(2, 0, WATER_LEVEL - 2.01, 0, 8, true, DT).map((e) => e.kind)).not.toContain('hit');
  });

  it('forgets aircraft it no longer sees', () => {
    const t = new DitchTracker();
    t.step(1, 0, 5, 0, 8, true, DT);
    for (let i = 0; i < 130; i++) t.sweep();
    expect(t.size).toBe(0);
  });
});
