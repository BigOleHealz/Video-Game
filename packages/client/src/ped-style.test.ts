import { describe, expect, it } from 'vitest';
import { EYEWEAR, HATS } from '@game/shared';
import { CASUAL_COLOURS, HAIR_SHADES, OUTFITS, pedStyle, roll, SUIT_COLOURS } from './ped-style';
import { PED_CAST } from './pedestrians-view';

const IDS = Array.from({ length: 2000 }, (_, i) => 1000 + i);

describe('passer-by styles', () => {
  it('rolls the same for the same person on every client', () => {
    expect(roll(1234, 5)).toBe(roll(1234, 5));
    expect(pedStyle(1042, 'characters/civilian-2', false, 'street')).toEqual(pedStyle(1042, 'characters/civilian-2', false, 'street'));
  });

  it('spreads rolls evenly', () => {
    const mean = IDS.reduce((a, id) => a + roll(id, 3), 0) / IDS.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('puts no sunglasses or hats on anyone under a roof', () => {
    for (const id of IDS) {
      const s = pedStyle(id, 'characters/civilian-4', false, 'indoors');
      expect(s.hat).toBe(0);
      if (s.eyes) expect(['round', 'tortoise']).toContain(EYEWEAR[s.eyes - 1]!.kind);
    }
  });

  it('keeps suits in office colours and everyone else in the everyday palettes', () => {
    for (const id of IDS) {
      const suit = pedStyle(id, 'characters/civilian-9', false, 'beach');
      if (suit.dye.first) expect(SUIT_COLOURS).toContain(suit.dye.first);
      expect(suit.dye.second).toBeNull();
      expect(suit.hat).toBe(0);
      const casual = pedStyle(id, 'characters/civilian-2', false, 'street');
      for (const c of [casual.dye.first, casual.dye.second]) if (c) expect(CASUAL_COLOURS).toContain(c);
      if (casual.dye.hair) expect(HAIR_SHADES).toContain(casual.dye.hair);
      if (casual.hat) expect(HATS[casual.hat - 1]).toBeDefined();
    }
  });

  it('dresses each body in a handful of outfits, so dyed materials stay bounded', () => {
    for (const { model, clips } of PED_CAST) {
      for (const setting of ['street', 'beach', 'indoors'] as const) {
        const outfits = new Set(IDS.map((id) => JSON.stringify(pedStyle(id, model, clips === 'rocketbox/female', setting).dye)));
        // Hats only change which hair material is used (the tuck), so allow both versions of each outfit.
        expect(outfits.size, `${model} ${setting}`).toBeLessThanOrEqual((OUTFITS + 1) * 2);
        expect(outfits.size, `${model} ${setting}`).toBeGreaterThan(2);
      }
    }
  });

  it('gives a fair share of people accessories outdoors', () => {
    const styles = IDS.map((id) => pedStyle(id, 'characters/civilian-2', false, 'street'));
    const share = (f: (s: (typeof styles)[number]) => boolean): number => styles.filter(f).length / styles.length;
    expect(share((s) => s.eyes > 0)).toBeGreaterThan(0.25);
    expect(share((s) => s.hat > 0)).toBeGreaterThan(0.08);
    expect(share((s) => !s.dye.first && !s.dye.second)).toBeGreaterThan(0.2);
  });
});
