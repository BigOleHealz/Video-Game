import { describe, expect, it } from 'vitest';
import { ARCH_COLLISION_CELL, archRockAt, archToWorld, TUNNEL } from '@game/shared';
import { archesQuality, archGeometrySteps, archGrowth, enclosure } from './arches-view';

const build = (cell: number) => {
  const steps = archGeometrySteps(cell);
  let n = 0;
  for (;;) {
    const s = steps.next();
    if (s.done) return { geometry: s.value, steps: n };
    n++;
  }
};

describe('the Arches drawn', () => {
  it('builds in many small steps, with the shade baked', () => {
    // A cell size nothing else builds, so the grid isn't cached already.
    const { geometry, steps } = build(1.1);
    expect(steps).toBeGreaterThan(500);
    const shade = geometry.getAttribute('shade');
    expect(shade.count).toBe(geometry.getAttribute('position').count);
    expect(geometry.getAttribute('normal')).toBeTruthy();
  });

  it('keeps every tier within its triangle share', () => {
    expect(archesQuality('low').cell).toBe(ARCH_COLLISION_CELL);
    const { geometry } = build(ARCH_COLLISION_CELL);
    expect(geometry.index!.count / 3).toBeLessThan(30_000);
    expect(archesQuality('medium').cell).toBeGreaterThanOrEqual(0.6);
    expect(archesQuality('high').cell).toBeGreaterThanOrEqual(0.5);
  });

  it('is dark inside the tunnel and open on top of the spur', () => {
    const t = TUNNEL[1]!;
    const w = archToWorld(t.u, t.v);
    // The tunnel's floor, a little under the bore's middle.
    const inside = enclosure(w.x, t.y - t.r + 0.3, w.z, 0, 1, 0);
    const top = archToWorld(30, 0);
    let y = -5;
    while (archRockAt(top.x, y, top.z) > 0) y -= 0.25;
    const open = enclosure(top.x, y + 0.3, top.z, 0, 1, 0);
    expect(inside).toBeGreaterThan(0.7);
    expect(open).toBeLessThan(0.2);
  });

  it('grows on the stone, not in it or floating', () => {
    const growth = archGrowth();
    expect(growth.length).toBeGreaterThan(40);
    for (const g of growth) {
      expect(archRockAt(g.x, g.y + 0.6, g.z)).toBeGreaterThan(0);
      expect(archRockAt(g.x, g.y - 0.6, g.z)).toBeLessThan(0.3);
    }
  });
});
