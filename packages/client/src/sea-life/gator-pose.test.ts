import { describe, expect, it } from 'vitest';
import { MarinePhase } from '@game/shared';
import { gatorPose, ROLL_BURSTS, rollAngle, rollEffort } from './gator-pose';

const TAU = Math.PI * 2;

describe('alligator death roll', () => {
  it('turns one way only, in bursts that each stop on whole turns (belly down)', () => {
    let last = 0;
    for (let t = 0; t < 5; t += 0.01) {
      const a = rollAngle(t);
      expect(a).toBeGreaterThanOrEqual(last - 1e-9);
      last = a;
    }
    let turns = 0;
    for (const b of ROLL_BURSTS) {
      turns += b.turns;
      expect(rollAngle(b.start + b.seconds) / TAU).toBeCloseTo(turns, 6);
      // Still at the ends of a burst, fastest in the middle.
      expect(rollEffort(b.start + 0.001)).toBeLessThan(0.01);
      expect(rollEffort(b.start + b.seconds / 2)).toBeCloseTo(1, 3);
    }
  });

  it("is square when a live victim's 2.2 s roll ends, and fast enough to read (a turn or two a second)", () => {
    expect((rollAngle(2.2) / TAU) % 1).toBeCloseTo(0, 6);
    const peak = Math.max(...ROLL_BURSTS.map((b) => (2 * b.turns) / b.seconds));
    expect(peak).toBeGreaterThan(1.5);
    expect(peak).toBeLessThan(2.5);
  });

  it('strikes with the jaws flung wide and the head cocked, then slams them shut as the head sweeps across', () => {
    const lunge = gatorPose(MarinePhase.Charge, 0.3, 1, 1, true, 0, 3);
    const bite = gatorPose(MarinePhase.Bite, 0.05, 1, 1, true, 0, 3);
    expect(lunge.gape).toBeGreaterThan(1);
    expect(lunge.rise).toBeGreaterThan(0);
    expect(Math.sign(lunge.neckYaw)).toBe(-Math.sign(bite.neckYaw));
    expect(bite.gape).toBeLessThan(0.1);
    expect(bite.jawRate).toBeGreaterThan(30);
  });

  it('rolls with its legs tucked and head and tail bent to the same side', () => {
    const roll = gatorPose(MarinePhase.Feed, 1, 0, -1, true, 0, 4);
    expect(roll.tuck).toBe(1);
    expect(Math.sign(roll.neckYaw)).toBe(Math.sign(roll.tailBend));
    expect(gatorPose(MarinePhase.Bask, 1, 0, 1, false, 0, 4).tuck).toBe(0);
  });
});
