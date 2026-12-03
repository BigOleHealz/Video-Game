import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { Destruction } from './destruction';
import { FIRE_CATCH_TICKS, FIRE_FULL_TICKS, FIRE_OUT_TICKS, FireCells, FireLink, cellHeat } from './building-fire';

const destruction = new Destruction(CITY_WITH_BASE);
const fire = new FireCells(destruction);

describe('building fire cells', () => {
  it('puts every chunk in exactly one cell of its own building and storey', () => {
    const seen = new Int32Array(destruction.chunks.length);
    for (const c of fire.cells) {
      for (const id of c.chunks) {
        seen[id] = seen[id]! + 1;
        const chunk = destruction.chunks[id]!;
        expect(destruction.buildingOf(id).index).toBe(c.building);
        expect(chunk.storey).toBe(c.storey);
        expect(fire.cellOf(id)).toBe(c.id);
      }
    }
    expect([...seen].every((n) => n === 1)).toBe(true);
    // Room-sized: no cell sprawls over a whole storey of a big building.
    for (const c of fire.cells) expect(Math.max(c.x1 - c.x0, c.z1 - c.z0)).toBeLessThan(12);
  });

  it('comes out the same every time (the clients work it out too)', () => {
    const again = new FireCells(new Destruction(CITY_WITH_BASE));
    expect(again.cells.map((c) => c.chunks.join(','))).toEqual(fire.cells.map((c) => c.chunks.join(',')));
  });

  it('links cells within a building both ways, up over down, and jumps only between buildings close together', () => {
    let jumps = 0;
    for (const c of fire.cells) {
      for (const n of fire.neighbours(c.id)) {
        const o = fire.cells[n.cell]!;
        if (n.link === FireLink.Jump) {
          jumps++;
          expect(o.building).not.toBe(c.building);
          expect(n.gap).toBeLessThanOrEqual(8);
          continue;
        }
        expect(o.building).toBe(c.building);
        const back = fire.neighbours(o.id).find((m) => m.cell === c.id)!;
        expect(back).toBeDefined();
        if (n.link === FireLink.Up) expect(back.link).toBe(FireLink.Down);
        if (n.link === FireLink.Up) expect(o.storey).toBeGreaterThan(c.storey);
      }
    }
    // Some buildings stand close enough for a fire to jump (shops along a block, row houses).
    expect(jumps).toBeGreaterThan(0);
  });

  it('rises, burns full, dies away and is out', () => {
    expect(cellHeat(100, 99)).toBe(0);
    expect(cellHeat(100, 100)).toBeGreaterThan(0);
    expect(cellHeat(100, 100 + FIRE_CATCH_TICKS / 2)).toBeLessThan(1);
    expect(cellHeat(100, 100 + FIRE_CATCH_TICKS)).toBe(1);
    expect(cellHeat(100, 100 + FIRE_FULL_TICKS - 1)).toBe(1);
    expect(cellHeat(100, 100 + (FIRE_FULL_TICKS + FIRE_OUT_TICKS) / 2)).toBeCloseTo(0.5, 1);
    expect(cellHeat(100, 100 + FIRE_OUT_TICKS)).toBe(0);
  });

  it('finds the cell at a point', () => {
    const c = fire.cells[10]!;
    const id = fire.nearest((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2, 0.1);
    expect(fire.inside(id, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2)).toBe(true);
  });
});
