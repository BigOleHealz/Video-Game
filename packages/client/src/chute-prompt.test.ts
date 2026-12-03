import { describe, expect, it } from 'vitest';
import { MoveMode, WING } from '@game/shared';
import { chutePrompt, flared, underCanopy } from './chute-prompt';

const falling = (move: number) => ({ mode: MoveMode.Fall, side: 0, move });
const chute = (move: number) => ({ mode: MoveMode.Fall, side: 1, move });

describe('parachute prompt', () => {
  it('offers the parachute in a fall that would hurt, once it is going', () => {
    expect(chutePrompt(falling(30), 15, false)).toBe('Press Space to open parachute');
    expect(chutePrompt(falling(30), 15, true)).toBe('Tap JUMP to open parachute');
  });
  it('stays quiet for a hop, a safe drop, or too late', () => {
    expect(chutePrompt(falling(5), 40, false)).toBeNull();
    expect(chutePrompt(falling(20), 1.5, false)).toBeNull();
    expect(chutePrompt(falling(30), 2, false)).toBeNull();
    expect(chutePrompt({}, 40, false)).toBeNull();
  });
  it('offers it over the sea or a long way down, when there is no ground to measure', () => {
    expect(chutePrompt(falling(40), null, false)).not.toBeNull();
  });
  it('hints at the flare near the ground under canopy, not on a phone', () => {
    expect(chutePrompt(chute(15), 8, false)).toBe('Hold Space to flare');
    expect(chutePrompt(chute(15), 8, true)).toBeNull();
    expect(chutePrompt(chute(15), 60, false)).toBeNull();
  });
  it('offers the wingsuit with room below to fly, and how to fly it until it is time for the parachute', () => {
    expect(chutePrompt(falling(30), 40, false)).toBe('Hold Shift for wingsuit · Space for parachute');
    expect(chutePrompt(falling(30), null, true)).toBe('Push stick fully for wingsuit · JUMP for parachute');
    const wing = { mode: MoveMode.Fall, side: WING, move: 50 };
    expect(chutePrompt(wing, 200, false)).toBe('W dive · S pull up · A/D bank · Space parachute');
    expect(chutePrompt(wing, null, true)).toBe('Stick to fly · JUMP for parachute');
    expect(chutePrompt(wing, 40, false)).toBe('Press Space to open parachute');
    expect(chutePrompt(wing, 2, false)).toBeNull();
  });
  it('reads the canopy from the state', () => {
    expect(underCanopy(chute(15))).toBe(true);
    expect(underCanopy(falling(15))).toBe(false);
    expect(flared(chute(8))).toBe(true);
    expect(flared(chute(15))).toBe(false);
  });
});
