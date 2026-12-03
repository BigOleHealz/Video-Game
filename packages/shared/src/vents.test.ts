import { describe, expect, it } from 'vitest';
import { rockTopY } from './drop-off-rocks';
import { nearVents, VENT_SITE, VENTS, ventSolids } from './vents';
import { DEEP_WRECK_SITE, WATER_LEVEL } from './water';
import { CITY_WITH_BASE } from './world/military';

describe('the bubble vents', () => {
  it('lays out chimneys and seeps on the deep floor, apart from each other and from the wreck', () => {
    const chimneys = VENTS.filter((v) => v.height > 0);
    expect(chimneys.length).toBeGreaterThanOrEqual(7);
    expect(VENTS.length - chimneys.length).toBeGreaterThanOrEqual(7);
    for (const v of VENTS) {
      expect(nearVents(v.x, v.z)).toBe(true);
      expect(WATER_LEVEL - v.floor).toBeGreaterThan(38);
      expect(v.floor + v.height).toBeLessThan(WATER_LEVEL - 30);
      expect(Math.hypot(v.x - DEEP_WRECK_SITE.x, v.z - DEEP_WRECK_SITE.z)).toBeGreaterThan(40);
      for (const o of VENTS) if (o !== v) expect(Math.hypot(o.x - v.x, o.z - v.z)).toBeGreaterThan(2);
    }
    expect(nearVents(VENT_SITE.x + VENT_SITE.radius + 1, VENT_SITE.z)).toBe(false);
  });

  it('makes the chimneys solid to swimmers, up to their tops', () => {
    const lands = CITY_WITH_BASE.lands;
    for (const s of ventSolids()) expect(rockTopY(lands, s.x, s.z)).toBeGreaterThanOrEqual(s.top - 0.01);
  });
});
