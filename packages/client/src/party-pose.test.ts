import { describe, expect, it } from 'vitest';
import { PartyAct, PARTY_SPOTS } from '@game/shared';
import { PARTY_CLIPS } from './locomotion';
import { partyClip, partySpotAt } from './party-pose';

describe('party poses', () => {
  it('picks the same clip for the same person at the same moment, on every client', () => {
    for (let id = 1000; id < 1040; id++) for (const t of [0, 13.5, 600]) expect(partyClip(PartyAct.Dance, id, t)).toBe(partyClip(PartyAct.Dance, id, t));
  });

  it('keeps the dance floor varied: at any moment several dances (and some cheering) are going', () => {
    for (const t of [5, 100, 1234]) {
      const clips = new Set(Array.from({ length: 12 }, (_, i) => partyClip(PartyAct.Dance, 1037 + i, t)));
      expect(clips.size).toBeGreaterThanOrEqual(3);
    }
    // Over a few minutes each dancer does every dance and cheers now and then.
    const over = new Set(Array.from({ length: 400 }, (_, s) => partyClip(PartyAct.Dance, 1040, s)));
    expect([...over].sort()).toEqual(['charleston', 'cheer', 'salsa', 'twist']);
  });

  it('plays only clips the party set has, and nothing for a swimmer or an ordinary pedestrian', () => {
    for (const act of [PartyAct.Dance, PartyAct.Cheer, PartyAct.Drink, PartyAct.Chat, PartyAct.Sit]) {
      for (let s = 0; s < 60; s += 7) expect(PARTY_CLIPS).toContain(partyClip(act, 1050, s));
    }
    expect(partyClip(PartyAct.Swim, 1050, 3)).toBeNull();
    expect(partyClip(PartyAct.None, 1050, 3)).toBeNull();
    expect(partyClip(PartyAct.Sit, 1050, 3)).toBe('sit');
  });

  it("finds a seated partier's seat from where they are", () => {
    const seated = PARTY_SPOTS.filter((s) => s.seat !== undefined);
    expect(seated.length).toBeGreaterThan(0);
    for (const s of seated) expect(partySpotAt(s.x + 0.01, s.z - 0.01)?.seat).toBe(s.seat);
    expect(partySpotAt(0, 0)).toBeUndefined();
  });
});
