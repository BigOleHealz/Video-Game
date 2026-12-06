import { describe, expect, it } from 'vitest';
import { CAMP_SHACK, CAMP_STASH, PACKAGE_PRICE, SMUGGLE_STATE_TYPE, TICK_HZ, SmugglePhase, type SmuggleStateMessage } from '@game/shared';
import { alertVisible } from './alerts';
import { REFUSED_NOTE, smuggleNotes, sold, soldNote, stashPrompt } from './smuggle-hud';

const state = (over: Partial<SmuggleStateMessage> = {}): SmuggleStateMessage => ({
  type: SMUGGLE_STATE_TYPE,
  round: 1,
  phase: SmugglePhase.Warning,
  zone: { x: 0, z: -600 },
  buyer: 0,
  warned: 100,
  stash: 0,
  pass: { x: 0, z: 0, yaw: 0, start: 400 },
  packages: [],
  carriers: [],
  ...over,
});

describe('smuggling HUD', () => {
  it('warns once for each new drop, naming where', () => {
    const first = smuggleNotes(null, state(), 7, 'near the Shipwreck', 'East Quay Jetty');
    expect(first).toHaveLength(1);
    expect(first[0]!.text).toContain('DROP INCOMING');
    expect(first[0]!.text).toContain('near the Shipwreck');
    // Local to the zone (#787): a player on the far side of the map doesn't see it.
    expect(first[0]!.alert?.scope).toBe('local');
    expect(alertVisible(first[0]!.alert!, { x: 1e5, z: 1e5 })).toBe(false);
    expect(smuggleNotes(state(), state({ phase: SmugglePhase.Live }), 7, 'x', null)).toHaveLength(0);
    expect(smuggleNotes(state(), state(), 7, 'x', null)).toHaveLength(0);
    expect(smuggleNotes(state({ phase: SmugglePhase.Idle }), state({ round: 2 }), 7, 'x', null)).toHaveLength(1);
  });

  it('tells us when we take a package and where to sell it, but not when someone else does', () => {
    const before = state({ phase: SmugglePhase.Live });
    const mine = smuggleNotes(before, state({ phase: SmugglePhase.Live, carriers: [{ id: 7, count: 2 }] }), 7, 'x', 'Sunset Overlook');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).toContain('2 held');
    expect(mine[0]!.text).toContain('Sunset Overlook');
    expect(smuggleNotes(before, state({ phase: SmugglePhase.Live, carriers: [{ id: 8, count: 1 }] }), 7, 'x', null)).toHaveLength(0);
  });

  it('counts a load gone at the buyer, alive, as sold, and names no keys', () => {
    expect(sold(2, 0, true, true)).toBe(true);
    expect(sold(2, 0, false, true)).toBe(false);
    expect(sold(2, 0, true, false)).toBe(false);
    expect(sold(0, 0, true, true)).toBe(false);
    expect(soldNote(2).text).toBe(`SOLD 2 PACKAGES · $${(2 * PACKAGE_PRICE).toLocaleString('en-US')}`);
    expect(soldNote(1).text).toContain('1 PACKAGE ·');
    for (const t of [REFUSED_NOTE.text, smuggleNotes(null, state(), 7, 'x', 'y')[0]!.text]) expect(t).not.toMatch(/\b(Press|Tap|Space|Enter)\b/);
  });
});

describe("the smuggler's camp", () => {
  it('names the swamp in a swamp drop\'s warning, and the gators instead of the police boats', () => {
    const [note] = smuggleNotes(null, state(), 7, 'near Gumbo Limbo Hammock', "the smuggler's camp", true);
    expect(note!.text).toContain('swamp on Sawgrass Island');
    expect(note!.text).toContain('gators');
    expect(note!.text).not.toContain('police boats');
  });

  it('offers the stash at the footlocker while it is full, says when it fills again, and nothing elsewhere', () => {
    const at = { x: CAMP_STASH.x + 0.7, y: CAMP_SHACK.floor, z: CAMP_STASH.z };
    expect(stashPrompt(at, state(), 10, false)).toBe('Press E to take the stash: $2,500');
    expect(stashPrompt(at, state(), 10, true)).toMatch(/^Tap .* to take the stash/);
    const empty = state({ stash: 10 + 7 * 60 * TICK_HZ });
    expect(stashPrompt(at, empty, 10, false)).toContain('about 7 min');
    expect(stashPrompt(at, empty, 10 + 7 * 60 * TICK_HZ, false)).toContain('take the stash');
    expect(stashPrompt({ ...at, x: at.x + 5 }, state(), 10, false)).toBeNull();
    expect(stashPrompt({ ...at, vehicle: 3 }, state(), 10, false)).toBeNull();
    expect(stashPrompt(at, null, 10, false)).toBeNull();
  });
});
