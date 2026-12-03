import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Buttons } from '@game/shared';

const target = { addEventListener: () => {} };
const g = globalThis as Record<string, unknown>;
const had = { window: g.window, document: g.document };
beforeAll(() => {
  g.window = { addEventListener: () => {}, removeEventListener: () => {} };
  g.document = { addEventListener: () => {}, removeEventListener: () => {} };
});
afterAll(() => {
  g.window = had.window;
  g.document = had.document;
});

describe('swimming free-look', () => {
  it('under water, holding Shift turns the camera but sends the heading it had; Shift is not a dive then', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.submerged = true;
    input.yaw = 1;
    input.pitch = -0.5;
    input.press('ShiftLeft', true);
    input.sample();
    input.yaw = 2.5;
    input.pitch = 0.4;
    const cmd = input.sample();
    expect(cmd.yaw).toBe(1);
    expect(cmd.pitch).toBe(-0.5);
    expect(cmd.buttons & (Buttons.Dive | Buttons.Sprint)).toBe(0);
    input.press('KeyC', true);
    expect(input.sample().buttons & Buttons.Dive).toBeTruthy();
    input.press('KeyC', false);
    // Released: the camera eases back to the heading rather than the heading jumping to the camera.
    input.press('ShiftLeft', false);
    const after = input.sample();
    expect(after.yaw).toBe(1);
    for (let i = 0; i < 12; i++) input.sample();
    expect(input.yaw).toBeCloseTo(1, 5);
  });

  it('at the surface Shift still dives, and stays a dive once pressed there', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.submerged = false;
    input.yaw = 1;
    input.press('ShiftLeft', true);
    expect(input.sample().buttons & Buttons.Dive).toBeTruthy();
    input.submerged = true;
    input.yaw = 2;
    const cmd = input.sample();
    expect(cmd.buttons & Buttons.Dive).toBeTruthy();
    expect(cmd.yaw).toBe(2);
  });
});
