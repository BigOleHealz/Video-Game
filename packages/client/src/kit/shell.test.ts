import { describe, expect, it } from 'vitest';
import { MAINLAND } from '@game/shared';
import { lodLevel, shellGeometry } from './shell';

describe('shellGeometry', () => {
  const buildings = MAINLAND.buildings.filter((b) => !b.destructible);
  const g = shellGeometry(MAINLAND, buildings);

  it('is ten triangles a building, wound to face outward, inside each footprint', () => {
    expect(g.index.length / 3).toBe(buildings.length * 10);
    for (let t = 0; t < g.index.length; t += 3) {
      const [a, b, c] = [g.index[t]!, g.index[t + 1]!, g.index[t + 2]!].map((i) => [g.position[i * 3]!, g.position[i * 3 + 1]!, g.position[i * 3 + 2]!]);
      const e1 = [b![0]! - a![0]!, b![1]! - a![1]!, b![2]! - a![2]!];
      const e2 = [c![0]! - a![0]!, c![1]! - a![1]!, c![2]! - a![2]!];
      const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const n = [g.normal[g.index[t]! * 3]!, g.normal[g.index[t]! * 3 + 1]!, g.normal[g.index[t]! * 3 + 2]!];
      expect(cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]!).toBeGreaterThan(0);
    }
  });

  it('carries each building’s storeys so the shader can paint its floors', () => {
    const tallest = buildings.reduce((a, b) => (b.h > a.h ? b : a));
    let roofs = 0;
    for (let i = 0; i < g.position.length / 3; i++) if (Math.abs(g.position[i * 3 + 1]! - tallest.h) < 1e-6) roofs = Math.max(roofs, g.shell[i * 4 + 2]!);
    expect(roofs).toBeGreaterThan(tallest.h - 2);
    expect(roofs).toBeLessThan(tallest.h);
  });
});

describe('lodLevel', () => {
  it('switches with a band so a player on the line does not flicker', () => {
    expect(lodLevel(0, 100, 100)).toBe(0);
    expect(lodLevel(0, 109, 100)).toBe(1);
    expect(lodLevel(1, 95, 100)).toBe(1);
    expect(lodLevel(1, 91, 100)).toBe(0);
  });
});
