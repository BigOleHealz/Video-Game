import { describe, expect, it } from 'vitest';
import { CLUB_DECK, CLUB_FIXTURES, CLUB_PIT, beachClubFloor, fixtureBase, type Fixture } from './beach-club';
import { CLUB_EXITS, CLUB_WALKS, PARTY_SPOTS, PartyAct, deepWater, partierFloor, walkRoute, wayIn, wayOut } from './club-party';

/** Furniture people can walk into: everything but the roofs, which stand over head height. */
const SOLID = CLUB_FIXTURES.filter((f) => !['pergola', 'cabana', 'lintel', 'portal'].includes(f.kind));
const SEATS = new Set(['stool', 'daybed', 'sofa']);

/** Distance from (x, z) to a fixture's footprint (0 inside it). */
const gap = (x: number, z: number, f: Fixture): number => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2));
/** The fixture whose footprint holds (x, z), if any. */
const under = (x: number, z: number): Fixture | undefined => SOLID.find((f) => gap(x, z, f) === 0);
/** Closest a segment comes to a fixture's footprint, sampled every 5 cm. */
const pass = (a: { x: number; z: number }, b: { x: number; z: number }, f: Fixture): number => {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
  let min = Infinity;
  for (let i = 0; i <= n; i++) min = Math.min(min, gap(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, f));
  return min;
};
const inPool = (x: number, z: number): boolean => x > CLUB_PIT.west && x < CLUB_PIT.east && z > CLUB_PIT.north && z < CLUB_PIT.south;
/** A body's radius: a standing mark keeps this clear of the furniture, and so does a walkway. */
const BODY = 0.25;

describe('Beach Club party', () => {
  it('puts a big crowd on: dancers, drinkers, people sitting, swimmers', () => {
    const count = (act: PartyAct) => PARTY_SPOTS.filter((s) => s.act === act).length;
    expect(PARTY_SPOTS.length).toBeGreaterThanOrEqual(30);
    expect(count(PartyAct.Dance) + count(PartyAct.Cheer)).toBeGreaterThanOrEqual(10);
    expect(count(PartyAct.Sit)).toBeGreaterThanOrEqual(6);
    expect(count(PartyAct.Swim)).toBeGreaterThanOrEqual(2);
    expect(count(PartyAct.Drink) + count(PartyAct.Chat)).toBeGreaterThanOrEqual(6);
  });

  it('stands nobody inside the furniture: a standing mark is clear of it, a seated one is on its seat', () => {
    for (const s of PARTY_SPOTS) {
      if (s.seat !== undefined) {
        const seat = under(s.x, s.z);
        expect(seat && SEATS.has(seat.kind), `seat at ${s.x}, ${s.z}`).toBe(true);
        // The seat's top: a stool's whole height, a daybed's cushion, a sofa's cushion (under its back).
        expect(s.seat).toBeLessThanOrEqual(seat!.h + 0.01);
        expect(s.seat).toBeGreaterThan(seat!.h * 0.5);
        expect(fixtureBase(seat!)).toBeCloseTo(CLUB_DECK.y, 5);
        continue;
      }
      for (const f of SOLID) expect(gap(s.x, s.z, f), `${s.x}, ${s.z} by the ${f.kind} at ${f.x}, ${f.z}`).toBeGreaterThanOrEqual(BODY);
    }
  });

  it('keeps the crowd apart: nobody stands in anybody else', () => {
    for (const [i, a] of PARTY_SPOTS.entries()) {
      for (const b of PARTY_SPOTS.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.x},${a.z} and ${b.x},${b.z}`).toBeGreaterThan(0.6);
    }
  });

  it('swims only in the deep end, and stands everyone else on a floor', () => {
    for (const s of PARTY_SPOTS) {
      expect(deepWater(s.x, s.z)).toBe(s.act === PartyAct.Swim);
      if (s.act !== PartyAct.Swim && inPool(s.x, s.z)) expect(partierFloor(s.x, s.z, 0)).toBeGreaterThan(CLUB_DECK.y - 1.2);
    }
    // A swimmer floats with the chest at the water, as a player does.
    const swimmer = PARTY_SPOTS.find((s) => s.act === PartyAct.Swim)!;
    expect(partierFloor(swimmer.x, swimmer.z, 0)).toBeCloseTo(CLUB_DECK.y - 0.07 - 1.25, 3);
  });

  it("walks the club's walkways and its marks' ways to them clear of the furniture, and through the pool only by its steps", () => {
    const edges: [{ x: number; z: number }, { x: number; z: number }, string][] = [];
    for (let a = 0; a < CLUB_WALKS.length; a++) {
      for (let b = a + 1; b < CLUB_WALKS.length; b++) {
        const route = walkRoute(a, b);
        if (route.length === 2) edges.push([CLUB_WALKS[a]!, CLUB_WALKS[b]!, `walk ${a}-${b}`]);
      }
    }
    for (const s of PARTY_SPOTS) edges.push([s, CLUB_WALKS[s.via]!, `mark ${s.x},${s.z} to ${s.via}`]);
    for (const [a, b, name] of edges) {
      const own = under(a.x, a.z);
      for (const f of SOLID) if (f !== own) expect(pass(a, b, f), `${name} by the ${f.kind} at ${f.x}, ${f.z}`).toBeGreaterThanOrEqual(0.18);
      // Off the deck's floor into the pool only from the steps (or from a mark in the water).
      const wet = inPool(a.x, a.z) || inPool(b.x, b.z);
      if (!wet) {
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
        for (let i = 0; i <= n; i++) expect(inPool(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n), name).toBe(false);
      }
    }
  });

  it('can get from every mark off the deck by every way out, and back', () => {
    for (const [slot, s] of PARTY_SPOTS.entries()) {
      for (const [e, exit] of CLUB_EXITS.entries()) {
        const onDeck = beachClubFloor(s.x, s.z) !== undefined;
        if (!onDeck && e === 0) continue;
        const out = wayOut(slot, e, s);
        expect(out.length).toBeGreaterThan(0);
        if (onDeck) expect(out.at(-2)).toEqual(CLUB_WALKS[exit.node]);
        const last = out.at(-1)!;
        expect(beachClubFloor(last.x, last.z)).toBeUndefined();
        expect(Math.hypot(last.x - exit.gather.x, last.z - exit.gather.z)).toBeLessThan(3);
        const back = wayIn(slot, e, false);
        expect(back.at(-1)).toEqual({ x: s.x, z: s.z });
        const arriving = wayIn(slot, e, true);
        expect(arriving[0]).toEqual(exit.from);
      }
    }
  });
});
