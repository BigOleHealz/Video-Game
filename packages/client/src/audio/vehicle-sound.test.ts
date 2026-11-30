import { describe, expect, it } from 'vitest';
import { engineState, squealLevel, trafficEngine, tyreLevel } from './vehicle-sound';

describe('engineState', () => {
  it('idles when occupied and stopped, and is silent when empty', () => {
    expect(engineState(0, true).level).toBeGreaterThan(0);
    expect(engineState(0, false).level).toBe(0);
  });

  it('revs up within a gear and drops at the shift', () => {
    const before = engineState(6.9, true);
    const after = engineState(7.1, true);
    expect(engineState(3, true).rate).toBeGreaterThan(engineState(1, true).rate);
    expect(after.rate).toBeLessThan(before.rate);
  });

  it('brings in the high-rev loop near the top of a gear, and is the same in reverse', () => {
    expect(engineState(1, true).high).toBe(0);
    expect(engineState(6.9, true).high).toBeGreaterThan(0.5);
    expect(engineState(-12, true)).toEqual(engineState(12, true));
  });

  it('stays in range at top speed and beyond', () => {
    for (const v of [30, 45]) {
      const e = engineState(v, true);
      expect(e.rate).toBeLessThanOrEqual(1.5);
      expect(e.high).toBeLessThanOrEqual(1);
      expect(e.level).toBeLessThanOrEqual(1);
    }
  });
});

describe('traffic and squeal', () => {
  it('traffic revs rise with speed', () => {
    expect(trafficEngine(15).rate).toBeGreaterThan(trafficEngine(2).rate);
  });

  it('squeals on a real slide at speed, not a gentle turn or a slow one', () => {
    expect(squealLevel(0.5, 20)).toBe(0);
    expect(squealLevel(6, 20)).toBeGreaterThan(0.8);
    expect(squealLevel(6, 1)).toBeLessThan(0.2);
    expect(squealLevel(-6, 20)).toBe(squealLevel(6, 20));
  });

  it('screeches for a burnout as well as a slide', () => {
    expect(tyreLevel(0, 0.5, 1)).toBe(1);
    expect(tyreLevel(0, 0.5, 0.4)).toBeCloseTo(0.4);
    expect(tyreLevel(6, 20)).toBe(squealLevel(6, 20));
    expect(tyreLevel(0, 20)).toBe(0);
  });
});
