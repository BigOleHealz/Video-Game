import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY } from './city';
import { CAYO_PILAR_ROADS, UNDER_DECK } from './cayo-pilar';
import { PILAR_RAMP_ROADS } from './airport-interchange';
import { CAMP_EAST, CAMP_SHAPE, CAMP_WEST, CampKind, campColumns, pilarCampStatics, PILAR_CAMP } from './pilar-camp';

beforeAll(() => initPhysics());

const of = (k: CampKind) => PILAR_CAMP.filter((c) => c.kind === k);
const standing = (k: CampKind) => CAMP_SHAPE[k].solid || CAMP_SHAPE[k].h >= 0.3;
const reach = (k: CampKind) => Math.hypot(CAMP_SHAPE[k].hx, CAMP_SHAPE[k].hz);

describe('the camp under the highway on Cayo Pilar', () => {
  it('is a tent city: dozens of shelters in camps round fires, the cars left between the piers, trash and litter', () => {
    expect(of(CampKind.Tent).length + of(CampKind.Tarp).length).toBeGreaterThanOrEqual(60);
    expect(of(CampKind.Drum).length).toBeGreaterThanOrEqual(20);
    expect(of(CampKind.Drum).filter((d) => d.fire).length).toBeGreaterThanOrEqual(15);
    expect(of(CampKind.Car).length).toBeGreaterThanOrEqual(5);
    expect(of(CampKind.Trash).length).toBeGreaterThanOrEqual(20);
    expect(of(CampKind.Litter).length).toBeGreaterThanOrEqual(200);
    // Spread along the deck, not bunched at one end.
    const xs = of(CampKind.Tent).map((t) => t.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(400);
  });

  it('keeps under the deck, off the streets and their sidewalks, and clear of the pier columns', () => {
    const columns = campColumns();
    expect(columns.length).toBeGreaterThanOrEqual(8);
    for (const c of PILAR_CAMP) {
      const r = reach(c.kind);
      if (c.kind === CampKind.Litter && CAYO_PILAR_ROADS.some((s) => s.underpass && Math.abs(c.x - s.at) < s.width / 2)) continue;
      expect(c.z - r, `${CampKind[c.kind]} at ${c.x.toFixed(0)}`).toBeGreaterThan(UNDER_DECK.north);
      expect(c.z + r).toBeLessThan(UNDER_DECK.south);
      expect(c.x - r).toBeGreaterThan(CAMP_WEST);
      expect(c.x + r).toBeLessThan(CAMP_EAST);
      for (const s of [...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS]) {
        const [u, v] = s.axis === 'ns' ? [c.x, c.z] : [c.z, c.x];
        const on = Math.abs(u - s.at) < s.width / 2 + 2.5 + r && v > s.from - 2.5 - r && v < s.to + 2.5 + r;
        expect(on, `${CampKind[c.kind]} at ${c.x.toFixed(1)},${c.z.toFixed(1)} on a street`).toBe(false);
      }
      for (const col of columns) {
        const hit = Math.abs(c.x - col.x) < col.hx + r && Math.abs(c.z - col.z) < col.hz + r;
        expect(hit, `${CampKind[c.kind]} against the column at ${col.x}`).toBe(false);
      }
    }
  });

  it('leaves the gutters of the streets under the deck littered', () => {
    const under = CAYO_PILAR_ROADS.filter((s) => s.underpass);
    for (const s of under) expect(of(CampKind.Litter).filter((c) => Math.abs(c.x - s.at) < s.width / 2).length, `street at ${s.at}`).toBeGreaterThanOrEqual(10);
  });

  it("stands nothing in anything else, and turns each shelter's door to a fire", () => {
    const things = PILAR_CAMP.filter((c) => standing(c.kind));
    for (let i = 0; i < things.length; i++)
      for (let j = i + 1; j < things.length; j++) {
        const [a, b] = [things[i]!, things[j]!];
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${CampKind[a.kind]} and ${CampKind[b.kind]} at ${a.x.toFixed(0)}`).toBeGreaterThan(reach(a.kind) + reach(b.kind));
      }
    const drums = of(CampKind.Drum);
    for (const t of [...of(CampKind.Tent), ...of(CampKind.Tarp)]) {
      const near = drums.reduce((best, d) => (Math.hypot(d.x - t.x, d.z - t.z) < Math.hypot(best.x - t.x, best.z - t.z) ? d : best));
      const [fx, fz] = [-Math.sin(t.yaw), -Math.cos(t.yaw)];
      const [dx, dz] = [near.x - t.x, near.z - t.z];
      expect((fx * dx + fz * dz) / Math.hypot(dx, dz), `shelter at ${t.x.toFixed(0)},${t.z.toFixed(0)}`).toBeGreaterThan(0.8);
    }
  });

  it('is solid: a walker meets a tent, a drum and a car', () => {
    const physics = new PhysicsWorld(CITY);
    expect(pilarCampStatics().length).toBeGreaterThan(80);
    for (const k of [CampKind.Tent, CampKind.Drum, CampKind.Car]) {
      const c = of(k)[0]!;
      // From 4 m north of it, at knee height, southward through its middle.
      const hit = physics.raycast(c.x, 0.4, c.z - 4, 0, 0, 1, 8);
      expect(hit?.t, CampKind[k]).toBeLessThan(4);
    }
    physics.dispose();
  });
});
