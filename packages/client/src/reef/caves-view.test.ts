import { describe, expect, it } from 'vitest';
import { CAVE_COLLISION_CELL, CAVE_NODES, caveStone, WATER_LEVEL } from '@game/shared';
import { caveGeometrySteps, DiveLights, diveLightOn, guidelinePoints, inPocketAir } from './caves-view';

const build = (cell: number) => {
  const steps = caveGeometrySteps(cell);
  let n = 0;
  for (;;) {
    const s = steps.next();
    if (s.done) return { geometry: s.value, steps: n };
    n++;
  }
};

describe('Blackwater Caves drawn', () => {
  it('builds in many small steps, dark inside, within its triangle share on every tier', () => {
    const { geometry, steps } = build(CAVE_COLLISION_CELL);
    expect(steps).toBeGreaterThan(50);
    const shade = geometry.getAttribute('shade');
    expect(shade.count).toBe(geometry.getAttribute('position').count);
    // Most of it is deep in the dark.
    let dark = 0;
    for (let i = 0; i < shade.count; i++) if (shade.getX(i) > 0.8) dark++;
    expect(dark / shade.count).toBeGreaterThan(0.6);
    expect(geometry.index!.count / 3).toBeLessThan(40_000);
    expect(build(0.6).geometry.index!.count / 3).toBeLessThan(70_000);
  });

  it('lays the guideline in the passage’s water, mouth to stash', () => {
    const points = guidelinePoints();
    expect(points.length).toBeGreaterThan(6);
    for (const p of points) expect(caveStone(p.x, p.y, p.z)).toBeGreaterThan(0);
  });

  it('lights a diver’s lamp in the caves and deep, not in the shallows', () => {
    const s = CAVE_NODES.stash;
    expect(diveLightOn(s.x, s.y, s.z, WATER_LEVEL)).toBe(true);
    expect(diveLightOn(0, WATER_LEVEL - 5, -300, WATER_LEVEL)).toBe(false);
    expect(diveLightOn(0, WATER_LEVEL - 35, -700, WATER_LEVEL)).toBe(true);
  });

  it('places my light and the nearest others’, and puts them out when nobody’s lit', () => {
    const lights = new DiveLights();
    const d = { x: 0, y: -30, z: 0, dx: 0, dy: 0, dz: -1 };
    lights.update({ ...d, reach: 2 }, [d, d, d]);
    expect(lights.lit).toBe(3);
    lights.update(null, []);
    expect(lights.lit).toBe(0);
    lights.dispose();
  });

  it('knows a pocket’s air from its water', () => {
    expect(inPocketAir(CAVE_NODES.p1.x, WATER_LEVEL - 21, CAVE_NODES.p1.z)).toBe(true);
    expect(inPocketAir(CAVE_NODES.p1.x, WATER_LEVEL - 23, CAVE_NODES.p1.z)).toBe(false);
  });
});
