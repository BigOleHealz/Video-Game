import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { aoTargets } from '../post';
import { matchMrtOutputs } from './water';

describe("the reflection's target", () => {
  it("gets the scene pass's named outputs, so reflected materials build the main pass's programs", () => {
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType });
    expect(matchMrtOutputs(target, aoTargets())).toBe(true);
    expect(target.textures.map((t) => t.name)).toEqual(['output', 'normal']);
    // The reflection's own colour stays the first texture (what the water samples), with its mipmaps.
    expect(target.texture.name).toBe('output');
    // A second call (every drawn frame) adds nothing.
    expect(matchMrtOutputs(target, aoTargets())).toBe(true);
    expect(target.textures).toHaveLength(2);
    expect(target.textures[1]!.generateMipmaps).toBe(false);
    // Resizing (the reflector does every frame) resizes every output.
    target.setSize(64, 32);
    expect(target.textures.map((t) => { const i = t.image as { width: number; height: number }; return [i.width, i.height]; })).toEqual([[64, 32], [64, 32]]);
  });

  it('is left alone without an MRT (Low, or ambient occlusion off)', () => {
    const target = new THREE.RenderTarget(1, 1);
    expect(matchMrtOutputs(target, null)).toBe(false);
    expect(target.textures).toHaveLength(1);
    expect(target.texture.name).toBe('');
  });
});
