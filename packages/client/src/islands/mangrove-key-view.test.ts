import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { placeTropicalIsland } from '@game/shared';
import { MANGROVE_KEY_LOCAL, MANGROVE_KEY_WADE } from '../../../shared/src/world/mangrove-key';
import { MangroveKeyView, planMangroveTrees } from './mangrove-key-view';

function distanceToRoute(x: number, z: number, route: readonly { x: number; z: number }[]): number {
  let distance = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!, b = route[i]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    distance = Math.min(distance, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return distance;
}

describe('Mangrove Key scenery', () => {
  it('seeds distinct density tiers without blocking the dry path', () => {
    const low = planMangroveTrees(MANGROVE_KEY_LOCAL, 'low');
    const medium = planMangroveTrees(MANGROVE_KEY_LOCAL, 'medium');
    const high = planMangroveTrees(MANGROVE_KEY_LOCAL, 'high');
    expect(low.length).toBeGreaterThan(35);
    expect(medium.length).toBeGreaterThan(low.length);
    expect(high.length).toBeGreaterThan(medium.length);
    expect(planMangroveTrees(MANGROVE_KEY_LOCAL, 'low')).toEqual(low);
    for (const tree of high) expect(distanceToRoute(tree.x, tree.z, MANGROVE_KEY_LOCAL.walkRoute)).toBeGreaterThanOrEqual(7);
    for (const tree of high) expect(distanceToRoute(tree.x, tree.z, MANGROVE_KEY_WADE)).toBeGreaterThanOrEqual(3);
    for (const tree of high) expect(Math.hypot(tree.x - 25, tree.z - 257)).toBeGreaterThanOrEqual(25);
  });

  it('culls grove sectors by frustum and releases every instance buffer', () => {
    const world = placeTropicalIsland(MANGROVE_KEY_LOCAL, 2130, -510);
    const view = new MangroveKeyView(world, 'low');
    const highView = new MangroveKeyView(world, 'high');
    expect(highView.nearTriangleEstimate).toBeLessThan(30000);
    expect(highView.farTriangleEstimate).toBeLessThan(5000);
    highView.dispose();
    expect(view.near.children).toHaveLength(4);
    expect(view.far.children).toHaveLength(1);
    const instances: THREE.InstancedMesh[] = [];
    view.group.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) instances.push(object);
    });
    expect(instances).toHaveLength(9);
    expect(instances.every((mesh) => mesh.frustumCulled && mesh.boundingSphere !== null)).toBe(true);
    expect(view.nearTriangleEstimate).toBeLessThan(30000);
    expect(view.farTriangleEstimate).toBeGreaterThan(0);
    expect(view.farTriangleEstimate).toBeLessThan(5000);
    view.update(new THREE.Vector3(2300, 2, -400));
    expect(view.near.visible).toBe(true);
    expect(view.far.visible).toBe(false);
    expect(view.ambience(new THREE.Vector3(2300, 2, -400))).toBeGreaterThan(0);
    view.update(new THREE.Vector3(2300, 2, 500));
    expect(view.near.visible).toBe(false);
    expect(view.far.visible).toBe(true);
    view.update(new THREE.Vector3(2300, 2, 1500));
    expect(view.far.visible).toBe(false);
    const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
    camera.position.set(2180, 2, -250);
    camera.lookAt(2180, 2, 100);
    camera.updateMatrixWorld(true);
    view.update(camera.position);
    expect(view.near.visible).toBe(true);
    view.group.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const groveMeshes = view.near.children.flatMap((child) => child instanceof THREE.Group ? child.children : []);
    expect(groveMeshes).toHaveLength(6);
    expect(groveMeshes.filter((mesh) => frustum.intersectsObject(mesh)).length).toBeLessThan(6);
    const disposals = instances.map((mesh) => vi.spyOn(mesh, 'dispose'));
    view.dispose();
    view.dispose();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
    expect(view.group.children).toHaveLength(0);
  });
});
