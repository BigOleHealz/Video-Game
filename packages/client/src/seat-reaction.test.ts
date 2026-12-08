import { describe, expect, it } from 'vitest';
import { bleedsOnGround, hitCurve, HIT_REACTION_TIME, NO_REACTION, pushInCar, seatReaction } from './seat-reaction';

describe('seated hit reactions (#783)', () => {
  it('snaps fast, wobbles, and is gone by the end without a step', () => {
    expect(hitCurve(0)).toBe(0);
    // Most of the way there within a tenth of a second, the peak early.
    expect(hitCurve(0.08)).toBeGreaterThan(0.6);
    let peak = 0;
    let at = 0;
    for (let t = 0; t < HIT_REACTION_TIME; t += 0.005) {
      if (hitCurve(t) > peak) {
        peak = hitCurve(t);
        at = t;
      }
    }
    expect(at).toBeLessThan(0.15);
    expect(hitCurve(HIT_REACTION_TIME - 0.001)).toBeLessThan(0.01);
    expect(hitCurve(HIT_REACTION_TIME + 0.5)).toBe(0);
  });

  it('throws the head away from the shooter: the way the round flew, in the car\'s frame', () => {
    // From the car's left (the round flying to its right): head and trunk tip right.
    const fromLeft = seatReaction({ x: 1, z: 0 }, false, 0.08);
    expect(fromLeft.headRoll).toBeGreaterThan(0.3);
    expect(fromLeft.roll).toBeGreaterThan(0);
    expect(Math.abs(fromLeft.headPitch)).toBeLessThan(1e-9);
    // From the right: the other way, the same size.
    const fromRight = seatReaction({ x: -1, z: 0 }, false, 0.08);
    expect(fromRight.headRoll).toBeCloseTo(-fromLeft.headRoll, 9);
    // Through the windscreen (flying back, +z): the head snaps back. From behind: forward.
    expect(seatReaction({ x: 0, z: 1 }, false, 0.08).headPitch).toBeLessThan(-0.3);
    expect(seatReaction({ x: 0, z: -1 }, false, 0.08).headPitch).toBeGreaterThan(0.3);
    // Recovered: nothing left.
    expect(seatReaction({ x: 1, z: 0 }, false, HIT_REACTION_TIME + 0.1)).toEqual(NO_REACTION);
  });

  it('a kill springs into a slump down the push and holds it', () => {
    const settled = seatReaction({ x: 1, z: 0 }, true, 5);
    expect(settled.headRoll).toBeGreaterThan(0.3);
    expect(settled.roll).toBeGreaterThan(0.15);
    expect(seatReaction({ x: 1, z: 0 }, true, 50)).toEqual(settled);
    expect(seatReaction({ x: -1, z: 0 }, true, 5).headRoll).toBeCloseTo(-settled.headRoll, 9);
    // From the front the body stays back against the seat (less fold than the plain slump); from behind it folds over.
    expect(seatReaction({ x: 0, z: 1 }, true, 5).lean).toBeLessThan(0);
    expect(seatReaction({ x: 0, z: -1 }, true, 5).lean).toBeGreaterThan(seatReaction({ x: 0, z: 1 }, true, 5).lean + 0.3);
    // Straight along the car, the fallback side.
    expect(Math.sign(seatReaction({ x: 0, z: -1 }, true, 5, 1).headRoll)).toBe(-1);
    expect(Math.sign(seatReaction({ x: 0, z: -1 }, true, 5, -1).headRoll)).toBe(1);
  });

  it('works the push out of the shot event the same on every client', () => {
    // A car facing yaw 0 (its front is -z): a round flying +x goes to its right.
    expect(pushInCar([1, 0, 0], 0).x).toBeCloseTo(1, 9);
    // Turned a quarter left (facing -x), a round flying -z is going to its right.
    const p = pushInCar([0, 0, -1], Math.PI / 2);
    expect(p.x).toBeCloseTo(1, 9);
    expect(p.z).toBeCloseTo(0, 9);
  });

  it('keeps a seated victim\'s blood off the road under the car', () => {
    expect(bleedsOnGround({ seated: true })).toBe(false);
    expect(bleedsOnGround({})).toBe(true);
  });
});
