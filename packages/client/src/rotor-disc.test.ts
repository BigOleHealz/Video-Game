import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { AIRFRAMES, discHand } from './aircraft-view';

describe('rotor blur disc', () => {
  // The disc's smears must trail the blades: it turns about its own normal the way the blades turn.
  it('turns each rotor\'s disc the same way as its blades', () => {
    for (const frame of Object.values(AIRFRAMES)) {
      for (const r of frame.rotors) {
        const lay = new THREE.Group();
        if (r.cut.axis === 'x') lay.rotation.z = Math.PI / 2;
        if (r.cut.axis === 'z') lay.rotation.x = Math.PI / 2;
        lay.updateMatrixWorld();
        const normal = new THREE.Vector3(0, 1, 0).transformDirection(lay.matrixWorld);
        const disc = normal.multiplyScalar(discHand(r.cut.axis, r.rev));
        const blades = new THREE.Vector3(r.cut.axis === 'x' ? 1 : 0, r.cut.axis === 'y' ? 1 : 0, r.cut.axis === 'z' ? 1 : 0).multiplyScalar(Math.sign(r.rev));
        expect(disc.distanceTo(blades)).toBeLessThan(1e-6);
      }
    }
  });
});
