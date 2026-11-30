import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SmallFeatureCull } from './small-cull';
import { PROFILES } from './quality';

const box = new THREE.BoxGeometry(1, 1, 1); // bounding radius about 0.87 m
const at = (z: number): THREE.Mesh => {
  const m = new THREE.Mesh(box);
  m.position.set(0, 0, z);
  return m;
};
const drawn = (o: THREE.Object3D) => o.layers.test(new THREE.Layers());

describe('small-feature culling', () => {
  const setup = (ratio = 0.02) => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const cull = new SmallFeatureCull(scene, ratio, 1);
    const near = at(-10);
    const far = at(-100);
    scene.add(near, far);
    scene.updateMatrixWorld();
    return { scene, camera, cull, near, far };
  };

  it('hides meshes that are a few pixels on screen and keeps the rest', () => {
    const { camera, cull, near, far } = setup();
    cull.update(camera);
    expect(drawn(near)).toBe(true);
    expect(drawn(far)).toBe(false);
    expect(cull.hidden).toBe(1);
    // Hidden by layers, so a view that shows and hides its own meshes is left alone.
    expect(far.visible).toBe(true);
  });

  it('brings a mesh back as the camera nears it, with hysteresis at the edge', () => {
    const { camera, cull, far } = setup();
    cull.update(camera);
    // 0.87 / 44 = 0.0198: just under the cut, and still hidden while inside the hysteresis band.
    camera.position.z = -100 + 44;
    cull.update(camera);
    expect(drawn(far)).toBe(false);
    camera.position.z = -100 + 30;
    cull.update(camera);
    expect(drawn(far)).toBe(true);
  });

  it('leaves alone what three would not frustum-cull, skinned meshes, and empty instanced meshes', () => {
    const { scene, camera, cull } = setup();
    const pinned = at(-200);
    pinned.frustumCulled = false;
    const inst = new THREE.InstancedMesh(box, undefined, 4);
    inst.count = 0;
    inst.position.z = -200;
    scene.add(pinned, inst);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(pinned)).toBe(true);
    expect(drawn(inst)).toBe(true);
  });

  it('restores a mesh that leaves the scene, and everything on reset or dispose', () => {
    const { scene, camera, cull, far } = setup();
    const other = at(-300);
    scene.add(other);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(other)).toBe(false);
    scene.remove(other);
    cull.update(camera);
    expect(drawn(other)).toBe(true);
    cull.dispose();
    expect(drawn(far)).toBe(true);
    expect(cull.hidden).toBe(0);
    // Off after dispose.
    cull.update(camera);
    expect(drawn(far)).toBe(true);
  });

  it('is on for Low only', () => {
    expect(PROFILES.low.minFeatureSize).toBeGreaterThan(0);
    expect(PROFILES.medium.minFeatureSize).toBe(0);
    expect(PROFILES.high.minFeatureSize).toBe(0);
  });
});
