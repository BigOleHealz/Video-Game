import { describe, expect, it } from 'vitest';
import { GAP, runInBlocked, SWING, wayTracker } from '../perf/run-in';

describe("the crash bot's run in at the café", () => {
  const mine = 1;
  it('is clear with only the bot and traffic far away', () => {
    expect(runInBlocked([{ id: mine, x: SWING.x, z: SWING.z, speed: 3 }, { id: 104, x: 40, z: 27, speed: 8 }, { id: 105, x: -3, z: 60, speed: 8 }], mine)).toBe(false);
  });
  it('waits for a car stood in the gap by the café (the jam seen on CI, car 123 at 9.3, 20)', () => {
    expect(runInBlocked([{ id: mine, x: SWING.x, z: SWING.z, speed: 0 }, { id: 123, x: 9.3, z: 20, speed: 0 }], mine)).toBe(true);
    expect(runInBlocked([{ id: 123, x: GAP.x, z: GAP.z, speed: 0 }], mine)).toBe(true);
  });
  it('waits for traffic driving along the cross street towards the crossing, not for cars parked well off the line', () => {
    expect(runInBlocked([{ id: 104, x: 14.8, z: 27, speed: 9 }], mine)).toBe(true);
    expect(runInBlocked([{ id: 104, x: 20, z: 27, speed: 0 }], mine)).toBe(false);
  });
});

describe("the crash bot's stuck check", () => {
  it('counts a car that covers ground as making way', () => {
    const making = wayTracker();
    for (let i = 0; i <= 90; i++) expect(making(i / 30 * 9, 0, i / 30)).toBe(true);
  });
  it('sees a car pinned at one spot within two seconds, whatever speed it reads (the soak on #1674: 26 m/s at 10.6, 22.3 for 20 s)', () => {
    const making = wayTracker();
    let stuckAt = -1;
    for (let i = 0; i <= 150 && stuckAt < 0; i++) if (!making(10.6, 22.3, i / 30)) stuckAt = i / 30;
    expect(stuckAt).toBeGreaterThan(0);
    expect(stuckAt).toBeLessThanOrEqual(2);
  });
  it('makes way again once the car moves off', () => {
    const making = wayTracker();
    for (let i = 0; i <= 90; i++) making(0, 0, i / 30);
    expect(making(0, 0, 3.01)).toBe(false);
    let t = 3.01;
    for (let i = 1; i <= 45; i++) making(i * 0.3, 0, (t = 3.01 + i / 30));
    expect(making(14, 0, t + 0.01)).toBe(true);
  });
});
