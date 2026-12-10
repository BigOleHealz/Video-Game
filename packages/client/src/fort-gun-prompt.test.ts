import { describe, expect, it } from 'vitest';
import { FORT_GUNS, fortGunStand } from '@game/shared';
import { fortGunPrompt } from './fort-gun-prompt';

describe('fortGunPrompt', () => {
  const spot = fortGunStand(FORT_GUNS[2]!);
  const me = { ...spot, vehicle: 0, health: 100 };

  it('offers a free gun to whoever stands at its spot', () => {
    expect(fortGunPrompt(me, [], 1, false)).toMatch(/to man the cannon$/);
    expect(fortGunPrompt(me, [], 1, true)).toMatch(/^Tap .* to man the cannon$/);
  });

  it("says how to fire and leave the gun you work, and offers nothing at someone else's", () => {
    expect(fortGunPrompt(me, [{ gun: 2, gunner: 1, yaw: 0, pitch: 0 }], 1, false)).toMatch(/to fire the cannon · .* to leave it$/);
    expect(fortGunPrompt(me, [{ gun: 2, gunner: 9, yaw: 0, pitch: 0 }], 1, false)).toBeNull();
  });

  it('offers nothing off the deck, in a vehicle, or down', () => {
    expect(fortGunPrompt({ ...me, y: 0 }, [], 1, false)).toBeNull();
    expect(fortGunPrompt({ ...me, x: me.x + 3 }, [], 1, false)).toBeNull();
    expect(fortGunPrompt({ ...me, vehicle: 4 }, [], 1, false)).toBeNull();
    expect(fortGunPrompt({ ...me, down: true }, [], 1, false)).toBeNull();
  });
});
