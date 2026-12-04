import { describe, expect, it } from 'vitest';
import { coastRouteStats } from './coast-route';
import type { CoastPolygon } from './coast-polygon';

const cove: CoastPolygon = { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 10, z: 0, edge: 'limestone' },
  { x: 10, z: 10, edge: 'limestone' }, { x: 7, z: 10, edge: 'mangrove' },
  { x: 7, z: 4, edge: 'mangrove' }, { x: 3, z: 4, edge: 'sand' },
  { x: 3, z: 10, edge: 'sand' }, { x: 0, z: 10, edge: 'sand' },
] };

describe('coast route checks', () => {
  it('measures walk clearance and grade through a dry corridor', () => {
    const route = coastRouteStats(cove, (x) => x / 10, [{ x: 1.5, z: 1 }, { x: 1.5, z: 9 }, { x: 2, z: 9 }], 0.5);
    expect(route.length).toBe(8.5);
    expect(route.minInland).toBe(1);
    expect(route.maxGrade).toBeCloseTo(0.1, 6);
    expect(route.maxHeight).toBe(0.2);
  });

  it('flags a proposed shortcut that crosses the water notch', () => {
    const route = coastRouteStats(cove, () => 0, [{ x: 2, z: 6 }, { x: 8, z: 6 }], 0.25);
    expect(route.minInland).toBe(-2);
    expect(route.maxGrade).toBe(0);
  });
});
