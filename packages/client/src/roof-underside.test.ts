import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { roofUnderside } from './palazzo-mare-view';

describe('roof undersides', () => {
  it('face down under every roof plane, a little below it, so a roof seen from under its eaves is still there', () => {
    // One sloped triangle facing up and out.
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 1, 1, -1], 3));
    top.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 1, 1], 2));
    top.computeVertexNormals();
    const under = roofUnderside(top);
    const up = top.getAttribute('normal').getY(0);
    const down = under.getAttribute('normal').getY(0);
    expect(up).toBeGreaterThan(0);
    expect(down).toBeCloseTo(-up, 6);
    under.computeBoundingBox();
    top.computeBoundingBox();
    expect(under.boundingBox!.max.y).toBeLessThan(top.boundingBox!.max.y);
    expect(Object.keys(under.attributes).sort()).toEqual(['normal', 'position', 'uv']);
  });
});
