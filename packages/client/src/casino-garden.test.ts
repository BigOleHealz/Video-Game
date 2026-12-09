import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CASINO_GARDEN } from '@game/shared';
import { gardenSeen } from './casino-garden';

describe('the casino garden', () => {
  it('fetches its statues and urns once it comes into view, not with the first download at the spawn', () => {
    // The perf spawn's camera: on the corner by the café, looking north up the avenue.
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1280);
    camera.position.set(7, 2.7, 40.8);
    camera.lookAt(7, 1.5, 36);
    camera.updateMatrixWorld();
    expect(gardenSeen(camera)).toBe(false);
    // Turned west, down the street to the garden.
    camera.lookAt((CASINO_GARDEN.west + CASINO_GARDEN.east) / 2, 1.5, 44);
    camera.updateMatrixWorld();
    expect(gardenSeen(camera)).toBe(true);
    // Beside it, looking away.
    camera.position.set(CASINO_GARDEN.east + 10, 2.7, 44);
    camera.lookAt(CASINO_GARDEN.east + 40, 1.5, 44);
    camera.updateMatrixWorld();
    expect(gardenSeen(camera)).toBe(true);
  });
});
