import { describe, expect, it } from 'vitest';
import { BARS, barAt } from './drink';
import { fracture, fixtures } from './destruction';
import { tenantOf, walkInPlan, type Furniture, type PlanRect } from './walk-in';
import { CITY } from './world/city';
import { planBuilding, DOOR_OPENINGS } from './world/kit-plan';
import { HOUSEHOLDS, VENUES, venueOf } from './world/venues';

const building = (id: string) => CITY.buildings.find((b) => b.id === id)!;
const plan = (id: string) => walkInPlan(building(id), CITY);

/** A piece's plan footprint. */
function rect(f: Furniture): PlanRect {
  const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
  const hw = (turned ? f.d : f.w) / 2;
  const hd = (turned ? f.w : f.d) / 2;
  return { x0: f.x - hw, x1: f.x + hw, z0: f.z - hd, z1: f.z + hd };
}
const overlaps = (a: PlanRect, b: PlanRect, m = 0) => a.x0 < b.x1 + m && b.x0 < a.x1 + m && a.z0 < b.z1 + m && b.z0 < a.z1 + m;

describe('venues', () => {
  it('every venue is a destructible walk-in building in the city', () => {
    for (const id of Object.keys(VENUES)) expect(building(id)?.destructible, id).toBe(true);
  });

  for (const id of Object.keys(VENUES)) {
    describe(id, () => {
      const whole = plan(id);
      // The venue's own pieces: its street floor less the stairs (the floors above are flats, planned as before).
      const p = { ...whole, furniture: whole.furniture.filter((f) => f.storey === 0 && !f.kind.startsWith('stair')) };
      it('is one open street floor, furnished by its template', () => {
        expect(p.rooms.filter((r) => r.storey === 0)).toHaveLength(VENUES[id]!.halves ? 2 : 1);
        expect(p.furniture.length).toBeGreaterThan(8);
      });
      it('keeps every piece inside the walls and under the ceiling', () => {
        for (const f of p.furniture) {
          const r = rect(f);
          expect(r.x0, f.kind).toBeGreaterThanOrEqual(p.inner.x0 - 1e-6);
          expect(r.x1, f.kind).toBeLessThanOrEqual(p.inner.x1 + 1e-6);
          expect(r.z0, f.kind).toBeGreaterThanOrEqual(p.inner.z0 - 1e-6);
          expect(r.z1, f.kind).toBeLessThanOrEqual(p.inner.z1 + 1e-6);
          expect(f.y + f.h, f.kind).toBeLessThanOrEqual(p.levels[0]!.ceiling + 1e-6);
        }
      });
      it('leaves a clear way in at every door', () => {
        const solid = p.furniture.filter((f) => f.solid).map(rect);
        const free = p.doors.filter((d) => !solid.some((s) => overlaps(s, { x0: d.x0 - 0.6, x1: d.x1 + 0.6, z0: d.z0 - 0.6, z1: d.z1 + 0.6 })));
        // Every street door but the open bays carrying the drink rail stays clear, and at least two do.
        const bays = planBuilding(building(id), CITY).filter((q) => q.piece === 'ground-rollup-open').length;
        expect(free.length).toBeGreaterThanOrEqual(Math.min(p.doors.length, Math.max(2, p.doors.length - bays)));
      });
      it('shows no blank ground-floor wall to a street', () => {
        // Low Tide's closed back wall faced the avenue as one blank slab (visual sweep, #854).
        const b = building(id);
        const ground = planBuilding(b, CITY).filter((q) => q.piece.startsWith('ground-') && q.v === 0);
        const byYaw = new Map<number, string[]>();
        for (const q of ground) byYaw.set(Math.round(q.yaw * 100), [...(byYaw.get(Math.round(q.yaw * 100)) ?? []), q.piece]);
        for (const [yaw, pieces] of byYaw) if (pieces.length >= 3) expect(pieces.some((x) => x !== 'ground-wall'), `${id} side ${yaw}`).toBe(true);
      });
      it('keeps solid pieces apart', () => {
        const solid = p.furniture.filter((f) => f.solid);
        for (let i = 0; i < solid.length; i++) for (let k = i + 1; k < solid.length; k++) expect(overlaps(rect(solid[i]!), rect(solid[k]!), -0.01), `${solid[i]!.kind} / ${solid[k]!.kind}`).toBe(false);
      });
      it('stands nothing taller than a counter against street glass, except on the back wall', () => {
        // Tall solid pieces within 0.9 m of an outer wall must be on a wall with no street doors (the back wall).
        const walls = [
          { at: (r: PlanRect) => r.z0 - p.inner.z0, door: p.doors.some((d) => Math.abs(d.z1 - p.inner.z0) < 0.05) },
          { at: (r: PlanRect) => p.inner.x1 - r.x1, door: p.doors.some((d) => Math.abs(d.x0 - p.inner.x1) < 0.05) },
          { at: (r: PlanRect) => p.inner.z1 - r.z1, door: p.doors.some((d) => Math.abs(d.z0 - p.inner.z1) < 0.05) },
          { at: (r: PlanRect) => r.x0 - p.inner.x0, door: p.doors.some((d) => Math.abs(d.x1 - p.inner.x0) < 0.05) },
        ];
        for (const f of p.furniture.filter((x) => x.solid && x.h > 1.15)) {
          for (const w of walls) if (w.at(rect(f)) < 0.9) expect(w.door, `${f.kind} against a front`).toBe(false);
        }
      });
      it('stays within the server collider budget', () => {
        const b = building(id);
        const chunks = fracture(b, 0, CITY, whole);
        expect(fixtures(p, chunks).length).toBeLessThanOrEqual(40);
      });
    });
  }
});

