import { describe, expect, it } from 'vitest';
import { CITY } from '../world/city';
import { onLand } from '../world/block';
import { PILAR_STREET_WIDTH } from '../world/cayo-pilar';
import { UNDER_DECK } from '../world/cayo-pilar';
import { PROTEST_SIGNS, PROTESTERS, protesterOf, protestLook } from '../world/ephue-protest';
import { PLAYER_BODIES } from '../look';
import { mapPois } from '../world/map';
import { BANK, BANK_DOOR, BANK_PEOPLE, MAIN_DOOR, inBankRoom } from './geometry';
import { BUYER_BOAT_ID, BUYER_PED_ID } from '../smuggling';
import { ZOMBIE_ALLY_ID_BASE, ZOMBIE_ALLY_ID_END } from '../zombies/rules';
import { BANK_SITES, bankPersonOf, bankSiteAt, bankSitesIn, EPHUE_BANK, EPHUE_BANK_FOOTPRINT, nearestBankSite } from './sites';

const SIDEWALK = 3;

describe('bank sites', () => {
  it('the city has both branches, Biscayne Mutual unmoved', () => {
    expect(bankSitesIn(CITY.buildings)).toEqual(BANK_SITES);
    expect(BANK_SITES[0]).toMatchObject({ dx: 0, dz: 0 });
    expect(CITY.buildings.filter((b) => b.id === EPHUE_BANK.buildingId)).toEqual([EPHUE_BANK_FOOTPRINT]);
  });

  it('Ephue Bank stands on Cayo Pilar, clear of every street and sidewalk and of the highway strip', () => {
    const f = EPHUE_BANK_FOOTPRINT;
    for (const [x, z] of [[f.x - f.w / 2, f.z - f.d / 2], [f.x + f.w / 2, f.z - f.d / 2], [f.x - f.w / 2, f.z + f.d / 2], [f.x + f.w / 2, f.z + f.d / 2]] as const) {
      expect(onLand(CITY, x, z, 5)).toBe(true);
    }
    for (const r of CITY.roads) {
      const half = r.width / 2 + SIDEWALK;
      const [a0, a1, c0, c1] = r.axis === 'ns' ? [f.x - f.w / 2, f.x + f.w / 2, f.z - f.d / 2, f.z + f.d / 2] : [f.z - f.d / 2, f.z + f.d / 2, f.x - f.w / 2, f.x + f.w / 2];
      const crosses = a0 < r.at + half && a1 > r.at - half && c1 > Math.min(r.from, r.to) && c0 < Math.max(r.from, r.to);
      expect(crosses, `road ${r.axis} at ${r.at}`).toBe(false);
    }
    expect(f.z - f.d / 2).toBeGreaterThan(UNDER_DECK.south);
    // Its doors are on the avenue's west sidewalk, as Harbor Key's are on avenue 0's.
    expect(BANK.east + EPHUE_BANK.dx).toBe(500 - PILAR_STREET_WIDTH / 2 - SIDEWALK - 1);
  });

  it('finds the branch a point is inside and the nearest one', () => {
    expect(bankSiteAt(BANK_SITES, BANK_DOOR.x - 4, BANK_DOOR.z)).toBe(BANK_SITES[0]);
    expect(bankSiteAt(BANK_SITES, BANK_DOOR.x - 4 + EPHUE_BANK.dx, BANK_DOOR.z + EPHUE_BANK.dz)).toBe(EPHUE_BANK);
    expect(bankSiteAt(BANK_SITES, 0, 0)).toBeNull();
    expect(nearestBankSite(BANK_SITES, 400, 0)).toBe(EPHUE_BANK);
    expect(nearestBankSite(BANK_SITES, 0, -100)).toBe(BANK_SITES[0]);
  });

  it("tells each branch's people apart by id", () => {
    for (const site of BANK_SITES) {
      BANK_PEOPLE.forEach((_, i) => expect(bankPersonOf(site.pedBase + i)).toEqual({ site, index: i }));
    }
    expect(bankPersonOf(EPHUE_BANK.pedBase + BANK_PEOPLE.length)).toBeNull();
    // The ranges don't overlap.
    expect(EPHUE_BANK.pedBase + BANK_PEOPLE.length).toBeLessThanOrEqual(BANK_SITES[0]!.pedBase);
  });

  it('marks Ephue Bank on the map at its doors', () => {
    const poi = mapPois(CITY).find((p) => p.id === EPHUE_BANK.buildingId);
    expect(poi).toMatchObject({ name: 'Ephue Bank', x: BANK_DOOR.x + EPHUE_BANK.dx, z: BANK_DOOR.z + EPHUE_BANK.dz });
  });
});

