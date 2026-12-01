import { describe, expect, it } from 'vitest';
import { lockToneAt } from './lock-tone';

describe('seeker and warning tones', () => {
  it("our seeker growls while it acquires and holds a steady tone once locked", () => {
    expect(lockToneAt(0, 0, 0.1).on).toBe(false);
    expect([0.05, 0.2].map((t) => lockToneAt(1, 0, t).on)).toEqual([true, false]);
    expect(lockToneAt(2, 0, 0.37)).toEqual({ freq: 1550, on: true });
  });

  it('a warning sounds over our own seeker, and each level sounds different', () => {
    const pattern = (w: 0 | 1 | 2 | 3) => Array.from({ length: 40 }, (_, i) => lockToneAt(2, w, i / 40)).map((x) => `${x.freq}${x.on ? '+' : '-'}`).join();
    const seen = new Set([pattern(0), pattern(1), pattern(2), pattern(3)]);
    expect(seen.size).toBe(4);
    // Looked at: rare short chirps. Locked: beeps many times a second. Missile: always on, switching pitch.
    expect(Array.from({ length: 100 }, (_, i) => lockToneAt(0, 1, i / 100).on).filter(Boolean).length).toBeLessThan(20);
    expect(Array.from({ length: 100 }, (_, i) => lockToneAt(0, 2, i / 100).on).filter(Boolean).length).toBe(50);
    expect(new Set(Array.from({ length: 16 }, (_, i) => lockToneAt(0, 3, i / 16).freq)).size).toBe(2);
  });
});
