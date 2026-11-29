import { describe, expect, it } from 'vitest';
import { pickAutoTier, resolveQuality } from './quality';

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
