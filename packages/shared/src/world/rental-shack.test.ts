import { describe, expect, it } from 'vitest';
import { boatSpec } from '../boat';
import { onLandOrWall } from '../water';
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

  it('gives each hire ski clear water ahead of its bow (#957: the inner bow sat on the outer stern)', () => {
    for (const b of RENTAL_BERTHS) {
      const spec = boatSpec(b);
      // Forward is (-sin yaw, -cos yaw); look 15 m ahead of the bow.
      const fx = -Math.sin(b.yaw);
      const fz = -Math.cos(b.yaw);
      for (const o of CITY.boats ?? []) {
        if (o === b || (o.x === b.x && o.z === b.z)) continue;
        // The other hull's box (in its own frame), grown by this hull's half-width: the path ahead never enters it.
        const os = boatSpec(o);
        const c = Math.cos(o.yaw);
        const sn = Math.sin(o.yaw);
        for (let d = spec.halfLength; d <= spec.halfLength + 15; d += 0.25) {
          const dx = b.x + fx * d - o.x;
          const dz = b.z + fz * d - o.z;
          const side = Math.abs(dx * c - dz * sn);
          const along = Math.abs(dx * sn + dz * c);
          expect(side < os.halfWidth + spec.halfWidth && along < os.halfLength + spec.halfWidth).toBe(false);
        }
        // Nor does it run up onto a deck.
        expect(onLandOrWall(CITY.lands, b.x + fx * (spec.halfLength + 8), b.z + fz * (spec.halfLength + 8), 0)).toBe(false);
      }
    }
  });

  it('leaves a clear window for the counter', () => {
    const wall = rentalShackStatics().filter((s) => s.x < SHACK.west + SHACK.wall && s.x > SHACK.west);
    expect(wall.length).toBe(4);
  });
});
