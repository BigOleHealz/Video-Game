import { describe, expect, it } from 'vitest';
import { sampleCoast, type CoastPolygon } from '@game/shared';
import { bakeLocalCoastField, localCoastDistance, SHORE_SUBSTRATE } from './coast-field';

const cove: CoastPolygon = { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 20, z: 0, edge: 'limestone' },
  { x: 20, z: 20, edge: 'limestone' }, { x: 14, z: 20, edge: 'mangrove' },
  { x: 14, z: 6, edge: 'mangrove' }, { x: 6, z: 6, edge: 'sand' },
  { x: 6, z: 20, edge: 'sand' }, { x: 0, z: 20, edge: 'sand' },
] };

describe('local coast field', () => {
  it('resolves a concave water notch and keeps foam close to the exact perimeter', () => {
    const field = bakeLocalCoastField(cove, 128, 40, -0.9, -9.9, { x: 1, z: 0 });
    expect(field.data).toHaveLength(128 * 128 * 4);
    for (const [x, z] of [[10, 12], [10, 18], [5, -1], [21, 10]]) {
      const exact = Math.max(0, sampleCoast(cove, x!, z!).distance);
      expect(Math.abs(localCoastDistance(field, x!, z!) - exact)).toBeLessThan(1);
    }
    expect(localCoastDistance(field, 10, 12)).toBeGreaterThan(2);
  });

  it('encodes bottom depth, substrate and exposure without changing the coast', () => {
    const field = bakeLocalCoastField(cove, 128, 40, -0.9, -9.9, { x: 1, z: 0 });
    const pixel = (x: number, z: number) => {
      const i = Math.floor(((x - field.x0) / field.size) * field.res);
      const j = Math.floor(((z - field.z0) / field.size) * field.res);
      return field.data.slice((j * field.res + i) * 4, (j * field.res + i) * 4 + 4);
    };
    const rock = pixel(22, 10);
    const sand = pixel(10, -2);
    expect(rock[1]).toBeGreaterThan(sand[1]!);
    expect(rock[2]).toBe(SHORE_SUBSTRATE.limestone);
    expect(sand[2]).toBe(SHORE_SUBSTRATE.sand);
    expect(rock[3]).toBe(255);
  });
});
