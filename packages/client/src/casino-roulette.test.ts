import { describe, expect, it } from 'vitest';
import { ROULETTE_SPOTS } from '@game/shared';
import { rouletteCamera, spotAt, spotBox, spotCell } from './casino-roulette';
import { ROULETTE_TABLE, RouletteSpot } from '@game/shared';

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

  // The felt spans the table's east end: these mirror casino-roulette.ts's FELT_* sizes.
  const feltW = ROULETTE_TABLE.hx * 2 - (0.55 * 2 + 0.5);
  const feltD = ROULETTE_TABLE.hz * 2 - 0.16;
  const feltX = ROULETTE_TABLE.x + ROULETTE_TABLE.hx - feltW / 2 - 0.05;
  const world = (cx: number, cy: number): [number, number] => [feltX - feltW / 2 + (cx / 13) * feltW, ROULETTE_TABLE.z - feltD / 2 + (cy / 5) * feltD];

  it('picks the spot a click lands on, for every spot, at its chip and at its box corners', () => {
    for (let spot = 0; spot < ROULETTE_SPOTS; spot++) {
      expect(spotAt(...world(...spotCell(spot)))).toBe(spot);
      const [x, y, w, h] = spotBox(spot);
      expect(spotAt(...world(x + 0.05, y + 0.05))).toBe(spot);
      expect(spotAt(...world(x + w - 0.05, y + h - 0.05))).toBe(spot);
    }
    expect(spotAt(...world(5.5, 1.5))).toBe(14);
    expect(spotAt(...world(7, 4.5))).toBe(RouletteSpot.Black);
  });

  it('bets on nothing off the felt or on the blank corner under zero', () => {
    expect(spotAt(...world(0.5, 4.5))).toBe(-1);
    expect(spotAt(...world(-0.5, 1))).toBe(-1);
    expect(spotAt(...world(13.5, 1))).toBe(-1);
    expect(spotAt(ROULETTE_TABLE.x - ROULETTE_TABLE.hx + 0.5, ROULETTE_TABLE.z)).toBe(-1);
  });

  it('stands the playing camera south of the table, looking down on it, inside the casino room', () => {
    for (const aspect of [16 / 9, 4 / 3, 2.2, 0.5]) {
      const c = rouletteCamera(aspect, 60);
      expect(c.z).toBeGreaterThan(ROULETTE_TABLE.z + ROULETTE_TABLE.hz);
      expect(c.y).toBeGreaterThan(ROULETTE_TABLE.height + 1);
      expect(c.y).toBeLessThan(8 - 0.4);
      expect(c.z).toBeLessThan(158);
      // Wide enough to see the table's full length at that distance.
      const d = Math.hypot(c.y - c.lookY, c.z - c.lookZ);
      if (aspect >= 4 / 3) expect(d * Math.tan(Math.PI / 6) * aspect).toBeGreaterThan(ROULETTE_TABLE.hx);
    }
  });
});
