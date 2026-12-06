import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { apronConcrete, variedGrass } from './ground-variation';

describe('ground variation', () => {
  it('derives its own materials, leaving the shared kit surfaces untouched', () => {
    const base = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    base.name = 'grass';
    const grass = variedGrass(base);
    const apron = apronConcrete(base);
    expect(grass).not.toBe(base);
    expect(apron).not.toBe(base);
    expect(base.colorNode).toBeNull();
    expect(grass.colorNode).not.toBeNull();
    expect(apron.colorNode).not.toBeNull();
    expect(grass.roughness).toBe(0.95);
    for (const m of [base, grass, apron]) m.dispose();
  });
});
