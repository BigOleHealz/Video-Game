import { describe, expect, it } from 'vitest';
import { angleTo, BodyTurn, turnToward } from './body-turn';
import { READY_TICKS, readyHold } from './input';

describe('body turn', () => {
  it('turns the short way round across the +-180 degree seam', () => {
    expect(angleTo(3, -3)).toBeCloseTo(2 * Math.PI - 6, 6);
    expect(angleTo(-3, 3)).toBeCloseTo(6 - 2 * Math.PI, 6);
    const next = turnToward(3, -3, 1 / 60);
    // Moving past PI toward -3, never back through 0.
    expect(Math.abs(angleTo(next, Math.PI))).toBeLessThan(Math.abs(angleTo(3, Math.PI)));
  });

  // Regression: running one way and firing another, the body (and head) snapped round in one frame.
  it('spreads a 180 degree turn over several frames, and is on the target within a quarter second', () => {
    const turn = new BodyTurn();
    turn.yaw(1, 0, 1 / 60);
    let yaw = 0;
    let worst = 0;
    for (let f = 1; f <= 15; f++) {
      const next = turn.yaw(1, Math.PI - 0.01, 1 / 60);
      worst = Math.max(worst, Math.abs(angleTo(yaw, next)));
      yaw = next;
    }
    expect(worst).toBeLessThan(0.8);
    expect(Math.abs(angleTo(yaw, Math.PI - 0.01))).toBeLessThan(0.1);
  });

  it('snaps when asked (seated, first seen)', () => {
    const turn = new BodyTurn();
    expect(turn.yaw(2, 1.5, 1 / 60)).toBe(1.5);
    expect(turn.yaw(2, -1.5, 1 / 60, true)).toBe(-1.5);
  });

  it('keeps facing the aim for the ready hold after the trigger comes up, then lets go', () => {
    let left = readyHold(0, true);
    expect(left).toBe(READY_TICKS);
    for (let t = 0; t < READY_TICKS - 1; t++) left = readyHold(left, false);
    expect(left).toBeGreaterThan(0);
    expect(readyHold(left, false)).toBe(0);
    // Taps closer together than the hold never let the body turn back between them.
    expect(readyHold(5, true)).toBe(READY_TICKS);
  });
});
