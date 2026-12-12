import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { addAll } from './kit-view';

describe('addAll (ChunkSkin adds its fixed dressing)', () => {
  it('logs no error when there is nothing to add (the spawn logged "object not an instance of THREE.Object3D")', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const group = new THREE.Group();
    addAll(group, []);
    expect(err).not.toHaveBeenCalled();
    expect(group.children).toHaveLength(0);
    err.mockRestore();
  });

  it('adds every object otherwise', () => {
    const group = new THREE.Group();
    addAll(group, [new THREE.Object3D(), new THREE.Object3D()]);
    expect(group.children).toHaveLength(2);
  });
});
