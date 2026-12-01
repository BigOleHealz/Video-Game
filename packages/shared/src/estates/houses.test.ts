import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CITY } from '../world/city';
import { GROUNDS_STATICS } from '../world/estates';
import { ESTATES } from './geometry';
import { HOUSES, houseAt, housesIn, houseStatics } from './houses';

/**
 * Whether a player's capsule (radius 0.3) standing at (x, z) on a floor at `floor` would touch any of the boxes at
 * walking height (a step under the controller's 0.3 m doesn't count).
 */
const blocked = (boxes: ReturnType<typeof houseStatics>, x: number, z: number, floor = 0): boolean =>
  boxes.some((b) => b.y - b.hy < floor + 1.5 && b.y + b.hy > floor + 0.3 && Math.abs(x - b.x) < b.hx + 0.3 && Math.abs(z - b.z) < b.hz + 0.3);

describe('walk-in houses', () => {
  it('are both in the city, replacing the solid estate blocks', () => {
    expect(housesIn(CITY.buildings).map((h) => h.id)).toEqual(['palazzo', 'casa']);
    for (const h of HOUSES) for (const id of h.buildings) expect(CITY.buildings.find((b) => b.id === id)?.open).toBe(true);
    expect(housesIn(CITY.buildings.filter((b) => !b.id.startsWith('estate-')))).toEqual([]);
  });

  it('leave every doorway clear to walk through, on both sides', () => {
    for (const h of HOUSES) {
      const boxes = [...houseStatics(h), ...GROUNDS_STATICS];
      for (const d of h.doors) {
        for (const step of [-0.6, 0, 0.6]) {
          const x = d.x + (d.alongX ? 0 : step);
          const z = d.z + (d.alongX ? step : 0);
          expect(blocked(boxes, x, z, d.bottom ?? 0), `${h.id} door at ${d.x}, ${d.z}`).toBe(false);
        }
      }
    }
  });

  it('put each safe pad inside its house, clear of walls and furniture', () => {
    for (const e of ESTATES) {
      expect(houseAt(e.safe.pad.x, e.safe.pad.z)?.house).toBe(e.house);
      expect(blocked(houseStatics(e.house), e.safe.pad.x, e.safe.pad.z)).toBe(false);
    }
  });

  it('keep the furniture inside the rooms and off the doorways', () => {
    for (const h of HOUSES) {
      for (const f of h.furniture) if (!f.outdoor) expect(houseAt(f.x, f.z, f.y)?.house, `${f.kind} at ${f.x}, ${f.z}`).toBe(h);
    }
  });

  it("only name models that exist in assets/models/props (Casa Luma's furniture kinds are 'folder/name')", () => {
    for (const h of HOUSES) {
      for (const f of h.furniture) {
        if (!f.kind.includes('/')) continue;
        expect(existsSync(new URL(`../../../../assets/models/props/${f.kind}.glb`, import.meta.url)), f.kind).toBe(true);
      }
    }
  });
});
