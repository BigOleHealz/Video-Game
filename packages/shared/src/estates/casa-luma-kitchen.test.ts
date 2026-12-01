import { describe, expect, it } from 'vitest';
import { casaLuma, KITCHEN_STOOLS } from './casa-luma';

describe('Casa Luma kitchen', () => {
  const house = casaLuma();
  const stools = house.furniture.filter((f) => f.kind === 'casa/stool');

  it('has a stool for each place on the island, none inside a solid part', () => {
    expect(stools).toHaveLength(KITCHEN_STOOLS.length);
    for (const s of stools) {
      for (const p of house.parts) {
        if (!p.solid || p.bottom >= s.y + s.h || p.top <= s.y) continue;
        const overlapX = Math.abs(p.x - s.x) < (p.w + s.w) / 2;
        const overlapZ = Math.abs(p.z - s.z) < (p.d + s.d) / 2;
        expect(overlapX && overlapZ, `stool at ${s.x} inside ${p.surface} part`).toBe(false);
      }
    }
  });

  it('keeps the island solid, with its marble top running down both ends to the floor', () => {
    const marble = house.parts.filter((p) => p.surface === 'marble' && p.solid && p.z > -411 && p.z < -408);
    expect(marble.some((p) => p.bottom === 0 && p.x < -58)).toBe(true);
    expect(marble.some((p) => p.bottom === 0 && p.x > -54.5)).toBe(true);
    expect(marble.some((p) => p.top > 0.95 && p.w > 5)).toBe(true);
  });

  it('leaves a clear aisle between the island and the dining table', () => {
    const island = Math.max(...house.parts.filter((p) => p.solid && p.x < -53.8 && p.x > -59 && p.z < -408).map((p) => p.z + p.d / 2));
    const stoolFront = Math.max(...stools.map((s) => s.z + s.d / 2));
    const diningChairs = Math.min(...house.furniture.filter((f) => f.kind === 'casa/dining-chair').map((f) => f.z - f.d / 2));
    expect(diningChairs - stoolFront).toBeGreaterThan(1.2);
    expect(island).toBeLessThan(stoolFront);
  });
});
