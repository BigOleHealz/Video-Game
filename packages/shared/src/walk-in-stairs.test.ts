import { describe, expect, it } from 'vitest';
import { STAIR_LANDING, STAIR_LANE, walkInPlan } from './walk-in';
import { CITY } from './world/city';

describe('walk-in stairwells', () => {
  it('have lanes wide enough not to snag and landings to turn on', () => {
    expect(STAIR_LANE).toBeGreaterThanOrEqual(1.4);
    expect(STAIR_LANDING).toBeGreaterThanOrEqual(1.5);
  });

  it('leave slab over the far-end wall, so no gap shows between its top and the floor above', () => {
    for (const b of CITY.buildings.filter((q) => q.destructible)) {
      const sw = walkInPlan(b, CITY).stairwell;
      if (!sw) continue;
      const { hole, shaft } = sw;
      // The hole stops short of the shaft's far edge (the far wall's thickness is in the shaft, not the hole).
      const long = shaft.x1 - shaft.x0 > shaft.z1 - shaft.z0;
      const slack = long ? Math.min(shaft.x1 - hole.x1, hole.x0 - shaft.x0) : Math.min(shaft.z1 - hole.z1, hole.z0 - shaft.z0);
      expect(slack, b.id).toBeGreaterThanOrEqual(0);
    }
  });
});
