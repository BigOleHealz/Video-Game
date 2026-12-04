import { describe, expect, it } from 'vitest';
import { coastApronY, seabedY, type Land } from '@game/shared';
import { coastApronGeometryData } from './coast-apron-view';
import { bayLands } from './lands';

const land: Land = {
  name: 'test island', kind: 'land', west: 100, east: 570, north: -470, south: -170,
  coast: { vertices: [
    { x: 100, z: -470, edge: 'sand' }, { x: 570, z: -470, edge: 'limestone' },
    { x: 570, z: -170, edge: 'limestone' }, { x: 330, z: -170, edge: 'mangrove' },
    { x: 330, z: -320, edge: 'sand' }, { x: 290, z: -320, edge: 'sand' },
    { x: 290, z: -170, edge: 'sand' }, { x: 100, z: -170, edge: 'sand' },
  ] },
};

describe('polygon water presentation', () => {
  it('uses the coast, never its rectangular planning envelope, for foam and shelf inputs', () => {
    const { lands, shelves, coasts } = bayLands([land], 0.5);
    expect(lands).toEqual([]);
    expect(shelves).toEqual([]);
    expect(coasts).toEqual([land.coast]);
  });

  it('keeps the local apron within its triangle budget and samples shared depth', () => {
    const g = coastApronGeometryData(land.coast!, -0.9);
    expect(g.indices.length / 3).toBeLessThan(25_000);
    expect(g.indices.length).toBeGreaterThan(0);
    // A 4 m grid vertex near the cove is in water, and the rendered bottom matches gameplay depth.
    const i = g.positions.findIndex((n, k) => k % 3 === 0 && Math.abs(n - 303) < 0.01 && Math.abs(g.positions[k + 2]! + 299) < 0.01);
    expect(i).toBeGreaterThanOrEqual(0);
    const x = g.positions[i]!;
    const y = g.positions[i + 1]!;
    const z = g.positions[i + 2]!;
    expect(coastApronY(land.coast!, x, z, -0.9, -9.9)).toBeDefined();
    expect(y).toBeCloseTo(seabedY([land], x, z) - 0.005, 2);
  });
});
