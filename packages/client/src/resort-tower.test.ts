import { describe, expect, it } from 'vitest';
import { RESORT_TOWER } from '@game/shared';
import { CROWN_TOP, towerGeometry, towerStages } from './resort-tower';

describe('the twisting tower', () => {
  const g = towerGeometry();

  it('turns the shaft a quarter-eighth revolution from its base to its top, and narrows as it goes', () => {
    const [shaft] = towerStages();
    expect(shaft!.turn1 - shaft!.turn0).toBeCloseTo(Math.PI / 4, 6);
    expect(shaft!.size1).toBeLessThan(shaft!.size0);
    expect(CROWN_TOP).toBeGreaterThan(RESORT_TOWER.height + 20);
  });

  it('is one small mesh: indices in range, unit normals, and a few thousand triangles at most', () => {
    const n = g.position.length / 3;
    expect(g.normal.length).toBe(g.position.length);
    expect(Math.max(...g.index)).toBeLessThan(n);
    expect(g.index.length / 3).toBeLessThan(4000);
    for (let i = 0; i < n; i++) expect(Math.hypot(g.normal[i * 3]!, g.normal[i * 3 + 1]!, g.normal[i * 3 + 2]!)).toBeCloseTo(1, 5);
  });

  it('faces its facets outward: each triangle\'s winding agrees with its normal', () => {
    const { position: p, normal: nm, index } = g;
    let bad = 0;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!];
      const u = [p[b * 3]! - p[a * 3]!, p[b * 3 + 1]! - p[a * 3 + 1]!, p[b * 3 + 2]! - p[a * 3 + 2]!];
      const v = [p[c * 3]! - p[a * 3]!, p[c * 3 + 1]! - p[a * 3 + 1]!, p[c * 3 + 2]! - p[a * 3 + 2]!];
      const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      if (cross[0]! * nm[a * 3]! + cross[1]! * nm[a * 3 + 1]! + cross[2]! * nm[a * 3 + 2]! <= 0) bad++;
    }
    expect(bad).toBe(0);
  });

  it('stays within a few metres of its footprint below the crown', () => {
    for (let i = 0; i < g.position.length; i += 3) {
      if (g.position[i + 1]! > RESORT_TOWER.height) continue;
      expect(Math.abs(g.position[i]! - RESORT_TOWER.x)).toBeLessThan(RESORT_TOWER.baseSize / 2 + 4);
    }
  });
});
