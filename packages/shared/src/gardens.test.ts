import { describe, expect, it } from 'vitest';
import { rockTopY } from './drop-off-rocks';
import { GARDENS, GardenKind, gardenPieces, nearGarden } from './gardens';
import { REEF_SITES } from './reefs';
import { nearArches } from './sea-arches';
import { nearVents } from './vents';
import { DEEP_WRECK_SITE, outsideShelf, seabedY, WATER_LEVEL } from './water';
import { CITY_WITH_BASE } from './world/military';

const lands = CITY_WITH_BASE.lands;

describe('the anemone and sponge gardens', () => {
  it('lie on the plateau or the deep floor, never on the face of the wall', () => {
    for (const g of GARDENS) {
      const depth = WATER_LEVEL - seabedY(lands, g.x, g.z);
      const shallow = outsideShelf(g.x, g.z) === 0 && depth < 12;
      expect(shallow || depth > 38).toBe(true);
    }
  });

  it('keep clear of the reefs, the wreck and the other dive sites', () => {
    for (const p of gardenPieces(lands)) {
      for (const r of REEF_SITES) expect(Math.hypot(p.x - r.x, p.z - r.z)).toBeGreaterThan(r.radius);
      expect(Math.hypot(p.x - DEEP_WRECK_SITE.x, p.z - DEEP_WRECK_SITE.z)).toBeGreaterThan(DEEP_WRECK_SITE.radius);
      expect(nearArches(p.x, p.z) || nearVents(p.x, p.z)).toBe(false);
    }
  });

  it('grows anemone beds in the shallows and sponge gardens deep, on the sand and not inside rocks', () => {
    const pieces = gardenPieces(lands);
    expect(pieces.length).toBeGreaterThan(250);
    for (const g of GARDENS) {
      const mine = pieces.filter((p) => Math.hypot(p.x - g.x, p.z - g.z) < g.radius + 3);
      expect(mine.length).toBeGreaterThan(25);
      const deep = WATER_LEVEL - seabedY(lands, g.x, g.z) > 15;
      const anemones = mine.filter((p) => p.kind === GardenKind.Anemone).length;
      if (deep) expect(anemones).toBeLessThan(mine.length / 3);
      else expect(anemones).toBeGreaterThan(mine.length / 2);
    }
    for (const p of pieces) {
      expect(nearGarden(p.x, p.z, 3)).toBe(true);
      expect(Math.abs(p.y - seabedY(lands, p.x, p.z))).toBeLessThan(0.1);
      expect(rockTopY(lands, p.x, p.z)).toBeLessThanOrEqual(p.y + 0.25);
    }
  });

  it('is the same every time (seeded)', () => {
    expect(gardenPieces([...lands])).toEqual(gardenPieces(lands));
  });
});
