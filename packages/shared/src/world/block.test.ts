import { describe, expect, it } from 'vitest';
import { SLICE_BLOCK } from './block';

describe('slice street lamps', () => {
  it('stand on a sidewalk with the arm reaching over the road', () => {
    expect(SLICE_BLOCK.lamps.length).toBeGreaterThan(20);
    for (const lamp of SLICE_BLOCK.lamps) {
      // The arm points along local -Z, turned by yaw.
      const armX = -Math.sin(lamp.yaw);
      const armZ = -Math.cos(lamp.yaw);
      const road = SLICE_BLOCK.roads.find((r) => {
        const off = r.axis === 'ns' ? lamp.x - r.at : lamp.z - r.at;
        return Math.abs(off) > r.width / 2 && Math.abs(off) < r.width / 2 + SLICE_BLOCK.sidewalk;
      });
      expect(road).toBeDefined();
      const toCentre = road!.axis === 'ns' ? Math.sign(road!.at - lamp.x) * armX : Math.sign(road!.at - lamp.z) * armZ;
      expect(toCentre).toBeCloseTo(1, 6);
    }
  });

  it('keep out of building footprints', () => {
    for (const lamp of SLICE_BLOCK.lamps) {
      for (const b of SLICE_BLOCK.buildings) {
        const inside = Math.abs(lamp.x - b.x) < b.w / 2 && Math.abs(lamp.z - b.z) < b.d / 2;
        expect(inside, `lamp at ${lamp.x},${lamp.z} inside ${b.id}`).toBe(false);
      }
    }
  });
});
