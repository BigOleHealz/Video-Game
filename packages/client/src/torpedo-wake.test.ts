import { describe, expect, it } from 'vitest';
import { RISE, SAMPLE_STEP, TorpedoWakes, WAKE_LIFE, wakeAlpha, wakeHalfWidth } from './torpedo-wake';

describe('torpedo wake', () => {
  it('comes up behind the torpedo, then fades out by WAKE_LIFE', () => {
    expect(wakeAlpha(0)).toBe(0);
    expect(wakeAlpha(RISE * 0.3)).toBeLessThan(wakeAlpha(RISE));
    expect(wakeAlpha(RISE)).toBeGreaterThan(0.9);
    expect(wakeAlpha(WAKE_LIFE * 0.5)).toBeLessThan(wakeAlpha(RISE));
    expect(wakeAlpha(WAKE_LIFE)).toBe(0);
  });

  it('spreads wider with age, within a few metres', () => {
    expect(wakeHalfWidth(1)).toBeGreaterThan(wakeHalfWidth(0));
    expect(wakeHalfWidth(WAKE_LIFE)).toBeGreaterThan(wakeHalfWidth(2));
    expect(wakeHalfWidth(WAKE_LIFE)).toBeLessThanOrEqual(5);
  });

  it('lays a line while the torpedo runs, keeps it after the torpedo goes, and frees it once faded', () => {
    const wakes = new TorpedoWakes();
    for (let i = 0; i < 60; i++) wakes.update([{ id: 7, x: i * SAMPLE_STEP * 0.5, z: 0, dx: 1, dz: 0 }], 0.1);
    expect(wakes.count).toBe(1);
    expect(wakes.group.children.length).toBe(1);
    // The torpedo goes off: its line stays on the water a while...
    wakes.update([], 1);
    expect(wakes.count).toBe(1);
    // ...and is gone (mesh and geometry freed) once it has faded.
    for (let t = 0; t < WAKE_LIFE + 2; t += 0.5) wakes.update([], 0.5);
    expect(wakes.count).toBe(0);
    expect(wakes.group.children.length).toBe(0);
    wakes.dispose();
  });

  it('caps how many wakes are on the water', () => {
    const wakes = new TorpedoWakes();
    for (let id = 0; id < 20; id++) wakes.update([{ id, x: id * 100, z: 0, dx: 1, dz: 0 }], 0.1);
    expect(wakes.count).toBeLessThanOrEqual(6);
    wakes.dispose();
  });
});
