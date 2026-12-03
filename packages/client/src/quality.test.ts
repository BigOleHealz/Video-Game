import { describe, expect, it } from 'vitest';
import { pickAutoTier, PROFILES, renderScale, resolveQuality } from './quality';

describe('quality tiers', () => {
  it('puts phones on Low', () => {
    expect(pickAutoTier({ mobile: true, webgpu: true, gpu: 'Apple GPU' })).toBe('low');
  });
  it('puts low-memory devices on Low', () => {
    expect(pickAutoTier({ mobile: false, webgpu: false, memoryGb: 2 })).toBe('low');
  });
  it('puts integrated laptops on Medium', () => {
    expect(pickAutoTier({ mobile: false, webgpu: true, gpu: 'Intel(R) Iris(R) Xe Graphics', cores: 8 })).toBe('medium');
  });
  it('puts discrete GPUs with enough cores on High', () => {
    expect(pickAutoTier({ mobile: false, webgpu: true, gpu: 'NVIDIA GeForce RTX 4070', cores: 16 })).toBe('high');
  });
  it('honours an explicit setting over the guess', () => {
    expect(resolveQuality('low', { mobile: false, webgpu: true, gpu: 'NVIDIA RTX 4090', cores: 32 }).tier).toBe('low');
  });
});

describe('Low triangle knobs', () => {
  it('caps cars, uses the lightest car LOD and culls palms on Low only', () => {
    expect(Number.isFinite(PROFILES.low.maxCars)).toBe(true);
    expect(Number.isFinite(PROFILES.low.palmRange)).toBe(true);
    expect(PROFILES.low.carLod).toBeGreaterThan(PROFILES.medium.carLod);
    for (const tier of ['medium', 'high'] as const) {
      expect(PROFILES[tier].maxCars).toBe(Infinity);
      expect(PROFILES[tier].palmRange).toBe(Infinity);
    }
    expect(PROFILES.medium.carLod).toBe(1);
    expect(PROFILES.high.carLod).toBe(0);
  });
});

describe('render scale', () => {
  it('keeps High sharp on Retina but drops MSAA there, where SMAA and the extra pixels already smooth edges', () => {
    expect(renderScale(PROFILES.high, 'auto', 2)).toEqual({ pixelRatio: 2, msaa: false });
    expect(renderScale(PROFILES.high, 'auto', 3)).toEqual({ pixelRatio: 2, msaa: false });
  });
  it('keeps MSAA on High at 1x and when the player lowers the resolution', () => {
    expect(renderScale(PROFILES.high, 'auto', 1)).toEqual({ pixelRatio: 1, msaa: true });
    expect(renderScale(PROFILES.high, 'balanced', 2)).toEqual({ pixelRatio: 1.5, msaa: true });
    expect(renderScale(PROFILES.high, 'fast', 2)).toEqual({ pixelRatio: 1, msaa: true });
  });
  it('leaves Medium and Low as they were on auto', () => {
    expect(renderScale(PROFILES.medium, 'auto', 2)).toEqual({ pixelRatio: 1.5, msaa: true });
    expect(renderScale(PROFILES.medium, 'auto', 1)).toEqual({ pixelRatio: 1, msaa: true });
    expect(renderScale(PROFILES.low, 'auto', 3)).toEqual({ pixelRatio: 1, msaa: false });
    expect(renderScale(PROFILES.low, 'sharp', 2)).toEqual({ pixelRatio: 2, msaa: false });
  });
  it('treats a missing devicePixelRatio as 1', () => {
    expect(renderScale(PROFILES.high, 'auto', 0).pixelRatio).toBe(1);
  });
  it('redraws the water reflection every other frame on Medium and High', () => {
    expect(PROFILES.high.water.reflectionInterval).toBe(2);
    expect(PROFILES.medium.water.reflectionInterval).toBe(2);
  });
});