describe('beach bar', () => {
  const b = building('market-1');
  it('opens its whole avenue front in roll-up bays', () => {
    const east = planBuilding(b, CITY).filter((q) => q.y < 1 && Math.abs(q.x - (b.x + b.w / 2)) < 0.01 && Math.abs(Math.cos(q.yaw)) < 0.5 && q.piece.startsWith('ground-'));
    expect(east.length).toBeGreaterThanOrEqual(5);
    expect(east.every((q) => q.piece === 'ground-rollup-open')).toBe(true);
    expect(DOOR_OPENINGS['ground-rollup-open']).toBeDefined();
  });
  it('has a drink rail with stools looking out, and a bar the drinks system serves', () => {
    const p = plan('market-1');
    const rails = p.furniture.filter((f) => f.kind === 'drink-rail');
    expect(rails.length).toBeGreaterThanOrEqual(3);
    // Stools at the rail face the street (+x).
    const out = p.furniture.filter((f) => f.kind === 'stool' && f.x > b.x + b.w / 2 - 2);
    expect(out.length).toBeGreaterThanOrEqual(6);
    for (const s of out) expect(Math.sin(s.yaw)).toBeCloseTo(1);
    const counter = p.furniture.find((f) => f.kind === 'bar-counter')!;
    const r = rect(counter);
    const bar = BARS.find((x) => x.name === 'Low Tide bar')!;
    // The drinks zone is the guest side of the counter, along its whole length.
    expect(bar.zone.x0).toBeCloseTo(r.x1, 1);
    expect(bar.zone.z0).toBeGreaterThanOrEqual(r.z0 - 0.1);
    expect(bar.zone.z1).toBeLessThanOrEqual(r.z1 + 0.1);
    expect(barAt(r.x1 + 0.5, counter.z)).toBe(BARS.indexOf(bar));
    expect(bar.counter.x).toBeCloseTo(counter.x, 1);
    expect(bar.counter.y).toBeGreaterThan(counter.h);
  });
});

describe('bodega', () => {
  it('has coolers, a caged counter, aisles and an ATM', () => {
    const kinds = new Set(plan('market-2').furniture.map((f) => f.kind));
    for (const k of ['cooler', 'counter-cage', 'cig-rack', 'shelf-double', 'atm', 'hot-counter'] as const) expect(kinds.has(k), k).toBe(true);
  });
  it('closes its back street front (no doors there)', () => {
    const b = building('market-2');
    const west = planBuilding(b, CITY).filter((q) => q.y < 1 && Math.abs(q.x - (b.x - b.w / 2)) < 0.01 && Math.abs(Math.cos(q.yaw)) < 0.5 && q.piece.startsWith('ground-'));
    expect(west.some((q) => q.piece.includes('door'))).toBe(false);
    expect(venueOf('market-2')?.kind).toBe('bodega');
  });
});

