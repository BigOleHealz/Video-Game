import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PLAYER_BODIES, type Look, type LooksMessage } from '@game/shared';
import { LOOK_CHANGE_TICKS, Looks, MAX_UNLOCK_TRIES } from './looks';

const look = (body: number): Look => ({ ...DEFAULT_LOOK, body });

function sent(looks: Looks, players: number[]): Map<number, LooksMessage> {
  const out = new Map<number, LooksMessage>();
  looks.flush(players, (id, m) => out.set(id, m));
  return out;
}

describe('Looks', () => {
  it('sends a newcomer the whole room and everyone else just the newcomer', () => {
    const looks = new Looks();
    looks.join(1, look(2));
    expect(sent(looks, [1]).get(1)?.looks).toEqual([{ id: 1, look: look(2) }]);
    looks.join(2, look(3));
    const out = sent(looks, [1, 2]);
    expect(out.get(2)?.looks).toEqual([{ id: 1, look: look(2) }, { id: 2, look: look(3) }]);
    expect(out.get(1)?.looks).toEqual([{ id: 2, look: look(3) }]);
    expect(sent(looks, [1, 2]).size).toBe(0);
  });

  it('broadcasts a change, rate-limited and normalized', () => {
    const looks = new Looks();
    looks.join(1);
    looks.join(2);
    sent(looks, [1, 2]);
    expect(looks.set(1, look(4), 100)).toBe(true);
    const out = sent(looks, [1, 2]);
    expect(out.get(2)?.looks).toEqual([{ id: 1, look: look(4) }]);
    expect(out.get(1)?.looks).toEqual([{ id: 1, look: look(4) }]);
    // Too soon after the last change.
    expect(looks.set(1, look(5), 100 + LOOK_CHANGE_TICKS - 1)).toBe(false);
    expect(looks.get(1)).toEqual(look(4));
    expect(looks.set(1, look(5), 100 + LOOK_CHANGE_TICKS)).toBe(true);
    // A forged body index falls back to the default body.
    expect(looks.set(1, look(250), 1000)).toBe(true);
    expect(looks.get(1)).toEqual(DEFAULT_LOOK);
  });

  it('resends the whole room on reconnect and forgets players who leave', () => {
    const looks = new Looks();
    looks.join(1, look(1));
    looks.join(2, look(2));
    sent(looks, [1, 2]);
    looks.remove(2);
    looks.resend(1);
    expect(sent(looks, [1]).get(1)?.looks).toEqual([{ id: 1, look: look(1) }]);
    expect(looks.set(2, look(3), 0)).toBe(false);
  });
});

describe('owner unlock', () => {
  const HIDDEN = PLAYER_BODIES.findIndex((b) => b.hidden);
  const hidden = (body: number): Look => ({ ...DEFAULT_LOOK, body });

  it('lets only the right code unlock a player, and only where it is configured', () => {
    const looks = new Looks();
    looks.join(1);
    looks.join(2);
    expect(looks.unlock(1, 'wrong', 'open-sesame')).toBe(false);
    expect(looks.unlock(1, 'open-sesame', undefined)).toBe(false);
    expect(looks.unlock(1, 'open-sesame', '')).toBe(false);
    expect(looks.unlock(1, 'open-sesame', 'open-sesame')).toBe(true);
    looks.set(1, hidden(HIDDEN), 100);
    expect(looks.get(1)).toEqual(hidden(HIDDEN));
    // Player 2 never unlocked: the same body falls back to the default.
    looks.set(2, hidden(HIDDEN), 100);
    expect(looks.get(2)).toEqual(DEFAULT_LOOK);
  });

  it('stops checking the owner code after a few wrong tries, so it can\u2019t be guessed over a socket', () => {
    const looks = new Looks();
    looks.join(1);
    for (let i = 0; i < MAX_UNLOCK_TRIES; i++) expect(looks.unlock(1, `guess-${i}`, 'open-sesame')).toBe(false);
    expect(looks.unlock(1, 'open-sesame', 'open-sesame')).toBe(false);
    // A player who unlocked on their first try keeps it through later sends (a reconnect sends the code again).
    looks.join(2);
    expect(looks.unlock(2, 'open-sesame', 'open-sesame')).toBe(true);
    for (let i = 0; i < 5; i++) looks.unlock(2, 'open-sesame', 'open-sesame');
    looks.set(2, hidden(HIDDEN), 100);
    expect(looks.get(2)).toEqual(hidden(HIDDEN));
  });

  it('drops the unlock when the player leaves', () => {
    const looks = new Looks();
    looks.join(1);
    looks.unlock(1, 'open-sesame', 'open-sesame');
    looks.remove(1);
    looks.join(1);
    looks.set(1, hidden(HIDDEN), 100);
    expect(looks.get(1)).toEqual(DEFAULT_LOOK);
  });
});
