import { describe, expect, it } from 'vitest';
import { assetId, lodRatios, lodTextureSize, modelLodRatios, outputName } from './manifest';

describe('asset manifest helpers', () => {
  it('derives ids from the path under assets/models', () => {
    expect(assetId('/r/assets/models', '/r/assets/models/civilians/civilian-1.glb')).toBe('civilians/civilian-1');
  });
  it('names outputs by content so changed files get new URLs', () => {
    const a = outputName('civilians/civilian-1', 0, new Uint8Array([1]));
    const b = outputName('civilians/civilian-1', 0, new Uint8Array([2]));
    expect(a).toMatch(/^models\/civilians__civilian-1\.lod0\.[0-9a-f]{10}\.glb$/);
    expect(a).not.toBe(b);
  });
  it('only makes LODs for models that need them', () => {
    expect(lodRatios(1500)).toEqual([1]);
    expect(lodRatios(9000)).toHaveLength(2);
    expect(lodRatios(186000)).toHaveLength(3);
  });
  it('gives people a third LOD with quarter-size textures for the Low tier', () => {
    expect(modelLodRatios('characters/civilian-1', 9000)).toEqual([1, 0.4, 0.4]);
    expect(modelLodRatios('props/bench', 9000)).toHaveLength(2);
    expect(lodTextureSize('characters/civilian-1', 1, 2048)).toBe(1024);
    expect(lodTextureSize('characters/civilian-1', 2, 2048)).toBe(512);
    expect(lodTextureSize('cars/x', 2, 2048)).toBe(256);
  });
});
