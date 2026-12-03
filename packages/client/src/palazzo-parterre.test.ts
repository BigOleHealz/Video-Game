import { describe, expect, it } from 'vitest';
import { HOOP, MARE_PARTERRE, MARE_PARTERRE_BEDS } from '@game/shared';
import { parterreDistance, parterreHedges, parterreInDetail } from './palazzo-parterre';

describe('Palazzo Mare parterre', () => {
  it('edges every bed in four hedges that stay inside the shared colliders', () => {
    const hedges = parterreHedges();
    expect(hedges.length).toBe(MARE_PARTERRE_BEDS.length * 4);
    for (const [x, z, hx, hz] of hedges) {
      const bed = MARE_PARTERRE_BEDS.find((b) => x - hx >= b.x0 - 1e-6 && x + hx <= b.x1 + 1e-6 && z - hz >= b.z0 - 1e-6 && z + hz <= b.z1 + 1e-6);
      expect(bed, JSON.stringify([x, z, hx, hz])).toBeDefined();
      expect(Math.min(hx, hz) * 2).toBeCloseTo(MARE_PARTERRE.hedge, 5);
    }
  });

  // Alpha-tested leaf cards drawn from far away cost the Low tier dearly in software rendering (Casa Luma, #390).
  it('draws plain boxes from the basketball court and full boxwood in the garden', () => {
    expect(parterreDistance(HOOP.x, HOOP.z)).toBeGreaterThan(150);
    for (const low of [true, false]) {
      expect(parterreInDetail(low, parterreDistance(HOOP.x, HOOP.z))).toBe(false);
      expect(parterreInDetail(low, parterreDistance(60, -460))).toBe(true);
      expect(parterreInDetail(low, 30)).toBe(true);
    }
  });
});
