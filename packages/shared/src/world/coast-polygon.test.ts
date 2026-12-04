import { describe, expect, it } from 'vitest';
import { coastArea, coastBounds, coastGap, coastGapToBounds, coastProblems, sampleCoast, type CoastPolygon } from './coast-polygon';
import { landContains, onLand, type Land } from './block';

const cove: CoastPolygon = { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 10, z: 0, edge: 'limestone' },
  { x: 10, z: 10, edge: 'limestone' }, { x: 7, z: 10, edge: 'mangrove' },
  { x: 7, z: 4, edge: 'mangrove' }, { x: 3, z: 4, edge: 'sand' },
  { x: 3, z: 10, edge: 'sand' }, { x: 0, z: 10, edge: 'sand' },
] };

describe('coast polygon', () => {
  it('keeps a concave water cove out of dry land despite the bounding box', () => {
    expect(coastProblems(cove)).toEqual([]);
    expect(coastArea(cove)).toBe(76);
    expect(coastBounds(cove)).toEqual({ west: 0, east: 10, north: 0, south: 10 });
    expect(sampleCoast(cove, 2, 6).distance).toBe(-1);
    expect(sampleCoast(cove, 5, 6).distance).toBe(2);
    expect(sampleCoast(cove, 5, 4).distance).toBe(0);
  });

  it('returns classified nearest shore points and outward normals', () => {
    const shore = sampleCoast(cove, 5, -2);
    expect(shore).toMatchObject({ x: 5, z: 0, edgeIndex: 0, edge: 'sand', nx: 0, nz: -1, distance: 2 });
    const notch = sampleCoast(cove, 8, 5);
    expect(notch.distance).toBe(-1);
    expect(notch.edge).toBe('mangrove');
  });

  it('rejects reversed, self-crossing, missing-class, and zero-length rings', () => {
    expect(coastProblems({ vertices: [...cove.vertices].reverse() })).toContain('coast must have positive area and counterclockwise winding');
    expect(coastProblems({ vertices: [
      { x: 0, z: 0, edge: 'sand' }, { x: 3, z: 2, edge: 'sand' },
      { x: 0, z: 3, edge: 'sand' }, { x: 2, z: 0, edge: 'sand' },
    ] }).some((p) => p.includes('intersect'))).toBe(true);
    expect(coastProblems({ vertices: [...cove.vertices, cove.vertices[0]!] }).some((p) => p.includes('shorter'))).toBe(true);
    expect(coastProblems({ vertices: [{ x: 0, z: 0, edge: 'sand' }, { x: 1, z: 0, edge: 'sand' }, { x: 0, z: 1, edge: 'reef' as 'sand' }] })).toContain('edge 2 has no shore class');
  });

  it('measures the real cove and outer coast against clearance reservations', () => {
    const inCove: CoastPolygon = { vertices: [
      { x: 4, z: 6, edge: 'sand' }, { x: 6, z: 6, edge: 'sand' },
      { x: 6, z: 8, edge: 'sand' }, { x: 4, z: 8, edge: 'sand' },
    ] };
    expect(coastGap(cove, inCove)).toBe(1);
    expect(coastGapToBounds(cove, { west: 12, east: 14, north: 4, south: 6 })).toBe(2);
    expect(coastGapToBounds(cove, { west: 4, east: 6, north: 3, south: 5 })).toBe(0);
  });

  it('uses a polygon for land occupancy while keeping old rectangular land behavior', () => {
    const island: Land = { name: 'test cay', kind: 'land', ...coastBounds(cove), coast: cove };
    const old: Land = { name: 'old pier', kind: 'land', west: 20, east: 30, north: 0, south: 10 };
    expect(landContains(island, 5, 6)).toBe(false);
    expect(landContains(island, 2, 6)).toBe(true);
    expect(onLand({ lands: [island, old] }, 5, 6)).toBe(false);
    expect(onLand({ lands: [island, old] }, 2, 6, 0.5)).toBe(true);
    expect(onLand({ lands: [island, old] }, 2, 6, 1.5)).toBe(false);
    expect(landContains(old, 25, 5)).toBe(true);
    expect(onLand({ lands: [old] }, 25, 5, 2)).toBe(true);
  });
});
