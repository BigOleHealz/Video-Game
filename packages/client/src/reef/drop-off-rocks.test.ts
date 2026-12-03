import { describe, expect, it } from 'vitest';
import { deepSeabedY, outsideShelf } from '@game/shared';
import { wallRocks } from '@game/shared';
import { DropOffRocks, rockGeometry } from './drop-off-rocks';

describe('drop-off rocks', () => {
  it('line the wall past the plateau, bedded into the slope, the same on every client', () => {
    const rocks = wallRocks();
    expect(rocks).toEqual(wallRocks());
    expect(rocks.length).toBeGreaterThan(1500);
    for (const r of rocks) {
      const o = outsideShelf(r.x, r.z);
      expect(o).toBeGreaterThan(3);
      expect(o).toBeLessThan(100);
      // Bedded: the base sits below the seabed, and no rock stands more than a few metres proud.
      expect(r.y).toBeLessThan(deepSeabedY(r.x, r.z));
      expect(r.y + r.sy * 0.5).toBeLessThan(deepSeabedY(r.x, r.z) + 4.5);
    }
    // Most of them on the steep part of the wall.
    expect(rocks.filter((r) => outsideShelf(r.x, r.z) > 12 && outsideShelf(r.x, r.z) < 41).length / rocks.length).toBeGreaterThan(0.6);
  });

  it('draws only the rocks near the camera, and frees everything', () => {
    const view = new DropOffRocks();
    expect(view.mesh.count).toBe(0);
    view.update(-60, -620);
    expect(view.mesh.count).toBeGreaterThan(20);
    expect(view.mesh.count).toBeLessThanOrEqual(view.mesh.instanceMatrix.count);
    view.update(0, 0);
    expect(view.mesh.count).toBe(0);
    let freed = 0;
    view.mesh.geometry.addEventListener('dispose', () => freed++);
    view.dispose();
    expect(freed).toBe(1);
    expect(rockGeometry().attributes.position!.count).toBeLessThan(300);
  });
});
