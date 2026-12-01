import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { PickupsView } from './pickups-view';

describe('weapon pickups', () => {
  it('waits quietly for a file-backed model, then attaches its meshes on a later snapshot', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicNodeMaterial();
    let loaded = false;
    const view = new PickupsView({ model: () => {
      const model = new THREE.Group();
      if (loaded) model.add(new THREE.Mesh(geometry, material));
      return model;
    } });
    const pickups = [{ id: 1, weapon: 2, x: 1, y: 0, z: 3 }];
    try {
      view.sync(pickups);
      view.sync(pickups);
      expect(error).not.toHaveBeenCalled();
      const model = view.group.children[0]!.children[0]!.children[0]!;
      expect(model.children).toHaveLength(0);
      loaded = true;
      view.sync(pickups);
      expect(model.children).toHaveLength(1);
      view.sync(pickups);
      expect(model.children).toHaveLength(1);
      expect(error).not.toHaveBeenCalled();
    } finally {
      view.dispose();
      geometry.dispose();
      material.dispose();
      error.mockRestore();
    }
  });
});
