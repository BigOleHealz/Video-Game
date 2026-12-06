import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { metreUvs } from './casino-forecourt';

describe('forecourt paving UVs', () => {
  it('runs in world metres on the level, so the paver texture keeps its real size across the slab', () => {
    const g = metreUvs(new THREE.BoxGeometry(20, 0.02, 10).translate(-90, 0.01, 44));
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    for (let k = 0; k < pos.count; k++) {
      if (nrm.getY(k) < 0.5) continue;
      expect(uv.getX(k)).toBeCloseTo(pos.getX(k));
      expect(uv.getY(k)).toBeCloseTo(-pos.getZ(k));
    }
  });
});
