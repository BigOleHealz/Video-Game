import { describe, expect, it } from 'vitest';
import { FrameStats } from './frame-stats';

describe('FrameStats', () => {
  it('reports fps and percentiles over the window', () => {
    const s = new FrameStats(1000);
    let t = 0;
    for (let i = 0; i < 95; i++) s.push((t += 10), 10);
    for (let i = 0; i < 5; i++) s.push((t += 30), 30);
    const r = s.summary();
    expect(r.p50).toBe(10);
    expect(r.p95).toBe(30);
    expect(r.worst).toBe(30);
  });

  it('forgets frames older than the window', () => {
    const s = new FrameStats(1000);
    s.push(0, 100);
    s.push(2000, 16);
    s.push(2016, 16);
    expect(s.summary()).toMatchObject({ frames: 2, worst: 16 });
    expect(s.summary().fps).toBeCloseTo(62.5, 1);
  });

  it('is empty before any frame', () => {
    expect(new FrameStats().summary().frames).toBe(0);
  });
});
