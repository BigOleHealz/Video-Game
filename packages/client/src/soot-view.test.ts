import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, Destruction, FIRE_FULL_TICKS, FIRE_OUT_TICKS, FireCells } from '@game/shared';
import { SootView } from './soot-view';

describe('soot on burnt rooms', () => {
  it('shells the standing chunks of burnt rooms, none while the blaze still shows, and drops fallen ones', () => {
    const d = new Destruction(CITY_WITH_BASE);
    const cells = new FireCells(d);
    const soot = new SootView(cells, d);
    const room = cells.cells[3]!;
    soot.update(new Map([[room.id, 0]]), new Set(), FIRE_FULL_TICKS - 1, 0);
    expect(soot.count).toBe(0);
    soot.update(new Map([[room.id, 0]]), new Set(), Math.round((FIRE_FULL_TICKS + FIRE_OUT_TICKS) / 2), 0);
    expect(soot.count).toBe(room.chunks.length);
    soot.update(new Map(), new Set([room.id]), 0, 0);
    expect(soot.count).toBe(room.chunks.length);
    d.destroy([room.chunks[0]!]);
    soot.update(new Map(), new Set([room.id]), 0, d.order.length);
    expect(soot.count).toBeLessThan(room.chunks.length);
    soot.update(new Map(), new Set(), 0, d.order.length);
    expect(soot.count).toBe(0);
    expect(soot.mesh.visible).toBe(false);
    soot.dispose();
  });
});
