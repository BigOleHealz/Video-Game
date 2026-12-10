import { describe, expect, it } from 'vitest';
import { insideLand, polygonDistance, signedArea } from '../index';
import { DEBRIS_SITE, debrisBoxes } from '../debris-field';
import { BEACH_REACH, distanceOut, onLandOrWall } from '../water';
import { CAYO_PILAR, CAYO_PILAR_OUTLINE, CAYO_PILAR_ROADS, PILAR_CROSSING_Z, PILAR_END_EAST, PILAR_END_WEST, UNDER_DECK } from './cayo-pilar';
import { CITY } from './city';
import { PALM_CAY } from './cays';
import { TUNNEL_PORTAL_LANDS } from './mudshark-tunnel';
import { CROSSING_Z } from './isla-larga';
import { CREST, girderDepth, HIGHWAY_PROFILE, HIGHWAY_WIDTH, PIER_XS, PILAR_DECK } from './isla-highway';

describe('Cayo Pilar', () => {
  it('is a large irregular island under the highway', () => {
    expect(PILAR_CROSSING_Z).toBe(CROSSING_Z);
    expect(UNDER_DECK.south - UNDER_DECK.north).toBeCloseTo(HIGHWAY_WIDTH, 6);
    expect(signedArea(CAYO_PILAR_OUTLINE)).toBeGreaterThan(0);
    // About 680 m by up to 570 m: over 23 hectares.
    expect(signedArea(CAYO_PILAR_OUTLINE) / 2).toBeGreaterThan(230_000);
    expect(CAYO_PILAR.west).toBeGreaterThan(280);
    expect(CAYO_PILAR.east).toBeLessThan(1000);
    // The highway's line runs over its ground from shore to shore.
    for (let x = CAYO_PILAR.west + 15; x < CAYO_PILAR.east - 15; x += 10) expect(insideLand(CAYO_PILAR, x, CROSSING_Z), `x ${x}`).toBe(true);
  });

  it('keeps a beach and 40 m of water from its neighbours, 100 m from Palm Cay, and its beach off the dive site\'s containers', () => {
    const nearest = (b: { west: number; east: number; north: number; south: number }) =>
      Math.min(...CAYO_PILAR_OUTLINE.map(([x, z]) => Math.hypot(Math.max(b.west - x, 0, x - b.east), Math.max(b.north - z, 0, z - b.south))));
    const airport = CITY.lands.find((l) => l.name === 'Airport island')!;
    for (const l of [...TUNNEL_PORTAL_LANDS, airport]) expect(nearest(l), l.name).toBeGreaterThan(BEACH_REACH + 40);
    // Palm Cay's south-west horn: 100 m of open water between the two coasts.
    const palm = CITY.lands.find((l) => l.name === PALM_CAY.name)!;
    expect(Math.min(...CAYO_PILAR_OUTLINE.map(([x, z]) => polygonDistance(palm.outline!, x, z)))).toBeGreaterThan(100);
    // No other land of the city on it.
    for (const l of CITY.lands) {
      if (l === CAYO_PILAR || l.name === 'Airport bridge') continue;
      expect(insideLand(CAYO_PILAR, (l.west + l.east) / 2, (l.north + l.south) / 2), l.name).toBe(false);
    }
    // The debris field's whole site stays in the open, and every container far enough that the beach doesn't reach under it.
    for (const [x, z] of CAYO_PILAR_OUTLINE) expect(Math.hypot(x - DEBRIS_SITE.x, z - DEBRIS_SITE.z)).toBeGreaterThan(DEBRIS_SITE.radius + BEACH_REACH);
    for (const b of debrisBoxes(CITY.lands)) expect(distanceOut(CAYO_PILAR, b.x, b.z), `${b.x}, ${b.z}`).toBeGreaterThan(48);
  });

  it('has its streets and their sidewalks on its ground, every end a T or a corner', () => {
    for (const r of CAYO_PILAR_ROADS) {
      const [a, b] = [r.at - r.width / 2 - 3, r.at + r.width / 2 + 3];
      for (let t = r.from; t <= r.to; t += 5) {
        for (const o of [a, b]) {
          const [x, z] = r.axis === 'ew' ? [t, o] : [o, t];
          expect(polygonDistance(CAYO_PILAR_OUTLINE, x, z), `${r.axis} ${r.at} at ${t}`).toBeLessThan(-4);
        }
      }
      for (const end of [r.from, r.to]) {
        // A dead end (Fort Boomer's road) ends in its turning circle.
        if (r.culDeSac === (end === r.from ? 'from' : 'to')) continue;
        const meets = CAYO_PILAR_ROADS.some((o) => o !== r && o.axis !== r.axis && Math.abs(o.at - end) <= r.width && r.at >= o.from && r.at <= o.to);
        expect(meets, `${r.axis} ${r.at} end ${end}`).toBe(true);
      }
    }
  });

  it('is in the city, with the airport drawbridge landing on its south shore', () => {
    expect(CITY.lands).toContain(CAYO_PILAR);
    for (const r of CAYO_PILAR_ROADS) expect(CITY.roads).toContain(r);
    const bridge = CITY.lands.find((l) => l.name === 'Airport bridge')!;
    expect(insideLand(CAYO_PILAR, (bridge.west + bridge.east) / 2, bridge.north + 1)).toBe(true);
    expect(onLandOrWall(CITY.lands, (bridge.west + bridge.east) / 2, bridge.north + 1)).toBe(true);
    expect(PILAR_END_EAST - PILAR_END_WEST).toBeGreaterThan(550);
  });

  it('carries the highway held at +12 over it, every street under the deck with a lorry\'s headroom, piers off its streets', () => {
    for (let x = 500; x <= 900; x += 20) expect(HIGHWAY_PROFILE(x), `x ${x}`).toBeCloseTo(PILAR_DECK, 0);
    for (const r of CAYO_PILAR_ROADS.filter((q) => q.underpass)) expect(HIGHWAY_PROFILE(r.at) - girderDepth(r.at), `x ${r.at}`).toBeGreaterThan(5.5);
    // The crest is lower (B2) and the climb to it no steeper than 5 %.
    expect(CREST).toBe(75);
    for (let x = 1050; x < 2300; x += 10) expect((HIGHWAY_PROFILE(x + 10) - HIGHWAY_PROFILE(x)) / 10).toBeLessThan(0.05);
    // Every pier standing on the island stands off its streets and their sidewalks (the column is 3 m along the road).
    for (const x of PIER_XS.filter((p) => insideLand(CAYO_PILAR, p, CROSSING_Z))) {
      for (const r of CAYO_PILAR_ROADS.filter((q) => q.axis === 'ns' && CROSSING_Z >= q.from && CROSSING_Z <= q.to)) expect(Math.abs(x - r.at) - 1.5, `pier ${x} by x ${r.at}`).toBeGreaterThan(r.width / 2 + 3);
    }
  });
});
