import { describe, expect, it } from 'vitest';
import { CITY, onLandOrWall, REEF_SITES, seabedY, WATER_LEVEL } from '@game/shared';
import { mxNoise } from './mx-noise';
import { grassCover, keysGrassCover } from './seagrass';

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

describe("the keys' sea grass", () => {
  it('follows a noise that is zero on its lattice and stays within -1..1 (three mx_noise_float on the CPU)', () => {
    for (let i = -5; i <= 5; i++) expect(Math.abs(mxNoise(i, -i * 3))).toBe(0);
    for (let k = 0; k < 2000; k++) {
      const v = mxNoise(k * 0.731 - 400, k * 0.377 + 41);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
    }
  });

  it("carpets part of Palm Cay's cove flat, none in the wading shallows or on its reefs", () => {
    let covered = 0;
    let n = 0;
    for (let x = 1000; x <= 1080; x += 2) {
      for (let z = -360; z <= -270; z += 2) {
        n++;
        if (keysGrassCover(x, z, 2.4) > 0.3) covered++;
      }
    }
    expect(covered / n).toBeGreaterThan(0.1);
    expect(covered / n).toBeLessThan(0.9);
    expect(keysGrassCover(1040, -300, 0.6)).toBe(0);
    for (const name of ['Palm Cay reef', 'Palm Cay cove heads']) {
      const s = REEF_SITES.find((r) => r.name === name)!;
      expect(keysGrassCover(s.x, s.z, 3)).toBe(0);
    }
  });
});
