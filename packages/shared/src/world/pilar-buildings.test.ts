import { describe, expect, it } from 'vitest';
import { insideLand, polygonDistance } from './block';
import { CAYO_PILAR, PILAR_FRONTAGE_NORTH, PILAR_FRONTAGE_SOUTH, PILAR_LOBE_STREETS, PILAR_STREET_WIDTH, UNDER_DECK } from './cayo-pilar';
import { CITY } from './city';
import { sides } from './kit-plan';
import { SIDEWALK } from './mainland';
import { PILAR_BUILDINGS, PILAR_RESERVED } from './pilar-buildings';
import { EPHUE_BANK_FOOTPRINT } from '../bank/sites';

const rect = (b: { x: number; z: number; w: number; d: number }) => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });

describe("Cayo Pilar's buildings", () => {
  it('make a town of every size: houses, shops, cafés, garages, apartments and towers', () => {
    expect(PILAR_BUILDINGS.length).toBeGreaterThan(150);
    const kinds = new Set(PILAR_BUILDINGS.map((b) => b.kind));
    for (const k of ['house', 'storefront', 'cafe', 'garage', 'apartments', 'tower'] as const) expect(kinds, k).toContain(k);
    const heights = PILAR_BUILDINGS.map((b) => b.h);
    expect(Math.min(...heights)).toBeLessThan(7);
    expect(Math.max(...heights)).toBeGreaterThan(30);
  });

  it('are in the game, after every other building, with ids of their own', () => {
    const at = CITY.buildings.findIndex((b) => b.id === PILAR_BUILDINGS[0]!.id);
    // ...then Ephue Bank, the last of all (its interior is the bank's, bank/sites.ts).
    expect(CITY.buildings.slice(at)).toEqual([...PILAR_BUILDINGS, EPHUE_BANK_FOOTPRINT]);
    expect(new Set(CITY.buildings.map((b) => b.id)).size).toBe(CITY.buildings.length);
  });

  it("stand on the island's grass, clear of the shore", () => {
    for (const b of PILAR_BUILDINGS) {
      const r = rect(b);
      for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]] as const) {
        expect(insideLand(CAYO_PILAR, x, z), b.id).toBe(true);
        expect(polygonDistance(CAYO_PILAR.outline!, x, z), b.id).toBeLessThan(-5);
      }
    }
  });

  it('keep off every street and sidewalk, and off each other', () => {
    for (const b of PILAR_BUILDINGS) {
      const r = rect(b);
      for (const road of CITY.roads) {
        const h = road.width / 2 + SIDEWALK;
        const c = road.axis === 'ew' ? { x0: road.from, x1: road.to, z0: road.at - h, z1: road.at + h } : { x0: road.at - h, x1: road.at + h, z0: road.from, z1: road.to };
        const hit = r.x0 < c.x1 && r.x1 > c.x0 && r.z0 < c.z1 && r.z1 > c.z0;
        expect(hit, `${b.id} on the road at ${road.at}`).toBe(false);
      }
    }
    for (let i = 0; i < PILAR_BUILDINGS.length; i++) {
      const a = rect(PILAR_BUILDINGS[i]!);
      for (let j = i + 1; j < PILAR_BUILDINGS.length; j++) {
        const b = rect(PILAR_BUILDINGS[j]!);
        expect(a.x0 < b.x1 + 1.5 && a.x1 > b.x0 - 1.5 && a.z0 < b.z1 + 1.5 && a.z1 > b.z0 - 1.5, `${PILAR_BUILDINGS[i]!.id} and ${PILAR_BUILDINGS[j]!.id}`).toBe(false);
      }
    }
  });

  it('leave the highway, its ramps and the camps their strip, and the bank its lot', () => {
    for (const b of PILAR_BUILDINGS) {
      const r = rect(b);
      // Out past the frontage streets' far sidewalks (beyond the end streets, where the frontage streets don't run, a
      // house may come that close to the deck).
      const sidewalk = PILAR_STREET_WIDTH / 2 + SIDEWALK;
      expect(r.z1 <= PILAR_FRONTAGE_NORTH + sidewalk || r.z0 >= PILAR_FRONTAGE_SOUTH - sidewalk, b.id).toBe(true);
      expect(r.z1 < UNDER_DECK.north || r.z0 > UNDER_DECK.south, b.id).toBe(true);
      for (const v of PILAR_RESERVED) expect(r.x0 < v.east && r.x1 > v.west && r.z0 < v.south && r.z1 > v.north, b.id).toBe(false);
    }
  });

  it('keep low under the airliners’ approach over the south-east lobe', () => {
    for (const b of PILAR_BUILDINGS) if (b.x - b.w / 2 > 820 && b.z + b.d / 2 > PILAR_LOBE_STREETS[0]! - 30) expect(b.h, b.id).toBeLessThanOrEqual(8);
  });

  it('each face a street, so the kit gives them a front door and shopfronts', () => {
    for (const b of PILAR_BUILDINGS) expect(sides(b, CITY).some((s) => s.street), b.id).toBe(true);
  });
});
