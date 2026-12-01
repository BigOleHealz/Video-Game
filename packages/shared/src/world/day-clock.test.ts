import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { DAY_LENGTH_S, hourAt, hourOfEpoch, wireDayClock } from './day-clock';

describe('day clock', () => {
  it('runs a whole day in its length and wraps past midnight', () => {
    const clock = { length: DAY_LENGTH_S, start: 18 };
    expect(hourAt(clock, 0)).toBe(18);
    const ticksPerHour = DAY_LENGTH_S / 24 / TICK_DT;
    expect(hourAt(clock, ticksPerHour * 3)).toBeCloseTo(21, 6);
    expect(hourAt(clock, ticksPerHour * 7)).toBeCloseTo(1, 6);
    expect(hourAt(clock, ticksPerHour * 24)).toBeCloseTo(18, 6);
  });

  it('stands still with a zero length', () => {
    expect(hourAt({ length: 0, start: 21.5 }, 999_999)).toBe(21.5);
  });

  it('gives two rooms made at different wall times the same sky', () => {
    const length = 2880;
    const t0 = 1_764_000_000_000;
    const a = { length, start: hourOfEpoch(t0, length) };
    const b = { length, start: hourOfEpoch(t0 + 600_000, length) };
    // Room b starts ten minutes later; ten minutes into room a, both show the same hour.
    expect(hourAt(a, 600 / TICK_DT)).toBeCloseTo(hourAt(b, 0), 6);
  });

  it('clamps to what the hello carries', () => {
    expect(wireDayClock({ length: 2880.4, start: 25.126 })).toEqual({ length: 2880, start: 1.13 });
    expect(wireDayClock({ length: -5, start: 23.999 })).toEqual({ length: 0, start: 0 });
  });
});
