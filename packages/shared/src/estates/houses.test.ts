import { describe, expect, it } from 'vitest';
import { CITY } from '../world/city';
import { GROUNDS_STATICS } from '../world/estates';
import { ESTATES } from './geometry';
import { CASA_STAIR, CASA_UPPER_CEILING, CASA_UPPER_FLOOR } from './casa-luma';
import { HOUSES, houseAt, houseOf, housesIn, houseStatics, roomCeiling } from './houses';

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
});

describe('Casa Luma stairwell', () => {
  const casa = houseOf('casa');
  const S = CASA_STAIR;
  const end = S.west + (S.risers - 1) * S.run;
  const mid = { x: (S.west + end) / 2, z: (S.north + S.south) / 2 };

  it('is open through the upper floor: nothing is laid across it above the stairs', () => {
    for (const p of casa.parts) {
      if (p.bottom < CASA_UPPER_FLOOR - 0.01 || p.top > CASA_UPPER_FLOOR + 0.1) continue;
      const covers = Math.abs(p.x - mid.x) < p.w / 2 && Math.abs(p.z - mid.z) < p.d / 2;
      expect(covers, `${p.surface} part at ${p.x},${p.z} covers the stairwell`).toBe(false);
    }
  });

  it('is guarded on its north and south edges upstairs', () => {
    for (const z of [S.north, S.south]) {
      const rail = casa.parts.find((p) => p.surface === 'pane' && p.bottom >= CASA_UPPER_FLOOR - 0.01 && Math.abs(p.z - z) < 0.05 && p.x - p.w / 2 <= S.west + 0.01 && p.x + p.w / 2 >= end - 0.01);
      expect(rail, `rail at z ${z}`).toBeDefined();
    }
  });

  it('lets the camera rise to the upper ceiling over the stairs, and keeps the ground ceiling elsewhere', () => {
    const ground = houseAt(mid.x, mid.z, 2)!.room;
    expect(roomCeiling(ground, mid.x, mid.z)).toBe(CASA_UPPER_CEILING);
    expect(roomCeiling(ground, -55, -405)).toBe(ground.ceiling);
  });
});

describe('the safes', () => {
  it('are free-standing solid boxes on the floor that never fall, with the pad clear to stand on', () => {
    for (const h of HOUSES) {
      const boxes = houseStatics(h);
      const safes = h.furniture.filter((f) => f.kind === 'estate-safe');
      expect(safes, h.id).toHaveLength(1);
      const f = safes[0]!;
      expect([f.x, f.z, f.y, f.solid, f.outdoor]).toEqual([h.safe.x, h.safe.z, 0, true, true]);
      expect(blocked(boxes, h.safe.x, h.safe.z)).toBe(true);
      expect(blocked(boxes, h.safe.pad.x, h.safe.pad.z), `${h.id} pad`).toBe(false);
    }
  });
});
