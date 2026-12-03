import { describe, expect, it } from 'vitest';
import { CITY, EAST_QUAY } from '@game/shared';
import { planDock } from './dock-plan';
import { FITTING_CELL, fittingCells } from './dock-view';

describe('dock fittings', () => {
  // One instanced draw for every cleat in the bay was drawn whole whenever any cleat was in range: 88k triangles on Low.
  it('are instanced per square of docks, so each square culls on its own', () => {
    const plan = planDock(CITY.lands, EAST_QUAY);
    const cells = fittingCells(plan.cleats);
    expect(cells.length).toBeGreaterThan(3);
    expect(cells.flat().length).toBe(plan.cleats.length);
    for (const cell of cells) {
      const xs = cell.map((f) => f.x);
      const zs = cell.map((f) => f.z);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(FITTING_CELL);
      expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(FITTING_CELL);
    }
  });
});
