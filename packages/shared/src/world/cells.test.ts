import { describe, expect, it } from 'vitest';
import { buildingsByCell, CELL_SIZE, cellDistance, cellKey, cellOf, cellsInRadius } from './cells';
import { MAINLAND } from './mainland';

describe('streaming cells', () => {
  it('maps points to cells, negative coordinates included', () => {
    expect(cellOf(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(cellOf(63.9, 64)).toEqual({ cx: 0, cz: 1 });
    expect(cellOf(-0.1, -64)).toEqual({ cx: -1, cz: -1 });
    expect(cellOf(-64.1, 10)).toEqual({ cx: -2, cz: 0 });
  });

  it('measures distance to a cell edge and lists cells in a radius, nearest first', () => {
    expect(cellDistance(0, 0, 10, 10)).toBe(0);
    expect(cellDistance(1, 0, 10, 10)).toBeCloseTo(CELL_SIZE - 10);
    expect(cellsInRadius(10, 10, -1)).toEqual([]);
    expect(cellsInRadius(10, 10, 0)).toEqual([{ cx: 0, cz: 0 }]);
    const near = cellsInRadius(10, 10, 20);
    expect(near[0]).toEqual({ cx: 0, cz: 0 });
    expect(near.map((c) => cellKey(c.cx, c.cz)).sort()).toEqual(['-1,-1', '-1,0', '0,-1', '0,0']);
    for (const c of cellsInRadius(5, -70, 150)) expect(cellDistance(c.cx, c.cz, 5, -70)).toBeLessThanOrEqual(150);
  });

  it('gives every mainland building to exactly one cell', () => {
    const cells = buildingsByCell(MAINLAND);
    expect([...cells.values()].flat().length).toBe(MAINLAND.buildings.length);
    expect(cells.size).toBeGreaterThan(3);
    for (const [key, list] of cells) for (const b of list) expect(cellKey(cellOf(b.x, b.z).cx, cellOf(b.x, b.z).cz)).toBe(key);
  });
});
