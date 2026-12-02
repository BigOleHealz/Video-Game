import { describe, expect, it } from 'vitest';
import { GAP, runInBlocked, SWING } from '../perf/run-in';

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
