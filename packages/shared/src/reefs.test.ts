import { describe, expect, it } from 'vitest';
import { treasureSpots } from './reef';
import { CoralKind, REEF_SITES, reefPieces, waterClarity, WRECKS } from './reefs';
import { onLandOrWall, seabedY, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { CAY_ISLES } from './world/cays';
import { polygonDistance } from './world/block';
import { CITY_WITH_BASE } from './world/military';

describe('reef placement', () => {
  const spots = treasureSpots(CITY.lands);
  const pieces = reefPieces(CITY.lands, spots);

  it('is the same every time (every client draws the same reef)', () => {
    expect(reefPieces(CITY.lands, spots)).toEqual(pieces);
  });

  it('puts every piece on open seabed, at least 2 m down, sitting on the bed', () => {
    expect(pieces.length).toBeGreaterThan(250);
    for (const p of pieces) {
      expect(onLandOrWall(CITY.lands, p.x, p.z, 3), `${p.x},${p.z}`).toBe(false);
      expect(WATER_LEVEL - p.y).toBeGreaterThanOrEqual(2);
      expect(p.y).toBeCloseTo(seabedY(CITY.lands, p.x, p.z), 6);
    }
  });

  it('keeps coral heads off the treasure, so a chest is never inside one', () => {
    for (const p of pieces) for (const s of spots) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThanOrEqual(1.6);
  });

  it('dresses every site, the reefs with corals and the city rubble with sponges and rods only', () => {
    REEF_SITES.forEach((site, i) => {
      const own = pieces.filter((p) => p.site === i);
      expect(own.length, site.name).toBeGreaterThan(site.pieces * 0.6);
      if (site.style === 'rubble') for (const p of own) expect([CoralKind.BoulderStar, CoralKind.LobedStar, CoralKind.BarrelSponge, CoralKind.SeaRod, CoralKind.TubeSponge]).toContain(p.kind);
    });
  });

  it('keeps off the military island in the military layout', () => {
    for (const p of reefPieces(CITY_WITH_BASE.lands)) expect(onLandOrWall(CITY_WITH_BASE.lands, p.x, p.z, 3)).toBe(false);
  });

  it('lays every wreck on open water', () => {
    for (const w of WRECKS) expect(onLandOrWall(CITY.lands, w.x, w.z, 12)).toBe(false);
  });
});

describe('water clarity', () => {
  it('is murky off the city and clear over the northern reefs', () => {
    expect(waterClarity(112, 28)).toBeLessThan(0.15);
    expect(waterClarity(115, -448)).toBeGreaterThan(0.9);
    expect(waterClarity(-150, -482)).toBeGreaterThan(0.9);
  });

  it('stays within 0..1 everywhere in the bay', () => {
    for (let x = -260; x <= 260; x += 20) {
      for (let z = -520; z <= 125; z += 20) {
        const c = waterClarity(x, z);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("Turtle Rocks' snorkel reef", () => {
  const site = REEF_SITES.find((s) => s.snorkel)!;
  const pieces = reefPieces(CITY.lands, treasureSpots(CITY.lands)).filter((p) => Math.hypot(p.x - site.x, p.z - site.z) <= site.radius + 2);

  it('is a patch of coral a short swim off the key, 2 to 5 m down, so a snorkeller sees it and the way back', () => {
    expect(site).toBeDefined();
    expect(pieces.length).toBeGreaterThan(40);
    for (const p of pieces) {
      const depth = WATER_LEVEL - p.y;
      expect(depth, `${p.x},${p.z}`).toBeGreaterThanOrEqual(2);
      expect(depth, `${p.x},${p.z}`).toBeLessThan(5.5);
    }
    // The nearest shore of Turtle Rocks is a short swim from the patch's middle.
    const rocks = CAY_ISLES[2]!;
    let near = Infinity;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 90) {
      for (let r = 0; r < 120; r += 1) {
        const [x, z] = [site.x + Math.cos(a) * r, site.z + Math.sin(a) * r];
        if (polygonDistance(rocks.outline!, x, z) <= 0) {
          near = Math.min(near, r);
          break;
        }
      }
    }
    expect(near).toBeLessThan(60);
    expect(waterClarity(site.x, site.z)).toBeGreaterThan(0.5);
  });
});
