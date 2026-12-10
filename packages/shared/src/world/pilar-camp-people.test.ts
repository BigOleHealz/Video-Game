import { describe, expect, it } from 'vitest';
import { CAMP_LOOK, isCampLook } from '../net/codec';
import { PartyAct } from '../leisure/club-party';
import { bodyFromLook } from '../zombies/rules';
import { CAYO_PILAR_ROADS, UNDER_DECK } from './cayo-pilar';
import { CAMP_SHAPE, CampKind, PILAR_CAMP } from './pilar-camp';
import { CAMP_BODIES, CAMP_DOGS, CAMP_PEOPLE, CAMP_SEAT, campSeatAt, seesCamp } from './pilar-camp-people';

/** The street cast's size (server pedestrians.ts PED_LOOKS). */
const STREET_BODIES = 15;

describe("the camp's people and dogs", () => {
  it('has people at the fires, sitting and standing, men and women in street bodies, and a few dogs', () => {
    expect(CAMP_PEOPLE.length).toBeGreaterThanOrEqual(30);
    expect(CAMP_PEOPLE.filter((p) => p.act === PartyAct.Sit).length).toBeGreaterThanOrEqual(15);
    expect(CAMP_PEOPLE.filter((p) => p.act === PartyAct.None).length).toBeGreaterThanOrEqual(8);
    expect(CAMP_DOGS.length).toBeGreaterThanOrEqual(5);
    for (const p of CAMP_PEOPLE) {
      expect(isCampLook(p.look)).toBe(true);
      expect(CAMP_BODIES).toContain(p.look - CAMP_LOOK);
      // Bitten, they rise in their own street body.
      expect(bodyFromLook(p.look)).toBe(p.look - CAMP_LOOK);
    }
    expect(CAMP_BODIES.every((b) => b >= 0 && b < STREET_BODIES)).toBe(true);
    expect(new Set(CAMP_PEOPLE.map((p) => p.look)).size).toBeGreaterThanOrEqual(6);
  });

  it('sits each sitter on a crate or a sofa facing the way it does, and finds the seat again from the mark', () => {
    const seats = PILAR_CAMP.filter((c) => c.kind === CampKind.Crate || c.kind === CampKind.Sofa);
    for (const p of CAMP_PEOPLE.filter((q) => q.act === PartyAct.Sit)) {
      const on = seats.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < CAMP_SHAPE[s.kind].hx);
      expect(on, `sitter at ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeDefined();
      expect(p.seat).toBe(on!.kind === CampKind.Crate ? CAMP_SEAT.crate : CAMP_SEAT.sofa);
      expect(Math.cos(p.yaw - on!.yaw)).toBeGreaterThan(0.99);
      expect(campSeatAt(Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100)?.seat).toBe(p.seat);
    }
    expect(campSeatAt(0, 0)).toBeUndefined();
  });

  it('stands the others at a burning drum, facing it', () => {
    const fires = PILAR_CAMP.filter((c) => c.kind === CampKind.Drum && c.fire);
    for (const p of CAMP_PEOPLE.filter((q) => q.act === PartyAct.None)) {
      const d = fires.find((f) => Math.hypot(f.x - p.x, f.z - p.z) < 1.2);
      expect(d, `standing at ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeDefined();
      const [fx, fz] = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
      expect((fx * (d!.x - p.x) + fz * (d!.z - p.z)) / Math.hypot(d!.x - p.x, d!.z - p.z)).toBeGreaterThan(0.99);
    }
  });

  it('keeps the dogs under the deck, off the streets and clear of what stands there', () => {
    const solid = PILAR_CAMP.filter((c) => CAMP_SHAPE[c.kind].solid);
    for (const d of CAMP_DOGS) {
      expect(d.z).toBeGreaterThan(UNDER_DECK.north);
      expect(d.z).toBeLessThan(UNDER_DECK.south);
      for (const s of CAYO_PILAR_ROADS) {
        const [u, v] = s.axis === 'ns' ? [d.x, d.z] : [d.z, d.x];
        expect(Math.abs(u - s.at) < s.width / 2 && v > s.from && v < s.to, `dog at ${d.x.toFixed(0)} on a street`).toBe(false);
      }
      for (const c of solid) expect(Math.hypot(c.x - d.x, c.z - d.z), `dog at ${d.x.toFixed(1)},${d.z.toFixed(1)} in a ${CampKind[c.kind]}`).toBeGreaterThan(Math.min(CAMP_SHAPE[c.kind].hx, CAMP_SHAPE[c.kind].hz) + 0.2);
    }
  });

  it('is sent to players near the camp only', () => {
    const p = CAMP_PEOPLE[0]!;
    expect(seesCamp(p.x, p.z)).toBe(true);
    expect(seesCamp(p.x, p.z - 140)).toBe(true);
    expect(seesCamp(0, 0)).toBe(false);
    expect(seesCamp(p.x, p.z + 400)).toBe(false);
  });
});
