import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { releaseClone } from './release';

describe('releaseClone', () => {
  it('tells the renderer every mesh of a dropped clone is gone, and frees its skeletons, without touching the shared parts', () => {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    const source = new THREE.Group();
    const bone = new THREE.Bone();
    const skinned = new THREE.SkinnedMesh(geometry, material);
    skinned.add(bone);
    skinned.bind(new THREE.Skeleton([bone]));
    source.add(skinned, new THREE.Mesh(geometry, material));
    const clone = source.clone();

    // The renderer's render objects listen for `dispose` on their mesh (three's RenderObject.onObjectDispose).
    const heard: THREE.Object3D[] = [];
    clone.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => heard.push(o)); });
    const skeleton = (clone.children[0] as THREE.SkinnedMesh).skeleton;
    const freed = vi.spyOn(skeleton, 'dispose');
    const geometryGone = vi.fn();
    const materialGone = vi.fn();
    geometry.addEventListener('dispose', geometryGone);
    material.addEventListener('dispose', materialGone);

    releaseClone(clone);
    expect(heard).toHaveLength(2);
    expect(freed).toHaveBeenCalled();
    // Shared with the source and every other clone: left alone.
    expect(geometryGone).not.toHaveBeenCalled();
    expect(materialGone).not.toHaveBeenCalled();
  });
});
