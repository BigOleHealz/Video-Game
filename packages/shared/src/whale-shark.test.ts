import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { WHALE_SHARK, WHALE_SHARK_FEED, whaleSharkClearance, whaleSharkFeeding, whaleSharkPose } from './whale-shark';
import { insideWreck, wreckTouches } from './shipwreck';
import { onLandOrWall, WATER_LEVEL } from './water';

const lands = CITY_WITH_BASE.lands;

describe('whale shark', () => {
  it('is a life-size adult: 10 to 12 m, longer than a bus', () => {
    expect(WHALE_SHARK.length).toBeGreaterThanOrEqual(10);
    expect(WHALE_SHARK.length).toBeLessThanOrEqual(12);
  });

  it('cruises its whole circuit in deep open water: under the surface, well over the floor, clear of the wreck and the land', () => {
    expect(whaleSharkClearance(lands)).toBeGreaterThan(8);
    for (let t = 0; t < 1200; t += 1) {
      const p = whaleSharkPose(t);
      // Its back and dorsal fin (about a fifth of its length over the centre) stay a metre and more under.
      expect(p.y + WHALE_SHARK.length * 0.2).toBeLessThan(WATER_LEVEL - 1);
      expect(onLandOrWall(lands, p.x, p.z, 30)).toBe(false);
      expect(insideWreck(p.x, p.y, p.z)).toBe(false);
      expect(wreckTouches(p.x, p.y, p.z, WHALE_SHARK.length * 0.6)).toBe(false);
    }
  });

  it('is rare: a lap takes a quarter of an hour or so', () => {
    const start = whaleSharkPose(0);
    let back = 0;
    for (let t = 60; t < 3600; t += 1) {
      const p = whaleSharkPose(t);
      if (Math.hypot(p.x - start.x, p.z - start.z) < 5) {
        back = t;
        break;
      }
    }
    expect(back).toBeGreaterThan(12 * 60);
    expect(back).toBeLessThan(25 * 60);
  });

  it('swims smoothly', () => {
    let last = whaleSharkPose(0);
    for (let t = 1 / 30; t < 120; t += 1 / 30) {
      const p = whaleSharkPose(t);
      expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.1);
      last = { ...p };
    }
  });
  it('filter-feeds now and then: mouth wide open for a while, then shut while it cruises', () => {
    let open = 0;
    let shut = 0;
    for (let t = 0; t < WHALE_SHARK_FEED.every; t += 0.5) {
      const g = whaleSharkPose(t).gape;
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      if (g > 0.6) open += 0.5;
      if (g === 0) shut += 0.5;
    }
    expect(open).toBeGreaterThan(20);
    expect(shut).toBeGreaterThan(60);
    // It opens and closes gradually.
    for (let t = 0; t < 400; t += 1 / 30) expect(Math.abs(whaleSharkFeeding(t + 1 / 30) - whaleSharkFeeding(t))).toBeLessThan(0.02);
  });
});
