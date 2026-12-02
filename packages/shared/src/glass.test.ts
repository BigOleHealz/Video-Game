import { describe, expect, it } from 'vitest';
import { entryLevel, entryPane, glassEntry, GlassMap, PANE_GONE, paneBuilding, paneId, paneLocal } from './glass';
import { CITY } from './world/city';
import { CITY_WITH_BASE } from './world/military';
import { HOUSES } from './estates/houses';
import { glazedDoors } from './glass-sources';
import { planBuilding } from './world/kit-plan';

const map = new GlassMap(CITY);
const withBase = new GlassMap(CITY_WITH_BASE);

describe('GlassMap', () => {
  it('leaves only the casino buildings\' glass unbreakable', () => {
    const casino = CITY.buildings.filter((b) => b.unbreakableGlass);
    expect(casino.map((b) => b.id)).toEqual(['casino', 'casino-fan-hall', 'casino-supper']);
    for (const b of casino) {
      expect(map.panesNear(b.x, 10, b.z, 60).filter((id) => map.buildingOf(id) === b.id)).toEqual([]);
      expect(map.paneAt(b.x + b.w / 2, 5, b.z)).toBeNull();
    }
  });

  it('gives the mansions, the club and the café panes of their own, facing out, with real rooms behind', () => {
    for (const id of ['estate-palazzo-mare', 'estate-casa-luma', 'club', 'lantern-cafe']) {
      const b = CITY.buildings.find((f) => f.id === id)!;
      const own = map.ids().filter((p) => map.buildingOf(p) === id);
      expect(own.length, id).toBeGreaterThanOrEqual(2);
      for (const p of own) {
        expect(map.hollow(p)).toBe(false);
        const r = map.rect(p)!;
        expect(r.nx * r.nx + r.nz * r.nz).toBe(1);
        // A point just in front of the glass finds it, and a round at its middle goes through the hole.
        const mid = { x: r.x + (r.dx * r.width) / 2 + r.nx * 0.1, y: r.y + r.height / 2, z: r.z + (r.dz * r.width) / 2 + r.nz * 0.1 };
        expect(map.paneAt(mid.x, mid.y, mid.z), `${id} ${p}`).toBe(p);
        expect(map.inOpening(p, mid.x, mid.y, mid.z)).toBe(true);
      }
      expect(own.length, `${b.id} panes are many`).toBeLessThan(2000);
    }
    // Casa Luma's big glass wall is cut into panes, not one run.
    const casa = map.ids().filter((p) => map.buildingOf(p) === 'estate-casa-luma').map((p) => map.rect(p)!);
    expect(Math.max(...casa.map((r) => r.width))).toBeLessThanOrEqual(4);
  });

  it('gives the base\'s windows, hangar glass and entrances panes, solid blocks behind them', () => {
    const base = withBase.ids().filter((id) => withBase.kindOf(id) === 'base');
    expect(base.length).toBeGreaterThan(60);
    for (const id of base) {
      expect(withBase.hollow(id)).toBe(true);
      const r = withBase.rect(id)!;
      const mid = { x: r.x + (r.dx * r.width) / 2 + r.nx * 0.05, y: r.y + r.height / 2, z: r.z + (r.dz * r.width) / 2 + r.nz * 0.05 };
      expect(withBase.paneAt(mid.x, mid.y, mid.z), `${id}`).toBe(id);
    }
    // The clerestory is cut into bays, so one shot takes out one of them.
    const hangar = withBase.ids().filter((id) => withBase.buildingOf(id) === 'base-hangar-1');
    expect(hangar.length).toBeGreaterThanOrEqual(8);
    for (const id of hangar) expect(withBase.rect(id)!.width).toBeLessThan(5);
  });

  it('puts a pane in each glazed mansion door, which a ray meets (a doorway has no collider)', () => {
    for (const house of HOUSES) {
      const doors = glazedDoors(house);
      expect(doors.length).toBeGreaterThan(0);
      for (const d of doors.slice(0, 6)) {
        const out = d.alongX ? { x: 0, z: d.side } : { x: d.side, z: 0 };
        // From 3 m out, level with the door's middle, straight in.
        const y = (d.bottom ?? 0) + 1.2;
        const hits = map.doorsAlong(d.x + out.x * 3, y, d.z + out.z * 3, -out.x, 0, -out.z, 6);
        expect(hits.length, `${house.id} door at ${d.x},${d.z}`).toBeGreaterThanOrEqual(1);
        expect(hits[0]!.t).toBeCloseTo(3, 0);
        expect(map.buildingOf(hits[0]!.id)).toBe(house.buildings[0]);
      }
    }
    // Along the wall, not through the door: nothing.
    const d = glazedDoors(HOUSES[0]!)[0]!;
    expect(map.doorsAlong(d.x + (d.alongX ? 30 : 3), 1.2, d.z + (d.alongX ? 3 : 30), d.alongX ? 0 : -1, 0, d.alongX ? -1 : 0, 6)).toEqual([]);
  });

  it('gives the Lantern Point overlook\'s glass balustrade panes, hit by a ray along the rail', () => {
    const rail = map.ids().filter((id) => map.buildingOf(id) === 'lantern-overlook');
    expect(rail.length).toBeGreaterThanOrEqual(8);
    for (const id of rail) expect(map.rect(id)!.width).toBeLessThanOrEqual(3.5);
    const r = map.rect(rail[0]!)!;
    const y = r.y + r.height / 2;
    const hits = map.doorsAlong(r.x + r.nx * 3 + (r.dx * r.width) / 2, y, r.z + r.nz * 3 + (r.dz * r.width) / 2, -r.nx, 0, -r.nz, 6);
    expect(hits.map((h) => h.id)).toContain(rail[0]);
  });

  it('packs a pane and its level into one u32 for the wire', () => {
    for (const id of [0, 1, paneId(5, 77), paneId(16000, 65535)]) {
      for (let level = 0; level <= PANE_GONE; level++) {
        const e = glassEntry(id, level);
        expect(e).toBeGreaterThanOrEqual(0);
        expect(e).toBeLessThan(2 ** 32);
        expect(entryPane(e)).toBe(id);
        expect(entryLevel(e)).toBe(level);
      }
    }
    expect(CITY.buildings.length).toBeLessThan(16384);
  });

  it('gives walk-in buildings no kit panes (they draw their own glass), but the bank its own windows', () => {
    for (const b of CITY.buildings.filter((f) => f.open && f.id !== 'bank' && !map.ids().some((p) => map.buildingOf(p) === f.id))) {
      expect(map.panesNear(b.x, 3, b.z, 60).filter((id) => map.buildingOf(id) === b.id)).toEqual([]);
    }
    const bank = map.ids().filter((id) => map.buildingOf(id) === 'bank');
    expect(bank.length).toBeGreaterThanOrEqual(8);
    for (const id of bank) {
      const r = map.rect(id)!;
      expect(r.height).toBeGreaterThan(4);
      // Facing out of the building, onto the avenue (+x) or the street (+z).
      expect(r.nx + r.nz).toBe(1);
      const mid = { x: r.x + (r.dx * r.width) / 2 + r.nx * 0.2, y: r.y + r.height / 2, z: r.z + (r.dz * r.width) / 2 + r.nz * 0.2 };
      expect(map.paneAt(mid.x, mid.y, mid.z)).toBe(id);
      expect(map.paneAt(mid.x, r.y - 0.2, mid.z)).toBeNull();
    }
  });

  it('finds glass on the kit buildings', () => {
    expect(map.count).toBeGreaterThan(500);
  });

  it('marks storefront glass as clear, on the ground storey only, and mirrored windows not', () => {
    const ids = map.ids();
    const clear = ids.filter((id) => map.clear(id));
    expect(clear.length).toBeGreaterThan(20);
    expect(clear.length).toBeLessThan(ids.length / 2);
    for (const id of clear) expect(map.rect(id)!.y).toBe(0);
    expect(ids.some((id) => !map.clear(id) && map.rect(id)!.y > 0)).toBe(true);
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
      // (The club's own blacked-out glass stands over the wall beside the door: those panes are hand-placed ones.)
      for (const w of walls) {
        const id = map.paneAt(w.x + Math.cos(w.yaw) * 1.5, 1.5, w.z - Math.sin(w.yaw) * 1.5);
        if (id !== null) expect(map.exact(id)).toBe(true);
      }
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
