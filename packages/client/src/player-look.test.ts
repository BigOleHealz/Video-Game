import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PLAYER_BODIES } from '@game/shared';
import { bodyOf, clipsOf, loadLook, LOOK_KEY, lookLabel, saveLook, syncAccountLook } from './player-look';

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

describe('account look sync', () => {
  it('takes the account’s look over the browser’s', () => {
    const s = memory();
    saveLook({ ...DEFAULT_LOOK, body: 2 }, s);
    const sent: string[] = [];
    expect(syncAccountLook('0500000000000000', async (h) => sent.push(h), s)).toBe('account');
    expect(loadLook('', s).body).toBe(5);
    expect(sent).toEqual([]);
  });

  it('saves the browser’s look to an account that has none', () => {
    const s = memory();
    const sent: string[] = [];
    expect(syncAccountLook(null, async (h) => sent.push(h), s)).toBe('none');
    saveLook({ ...DEFAULT_LOOK, body: 2 }, s);
    expect(syncAccountLook(undefined, async (h) => sent.push(h), s)).toBe('browser');
    expect(sent).toEqual(['0200000000000000']);
  });
});

describe('look labels', () => {
  it('names each body by style and number, unique within its sex', () => {
    expect(lookLabel(0)).toBe('Woman 1 · Casual');
    for (const sex of ['female', 'male']) {
      const names = PLAYER_BODIES.map((b, i) => [b, lookLabel(i)] as const).filter(([b]) => b.sex === sex).map(([, n]) => n);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe('body tones', () => {
  it('has measured tones for every player body', async () => {
    const { tonesOf } = await import('./outfit-dye');
    for (const b of PLAYER_BODIES) {
      const t = tonesOf(b.model);
      expect(t, b.model).toBeDefined();
      expect(t!.outfit.length).toBeGreaterThanOrEqual(2);
      expect(t!.headTop).toBeGreaterThan(t!.headBottom);
    }
  });
});