describe('auto repair and boat yard', () => {
  it('puts a car on the lift and a RIB on its cradle', () => {
    expect(plan('garage').furniture.some((f) => f.kind === 'car-lift')).toBe(true);
    expect(plan('garage').furniture.some((f) => f.kind === 'car-shell')).toBe(true);
    expect(plan('lantern-service').furniture.some((f) => f.kind === 'rib-boat')).toBe(true);
  });
});

describe('households', () => {
  for (const [id, home] of Object.entries(HOUSEHOLDS)) {
    it(`${id} has its household's rooms, partitions clear of its doors`, () => {
      const p = plan(id);
      const uses = p.rooms.filter((r) => r.storey === 0).map((r) => r.use).sort();
      expect(uses).toEqual([...home.rooms].sort());
      expect(uses).toContain('bedroom');
      for (const q of p.partitions.filter((x) => x.storey === 0)) {
        for (const d of p.doors) {
          const [d0, d1, across] = q.axis === 'x' ? [d.z0, d.z1, (d.x0 + d.x1) / 2] : [d.x0, d.x1, (d.z0 + d.z1) / 2];
          // A partition crossing a doorway's opening would wall it off.
          if (across > q.from && across < q.to) expect(q.at > d0 - 0.05 && q.at < d1 + 0.05, `${q.axis} ${q.at}`).toBe(false);
        }
      }
    });
  }
  it('fills the grow house bedrooms with tents and gives the family bunk beds', () => {
    expect(plan('house-4').furniture.filter((f) => f.kind === 'grow-tent').length).toBeGreaterThanOrEqual(3);
    expect(plan('house-1').furniture.some((f) => f.kind === 'bunk-bed')).toBe(true);
    expect(plan('house-3').furniture.some((f) => f.kind === 'surfboard')).toBe(true);
  });
});

describe('bank offices and lobbies by tenant', () => {
  it('gives the bank tower a lobby, open-plan floors and a boardroom on top', () => {
    const p = plan('biscayne-tower');
    const top = p.levels.length - 1;
    expect(p.rooms.filter((r) => r.storey === 0).map((r) => r.use)).toEqual(['lobby']);
    for (let s = 1; s < top; s++) expect(p.rooms.filter((r) => r.storey === s).map((r) => r.use)).toEqual(['open-office']);
    expect(p.rooms.some((r) => r.storey === top && r.use === 'boardroom')).toBe(true);
    expect(p.furniture.some((f) => f.kind === 'boardroom-table')).toBe(true);
    expect(p.furniture.some((f) => f.kind === 'bed')).toBe(false);
  });
  it('furnishes each tower lobby for its tenant', () => {
    const lobby = (id: string) => plan(id).furniture.filter((f) => f.storey === 0).map((f) => f.kind);
    const towers = CITY.buildings.filter((b) => b.destructible && plan(b.id).rooms.some((r) => r.storey === 0 && r.use === 'lobby'));
    expect(towers.length).toBeGreaterThan(3);
    for (const b of towers) {
      const kinds = lobby(b.id);
      const t = tenantOf(b);
      const sign = t === 'hotel' ? 'key-wall' : t === 'corporate' ? 'turnstile' : 'mailbox-wall';
      expect(kinds, `${b.id} (${t})`).toContain(sign);
    }
  });
});

describe('houses', () => {
  it('have house fronts: a door and house windows, no shop glass or awnings (visual sweep, #854)', () => {
    for (const b of CITY.buildings.filter((x) => x.kind === 'house')) {
      const pieces = new Set(planBuilding(b, CITY).map((q) => q.piece));
      for (const shop of ['ground-storefront', 'ground-storefront-door', 'ground-storefront-door-open', 'awning']) expect(pieces.has(shop), `${b.id} ${shop}`).toBe(false);
      expect(pieces.has('ground-window-house'), b.id).toBe(true);
      // A walk-in house's door stands open; a solid one (the Strip's Bay Road estates) shows a shut front door.
      expect(pieces.has(b.destructible ? 'ground-door-open' : 'ground-door'), b.id).toBe(true);
    }
  });
});
