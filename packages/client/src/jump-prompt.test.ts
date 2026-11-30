import { Buttons, CITY, MoveMode } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { jumpInPrompt } from './jump-prompt';
import { JUMP_LANDING, JUMP_TAKEOFF, jumpWeights } from './locomotion';
import { TouchState } from './touch-controls';

const EAST = -Math.PI / 2;

describe('the jump-in prompt', () => {
  it('shows at the mainland seawall looking out over the bay, until the player has been in', () => {
    // The mainland's east edge is x 43.
    expect(jumpInPrompt({ x: 42, z: 32, yaw: EAST }, true, false, CITY.lands, false)).toBe('Press Space to jump in');
    expect(jumpInPrompt({ x: 42, z: 32, yaw: EAST }, true, true, CITY.lands, false)).toBe('Tap JUMP to jump in');
    expect(jumpInPrompt({ x: 42, z: 32, yaw: EAST }, true, false, CITY.lands, true)).toBeNull();
  });

  it('stays quiet facing inland, further back, driving, or swimming', () => {
    expect(jumpInPrompt({ x: 42, z: 32, yaw: Math.PI / 2 }, true, false, CITY.lands, false)).toBeNull();
    expect(jumpInPrompt({ x: 39, z: 32, yaw: EAST }, true, false, CITY.lands, false)).toBeNull();
    expect(jumpInPrompt({ x: 42, z: 32, yaw: EAST }, false, false, CITY.lands, false)).toBeNull();
    expect(jumpInPrompt({ x: 42, z: 32, yaw: EAST, mode: MoveMode.Swim }, true, false, CITY.lands, false)).toBeNull();
  });
});

describe('the jump clips', () => {
  it('push off, cross into the air loop, and land', () => {
    expect(jumpWeights(0, null)).toEqual({ start: 1, air: 0, land: 0 });
    const mid = jumpWeights(JUMP_TAKEOFF * 1.5, null);
    expect(mid.start).toBeCloseTo(0.5, 6);
    expect(mid.air).toBeCloseTo(0.5, 6);
    expect(jumpWeights(0.5, null)).toEqual({ start: 0, air: 1, land: 0 });
    expect(jumpWeights(null, 0)).toEqual({ start: 0, air: 0, land: 1 });
    expect(jumpWeights(null, JUMP_LANDING)).toEqual({ start: 0, air: 0, land: 0 });
    expect(jumpWeights(null, null)).toEqual({ start: 0, air: 0, land: 0 });
  });
});

describe('the JUMP button', () => {
  it('jumps on foot, and does nothing driving or swimming', () => {
    const t = new TouchState();
    t.jumpPressed = true;
    expect(t.axes().buttons & Buttons.Jump).toBe(Buttons.Jump);
    t.swimming = true;
    expect(t.axes().buttons & Buttons.Jump).toBe(0);
    t.swimming = false;
    t.driving = true;
    expect(t.axes().buttons & Buttons.Jump).toBe(0);
  });
});
