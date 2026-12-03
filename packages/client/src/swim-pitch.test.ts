import { describe, expect, it } from 'vitest';
import { floorLimit, SWIM_PITCH_MAX, SwimPitch, swimPitchTarget } from './swim-pitch';

describe('swimPitchTarget', () => {
  it('is level when swimming flat or treading water', () => {
    expect(swimPitchTarget(0, 3.8)).toBe(0);
    expect(swimPitchTarget(0.1, 0.2)).toBe(0);
  });
  it('tips nose-down going down and nose-up going up', () => {
    expect(swimPitchTarget(-2, 3)).toBeGreaterThan(0.4);
    expect(swimPitchTarget(2, 3)).toBeLessThan(-0.4);
  });
  it('never goes past the steepest lean on a straight dive', () => {
    expect(swimPitchTarget(-3.2, 0)).toBe(SWIM_PITCH_MAX);
    expect(swimPitchTarget(3.2, 0)).toBe(-SWIM_PITCH_MAX);
  });
});

describe('floorLimit', () => {
  it('allows a full lean in deep water and none on the bottom', () => {
    expect(floorLimit(-20, -40)).toBeCloseTo(Math.PI / 2);
    expect(floorLimit(-39.95, -40)).toBe(0);
  });
});

describe('SwimPitch', () => {
  const run = (vy: number, active = true, floor = -100, seconds = 2): number => {
    const s = new SwimPitch();
    let y = -10;
    let x = 0;
    let p = 0;
    s.update(1, 1 / 60, x, y, 0, active, floor);
    for (let i = 0; i < seconds * 60; i++) {
      y += vy / 60;
      x += 3 / 60;
      p = s.update(1, 1 / 60, x, y, 0, active, floor);
    }
    return p;
  };
  it('follows the climb speed and levels out when flat', () => {
    expect(run(-3.2)).toBeGreaterThan(0.6);
    expect(run(3.2)).toBeLessThan(-0.6);
    expect(Math.abs(run(0))).toBeLessThan(0.01);
  });
  it('stays level when not swimming', () => {
    expect(run(-3.2, false)).toBe(0);
  });
  it('keeps the head off the seabed', () => {
    // 0.5 m of water under the pivot allows at most asin((0.5-0.12)/0.9)
    const s = new SwimPitch();
    let p = 0;
    for (let i = 0; i < 120; i++) p = s.update(1, 1 / 60, i * 0.05, -10, 0, true, -10.5);
    expect(p).toBeLessThanOrEqual(Math.asin(0.38 / 0.9) + 1e-6);
  });
  it('resets on a teleport', () => {
    const s = new SwimPitch();
    for (let i = 0; i < 120; i++) s.update(1, 1 / 60, i * 0.05, -10 - i * 0.05, 0, true, -100);
    expect(s.update(1, 1 / 60, 500, 0, 0, true, -100)).toBe(0);
  });
});
