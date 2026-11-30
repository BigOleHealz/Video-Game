import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DRY_TIME, Wetness } from './wetness';

function avatar() {
  const shared = new THREE.MeshStandardMaterial({ color: 0xc08060, roughness: 0.8 });
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  root.add(mesh);
  return { root, mesh, shared };
}

describe('wet characters', () => {
  it('darken and gloss up in the water on their own material copy, then dry and get the shared one back', () => {
    const w = new Wetness();
    const a = avatar();
    w.update(1, a.root, true, 1 / 60);
    expect(a.mesh.material).not.toBe(a.shared);
    const wet = a.mesh.material as THREE.MeshStandardMaterial;
    expect(wet.roughness).toBeLessThan(a.shared.roughness);
    expect(wet.color.r).toBeLessThan(a.shared.color.r);
    // The shared material is untouched.
    expect(a.shared.roughness).toBe(0.8);
    // Half dry after half the drying time.
    for (let t = 0; t < DRY_TIME / 2; t += 0.5) w.update(1, a.root, false, 0.5);
    expect(w.level(1)).toBeCloseTo(0.5, 1);
    for (let t = 0; t < DRY_TIME; t += 0.5) w.update(1, a.root, false, 0.5);
    expect(w.level(1)).toBe(0);
    expect(a.mesh.material).toBe(a.shared);
  });

  it('leaves dry characters alone', () => {
    const w = new Wetness();
    const a = avatar();
    w.update(2, a.root, false, 1);
    expect(a.mesh.material).toBe(a.shared);
  });
});
