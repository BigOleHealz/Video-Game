import { describe, expect, it } from 'vitest';
import { CITY, onLandOrWall, REEF_SITES, seabedY, WATER_LEVEL } from '@game/shared';
import { grassCover } from './seagrass';

describe('sea grass cover', () => {
  it('grows nothing on land, and is the same every time it is asked', () => {
    for (let x = -250; x <= 250; x += 7) {
      for (let z = -510; z <= 120; z += 7) {
        const c = grassCover(CITY.lands, x, z);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
        if (onLandOrWall(CITY.lands, x, z, 1)) expect(c).toBe(0);
        expect(grassCover(CITY.lands, x, z)).toBe(c);
      }
    }
  });

  it('carpets the shelves more than the deep floor, and leaves sand round each reef', () => {
    let shelf = 0;
    let shelfN = 0;
    let deep = 0;
    let deepN = 0;
    for (let x = -250; x <= 250; x += 3) {
      for (let z = -510; z <= 120; z += 3) {
        if (onLandOrWall(CITY.lands, x, z, 1)) continue;
        const depth = WATER_LEVEL - seabedY(CITY.lands, x, z);
        const c = grassCover(CITY.lands, x, z);
        if (depth > 2 && depth < 5) {
          shelf += c;
          shelfN++;
        }
        if (depth > 8.5) {
          deep += c;
          deepN++;
        }
      }
    }
    expect(shelf / shelfN).toBeGreaterThan(0.25);
    expect(deep / deepN).toBeLessThan(shelf / shelfN / 3);
    for (const s of REEF_SITES) expect(grassCover(CITY.lands, s.x, s.z)).toBe(0);
  });
});
