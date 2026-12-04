import { describe, expect, it } from 'vitest';
import { STUNT_ALL_BONUS, STUNT_CASH_BASE, STUNT_CASH_CAP, stuntBase, stuntCash } from './stunt';
import { STUNT_RAMPS } from './world/stunts';

describe('stunt pay', () => {
  it('pays the base at the minimum distance and more for every metre past it, to a cap', () => {
    expect(stuntBase(14, 14)).toBe(STUNT_CASH_BASE);
    expect(stuntBase(26, 16)).toBe(STUNT_CASH_BASE + 80);
    expect(stuntBase(200, 16)).toBe(STUNT_CASH_CAP);
    expect(stuntBase(5, 16)).toBe(STUNT_CASH_BASE);
  });

  it('adds a quarter for the bullseye and pays a repeat a quarter of that', () => {
    expect(stuntCash(26, 16, true, true)).toBe(225);
    expect(stuntCash(26, 16, false, true)).toBe(180);
    expect(stuntCash(26, 16, false, false)).toBe(45);
    expect(stuntCash(26, 16, true, false)).toBe(56);
  });

  it('keeps a full set of ramps worth chasing: the bonus beats a lap of every ramp at the cap', () => {
    expect(STUNT_ALL_BONUS).toBeGreaterThan(STUNT_RAMPS.length * 100);
  });
});
