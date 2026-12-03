import { describe, expect, it } from 'vitest';
import { deepSeabedY, outsideShelf } from '@game/shared';
import { CITY_WITH_BASE, seabedOutcrops, wallRocks } from '@game/shared';
import type * as THREE from 'three/webgpu';
import { DropOffRocks, rockGeometry } from './drop-off-rocks';

describe('drop-off rocks', () => {
  it('lie along the lip and fallen at the wall\'s foot, bedded into the seabed, the same on every client', () => {
    const rocks = wallRocks();
    expect(rocks).toEqual(wallRocks());
    expect(rocks.length).toBeGreaterThan(800);
    for (const r of rocks) {
      const o = outsideShelf(r.x, r.z);
      expect(o).toBeGreaterThan(3);
      expect(o).toBeLessThan(100);
      // Bedded: the base sits below the seabed, and no rock stands more than a few metres proud.
      expect(r.y).toBeLessThan(deepSeabedY(r.x, r.z));
      expect(r.y + r.sy * 0.5).toBeLessThan(deepSeabedY(r.x, r.z) + 4.5);
    }
    // None stacked down the wall's face (the wall is the seabed's own strata now): along the lip or past the foot.
    expect(rocks.filter((r) => outsideShelf(r.x, r.z) > 14 && outsideShelf(r.x, r.z) < 37)).toHaveLength(0);
  });

  it('draws only the rocks near the camera, and frees everything', () => {
    const view = new DropOffRocks();
    expect(view.drawn).toBe(0);
    view.update(-60, -620);
    expect(view.drawn).toBeGreaterThan(20);
    view.update(0, 0);
    expect(view.drawn).toBe(0);
    let freed = 0;
    for (const m of view.group.children as THREE.InstancedMesh[]) m.geometry.addEventListener('dispose', () => freed++);
    view.dispose();
    expect(freed).toBe(4);
    expect(rockGeometry().attributes.position!.count).toBeLessThan(300);
  });

  it('draws the outcrops on the open floor too, never more than the meshes hold', () => {
    const rocks = [...wallRocks(), ...seabedOutcrops(CITY_WITH_BASE.lands).rocks];
    const view = new DropOffRocks(rocks, 400);
    view.update(-250, -520);
    expect(view.drawn).toBeGreaterThan(20);
    expect(view.drawn).toBeLessThanOrEqual(400);
    view.dispose();
  });
});
