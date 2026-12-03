import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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
  vi.restoreAllMocks();
});

async function make() {
  const { InputSampler } = await import('./input');
  const input = new InputSampler(target as unknown as HTMLElement);
  input.touch.driving = true;
  input.aimContext = 17;
  return input;
}

describe('drive-by aim on a trackpad', () => {
  it('a quick right-click tap toggles the aim on and the next tap off', async () => {
    const input = await make();
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    expect(input.wantsScope).toBe(true);
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    expect(input.wantsScope).toBe(false);
  });

  it('a long hold aims only while held', async () => {
    const input = await make();
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(1000);
    input.press('Mouse2', true);
    expect(input.wantsScope).toBe(true);
    now.mockReturnValue(1600);
    input.press('Mouse2', false);
    expect(input.wantsScope).toBe(false);
  });

  it('a left-click fires while toggled', async () => {
    const input = await make();
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    input.press('Mouse0', true);
    expect(input.firing).toBe(true);
    expect(input.wantsScope).toBe(true);
  });

  it('the toggle ends when the seat or vehicle changes, or on exit or death', async () => {
    const input = await make();
    for (const next of [18, 33, 0]) {
      input.aimContext = 17;
      input.press('Mouse2', true);
      input.press('Mouse2', false);
      expect(input.wantsScope).toBe(true);
      input.aimContext = next;
      expect(input.wantsScope).toBe(false);
    }
  });

  it('on foot a tap does not toggle the drive-by aim', async () => {
    const input = await make();
    input.touch.driving = false;
    input.press('Mouse2', true);
    input.press('Mouse2', false);
    expect(input.aimToggled).toBe(false);
  });
});
