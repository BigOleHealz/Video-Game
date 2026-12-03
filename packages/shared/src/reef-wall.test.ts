import { describe, expect, it } from 'vitest';
import { archFloorDrop, deepSeabedY, FLOOR_DEPTH, offshoreDrop, outsideShelf, SHELF_BOUNDS, WALL_PERIMETER, wallPoint, wallS, wallShape, WATER_LEVEL } from './water';

describe('the reef wall', () => {
  it('measures distance along the wall consistently with the points it gives back', () => {
    for (let s = 0.5; s < WALL_PERIMETER; s += 7.3) {
      for (const o of [6, 20, 45]) {
        const p = wallPoint(s, o);
        expect(outsideShelf(p.x, p.z)).toBeCloseTo(o, 6);
        expect(wallS(p.x, p.z)).toBeCloseTo(s, 6);
      }
    }
  });

  it('only ever goes down straight out from the plateau, in steps of ledge and cliff', () => {
    let cliffs = 0;
    for (let s = 0; s < WALL_PERIMETER; s += 3.1) {
      let last = WATER_LEVEL - FLOOR_DEPTH;
      let steep = 0;
      for (let o = 0; o <= 70; o += 0.25) {
        const p = wallPoint(s, o);
        // Under the Arches' spur the bed is let down to the deep floor (inside the stone, or the tunnel's sand).
        if (archFloorDrop(p.x, p.z) > 0) continue;
        const y = deepSeabedY(p.x, p.z);
        expect(y, `s ${s} o ${o}`).toBeLessThanOrEqual(last + 1e-9);
        if (last - y > 0.25 * Math.tan((60 * Math.PI) / 180)) steep++;
        last = y;
      }
      if (steep > 2) cliffs++;
    }
    // Most of the wall has real cliffs in it.
    expect(cliffs).toBeGreaterThan((WALL_PERIMETER / 3.1) * 0.7);
  });

  it('meets the plateau floor and the deep slope exactly where the shaping ends', () => {
    for (let s = 0; s < WALL_PERIMETER; s += 11) {
      const lip = wallPoint(s, 3);
      expect(deepSeabedY(lip.x, lip.z)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH - offshoreDrop(3), 9);
      const foot = wallPoint(s, 65);
      expect(deepSeabedY(foot.x, foot.z)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH - offshoreDrop(65), 9);
    }
  });

  it('wanders: spurs and gullies along the wall', () => {
    const shifts = Array.from({ length: 400 }, (_, i) => wallShape((i / 400) * WALL_PERIMETER).shift);
    expect(Math.max(...shifts) - Math.min(...shifts)).toBeGreaterThan(8);
    expect(SHELF_BOUNDS.east).toBeGreaterThan(0);
  });
});
