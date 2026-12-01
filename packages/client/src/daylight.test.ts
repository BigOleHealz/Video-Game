import { describe, expect, it } from 'vitest';
import { FROZEN_DAY_HOUR } from '@game/shared';
import { duskOf, goldenOf, nightOf, sunHeight } from './daylight';

describe('time of day light curves', () => {
  it('holds the frozen hour in plain daylight: no dusk, no golden hour, no night', () => {
    const y = sunHeight(FROZEN_DAY_HOUR);
    expect(nightOf(y)).toBe(0);
    expect(duskOf(y)).toBe(0);
    expect(goldenOf(y)).toBe(0);
  });

  it('is full day at noon and full night at midnight', () => {
    expect(nightOf(sunHeight(13))).toBe(0);
    expect(nightOf(sunHeight(0))).toBe(1);
    expect(duskOf(sunHeight(13))).toBe(0);
    expect(duskOf(sunHeight(0))).toBe(0);
  });

  it('has a golden hour before sunset with no night yet, then the afterglow, then night', () => {
    // Golden hour: the sun is low but the lamps aren't on.
    expect(sunHeight(18.75)).toBeGreaterThan(0.1);
    expect(nightOf(sunHeight(18.75))).toBeLessThan(0.1);
    expect(goldenOf(sunHeight(19))).toBeGreaterThan(0.5);
    expect(goldenOf(sunHeight(13))).toBe(0);
    expect(goldenOf(sunHeight(23))).toBe(0);
    // The afterglow peaks a little after sunset (20:00), with the lamps coming on.
    const peak = [20, 20.25, 20.5, 20.75, 21].reduce((best, h) => (duskOf(sunHeight(h)) > duskOf(sunHeight(best)) ? h : best), 20);
    expect(peak).toBeGreaterThanOrEqual(20);
    expect(duskOf(sunHeight(peak))).toBeGreaterThan(0.9);
    expect(nightOf(sunHeight(20.5))).toBeGreaterThan(0.5);
    expect(nightOf(sunHeight(22))).toBe(1);
  });

  it('has a dawn afterglow before sunrise, mirroring dusk', () => {
    expect(duskOf(sunHeight(5.75))).toBeGreaterThan(0.5);
    expect(nightOf(sunHeight(7.5))).toBe(0);
  });

  it('only ever brightens from midnight to noon', () => {
    let last = 1;
    for (let h = 0; h <= 13; h += 0.1) {
      const n = nightOf(sunHeight(h));
      expect(n).toBeLessThanOrEqual(last + 1e-9);
      last = n;
    }
  });
});
