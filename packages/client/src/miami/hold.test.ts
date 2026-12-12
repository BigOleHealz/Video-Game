import { describe, expect, it, vi } from 'vitest';
import { MiamiHold } from './hold';

describe("the hold on a start in Miami (hold.ts, F4 #1572)", () => {
  it('holds while the colliders load, lets go once they are in, and gives up after its limit if they never come', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hold = new MiamiHold(15_000);
    expect(hold.update(false, 1000)).toBe(false);
    expect(hold.update(true, 2000)).toBe(true);
    expect(hold.update(true, 16_000)).toBe(true);
    expect(hold.update(false, 16_100)).toBe(false);
    // A load that never finishes: held for the limit, then let go, and said once.
    expect(hold.update(true, 20_000)).toBe(true);
    expect(hold.update(true, 34_999)).toBe(true);
    expect(hold.update(true, 35_000)).toBe(false);
    expect(hold.update(true, 40_000)).toBe(false);
    expect(hold.gaveUp).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