describe('the protest outside Ephue Bank', () => {
  const curb = 500 - PILAR_STREET_WIDTH / 2;
  const face = BANK.east + EPHUE_BANK.dx;
  const doorZ = MAIN_DOOR.z + EPHUE_BANK.dz;

  it('stands on the sidewalk in front of the bank, off the road, outside the walls, and leaves the doorway clear', () => {
    expect(PROTESTERS.length).toBe(16);
    for (const p of PROTESTERS) {
      expect(p.x).toBeGreaterThan(face + 0.5);
      expect(p.x).toBeLessThan(curb - 0.5);
      expect(inBankRoom(p.x - EPHUE_BANK.dx, p.z - EPHUE_BANK.dz)).toBe(false);
      expect(Math.abs(p.z - doorZ)).toBeGreaterThan(MAIN_DOOR.width / 2 + 0.4);
      expect(Math.abs(p.z - doorZ)).toBeLessThan(9);
    }
    // Nobody stands on anyone else.
    for (const a of PROTESTERS) for (const b of PROTESTERS) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.9);
  });

  it('is a mixed crowd: many with blue or pink hair, different bodies, clothes, heights and placards, every placard about the bank', () => {
    for (const p of PROTESTERS) {
      expect(PLAYER_BODIES[p.body]).toBeDefined();
      expect(PLAYER_BODIES[p.body]!.hidden).toBeUndefined();
      expect(PROTEST_SIGNS[p.sign]).toBeDefined();
    }
    expect(PROTESTERS.filter((p) => p.hair === 'blue').length).toBeGreaterThanOrEqual(5);
    expect(PROTESTERS.filter((p) => p.hair === 'pink').length).toBeGreaterThanOrEqual(5);
    // Nobody is a copy of anyone else: every body is different, and so are the clothes, boards and heights across them.
    expect(new Set(PROTESTERS.map((p) => p.body)).size).toBe(PROTESTERS.length);
    expect(new Set(PROTESTERS.map((p) => PLAYER_BODIES[p.body]!.style))).toEqual(new Set(['casual', 'business']));
    expect(new Set(PROTESTERS.map((p) => p.outfit)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(PROTESTERS.map((p) => p.board)).size).toBe(4);
    expect(new Set(PROTESTERS.map((p) => p.boardSize)).size).toBe(3);
    for (const p of PROTESTERS) expect(Math.abs(p.scale - 1)).toBeLessThanOrEqual(0.07);
    expect(new Set(PROTESTERS.map((p) => p.sign)).size).toBe(PROTESTERS.length);
  });

  it('their looks map back to them and stay below the camp and the club ranges', () => {
    PROTESTERS.forEach((_, i) => expect(protesterOf(protestLook(i))).toBe(i));
    expect(protestLook(PROTESTERS.length - 1)).toBeLessThan(96);
    expect(protesterOf(5)).toBe(-1);
    expect(protesterOf(protestLook(PROTESTERS.length))).toBe(-1);
  });
});

describe('bank staff ids', () => {
  it("stay clear of the zombie game's officers and the smuggling buyer", () => {
    for (const site of BANK_SITES) {
      for (let i = 0; i < BANK_PEOPLE.length; i++) {
        const id = site.pedBase + i;
        expect(id >= ZOMBIE_ALLY_ID_BASE && id < ZOMBIE_ALLY_ID_END, `${site.name} person ${i}`).toBe(false);
        expect(id === BUYER_BOAT_ID || id === BUYER_PED_ID).toBe(false);
      }
    }
    for (const id of [BUYER_BOAT_ID, BUYER_PED_ID]) expect(id >= ZOMBIE_ALLY_ID_BASE && id < ZOMBIE_ALLY_ID_END).toBe(false);
  });
});
