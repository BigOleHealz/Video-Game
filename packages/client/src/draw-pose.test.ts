import { describe, expect, it } from 'vitest';
import { Weapon } from '@game/shared';
import { DRAW_TIME, DRAW_TWO_HANDS, drawBlend, WORN, wornPose } from './draw-pose';

describe('drawing from the holster', () => {
  it('draws each weapon from where its holster is worn', () => {
    expect(wornPose(Weapon.Carbine)).toBe(WORN.back);
    expect(wornPose(Weapon.Shotgun)).toBe(WORN.back);
    expect(wornPose(Weapon.Launcher)).toBe(WORN.shoulder);
    expect(wornPose(Weapon.Sidearm)).toBe(WORN.hip);
    expect(wornPose(Weapon.CameraDrone)).toBe(WORN.wrist);
    expect(wornPose(Weapon.C4)).toBe(WORN.chest);
    // The back sling sits behind the body and the hip holster low on the right.
    expect(WORN.back!.at[2]).toBeGreaterThan(0);
    expect(WORN.hip!.at[0]).toBeGreaterThan(0);
    expect(WORN.hip!.at[1]).toBeLessThan(1.1);
  });

  it('eases from the holster to the hold, the left hand joining late, and stops at DRAW_TIME', () => {
    expect(drawBlend(0)).toEqual({ t: 0, twoHands: false });
    expect(drawBlend(DRAW_TIME / 2)!.t).toBeCloseTo(0.5, 5);
    expect(drawBlend(DRAW_TIME * DRAW_TWO_HANDS * 0.9)!.twoHands).toBe(false);
    expect(drawBlend(DRAW_TIME * DRAW_TWO_HANDS)!.twoHands).toBe(true);
    expect(drawBlend(DRAW_TIME)).toBeNull();
    expect(drawBlend(Infinity)).toBeNull();
  });
});
