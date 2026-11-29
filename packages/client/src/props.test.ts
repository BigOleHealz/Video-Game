import { describe, expect, it } from 'vitest';
import { SLICE_BLOCK, type BlockLayout } from '@game/shared';
import { palmPoses, signalPoses } from './props';

const inside = (l: BlockLayout, x: number, z: number) => l.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
const onRoad = (l: BlockLayout, x: number, z: number) => l.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2);

describe('street props', () => {
  it('puts four signals at every open intersection, on the corners, with the arm over a road', () => {
    const signals = signalPoses(SLICE_BLOCK);
    const crossings = SLICE_BLOCK.roads.filter((r) => r.axis === 'ns').length * SLICE_BLOCK.roads.filter((r) => r.axis === 'ew').length;
    expect(signals.length).toBe(crossings * 4);
    for (const s of signals) {
      expect(inside(SLICE_BLOCK, s.x, s.z)).toBe(false);
      expect(onRoad(SLICE_BLOCK, s.x, s.z)).toBe(false);
      // 4 m along the arm is over the road.
      expect(onRoad(SLICE_BLOCK, s.x + Math.cos(s.yaw) * 4, s.z - Math.sin(s.yaw) * 4)).toBe(true);
    }
    // Both phase groups are present, so cross traffic never shows green together.
    expect(new Set(signals.map((s) => s.group))).toEqual(new Set([0, 1]));
  });

  it('lines the curbs with palms clear of roads, buildings and intersections, deterministically', () => {
    const palms = palmPoses(SLICE_BLOCK);
    expect(palms.length).toBeGreaterThan(20);
    for (const p of palms) {
      expect(inside(SLICE_BLOCK, p.x, p.z)).toBe(false);
      expect(onRoad(SLICE_BLOCK, p.x, p.z)).toBe(false);
    }
    expect(palmPoses(SLICE_BLOCK)).toEqual(palms);
    expect(palmPoses(SLICE_BLOCK, 40).length).toBeLessThan(palms.length);
  });
});
