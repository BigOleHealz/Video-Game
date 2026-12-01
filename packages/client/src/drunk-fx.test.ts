import { describe, expect, it } from 'vitest';
import type { InputCommand } from '@game/shared';
import { blurPx, bodySway, cameraWobble, DrunkInput, easeStrength, vignette } from './drunk-fx';

const walk: InputCommand = { seq: 1, moveX: 0, moveZ: 1, yaw: 0.5, pitch: 0.1, buttons: 0 };

describe('drunk effects', () => {
  it('leave a sober player exactly alone', () => {
    expect(cameraWobble(0, 12)).toEqual({ roll: 0, yaw: 0, pitch: 0 });
    expect(bodySway(0, 0.3, 12)).toEqual({ lean: 0, turn: 0 });
    expect(blurPx(0)).toBe(0);
    expect(vignette(0)).toBe(0);
    expect(new DrunkInput().bend(walk, 0, 100, false)).toBe(walk);
  });

  it('grow with the strength and stay bounded', () => {
    const peak = (s: number) => Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(cameraWobble(s, i * 0.25).roll)));
    expect(peak(0.3)).toBeLessThan(peak(1));
    expect(peak(1)).toBeLessThan(0.15);
    expect(blurPx(0.4)).toBe(0);
    expect(blurPx(1)).toBeGreaterThan(2);
    expect(blurPx(1)).toBeLessThanOrEqual(2.5);
    expect(vignette(1)).toBeLessThanOrEqual(0.9);
  });

  it('weaves a walking drunk but not one standing still, and shakes the aim', () => {
    const d = new DrunkInput();
    const moves = Array.from({ length: 200 }, (_, t) => d.bend(walk, 1, t, false));
    expect(new Set(moves.map((m) => m.moveX.toFixed(2))).size).toBeGreaterThan(20);
    expect(Math.max(...moves.map((m) => Math.abs(m.yaw - walk.yaw)))).toBeGreaterThan(0.1);
    expect(moves.every((m) => Math.abs(m.moveX) <= 1)).toBe(true);
    const still = { ...walk, moveX: 0, moveZ: 0 };
    const idle = Array.from({ length: 200 }, (_, t) => d.bend(still, 1, t, false));
    expect(idle.every((m) => m.moveX === 0)).toBe(true);
    expect(Math.max(...idle.map((m) => Math.abs(m.yaw - walk.yaw)))).toBeGreaterThan(0.01);
  });

  it('is deterministic: the same tick bends the same way', () => {
    expect(new DrunkInput().bend(walk, 0.7, 77, false)).toEqual(new DrunkInput().bend(walk, 0.7, 77, false));
  });

  it('delays the steering at the wheel', () => {
    const d = new DrunkInput();
    const hard = { ...walk, moveX: 1 };
    d.bend({ ...walk, moveX: 0 }, 1, 0, true);
    const first = d.bend(hard, 1, 1, true);
    expect(first.moveX).toBeLessThan(0.3);
    let last = first;
    for (let t = 2; t < 40; t++) last = d.bend(hard, 1, t, true);
    expect(last.moveX).toBeGreaterThan(0.6);
    // Barely drunk: nearly instant.
    const light = new DrunkInput();
    light.bend({ ...walk, moveX: 0 }, 0.1, 0, true);
    expect(light.bend(hard, 0.1, 1, true).moveX).toBeGreaterThan(0.4);
  });

  it('eases toward the level instead of jumping', () => {
    let shown = 0;
    shown = easeStrength(shown, 90, 0.1);
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(0.1);
    for (let i = 0; i < 400; i++) shown = easeStrength(shown, 90, 0.1);
    expect(shown).toBeCloseTo(0.9, 3);
  });
});
