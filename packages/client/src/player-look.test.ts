import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PLAYER_BODIES } from '@game/shared';
import { bodyOf, clipsOf, loadLook, LOOK_KEY, saveLook } from './player-look';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
};

describe('player look', () => {
  it('defaults to the first body, and saves and loads', () => {
    const s = memory();
    expect(loadLook('', s)).toEqual(DEFAULT_LOOK);
    saveLook({ ...DEFAULT_LOOK, body: 3 }, s);
    expect(s.getItem(LOOK_KEY)).toBe('0300000000000000');
    expect(loadLook('', s).body).toBe(3);
  });

  it('takes ?look= over the saved look, as a body index or hex', () => {
    const s = memory();
    saveLook({ ...DEFAULT_LOOK, body: 3 }, s);
    expect(loadLook('?look=1', s).body).toBe(1);
    expect(loadLook('?look=0500000000000000', s).body).toBe(5);
    expect(loadLook('?look=999', s).body).toBe(0);
    expect(loadLook('?look=junk', s).body).toBe(3);
  });

  it('survives storage that throws', () => {
    const broken = { getItem: () => { throw new Error('off'); }, setItem: () => { throw new Error('off'); } } as unknown as Storage;
    expect(loadLook('', broken)).toEqual(DEFAULT_LOOK);
    expect(() => saveLook(DEFAULT_LOOK, broken)).not.toThrow();
  });

  it('picks the clip set by the body’s sex', () => {
    expect(clipsOf(bodyOf(DEFAULT_LOOK))).toBe('rocketbox/female');
    const male = PLAYER_BODIES.findIndex((b) => b.sex === 'male');
    expect(clipsOf(bodyOf({ ...DEFAULT_LOOK, body: male }))).toBe('rocketbox/male');
    expect(bodyOf({ ...DEFAULT_LOOK, body: 99 })).toBe(PLAYER_BODIES[0]);
  });
});
