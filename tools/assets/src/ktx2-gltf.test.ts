import { describe, expect, it } from 'vitest';
import { blockSize, kindFor } from './ktx2-gltf';

describe('model textures as KTX2', () => {
  it('encodes colour slots as sRGB colour, normal maps as normals, and other data as linear', () => {
    expect(kindFor(['baseColorTexture'])).toBe('color');
    expect(kindFor(['baseColorTexture', 'emissiveTexture'])).toBe('color');
    expect(kindFor(['normalTexture'])).toBe('normal');
    expect(kindFor(['metallicRoughnessTexture', 'occlusionTexture'])).toBe('orm');
  });

  it('leaves a texture used as both colour and data (or unused) alone', () => {
    expect(kindFor(['baseColorTexture', 'metallicRoughnessTexture'])).toBeNull();
    expect(kindFor([])).toBeNull();
  });

  it('rounds sides to a multiple of 4 for WebGPU block formats', () => {
    expect(blockSize(1024)).toBe(1024);
    expect(blockSize(1022)).toBe(1024);
    expect(blockSize(1)).toBe(4);
  });
});
