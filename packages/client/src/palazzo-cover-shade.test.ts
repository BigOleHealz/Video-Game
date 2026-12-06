import { describe, expect, it } from 'vitest';
import { MARE_LEVELS, MARE_LOGGIA, MARE_MAIN } from '@game/shared';
import { coverSky } from './cover-shade';
import { mareCovers } from './palazzo-mare-view';

describe('Palazzo covered shade', () => {
  const loggia = mareCovers()[0]!;
  const x = (MARE_MAIN.west + MARE_MAIN.east) / 2;

  it('damps the sky fill under the loggia, deepest at the back wall', () => {
    const front = coverSky(loggia, x, 0.05, MARE_LOGGIA.north + 0.4);
    const back = coverSky(loggia, x, 0.05, MARE_MAIN.north - 0.4);
    expect(front).toBeLessThan(0.9);
    expect(back).toBeLessThan(front);
    expect(back).toBeGreaterThan(0.3);
  });

  it('leaves the open terrace, the roof terrace above and the garden alone', () => {
    expect(coverSky(loggia, x, 0.05, MARE_LOGGIA.north - 2)).toBe(1);
    expect(coverSky(loggia, x, MARE_LEVELS.upper, MARE_LOGGIA.north + 1.5)).toBe(1);
    expect(coverSky(loggia, MARE_MAIN.east + 3, 0.05, MARE_LOGGIA.north + 1.5)).toBe(1);
  });
});
