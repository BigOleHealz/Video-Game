import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { aoTargets } from './post';

describe('ambient occlusion targets', () => {
  // Regression: the normal target had no blending, so transparent quads (the casino fountain's mist puffs) overwrote
  // the normals over their whole rectangle and GTAO stamped growing dark squares on the pool under them.
  it('blends the normal with the material, so transparent surfaces leave the normals of what is behind them', () => {
    const t = aoTargets();
    expect(t.getBlendMode('normal').blending).toBe(THREE.MaterialBlending);
    expect(t.getBlendMode('output').blending).toBe(THREE.MaterialBlending);
    expect(Object.keys(t.outputNodes).sort()).toEqual(['normal', 'output']);
  });
});
