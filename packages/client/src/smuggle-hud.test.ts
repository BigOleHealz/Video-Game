import { describe, expect, it } from 'vitest';
import { PACKAGE_PRICE, SMUGGLE_STATE_TYPE, SmugglePhase, type SmuggleStateMessage } from '@game/shared';
import { alertVisible } from './alerts';
import { REFUSED_NOTE, smuggleNotes, sold, soldNote } from './smuggle-hud';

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
