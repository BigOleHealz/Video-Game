import { describe, expect, it } from 'vitest';
import { houseStatics, isLooseSeat, LOOSE_SEATS, withLoose } from './houses';
import { MARE_HALL, MARE_KITCHEN as K, MARE_MAIN, palazzoMare } from './palazzo-mare';

describe('Palazzo Mare kitchen', () => {
  const house = palazzoMare();
  const stools = house.furniture.filter((f) => f.kind === 'counter-stool');
  // The fixed furniture's and the parts' colliders, without the loose seats (they're knockable props).
  const solids = houseStatics(withLoose(house));

  it('fits the room between the hall wall, the bay front and the dining room partition', () => {
    expect(K.west).toBeCloseTo(MARE_HALL.east + 0.15, 5);
    expect(K.north).toBeCloseTo(MARE_MAIN.north + 0.2, 5);
    expect(K.east).toBeCloseTo(MARE_MAIN.east - 0.2, 5);
    expect(K.south).toBeCloseTo(-466.5 - 0.15, 5);
  });

  it('seats a knockable counter stool at each place on the island, facing it and clear of every solid', () => {
    expect(stools).toHaveLength(K.stools.length);
    expect(LOOSE_SEATS['counter-stool']?.seat).toBe('stool');
    for (const s of stools) {
      expect(isLooseSeat(s)).toBe(true);
      expect(Math.abs(s.yaw)).toBeCloseTo(Math.PI, 5);
      for (const b of solids) {
        if (b.y - b.hy >= s.h || b.y + b.hy <= 0) continue;
        const overlap = Math.abs(b.x - s.x) < b.hx + s.w / 2 && Math.abs(b.z - s.z) < b.hz + s.d / 2;
        expect(overlap, `stool at ${s.x} inside a solid at ${b.x.toFixed(2)},${b.z.toFixed(2)}`).toBe(false);
      }
    }
  });

  it('leaves room to cook and walk: a clear aisle round the island', () => {
    const I = K.island;
    // Between the range run and the island, and between the island and the breakfast chairs.
    expect(I.west - (K.face + 0.06)).toBeGreaterThan(1.1);
    const chairs = house.furniture.filter((f) => f.kind === 'dining-chair-tufted' && f.z < K.south && f.x > K.west);
    expect(chairs).toHaveLength(2);
    for (const c of chairs) expect(I.north - (c.z + c.w / 2)).toBeGreaterThan(0.6);
    // Behind the stools to the dining room wall.
    expect(K.south - (K.stoolZ + 0.21)).toBeGreaterThan(1.5);
  });

  it('collides with the counter run, the tall units, the island and the dresser', () => {
    const at = (x: number, z: number, y: number) => solids.some((b) => Math.abs(b.x - x) <= b.hx && Math.abs(b.z - z) <= b.hz && Math.abs(b.y - y) <= b.hy);
    expect(at(K.face - 0.1, (K.range.north + K.range.south) / 2, 0.5)).toBe(true);
    expect(at(K.west + 0.3, (K.fridge.north + K.fridge.south) / 2, 2.5)).toBe(true);
    expect(at((K.island.west + K.island.east) / 2, (K.island.north + K.island.south) / 2, 0.5)).toBe(true);
    expect(at(K.east - 0.1, (K.dresser.north + K.dresser.south) / 2, 2.0)).toBe(true);
    // Nothing in the middle of the floor between them.
    expect(at(36.6, -469.8, 0.5)).toBe(false);
  });
});
