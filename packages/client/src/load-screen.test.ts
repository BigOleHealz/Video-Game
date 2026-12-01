import { describe, expect, it } from 'vitest';
import { LOAD_STEPS, loadShare, type LoadStep } from './load-screen';

describe('loading bar', () => {
  it('starts empty, only moves forward through the steps and ends full', () => {
    const steps = Object.keys(LOAD_STEPS) as LoadStep[];
    expect(loadShare(steps[0]!, 0)).toBe(0);
    expect(loadShare(steps.at(-1)!, 1)).toBeCloseTo(1);
    let last = -1;
    for (const step of steps) {
      for (const part of [0, 0.5, 1]) {
        const share = loadShare(step, part);
        expect(share).toBeGreaterThanOrEqual(last);
        last = share;
      }
    }
  });

  it('clamps a step\'s progress to its own slice', () => {
    expect(loadShare('shaders', 2)).toBe(loadShare('shaders', 1));
    expect(loadShare('shaders', 1)).toBeCloseTo(loadShare('join', 0));
    expect(loadShare('shaders', -1)).toBe(loadShare('shaders', 0));
  });
});
