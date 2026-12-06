import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PLAYER_BODIES } from '@game/shared';
import { bodyOf, clipsOf, guestLook, loadLook, LOOK_KEY, lookLabel, saveLook, syncAccountLook } from './player-look';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
};

describe('player look', () => {
  it('gives a new guest a random body from the picker and keeps it (#956)', () => {
    const s = memory();
    const first = loadLook('', s, () => 0.99);
    expect(PLAYER_BODIES[first.body]!.hidden).toBeFalsy();
    expect(first.body).not.toBe(0);
    // Saved: the next visit is the same guest whatever the dice say.
    expect(loadLook('', s, () => 0)).toEqual(first);
    for (let i = 0; i < 50; i++) {
      const body = PLAYER_BODIES[guestLook(() => i / 50).body]!;
      expect(body.hidden).toBeFalsy();
      expect(body.style).not.toBe('sporty');
    }
  });

  it('defaults to the first body, and saves and loads', () => {
    const s = memory();
    expect(loadLook('', s, () => 0)).toEqual(DEFAULT_LOOK);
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

describe('owner code', () => {
  it('stores ?owner= once and reads it back, unless storage is off', async () => {
    const { loadOwnerCode, OWNER_CODE_KEY, ownerUnlockedHere } = await import('./player-look');
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(loadOwnerCode('', s)).toBeNull();
    expect(ownerUnlockedHere(s)).toBe(false);
    expect(loadOwnerCode('?owner=open-sesame', s)).toBe('open-sesame');
    expect(store.get(OWNER_CODE_KEY)).toBe('open-sesame');
    expect(loadOwnerCode('', s)).toBe('open-sesame');
    expect(ownerUnlockedHere(s)).toBe(true);
    // A code too long for the wire is ignored rather than stored.
    expect(loadOwnerCode(`?owner=${'x'.repeat(65)}`, s)).toBe('open-sesame');
  });

  it('drops the owner flag from the address bar and keeps the rest', async () => {
    const { stripOwnerCodeFlag } = await import('./player-look');
    expect(stripOwnerCodeFlag('https://game.test/?owner=abc&room=bay-2')).toBe('https://game.test/?room=bay-2');
    expect(stripOwnerCodeFlag('https://game.test/?room=bay-2')).toBeNull();
  });

  it('lets the owner keep the hidden body in a saved look', async () => {
    const { loadLook, saveLook, OWNER_CODE_KEY } = await import('./player-look');
    const hasidic = PLAYER_BODIES.findIndex((b) => b.model === 'characters/civilian-33');
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveLook({ ...DEFAULT_LOOK, body: hasidic }, s);
    expect(loadLook('', s).body).toBe(0);
    store.set(OWNER_CODE_KEY, 'open-sesame');
    saveLook({ ...DEFAULT_LOOK, body: hasidic }, s);
    expect(loadLook('', s).body).toBe(hasidic);
  });
});
