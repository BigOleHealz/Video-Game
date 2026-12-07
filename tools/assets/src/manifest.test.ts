import { describe, expect, it } from 'vitest';
import { assetId, LOCK_BORDERS, isFlatNormal, lodError, lodRatios, lodTextureSize, modelLodRatios, outputName } from './manifest';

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
    // And the street furniture a lighter one for Low, small as it is.
    expect(modelLodRatios('props/street/parking-meter', 1999)).toEqual([1, 0.3]);
    expect(modelLodRatios('props/street/bench', 630)).toEqual([1]);
    expect(lodTextureSize('characters/civilian-1', 1, 2048)).toBe(1024);
    expect(lodTextureSize('characters/civilian-1', 2, 2048)).toBe(512);
    expect(lodTextureSize('cars/x', 2, 2048)).toBe(256);
  });
  it("keeps the cruiser's last LOD tight enough not to fold its deck away", () => {
    expect(lodError('props/bench', 1)).toBe(0.01);
    expect(lodError('props/bench', 2)).toBe(0.2);
    // At 0.2 the SS Minnow's teak deck became a skewed wedge and its bow deck vanished (seen through to the hull).
    expect(lodError('ss-minnow-iii', 2)).toBeLessThanOrEqual(0.02);
  });
  it("keeps the helicopters' and the tank's middle LOD (Low's close-up) tight enough for cockpit frames and wheels", () => {
    // At 0.01 of a 20 m helicopter (20 cm) the Black Hawk's cockpit frames folded into shards and its wheels into polygons.
    for (const id of ['military/uh-60-black-hawk', 'military/ah-64-apache', 'military/m1-abrams']) expect(lodError(id, 1)).toBeLessThanOrEqual(0.003);
    expect(lodError('military/uh-60-black-hawk', 2)).toBe(0.2);
  });
  it("keeps the destroyer's LOD1 (Low draws it from her own deck) from eating her deck edge", () => {
    // At 0.01 of 154 m (1.5 m) a strip of her starboard foredeck went, leaving its fittings floating over the sea.
    expect(lodError('destroyer', 1)).toBeLessThanOrEqual(0.002);
  });
});

describe('isFlatNormal', () => {
  it('leaves out a normal map whose X and Y never move off 128', () => {
    expect(isFlatNormal([{ stdev: 0 }, { stdev: 0.02 }, { stdev: 0.06 }])).toBe(true);
    expect(isFlatNormal([{ stdev: 0.89 }, { stdev: 0.94 }, { stdev: 0.82 }])).toBe(true);
  });
  it('keeps any normal map with real relief', () => {
    expect(isFlatNormal([{ stdev: 7.6 }, { stdev: 7.7 }, { stdev: 8.6 }])).toBe(false);
    // Relief along one axis only (planks) still counts.
    expect(isFlatNormal([{ stdev: 0.5 }, { stdev: 12.4 }, { stdev: 4.5 }])).toBe(false);
  });
});

describe('the patrol officer on Low', () => {
  // Regression: at the cast's default Low LOD (the same mesh as Medium's) the officer was ~5k triangles, a third more than
  // anyone else, and Low's triangle check counts every capped person at the heaviest body.
  it('is cut to about the street cast and simplified with its borders locked', () => {
    const ratios = modelLodRatios('characters/civilian-6', 12445);
    expect(ratios).toHaveLength(3);
    expect(12445 * ratios[2]!).toBeLessThan(4100);
    expect(LOCK_BORDERS.has('characters/civilian-6')).toBe(true);
  });
});
