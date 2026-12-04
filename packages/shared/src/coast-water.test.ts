import { describe, expect, it } from 'vitest';
import type { Land } from './world/block';
import { beachGround, distanceOut, FLOOR_DEPTH, onLandOrWall, seabedY, WATER_LEVEL } from './water';

const cay: Land = { name: 'test cay', kind: 'land', west: 0, east: 20, north: 0, south: 20, coast: { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 20, z: 0, edge: 'limestone' },
  { x: 20, z: 20, edge: 'limestone' }, { x: 12, z: 20, edge: 'mangrove' },
  { x: 12, z: 5, edge: 'mangrove' }, { x: 8, z: 5, edge: 'sand' },
  { x: 8, z: 20, edge: 'sand' }, { x: 0, z: 20, edge: 'sand' },
] } };

describe('polygon coast water queries', () => {
  it('does not turn a concave water notch into rectangular solid land', () => {
    expect(distanceOut(cay, 10, 10)).toBe(2);
    expect(onLandOrWall([cay], 10, 10)).toBe(false);
    expect(onLandOrWall([cay], 4, 10)).toBe(true);
    expect(onLandOrWall([cay], -0.25, 10)).toBe(true);
  });

  it('uses one shallow sand profile for walking and seabed, then rejoins the ordinary shelf', () => {
    expect(beachGround([cay], 10, -3)).toBeCloseTo(-0.54, 6);
    expect(seabedY([cay], 10, -3)).toBeCloseTo(beachGround([cay], 10, -3)!, 6);
    expect(seabedY([cay], 10, -45)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH, 6);
    expect(beachGround([cay], 10, 2)).toBeUndefined();
    expect(seabedY([cay], 25, 10)).toBeLessThan(WATER_LEVEL - 1.5);
  });
});
