import { describe, expect, it } from 'vitest';
import { coastApronY } from './coast-apron';
import type { CoastPolygon } from './coast-polygon';

const coast: CoastPolygon = { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 20, z: 0, edge: 'limestone' },
  { x: 20, z: 20, edge: 'mangrove' }, { x: 0, z: 20, edge: 'sand' },
] };

describe('classified coast apron', () => {
  const bed = -9.9;
  const level = -0.9;
  it('slopes sand through the waterline and gives limestone and mangroves distinct sections', () => {
    expect(coastApronY(coast, 10, -5, level, bed)).toBeCloseTo(level, 6);
    expect(coastApronY(coast, 25, 10, level, bed)).toBeLessThan(-2.4);
    expect(coastApronY(coast, 10, 23, level, bed)).toBeCloseTo(level, 6);
    expect(coastApronY(coast, 10, 10, level, bed)).toBeUndefined();
  });

  it('returns to the ordinary shelf by 45 m without extending the apron', () => {
    for (const d of [12, 20, 30, 40, 45, 60]) {
      const y = coastApronY(coast, 10, -d, level, bed)!;
      expect(y).toBeGreaterThanOrEqual(bed);
      if (d >= 45) expect(y).toBe(bed);
    }
    expect(() => coastApronY(coast, 10, -5, level, bed, 46)).toThrow('reach');
  });
});
