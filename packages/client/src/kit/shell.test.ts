import { describe, expect, it } from 'vitest';
import { MAINLAND, walkInBase, walkInFloor } from '@game/shared';
import { lodLevel, shellGeometry } from './shell';

describe('shellGeometry', () => {
  // What the kit city draws: everything but the street walk-ins (an intact tower is drawn whole there).
  const buildings = MAINLAND.buildings.filter((b) => !b.destructible || walkInBase(b) > 0);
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

describe('shellGeometry slices', () => {
  it("draws a damaged tower's lower storeys only, still painted by the whole tower's storeys", () => {
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-maravela')!;
    const top = walkInFloor(tower);
    expect(top).toBeGreaterThan(10);
    const whole = shellGeometry(MAINLAND, [tower]);
    const cut = shellGeometry(MAINLAND, [tower], new Map([[tower.id, [0, top] as const]]));
    const ys = (g: typeof cut) => Array.from({ length: g.position.length / 3 }, (_, i) => g.position[i * 3 + 1]!);
    expect(Math.max(...ys(whole))).toBeCloseTo(tower.h, 4);
    expect(Math.max(...ys(cut))).toBeCloseTo(top, 4);
    // The wall's v is the height, so the windows stay where the whole tower's are; the storeys are the whole tower's.
    for (let i = 0; i < cut.position.length / 3; i++) {
      if (Math.abs(cut.normal[i * 3 + 1]!) > 0.5) continue;
      expect(cut.uv[i * 2 + 1]).toBeCloseTo(cut.position[i * 3 + 1]!, 4);
      expect(cut.shell[i * 4 + 2]).toBeCloseTo(whole.shell[i * 4 + 2]!, 6);
    }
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
