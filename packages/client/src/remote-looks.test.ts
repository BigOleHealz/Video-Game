import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, normalizeLook } from '@game/shared';
import { RemoteLooks } from './remote-looks';

describe('remote looks', () => {
  // Regression: removing a player's avatar forgot their look, and the look is sent only once. A joiner falls out of the
  // drawn (interpolated) frame for a moment after they first appear, so their avatar came back in the default body
  // (multiplayer.spec "different looks" saw look 0 for a player who joined as look 4).
  it("keeps a player's look while they are in the snapshots, whether or not they are drawn", () => {
    const looks = new RemoteLooks();
    const four = normalizeLook({ body: 4 });
    looks.set(7, four);
    looks.keepOnly([{ id: 6 }, { id: 7 }]);
    expect(looks.get(7)).toEqual(four);
  });

  it('forgets the look of a player who has left the room (in no snapshot)', () => {
    const looks = new RemoteLooks();
    looks.set(6, { ...DEFAULT_LOOK });
    looks.set(7, normalizeLook({ body: 4 }));
    looks.keepOnly([{ id: 6 }]);
    expect(looks.get(7)).toBeUndefined();
    expect(looks.size).toBe(1);
  });
});
