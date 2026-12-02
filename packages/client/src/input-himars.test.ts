import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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

describe('HIMARS pod laying on the right button', () => {
  it('one right-click lays the pod and the next stows it (the button toggles once per press)', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.touch.driving = true;
    input.layingPod = true;
    input.canSight = true;
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    expect(input.wantsSights).toBe(true);
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    expect(input.wantsSights).toBe(false);
  });
});
