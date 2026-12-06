import { describe, expect, it } from 'vitest';
import { PALOMA, JET_SKI } from '@game/shared';
import { hullCovers, MAX_HULLS, nearestHulls, riddenFootprint, WET_DEPTH } from './hull-mask';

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

describe('the mask as the hull rides', () => {
  const level = { x: 10, z: 20, yaw: 0.4, halfLength: 1.5, halfWidth: 0.5 };
  const centre = 0.1;
  const draft = 0.25;

  it('is the level footprint when the hull sits level at its draft', () => {
    expect(riddenFootprint(level, centre, draft, 0, 0)).toBe(level);
  });

  it('lets the water back under a jet ski in the air', () => {
    expect(riddenFootprint(level, centre, draft, 0.3, 0)).toBeNull();
    // Half out of the water: the full length still touches, narrower (a vee hull).
    const half = riddenFootprint(level, centre, draft, 0.1, 0)!;
    expect(half.halfLength).toBeCloseTo(level.halfLength);
    expect(half.halfWidth).toBeLessThan(level.halfWidth * 0.7);
  });

  it('keeps only the wet stern when the bow lifts on the plane, and the bow when it digs in', () => {
    const up = riddenFootprint(level, centre, draft, 0, 0.2)!;
    expect(up.halfLength).toBeLessThan(level.halfLength);
    // Its middle moves astern: +Z astern at yaw 0, so along (sin yaw, cos yaw) here.
    const astern = (up.x - level.x) * Math.sin(level.yaw) + (up.z - level.z) * Math.cos(level.yaw);
    expect(astern).toBeGreaterThan(0);
    // The front of what's left is where the keel leaves the water.
    expect(-centre - astern + up.halfLength).toBeCloseTo((draft - WET_DEPTH) / Math.sin(0.2), 5);
    const down = riddenFootprint(level, centre, draft, 0, -0.2)!;
    const back = (down.x - level.x) * Math.sin(level.yaw) + (down.z - level.z) * Math.cos(level.yaw);
    expect(back).toBeLessThan(0);
  });

  it('keeps the whole footprint for the swell pitch at rest', () => {
    const rocked = riddenFootprint(level, centre, draft, 0, 0.03)!;
    expect(rocked.halfLength).toBeCloseTo(level.halfLength);
  });
});
