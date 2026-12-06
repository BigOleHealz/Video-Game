import { describe, expect, it } from 'vitest';
import { BEACH_SETS, BEACH_UMBRELLA, beachProfile, HARBOR_BEACH, LIFEGUARD_FOOTPRINT, LIFEGUARD_STATICS, LIFEGUARD_TOWERS, loungerAt, LOUNGER } from '@game/shared';
import { SWASH, swashFront, swashReach } from './beach-shore';

describe('beach swash', () => {
  it('runs up fast, peaks at the wave\'s reach and drains back to the water', () => {
    expect(swashFront(0, 0.3)).toBeCloseTo(0, 6);
    expect(swashFront(SWASH.uprush, 0.3)).toBeCloseTo(0.3, 6);
    expect(swashFront(1, 0.3)).toBeCloseTo(0, 6);
    // Up in under a third of the cycle, back down over the rest.
    expect(swashFront(SWASH.uprush / 2, 0.3)).toBeGreaterThan(swashFront(SWASH.uprush + (1 - SWASH.uprush) / 2, 0.3));
  });

  it('varies each wave\'s reach between 55% and 100%, so the front never runs up to one line', () => {
    const reaches = Array.from({ length: 40 }, (_, i) => swashReach(i, 1));
    for (const r of reaches) expect(r).toBeGreaterThanOrEqual(0.55 - 1e-9);
    for (const r of reaches) expect(r).toBeLessThanOrEqual(1 + 1e-9);
    expect(Math.max(...reaches) - Math.min(...reaches)).toBeGreaterThan(0.25);
  });

  it('stays on the beach slope, below the dry sand at its top', () => {
    // The highest reach, as a distance up the 1:8 slope from the waterline, stays well short of the sand's edge.
    const o = (-0.9 + SWASH.reach) / -0.125;
    expect(beachProfile(o)).toBeLessThan(-0.4);
  });
});

describe('lifeguard stands', () => {
  it('stand at the top of the shore slope, clear of the sunbeds and umbrellas', () => {
    for (const t of LIFEGUARD_TOWERS) {
      expect(t.x).toBeGreaterThan(HARBOR_BEACH.east);
      expect(t.z).toBeGreaterThan(HARBOR_BEACH.north + 5);
      expect(t.z).toBeLessThan(HARBOR_BEACH.south - 5);
      // Feet a little into the sand, never floating over it.
      expect(t.y).toBeLessThanOrEqual(beachProfile(t.x - HARBOR_BEACH.east) + 0.05);
      const west = t.x - LIFEGUARD_FOOTPRINT.deep / 2;
      for (const set of BEACH_SETS) {
        for (const i of [0, 1]) {
          const l = loungerAt(set, i);
          if (Math.abs(l.z - t.z) < LIFEGUARD_FOOTPRINT.alongShore / 2 + LOUNGER.width) expect(l.x + LOUNGER.length / 2).toBeLessThan(west);
        }
        if (Math.abs(set.z - t.z) < LIFEGUARD_FOOTPRINT.alongShore / 2 + BEACH_UMBRELLA.radius) expect(set.x + BEACH_UMBRELLA.radius).toBeLessThan(west + 1);
      }
    }
  });

  it('are solid where their stilts stand', () => {
    expect(LIFEGUARD_STATICS).toHaveLength(LIFEGUARD_TOWERS.length);
    LIFEGUARD_STATICS.forEach((b, i) => {
      expect(b.x).toBe(LIFEGUARD_TOWERS[i]!.x);
      expect(b.hx * 2).toBeLessThanOrEqual(LIFEGUARD_FOOTPRINT.deep);
      expect(b.hz * 2).toBeLessThanOrEqual(LIFEGUARD_FOOTPRINT.alongShore);
    });
  });
});
