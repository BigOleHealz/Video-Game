import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildingLadders, CITY_WITH_BASE, BUILDING_LADDER_RAILS, type BuildingLadder } from '@game/shared';
import { BuildingLaddersView, ladderParts } from './building-ladders-view';
import { ladderLimb } from './ladder-gait';
import { WALL_RUNGS_OUT, wallRungs } from './ladder-pose';

describe('building ladders view', () => {
  const ladders = buildingLadders(CITY_WITH_BASE.lands);

  it('stands each ladder on its wall, out from it, from the ground to past the roof edge', () => {
    for (const l of [...ladders, { x: 10, z: 20, nx: 0, nz: -1, foot: 0, top: 6 } satisfies BuildingLadder]) {
      const box = new THREE.Box3();
      for (const p of ladderParts(l)) {
        p.computeBoundingBox();
        box.union(p.boundingBox!);
        p.dispose();
      }
      expect(box.min.y).toBeCloseTo(l.foot, 2);
      expect(box.max.y).toBeCloseTo(l.top + BUILDING_LADDER_RAILS + 0.025, 2);
      // Out from the wall's face along n (the rails reach back over the roof at the top).
      const along = (v: THREE.Vector3) => (v.x - l.x) * l.nx + (v.z - l.z) * l.nz;
      const ends = [along(box.min), along(box.max)].sort((a, b) => a - b);
      expect(ends[1]).toBeCloseTo(WALL_RUNGS_OUT + 0.025, 3);
      expect(ends[0]).toBeLessThan(0);
    }
  });

  it('puts the top rung under the roof edge, and the gait keeps feet on the deck past it', () => {
    for (const l of ladders) {
      const h = l.top - l.foot;
      expect(wallRungs(l) * 0.3).toBeLessThan(h);
      const foot = ladderLimb(2, h, h, wallRungs(l), h + BUILDING_LADDER_RAILS);
      expect(foot.y).toBeLessThanOrEqual(h + 0.075 + 1e-9);
    }
  });

  it('is one mesh, drawn for its warm-up frames, then only near a ladder', () => {
    const view = new BuildingLaddersView(ladders, 300);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    expect(meshes.length).toBe(1);
    const far = new THREE.Vector3(6.5, 2, 36);
    for (let i = 0; i < 3; i++) { view.update(far); expect(view.group.visible).toBe(true); }
    view.update(far);
    expect(view.group.visible).toBe(false);
    view.update(new THREE.Vector3(ladders[0]!.x + 50, 2, ladders[0]!.z));
    expect(view.group.visible).toBe(true);
    view.dispose();
    expect(new BuildingLaddersView([], 300).group.children.length).toBe(0);
  });
});
