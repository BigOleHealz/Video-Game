import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Buttons } from '@game/shared';

// Input listens on window and document: enough of both for it to construct under Node.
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

describe('drone boost', () => {
  it('Shift boosts a drone without letting it down; C still does', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.droneKey = 15;
    input.press('ShiftLeft', true);
    const boost = input.sample().buttons;
    expect(boost & Buttons.Sprint).toBeTruthy();
    expect(boost & Buttons.Dive).toBe(0);
    input.press('ShiftLeft', false);
    input.press('KeyC', true);
    expect(input.sample().buttons & Buttons.Dive).toBeTruthy();
  });
});
