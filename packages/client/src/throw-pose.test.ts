import { describe, expect, it } from 'vitest';
import { THROW_DONE, THROW_READY_RIGHT, THROW_RELEASE_AT, THROW_WIND_RIGHT, throwHands } from './throw-pose';

describe('throw pose', () => {
  it('holds it at the chest, cocks it back behind the head while Fire is held', () => {
    expect(throwHands(0, Infinity).right).toEqual(THROW_READY_RIGHT);
    const cocked = throwHands(1, Infinity);
    expect(cocked.right).toEqual(THROW_WIND_RIGHT);
    // Behind the shoulder and above it, the chest coiled back.
    expect(cocked.right[2]).toBeGreaterThan(0);
    expect(cocked.right[1]).toBeGreaterThan(0);
    expect(cocked.twist).toBe(-1);
    expect(cocked.holding).toBe(true);
  });

  it('whips through over the top, lets go out ahead, and comes back to ready', () => {
    const release = throwHands(1, THROW_RELEASE_AT - 1e-6);
    expect(release.right[2]).toBeLessThan(-0.4);
    expect(release.holding).toBe(true);
    expect(throwHands(1, THROW_RELEASE_AT + 0.01).holding).toBe(false);
    const back = throwHands(0, THROW_DONE - 1e-6).right;
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(THROW_READY_RIGHT[i]!, 3);
  });
});
