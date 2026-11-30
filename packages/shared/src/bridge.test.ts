import { describe, expect, it } from 'vitest';
import { BRIDGE_RISE, DECK_DEPTH, LEAF_LENGTH, LEAF_OPEN, bridgeSurface, bridgesOf, clearanceAt, deckAt, rampGrade } from './bridge';
import { JET_SKI, PALOMA, RIB, SPEEDBOAT } from './boat';
import { CITY } from './world/city';

const bridges = bridgesOf(CITY.lands);
const causeway = bridges.find((b) => b.name === 'Causeway')!;

describe('bridges', () => {
  it('finds the causeway and the Lantern Bridge', () => {
    expect(bridges.map((b) => b.name).sort()).toEqual(['Causeway', 'Lantern Bridge']);
  });

  it('climbs smoothly from street level to the crest and down again, no steeper than about 8.5%', () => {
    for (const b of bridges) {
      expect(rampGrade(b)).toBeLessThan(0.086);
      let last = deckAt(b, b.south)!;
      expect(last.h).toBe(0);
      expect(deckAt(b, b.north)!.h).toBe(0);
      for (let z = b.south - 0.25; z >= b.north; z -= 0.25) {
        const d = deckAt(b, z)!;
        // Continuous height and grade: no step and no kink anywhere along the closed deck.
        expect(Math.abs(d.h - last.h)).toBeLessThan(0.25 * rampGrade(b) + 1e-9);
        expect(Math.abs(d.grade - last.grade)).toBeLessThan(0.02);
        // The grade is the height's slope going north (-z).
        expect(d.grade).toBeCloseTo((d.h - last.h) / 0.25, 1);
        last = d;
      }
      expect(deckAt(b, (b.south + b.north) / 2)!.h).toBe(BRIDGE_RISE);
    }
  });

  it('lets the small boats under the closed deck mid-channel, but not the cruiser', () => {
    const mid = (causeway.south + causeway.north) / 2;
    const air = clearanceAt(bridges, causeway.x, mid);
    expect(air).toBeCloseTo(BRIDGE_RISE - DECK_DEPTH + 0.9, 5);
    for (const s of [JET_SKI, SPEEDBOAT, RIB]) expect(s.airDraft).toBeLessThan(air);
    expect(PALOMA.airDraft).toBeGreaterThan(air);
    // Off the bridge there's nothing overhead.
    expect(clearanceAt(bridges, causeway.x + 30, mid)).toBe(Infinity);
  });

  it('raises the leaves into two ramps that part at mid-span, clearing the cruiser in the middle of the channel', () => {
    const b = causeway;
    const mid = (b.south + b.north) / 2;
    const tip = BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN);
    // Just short of the gap on the south leaf: nearly the tip's height, climbing north.
    const south = deckAt(b, b.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN) + 0.01, LEAF_OPEN)!;
    expect(south.h).toBeCloseTo(tip, 1);
    expect(south.grade).toBeCloseTo(Math.tan(LEAF_OPEN), 5);
    // The gap: nothing under a car, and nothing over a boat.
    expect(deckAt(b, mid, LEAF_OPEN)).toBeNull();
    expect(bridgeSurface(bridges, b.x, mid, bridges.map((x) => (x === b ? LEAF_OPEN : 0)))).toBeNull();
    // The gap is about a metre: a car at speed clears it.
    const gap = 2 * LEAF_LENGTH * (1 - Math.cos(LEAF_OPEN));
    expect(gap).toBeGreaterThan(0.9);
    expect(gap).toBeLessThan(1.3);
    // The cruiser fits under the raised leaves across its beam either side of the middle.
    const angles = bridges.map((x) => (x === b ? LEAF_OPEN : 0));
    for (const off of [-PALOMA.halfWidth, PALOMA.halfWidth]) expect(clearanceAt(bridges, b.x, mid + off, angles)).toBeGreaterThan(PALOMA.airDraft);
  });
});
