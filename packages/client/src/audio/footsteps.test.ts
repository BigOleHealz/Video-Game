import { describe, expect, it } from 'vitest';
import { StepTracker, strideFor, type Walker } from './footsteps';

const listener = { x: 0, y: 0, z: 0 };
const walker = (id: number, x: number, over: Partial<Walker> = {}): Walker => ({ id, x, y: 0, z: 0, active: true, ...over });

/** Walks one person along x at `speed` m/s for `seconds` at 30 Hz and returns the steps heard. */
function walk(tracker: StepTracker, speed: number, seconds: number, over: Partial<Walker> = {}): number {
  let steps = 0;
  const dt = 1 / 30;
  for (let i = 0; i <= seconds * 30; i++) steps += tracker.update([walker(1, 2 + speed * i * dt, over)], listener, dt).length;
  return steps;
}

describe('StepTracker', () => {
  it('lands one step per stride, faster when running', () => {
    const walking = walk(new StepTracker(), 1.6, 10);
    // Three seconds only: a sprinter covers 21 m, and leaves earshot after about 26.
    const sprinting = (walk(new StepTracker(), 7.14, 3) * 10) / 3;
    expect(walking).toBeGreaterThanOrEqual(Math.floor(16 / strideFor(1.6)) - 2);
    expect(walking).toBeLessThanOrEqual(Math.ceil(16 / strideFor(1.6)) + 1);
    // A sprint covers 4.5x the ground, with longer strides: more steps a second, but not 4.5x.
    expect(sprinting).toBeGreaterThan(walking);
    expect(sprinting).toBeLessThan(walking * 4.5);
  });

  it('is silent when standing, in a car or dead', () => {
    expect(walk(new StepTracker(), 0, 5)).toBe(0);
    expect(walk(new StepTracker(), 3.4, 5, { active: false })).toBe(0);
  });

  it('ignores walkers out of earshot and caps how many it tracks', () => {
    const t = new StepTracker(26, 3);
    const many = Array.from({ length: 10 }, (_, i) => walker(i + 1, 5 + i));
    t.update(many, listener, 1 / 30);
    expect(t.tracked).toBe(3);
    t.update([walker(1, 100)], listener, 1 / 30);
    expect(t.tracked).toBe(0);
  });

  it('does not step on a teleport', () => {
    const t = new StepTracker();
    t.update([walker(1, 2)], listener, 1 / 30);
    t.update([walker(1, 2.1)], listener, 1 / 30);
    expect(t.update([walker(1, 12)], listener, 1 / 30)).toEqual([]);
  });

  it('steps louder at a run than at a walk', () => {
    const gains = (speed: number): number => {
      const t = new StepTracker();
      const dt = 1 / 30;
      let g = 0;
      for (let i = 0; i < 120 && !g; i++) g = t.update([walker(1, 2 + speed * i * dt)], listener, dt)[0]?.gain ?? 0;
      return g;
    };
    expect(gains(7.14)).toBeGreaterThan(gains(1.6));
  });
});
