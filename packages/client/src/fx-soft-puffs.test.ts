import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Effects } from './fx';
import { reflects } from './water/water';
import { isScreenOnly } from './screen-only';

const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 5, 40);

describe('soft puffs', () => {
  it('stay out of the water reflection however high the smoke rises (each extra pass made its own depth copy)', () => {
    const fx = new Effects(1, false, true);
    fx.airBlast({ x: 0, y: 2, z: 0, yaw: 0, half: 8, ground: 0 }, camera);
    for (let t = 0; t < 3; t += 0.1) fx.update(0.1, camera, 1);
    fx.group.updateMatrixWorld(true);
    const puffs: THREE.InstancedMesh[] = [];
    fx.group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh && m.count > 0 && (m.renderOrder === 2 || m.renderOrder === 3)) puffs.push(m);
    });
    expect(puffs.length).toBeGreaterThan(0);
    for (const m of puffs) {
      expect(isScreenOnly(m)).toBe(true);
      expect(reflects(m)).toBe(false);
    }
    fx.dispose();
  });
});
