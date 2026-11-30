import { describe, expect, it } from 'vitest';
import { shuffleOrder } from './radio';

describe('shuffleOrder', () => {
  it('plays every song once per round', () => {
    for (let seed = 1; seed < 20; seed++) expect([...shuffleOrder(5, seed)].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('does not open a new round with the song that just played', () => {
    for (let seed = 1; seed < 50; seed++) expect(shuffleOrder(5, seed, 2)[0]).not.toBe(2);
  });

  it('is deterministic for a seed and varies between seeds', () => {
    expect(shuffleOrder(5, 7)).toEqual(shuffleOrder(5, 7));
    expect(new Set(Array.from({ length: 10 }, (_, s) => shuffleOrder(5, s + 1).join())).size).toBeGreaterThan(3);
  });
});
