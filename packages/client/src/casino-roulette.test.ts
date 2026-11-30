import { describe, expect, it } from 'vitest';
import { ROULETTE_SPOTS } from '@game/shared';
import { spotCell } from './casino-roulette';

describe('roulette felt', () => {
  it('gives every spot its own place on the grid, inside it', () => {
    const seen = new Set<string>();
    for (let spot = 0; spot < ROULETTE_SPOTS; spot++) {
      const [x, y] = spotCell(spot);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(13);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(5);
      seen.add(`${x},${y}`);
    }
    expect(seen.size).toBe(ROULETTE_SPOTS);
  });

  it('lays numbers out 3, 6, 9 along the top row and 1, 4, 7 along the bottom, zero at the west end', () => {
    expect(spotCell(3)[1]).toBeLessThan(spotCell(2)[1]);
    expect(spotCell(2)[1]).toBeLessThan(spotCell(1)[1]);
    expect(spotCell(4)[0]).toBeGreaterThan(spotCell(1)[0]);
    expect(spotCell(0)[0]).toBeLessThan(spotCell(1)[0]);
  });
});
