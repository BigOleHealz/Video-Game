import { describe, expect, it } from 'vitest';
import { FENCE_RUNS } from '@game/shared';
import { RAZOR_STRETCH, razorChunks, segmentDistance } from './base-view';
import { PROFILES } from './quality';

describe('base razor wire', () => {
  it('splits every fence run into stretches no longer than RAZOR_STRETCH that cover it end to end', () => {
    for (const [x0, z0, x1, z1] of FENCE_RUNS) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const chunks = razorChunks(len);
      expect(chunks[0]!.from).toBe(0);
      expect(chunks.at(-1)!.to).toBe(1);
      for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.from).toBe(chunks[i - 1]!.to);
      for (const c of chunks) expect((c.to - c.from) * len).toBeLessThanOrEqual(RAZOR_STRETCH + 1e-9);
    }
  });

  it('measures distance to the nearest point of a stretch', () => {
    expect(segmentDistance(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(segmentDistance(-4, 3, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(1, 1, 2, 2, 2, 2)).toBeCloseTo(Math.SQRT2);
  });

  // The razor wire is ~75k triangles round the whole fence: drawn from the mainland it put Low over its 800k budget
  // at the perf spawn (#434). Low must draw it only near the fence.
  it('Low draws the razor wire only near the camera, and nowhere near as far as the mainland spawn', () => {
    expect(PROFILES.low.fenceDetailRange).toBeLessThan(100);
    for (const tier of ['low', 'medium', 'high'] as const) expect(PROFILES[tier].fenceDetailRange).toBeGreaterThan(0);
  });
});
