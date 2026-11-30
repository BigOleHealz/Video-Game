import { describe, expect, it } from 'vitest';
import { PALOMA, JET_SKI } from '@game/shared';
import { hullCovers, MAX_HULLS, nearestHulls } from './hull-mask';

const paloma = { x: 10, z: -4, yaw: 0, halfLength: PALOMA.halfLength, halfWidth: PALOMA.halfWidth };

describe('hull mask (water kept out of boats)', () => {
  it('covers the aft deck and cockpit, where the water showed through', () => {
    // Aft deck: astern of amidships (+Z at yaw 0), across most of the beam.
    expect(hullCovers(paloma, 10, -4 + 4.5)).toBe(true);
    expect(hullCovers(paloma, 10 + 1.3, -4 + 4.5)).toBe(true);
    expect(hullCovers(paloma, 10, -4)).toBe(true);
  });

  it('leaves the water round the hull, and narrows to the stem', () => {
    expect(hullCovers(paloma, 10 + 1.7, -4)).toBe(false);
    expect(hullCovers(paloma, 10, -4 + 5.9)).toBe(false);
    expect(hullCovers(paloma, 10, -4 - 5.9)).toBe(false);
    // Near the bow, the corners of the box are open water.
    expect(hullCovers(paloma, 10 + 1.3, -4 - 5)).toBe(false);
    expect(hullCovers(paloma, 10, -4 - 5)).toBe(true);
  });

  it('turns with the hull', () => {
    const turned = { ...paloma, yaw: Math.PI / 2 };
    // Facing -X now: the stern is at +X.
    expect(hullCovers(turned, 10 + 4.5, -4)).toBe(true);
    expect(hullCovers(turned, 10, -4 + 4.5)).toBe(false);
  });

  it('fits a jet ski', () => {
    const ski = { x: 0, z: 0, yaw: 0, halfLength: JET_SKI.halfLength, halfWidth: JET_SKI.halfWidth };
    expect(hullCovers(ski, 0, 1)).toBe(true);
    expect(hullCovers(ski, 0.7, 0)).toBe(false);
  });

  it('masks the hulls nearest the viewer when there are too many', () => {
    const many = Array.from({ length: MAX_HULLS + 4 }, (_, i) => ({ ...paloma, x: i * 50 }));
    const near = nearestHulls(many, { x: 1000, z: 0 });
    expect(near).toHaveLength(MAX_HULLS);
    expect(Math.min(...near.map((h) => h.x))).toBe(4 * 50);
  });
});
