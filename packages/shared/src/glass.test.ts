import { describe, expect, it } from 'vitest';
import { GlassMap, paneBuilding, paneId, paneLocal } from './glass';
import { CITY } from './world/city';
import { planBuilding } from './world/kit-plan';

const map = new GlassMap(CITY);

describe('GlassMap', () => {
  it('leaves the casino buildings\' glass unbreakable, and the walk-in club and café have no kit panes to break', () => {
    const casino = CITY.buildings.filter((b) => b.unbreakableGlass);
    expect(casino.map((b) => b.id)).toEqual(['club', 'lantern-cafe', 'casino', 'casino-fan-hall', 'casino-supper']);
    for (const b of casino) {
      expect(map.panesNear(b.x, 10, b.z, 60).filter((id) => map.buildingOf(id) === b.id)).toEqual([]);
      expect(map.paneAt(b.x + b.w / 2, 5, b.z)).toBeNull();
    }
  });

  it('finds glass on the kit buildings', () => {
    expect(map.count).toBeGreaterThan(500);
  });

  it('names a pane from any point on it, and from its own middle', () => {
    let checked = 0;
    for (let b = 0; b < CITY.buildings.length && checked < 400; b++) {
      for (let local = 0; local < 4000 && checked < 400; local++) {
        const id = paneId(b, local);
        const r = map.rect(id);
        if (!r) continue;
        checked++;
        expect(paneBuilding(id)).toBe(b);
        expect(paneLocal(id)).toBe(local);
        // The middle of the pane, a little out from the wall (where a bullet stops), and a little in.
        for (const off of [0.3, -0.2]) {
          const x = r.x + r.dx * r.width / 2 + r.nx * off;
          const z = r.z + r.dz * r.width / 2 + r.nz * off;
          expect(map.paneAt(x, r.y + r.height / 2, z)).toBe(id);
        }
      }
    }
    expect(checked).toBe(400);
  });

  it('has no pane on a blank wall, in the parapet or away from buildings', () => {
    // A club's ground floor is blank wall except the door.
    const club = CITY.buildings.findIndex((b) => b.kind === 'club');
    if (club >= 0) {
      const b = CITY.buildings[club]!;
      const walls = planBuilding(b, CITY).filter((p) => p.piece === 'ground-wall');
      expect(walls.length).toBeGreaterThan(0);
      for (const w of walls) expect(map.paneAt(w.x + Math.cos(w.yaw) * 1.5, 1.5, w.z - Math.sin(w.yaw) * 1.5)).toBeNull();
    }
    const any = CITY.buildings[0]!;
    expect(map.paneAt(any.x, any.h - 0.3, any.z - any.d / 2 - 0.2)).toBeNull();
    expect(map.paneAt(any.x, 1.5, any.z - any.d / 2 - 5)).toBeNull();
  });

  it('lists the panes near a point, nearest building only within range', () => {
    const id = [...Array(4000).keys()].map((l) => paneId(0, l)).find((i) => map.rect(i))!;
    const r = map.rect(id)!;
    const near = map.panesNear(r.x + r.dx * r.width / 2 + r.nx * 2, r.y + r.height / 2, r.z + r.dz * r.width / 2 + r.nz * 2, 3);
    expect(near).toContain(id);
    expect(near.every((n) => map.has(n))).toBe(true);
    expect(map.panesNear(r.x + r.nx * 200, 1, r.z + r.nz * 200, 3)).toEqual([]);
  });
});
