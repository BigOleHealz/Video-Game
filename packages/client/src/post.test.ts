import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { aoTargets, gradeFor } from './post';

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

describe('daytime colour grade', () => {
  it('is +15% saturation by day and neutral at night, so dusk and night are not oversaturated', () => {
    expect(gradeFor(0).saturation).toBeCloseTo(1.15);
    expect(gradeFor(0).gamma).toBeCloseTo(1.1);
    expect(gradeFor(1)).toEqual({ saturation: 1, gamma: 1 });
    expect(gradeFor(0.5).saturation).toBeCloseTo(1.075);
    expect(gradeFor(2).saturation).toBe(1);
    expect(gradeFor(-1).saturation).toBeCloseTo(1.15);
  });
});
