import { describe, expect, it } from 'vitest';
import { MoveMode, SPEAR_DEPTH, SWIM_REST_Y } from '@game/shared';
import { holdsSpeargun, SPEAR_RELOAD_SECONDS, SPEAR_SPEED, speargunPose, spearTravel } from './speargun';

describe('holdsSpeargun', () => {
  const diver = { y: SWIM_REST_Y - SPEAR_DEPTH - 0.3, mode: MoveMode.Swim };
  it('arms a diver with their head under, as the server does', () => {
    expect(holdsSpeargun(diver)).toBe(true);
    expect(holdsSpeargun({ ...diver, air: 3, vehicle: 0 })).toBe(true);
  });
  it('not at the surface, surfacing, out of air, in a boat or on land', () => {
    expect(holdsSpeargun({ ...diver, y: SWIM_REST_Y })).toBe(false);
    expect(holdsSpeargun({ ...diver, surfacing: true })).toBe(false);
    expect(holdsSpeargun({ ...diver, air: 0 })).toBe(false);
    expect(holdsSpeargun({ ...diver, vehicle: 4 })).toBe(false);
    expect(holdsSpeargun({ ...diver, mode: MoveMode.Walk })).toBe(false);
  });
});

describe('speargunPose', () => {
  it('is loaded and still when never fired and once the reload is done', () => {
    for (const age of [Infinity, SPEAR_RELOAD_SECONDS, SPEAR_RELOAD_SECONDS + 5]) expect(speargunPose(age)).toEqual({ shaft: 1, band: 1, pull: null, kick: 0, tuck: 0 });
  });
  it('kicks, then has no shaft and a slack band just after a shot', () => {
    const p = speargunPose(0);
    expect(p.kick).toBe(1);
    expect(p.shaft).toBeNull();
    expect(p.band).toBeLessThan(0.2);
    expect(speargunPose(0.25).kick).toBe(0);
  });
  it('slides a shaft in, then the left hand pulls the band back to the notch as the reload ends', () => {
    const r = SPEAR_RELOAD_SECONDS;
    let shaft = 0;
    let band = 0;
    let pulled = false;
    for (let t = 0.2 * r; t < r; t += r / 60) {
      const p = speargunPose(t);
      // Nothing goes backwards.
      expect(p.shaft ?? 0).toBeGreaterThanOrEqual(shaft);
      expect(p.band).toBeGreaterThanOrEqual(band);
      shaft = p.shaft ?? 0;
      band = p.band;
      if (p.pull !== null) pulled = true;
      expect(p.tuck).toBeGreaterThanOrEqual(0);
      expect(p.tuck).toBeLessThanOrEqual(1);
    }
    expect(pulled).toBe(true);
    expect(speargunPose(r * 0.98).band).toBeGreaterThan(0.98);
    expect(speargunPose(r * 0.98).shaft).toBe(1);
  });
});

describe('spearTravel', () => {
  it('flies at spear speed, stays where it stopped for a moment, then is gone', () => {
    expect(spearTravel(6, 0.1)).toBeCloseTo(SPEAR_SPEED * 0.1);
    expect(spearTravel(6, 6 / SPEAR_SPEED + 0.5)).toBe(6);
    expect(spearTravel(6, 6 / SPEAR_SPEED + 5)).toBeNull();
  });
});
