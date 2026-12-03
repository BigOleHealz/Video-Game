import { describe, expect, it } from 'vitest';
import { WallScars, type ScarWorld } from './wall-scars';

/** A wall at x = 0 facing -x (chunk 7 above y 2, chunk-less below), a car at z > 50, a pane round (0, 1.5, 10). */
const world: ScarWorld = {
  surface: (ox, _oy, oz, dx, _dy, _dz, max) => {
    if (oz > 50) return { t: 0.3, nx: 0, ny: 0, nz: -1 };
    if (dx <= 0) return null;
    const t = (0 - ox) / dx;
    return t >= 0 && t <= max ? { t, nx: -1, ny: 0, nz: 0 } : null;
  },
  hit: (ox, oy, oz, dx, dy, _dz, max) => {
    if (oz > 50) return { t: 0.3, vehicle: 3 };
    if (dx <= 0) return null;
    const t = (0 - ox) / dx;
    return t <= max ? { t, ...(oy + dy * t > 2 ? { chunk: 7 } : {}) } : null;
  },
  inPane: (x, y, z) => Math.abs(z - 10) < 0.5 && Math.abs(y - 1.5) < 0.5 && Math.abs(x) < 0.1,
};

describe('wall scars', () => {
  it('pocks a wall a round strikes, not a car, a window pane or a miss', () => {
    const scars = new WallScars(world, { pocks: 3, scorch: 4 });
    expect(scars.round([-10, 1, 0], [0, 1, 0])).toMatchObject({ x: 0, nx: -1 });
    expect(scars.round([-10, 1, 60], [0, 1, 60])).toBeNull();
    expect(scars.round([-10, 1.5, 10], [0, 1.5, 10])).toBeNull();
    expect(scars.round([-10, 1, 0], [-5, 1, 0])).toBeNull();
    expect(scars.counts.pocks).toBe(1);
    // The oldest go past the budget.
    for (let i = 0; i < 5; i++) scars.round([-10, 1, i], [0, 1, i]);
    expect(scars.counts.pocks).toBe(3);
    scars.update();
    expect(scars.group.children.every((m) => (m as unknown as { count: number }).count >= 0)).toBe(true);
    scars.dispose();
  });

  it('blackens the walls round a blast, and a fallen chunk takes its scars with it', () => {
    const scars = new WallScars(world, { pocks: 10, scorch: 10 });
    scars.blast(-1.5, 0, 0);
    expect(scars.counts.scorch).toBeGreaterThan(0);
    scars.round([-10, 3, 0], [0, 3, 0]);
    scars.round([-10, 1, 0], [0, 1, 0]);
    expect(scars.counts.pocks).toBe(2);
    scars.fell([7]);
    expect(scars.counts.pocks).toBe(1);
    scars.dispose();
  });
});
