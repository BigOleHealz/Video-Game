import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, onLand, WATER_LEVEL } from '@game/shared';
import { DogSwimField, dogCanWade } from './dog-swim';

const lands = CITY_WITH_BASE.lands;
const field = new DogSwimField(lands);
const solid = { lands: lands.filter((l) => l.kind !== 'bridge') };

/** Follows the field from (x, z) at a dog's paddle, returning the path (stops in the shallows). */
function paddle(x: number, z: number, max = 6000): { x: number; z: number }[] {
  const path = [{ x, z }];
  for (let i = 0; i < max && !dogCanWade(lands, x, z); i++) {
    const n = field.next(x, z);
    if (!n) break;
    const dx = n.x - x;
    const dz = n.z - z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, 1.1 / 30);
    if (d > 1e-6) {
      x += (dx / d) * step;
      z += (dz / d) * step;
    }
    path.push({ x, z });
  }
  return path;
}

describe('a dog in the bay finds its way out', () => {
  it('beside the causeway it makes for the Harbor Key beach, not up onto the bridge', () => {
    const path = paddle(12, -100);
    const end = path[path.length - 1]!;
    expect(dogCanWade(lands, end.x, end.z)).toBe(true);
    // The beach lies east of Harbor Key (x 38 to 76, z -280 to -152).
    expect(end.x).toBeGreaterThan(30);
    expect(end.z).toBeLessThan(-140);
    // By water all the way: never across a seawall, an island or a pier.
    for (const p of path) expect(onLand(solid, p.x, p.z)).toBe(false);
  });

  it('from the far side of the bay, by the military bridge, there is still a way round to a beach', () => {
    expect(field.distance(-100, -200)).toBeLessThan(Infinity);
    const path = paddle(-100, -200, 30 * 60 * 10);
    const end = path[path.length - 1]!;
    expect(dogCanWade(lands, end.x, end.z)).toBe(true);
    for (const p of path) expect(onLand(solid, p.x, p.z)).toBe(false);
  });

  it('the shallows it walks out of are on a beach, just under the waterline', () => {
    expect(dogCanWade(lands, 12, -100)).toBe(false);
    expect(field.distance(12, -100)).toBeGreaterThan(20);
    expect(WATER_LEVEL).toBeLessThan(0);
  });
});
