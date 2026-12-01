import { describe, expect, it } from 'vitest';
import { blastTrauma } from './fx';

describe('explosion camera shake', () => {
  it('slams right beside a blast, jolts down the street and fades out with distance', () => {
    expect(blastTrauma(0)).toBe(1);
    expect(blastTrauma(4)).toBe(1);
    // Felt as the square: a real jolt at 20 m, a tremble at 40, next to nothing at 100.
    expect(blastTrauma(20) ** 2).toBeGreaterThan(0.15);
    expect(blastTrauma(40) ** 2).toBeGreaterThan(0.05);
    expect(blastTrauma(100) ** 2).toBeLessThan(0.02);
    for (let d = 1; d < 120; d++) expect(blastTrauma(d)).toBeLessThanOrEqual(blastTrauma(d - 1));
  });
});
