import { describe, expect, it } from 'vitest';
import { boatSpec } from '../boat';
import { CITY, RENTAL_BERTHS, RENTAL_DESK } from './city';
import { rentalShackStatics, SHACK } from './rental-shack';

describe('East Quay rental shack', () => {
  const head = CITY.lands.find((l) => l.name === 'East Quay jetty head')!;

  it('stands on the jetty head with its desk inside and clear of the moored skis', () => {
    expect(SHACK.west).toBeGreaterThan(head.west);
    expect(SHACK.east).toBeLessThan(head.east);
    expect(SHACK.north).toBeGreaterThan(head.north);
    expect(SHACK.south).toBeLessThan(head.south);
    expect(RENTAL_DESK.x).toBeGreaterThan(SHACK.west);
    expect(RENTAL_DESK.x).toBeLessThan(SHACK.east);
    for (const b of RENTAL_BERTHS) {
      const half = boatSpec(b).halfLength;
      expect(b.x + half).toBeLessThan(head.east);
      // A hull's footprint never overlaps the shack's collision.
      for (const s of rentalShackStatics()) expect(Math.abs(b.z - s.z) < s.hz + boatSpec(b).halfWidth && Math.abs(b.x - s.x) < s.hx + half).toBe(false);
    }
  });

  it('leaves a clear window for the counter', () => {
    const wall = rentalShackStatics().filter((s) => s.x < SHACK.west + SHACK.wall && s.x > SHACK.west);
    expect(wall.length).toBe(4);
  });
});
