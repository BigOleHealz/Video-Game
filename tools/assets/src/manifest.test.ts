import { describe, expect, it } from 'vitest';
import { assetId, lodRatios, outputName } from './manifest';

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
});
