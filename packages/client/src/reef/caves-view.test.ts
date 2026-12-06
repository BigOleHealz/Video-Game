import { describe, expect, it } from 'vitest';
import { CAVE_COLLISION_CELL, CAVE_NODES, caveStone, WATER_LEVEL } from '@game/shared';
import * as THREE from 'three/webgpu';
import { beamReach, CAVE_BUDGET_MS, CAVE_NEAR_BUDGET_MS, caveBuildBudget, caveGeometrySteps, DiveLights, diveLightOn, guidelinePoints, inPocketAir } from './caves-view';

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
    const count = geometry.getAttribute('position').count;
    expect(geometry.getAttribute('shade').count).toBe(count);
    const deep = geometry.getAttribute('deep');
    expect(deep.count).toBe(count);
    // Most of it is deep in the dark.
    let dark = 0;
    for (let i = 0; i < count; i++) if (deep.getX(i) > 0.8) dark++;
    expect(dark / count).toBeGreaterThan(0.6);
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
    const d = { x: 0, y: -30, z: 0, dx: 0, dy: 0, dz: -1, reach: 5.4 };
    lights.update({ ...d, reach: 2 }, [d, d, d]);
    expect(lights.lit).toBe(3);
    lights.update(null, []);
    expect(lights.lit).toBe(0);
    lights.dispose();
  });

  it('keeps a light off the rock ahead and dims it rather than blow the wall out white', () => {
    const lights = new DiveLights();
    const group = lights.group.children.filter((c): c is THREE.PointLight => c instanceof THREE.PointLight);
    const d = { x: 0, y: -30, z: 0, dx: 0, dy: 0, dz: -1 };
    lights.update({ ...d, reach: 5.4 }, []);
    const open = group[0]!.intensity;
    expect(group[0]!.position.z).toBeCloseTo(-3.2);
    lights.update({ ...d, reach: 0.8 }, []);
    expect(-group[0]!.position.z).toBeLessThan(0.5);
    expect(group[0]!.intensity).toBeLessThan(open * 0.25);
    lights.dispose();
    // In a passage the beam meets stone; in open water it reaches as far as a light hangs.
    const a = CAVE_NODES.a2;
    expect(beamReach(a, 0, -1, 0)).toBeLessThan(5);
    expect(beamReach({ x: 150, y: -12, z: -640 }, 0, 0, -1)).toBeCloseTo(4.5);
  });

  it('spills my lamp back onto me from a free slot, and gives the slot back to another diver', () => {
    const lights = new DiveLights();
    const group = lights.group.children.filter((c): c is THREE.PointLight => c instanceof THREE.PointLight);
    const d = { x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: -1, reach: 2.4 };
    lights.update(d, [], { x: 0, y: 1.25, z: 1.5 });
    expect(lights.lit).toBe(2);
    const fill = group[2]!;
    expect(fill.position.z).toBeCloseTo(1.5);
    expect(fill.distance).toBeLessThan(6);
    expect(fill.intensity).toBeLessThan(group[0]!.intensity * 0.2);
    // Another diver's light takes the slot (at full range); with no lamp of mine there's no spill.
    lights.update(d, [d, d], { x: 0, y: 1.25, z: 1.5 });
    expect(fill.distance).toBeGreaterThan(10);
    lights.update(null, [], { x: 0, y: 1.25, z: 1.5 });
    expect(lights.lit).toBe(0);
    lights.dispose();
  });

  it('knows a pocket’s air from its water', () => {
    expect(inPocketAir(CAVE_NODES.p1.x, WATER_LEVEL - 21, CAVE_NODES.p1.z)).toBe(true);
    expect(inPocketAir(CAVE_NODES.p1.x, WATER_LEVEL - 23, CAVE_NODES.p1.z)).toBe(false);
  });
});

describe('Blackwater Caves built before a diver gets there (#985)', () => {
  const mouth = CAVE_NODES.mouthA;
  const a1 = CAVE_NODES.a1;
  it('starts from the surface on the way, not only once the camera is under', () => {
    expect(caveBuildBudget(mouth.x, WATER_LEVEL + 1.5, mouth.z - 150)).toBe(CAVE_BUDGET_MS);
    expect(caveBuildBudget(mouth.x, WATER_LEVEL + 3, mouth.z - 20)).toBe(CAVE_NEAR_BUDGET_MS);
  });
  it('hurries near the mouths, and finishes at once with the camera already in a tunnel', () => {
    expect(caveBuildBudget(mouth.x, mouth.y, mouth.z - 12)).toBe(CAVE_NEAR_BUDGET_MS);
    expect(caveBuildBudget(a1.x, a1.y, a1.z)).toBe(Infinity);
  });
  it('waits far off, and for an aircraft passing over', () => {
    expect(caveBuildBudget(mouth.x + 400, WATER_LEVEL - 5, mouth.z)).toBe(0);
    expect(caveBuildBudget(mouth.x, WATER_LEVEL + 120, mouth.z)).toBe(0);
  });
});
