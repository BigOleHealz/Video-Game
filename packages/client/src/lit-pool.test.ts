import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { litPoolMaterial } from './lit-pool';

describe('lit pools', () => {
  it('light the ground (multiply what is drawn) instead of adding a flat glow over it', () => {
    const m = litPoolMaterial({ name: 'test-pool' });
    // out = src * dst + dst: dark asphalt stays dark asphalt, only brighter, with its grain and paint.
    expect(m.blending).toBe(THREE.CustomBlending);
    expect(m.blendSrc).toBe(THREE.DstColorFactor);
    expect(m.blendDst).toBe(THREE.OneFactor);
    expect(m.depthWrite).toBe(false);
    expect(m.opacity).toBe(0);
    m.dispose();
  });
});
