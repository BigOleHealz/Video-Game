import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, Destruction, FireCells, MessageType, TICK_HZ } from '@game/shared';
import { BuildingFireView } from './building-fire-view';

const cells = new FireCells(new Destruction(CITY_WITH_BASE));

function view(rooms = 4, columns = 3) {
  const flames = new Map<number, number>();
  const smoke = new Map<number, number>();
  const v = new BuildingFireView(cells, {
    cellFire: (key, _x0, _x1, _y0, _y1, _z0, _z1, heat) => (heat > 0 ? flames.set(key, heat) : flames.delete(key)),
    column: (key, _x, _y, _z, strength) => (strength > 0 ? smoke.set(key, strength) : smoke.delete(key)),
  }, { rooms, columns });
  return { v, flames, smoke };
}

describe('building fire view', () => {
  it('draws flames in the nearest burning rooms only, a column per burning building, and stops when they burn out', () => {
    const { v, flames, smoke } = view(4, 3);
    const lit = [...cells.inBuilding(0), ...cells.inBuilding(1)];
    v.apply({ type: MessageType.BuildingFire, revision: 1, cells: lit.map((id) => ({ id, lit: 0, burnt: false })) });
    const c = cells.cells[lit[0]!]!;
    v.update(20 * TICK_HZ, c.x0, c.y0, c.z0, 1 / 60);
    expect(flames.size).toBe(Math.min(4, lit.length));
    expect(smoke.size).toBe(2);
    expect([...smoke.values()].every((s) => s > 0 && s <= 1)).toBe(true);
    // Burnt out a long time later: nothing drawn.
    v.update(1000 * TICK_HZ, c.x0, c.y0, c.z0, 1 / 60);
    expect(flames.size).toBe(0);
    expect(smoke.size).toBe(0);
  });

  it('puts out a rebuilt building and draws nothing for burnt-out cells', () => {
    const { v, flames, smoke } = view();
    v.apply({ type: MessageType.BuildingFire, revision: 1, cells: [{ id: cells.inBuilding(2)[0]!, lit: 0, burnt: false }, { id: cells.inBuilding(3)[0]!, lit: 0, burnt: true }] });
    expect(v.burning).toBe(1);
    v.restore(2);
    expect(v.burning).toBe(0);
    v.update(10 * TICK_HZ, 0, 0, 0, 1 / 60);
    expect(flames.size + smoke.size).toBe(0);
  });
});
