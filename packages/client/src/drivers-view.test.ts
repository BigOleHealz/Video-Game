import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { CarPose } from './car-fleet';
import { DriversView } from './drivers-view';

const camera = new THREE.PerspectiveCamera();
const car = (id: number, x: number, occupant = 1 + (id % 3)): CarPose => ({ id, x, y: 0, z: 0, yaw: 0, wrecked: false, occupant });

describe('drivers view', () => {
  it('draws the nearest drivers and reuses bodies as cars come and go, without growing', () => {
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity());
    // Traffic streams past: each frame a different handful of cars is nearest.
    let created = 0;
    const seen = new Set<THREE.Object3D>();
    for (let f = 0; f < 400; f++) {
      const cars = Array.from({ length: 10 }, (_, i) => car(100 + ((f >> 3) + i) % 40, i * 7 + (f % 8)));
      view.update(cars, camera);
      expect(view.drawn).toBe(4);
      expect(view.group.children.length).toBe(4);
      for (const root of view.group.children) for (const body of root.children) if (!seen.has(body)) { seen.add(body); created++; }
      expect(view.spares).toBeLessThanOrEqual(4);
    }
    // Bodies are pooled: far fewer made than cars that passed through the set.
    expect(created).toBeLessThanOrEqual(12);
    view.dispose();
    expect(view.spares).toBe(0);
  });

  it('a car whose driver changed gets the new driver', () => {
    const view = new DriversView(null, new THREE.MeshBasicMaterial(), 4, 60, 3, 0, (_c, out) => out.identity());
    view.update([car(100, 5, 1)], camera);
    const first = view.group.children[0]!.children[0];
    view.update([car(100, 5, 2)], camera);
    expect(view.group.children.length).toBe(1);
    expect(view.group.children[0]!.children[0]).not.toBe(first);
    view.update([car(100, 5, 0)], camera);
    expect(view.drawn).toBe(0);
  });
});
