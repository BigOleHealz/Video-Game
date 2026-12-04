import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { placeTropicalIsland } from '@game/shared';
import { TURTLE_ROCKS_LOCAL, TURTLE_SNORKEL, TURTLE_TIDE_POOLS } from '../../../shared/src/world/turtle-rocks';
import { TurtleRocksView } from './turtle-rocks-view';

const origin = { x: 2700, z: -270 };
const data = {
  plan: placeTropicalIsland(TURTLE_ROCKS_LOCAL, origin.x, origin.z),
  origin,
  pools: TURTLE_TIDE_POOLS,
  snorkel: TURTLE_SNORKEL,
};

describe('Turtle Rocks visual detail', () => {
  it('keeps near detail bounded and changes level of detail with distance', () => {
    const view = new TurtleRocksView(data, 'low');
    expect(view.group.position.x).toBe(origin.x);
    expect(view.group.position.z).toBe(origin.z);
    expect(view.nearCost.draws).toBeLessThan(12);
    expect(view.nearCost.triangles).toBeLessThan(10_000);
    expect(view.farCost.draws).toBe(1);
    expect(view.farCost.triangles).toBeLessThan(1_000);
    expect(view.near.visible).toBe(true);
    view.update(180);
    expect(view.near.visible).toBe(false);
    expect(view.far.visible).toBe(true);
    view.update(500);
    expect(view.far.visible).toBe(false);
    view.dispose();
  });

  it('draws each tide pool over its shared collision depression and disposes resources', () => {
    const view = new TurtleRocksView(data, 'medium');
    const pools: THREE.Mesh[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    view.near.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        geometries.push(o.geometry);
        if (o.name === 'shallow-tide-pool') pools.push(o);
      }
    });
    expect(pools).toHaveLength(TURTLE_TIDE_POOLS.length);
    pools.forEach((mesh, i) => {
      const pool = TURTLE_TIDE_POOLS[i]!;
      const bottom = data.plan.land.terrainHeight!(pool.x + origin.x, pool.z + origin.z);
      expect(mesh.position.y - bottom).toBeCloseTo(pool.depth * 0.45);
    });
    const disposed = vi.spyOn(geometries[0]!, 'dispose');
    view.dispose();
    expect(disposed).toHaveBeenCalled();
    expect(view.group.children).toHaveLength(0);
  });
});
