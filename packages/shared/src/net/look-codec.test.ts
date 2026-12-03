import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { DEFAULT_LOOK, EXTRAS, EYEWEAR, HAIR_COLOURS, HATS, lookFromHex, lookToHex, normalizeLook, OUTFIT_COLOURS, PLAYER_BODIES, type Look } from '../look';

const look = (body: number): Look => ({ ...DEFAULT_LOOK, body });

describe('look messages', () => {
  it('round-trips SetLook', () => {
    const bytes = encode({ type: MessageType.SetLook, look: look(5) });
    expect(bytes.byteLength).toBe(2 + 8);
    expect(decode(bytes)).toEqual({ type: MessageType.SetLook, look: look(5) });
    const dyed = { ...look(2), outfit: 3, outfit2: 16, hair: 4 };
    expect(decode(encode({ type: MessageType.SetLook, look: dyed }))).toEqual({ type: MessageType.SetLook, look: dyed });
  });

  it('round-trips the room’s looks', () => {
    const looks = [{ id: 1, look: look(0) }, { id: 300, look: look(PLAYER_BODIES.length - 1) }];
    expect(decode(encode({ type: MessageType.Looks, looks }))).toEqual({ type: MessageType.Looks, looks });
    expect(decode(encode({ type: MessageType.Looks, looks: [] }))).toEqual({ type: MessageType.Looks, looks: [] });
  });

  it('refuses a truncated list', () => {
    const bytes = encode({ type: MessageType.Looks, looks: [{ id: 1, look: look(1) }, { id: 2, look: look(2) }] });
    expect(() => decode(bytes.slice(0, bytes.byteLength - 3))).toThrow(ProtocolError);
  });
});

describe('looks', () => {
  it('normalizes out-of-range fields back to defaults', () => {
    expect(normalizeLook({ body: 200, hat: HATS.length + 1, eyes: EYEWEAR.length + 1 })).toEqual(DEFAULT_LOOK);
    expect(normalizeLook({ body: 3 })).toEqual(look(3));
    expect(normalizeLook(null)).toEqual(DEFAULT_LOOK);
    expect(normalizeLook({ body: 1.5 })).toEqual(DEFAULT_LOOK);
    // Colours: 0 is as scanned, then 1 + a palette index; past the palette goes back to 0.
    expect(normalizeLook({ outfit: OUTFIT_COLOURS.length, outfit2: 1, hair: HAIR_COLOURS.length })).toMatchObject({ outfit: OUTFIT_COLOURS.length, outfit2: 1, hair: HAIR_COLOURS.length });
    expect(normalizeLook({ outfit: OUTFIT_COLOURS.length + 1, outfit2: 99, hair: HAIR_COLOURS.length + 1 })).toMatchObject({ outfit: 0, outfit2: 0, hair: 0 });
    // Accessories: 0 is none, then 1 + an index; extras keep only the bits that name one.
    expect(normalizeLook({ hat: HATS.length, eyes: 1, extras: 255 })).toMatchObject({ hat: HATS.length, eyes: 1, extras: (1 << EXTRAS.length) - 1 });
  });

  it('keeps accessory names unique and extras within one byte', () => {
    for (const list of [HATS, EYEWEAR, EXTRAS]) expect(new Set(list.map((a) => a.name)).size).toBe(list.length);
    expect(EXTRAS.length).toBeLessThanOrEqual(8);
  });

  it('keeps the default body first and every body a character model', () => {
    expect(PLAYER_BODIES[0]!.model).toBe('characters/civilian-1');
    for (const b of PLAYER_BODIES) expect(b.model).toMatch(/^characters\/civilian-\d+$/);
    // Officers, security and the uniformed bank and casino staff are never a player body.
    for (const kept of ['civilian-6', 'civilian-7', 'civilian-8', 'civilian-25']) expect(PLAYER_BODIES.some((b) => b.model.endsWith(`/${kept}`))).toBe(false);
    expect(new Set(PLAYER_BODIES.map((b) => b.model)).size).toBe(PLAYER_BODIES.length);
  });

  it('hides the Hasidic body from everyone but the owner', () => {
    const hasidic = PLAYER_BODIES.findIndex((b) => b.model === 'characters/civilian-33');
    expect(hasidic).toBeGreaterThan(0);
    expect(PLAYER_BODIES[hasidic]!.hidden).toBe(true);
    // Others: a saved or sent look naming him falls back to the default body.
    expect(normalizeLook({ body: hasidic })).toEqual(DEFAULT_LOOK);
    expect(lookFromHex(lookToHex(look(hasidic)))).toEqual(DEFAULT_LOOK);
    // The owner (unlocked on the server, or holding the code on this device) keeps him.
    expect(normalizeLook({ body: hasidic }, true)).toEqual(look(hasidic));
    expect(lookFromHex(lookToHex(look(hasidic)), true)).toEqual(look(hasidic));
    // Each sex still has a body to pick from, so the editor's step never lands on an empty list.
    for (const sex of ['female', 'male'] as const) expect(PLAYER_BODIES.some((b) => b.sex === sex && !b.hidden)).toBe(true);
  });

  it('round-trips the owner unlock and refuses an over-long code', () => {
    const msg = { type: MessageType.OwnerUnlock, code: 'open-sesame-42' } as const;
    expect(decode(encode(msg))).toEqual(msg);
    expect(decode(encode({ type: MessageType.OwnerUnlock, code: '' }))).toEqual({ type: MessageType.OwnerUnlock, code: '' });
    expect(() => encode({ type: MessageType.OwnerUnlock, code: 'x'.repeat(65) })).toThrow();
  });

  it('saves as hex and reads back', () => {
    expect(lookToHex(look(4))).toBe('0400000000000000');
    expect(lookFromHex('0400000000000000')).toEqual(look(4));
    expect(lookFromHex('ff00000000000000')).toEqual(DEFAULT_LOOK);
    expect(lookFromHex('nope')).toBeNull();
    expect(lookFromHex(undefined)).toBeNull();
  });
});
