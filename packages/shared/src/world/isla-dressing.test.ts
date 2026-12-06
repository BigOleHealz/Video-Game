import { describe, expect, it } from 'vitest';
import { ISLA_BUILDINGS, ISLA_ROADS } from './isla-larga';
import { ISLA_LOTS, ISLA_WALKS, ISLA_WALLS, islaDressing, islaInland, islaStatics, islaTrunks, stalls } from './isla-dressing';
import { CITY_WITH_BASE, knockableProps } from '../index';

const plan = islaDressing();

/** Inside a road or its 3 m sidewalks. */
const onStreet = (x: number, z: number, pad = 0) =>
  ISLA_ROADS.some((r) => {
    const [across, along] = r.axis === 'ns' ? [x - r.at, z] : [z - r.at, x];
    return Math.abs(across) < r.width / 2 + 3 + pad && along > r.from && along < r.to;
  });
const inBuilding = (x: number, z: number, pad = 0) => ISLA_BUILDINGS.some((b) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad);

describe('Isla Larga dressing', () => {
  it('is the same every time (its own seeded stream)', () => {
    expect(islaDressing()).toEqual(plan);
  });

  it('has a beach, a park and planting', () => {
    expect(plan.sunbeds.length).toBeGreaterThan(50);
    expect(plan.towers).toHaveLength(2);
    expect(plan.palms.length).toBeGreaterThan(80);
    expect(plan.trees.length).toBeGreaterThan(25);
    expect(plan.scrub.length).toBeGreaterThan(300);
    expect(plan.grass.length).toBeGreaterThan(150);
    expect(plan.plants.length).toBeGreaterThan(200);
    expect(plan.benches.length).toBeGreaterThan(10);
  });

  it('keeps the umbrella sets and towers on the dry sand at the top of the beach', () => {
    for (const s of [...plan.sunbeds, ...plan.towers]) {
      const d = islaInland(s.x, s.z);
      expect(d).toBeGreaterThan(1.5);
      expect(d).toBeLessThan(8);
    }
  });

  it('plants nothing in a building, on a street or its sidewalks, or in the sea', () => {
    const all = [...plan.palms, ...plan.trees, ...plan.scrub, ...plan.grass, ...plan.plants, ...plan.benches, ...plan.bins, ...plan.tables];
    for (const p of all) {
      expect(islaInland(p.x, p.z)).toBeGreaterThan(0);
      expect(inBuilding(p.x, p.z)).toBe(false);
      expect(onStreet(p.x, p.z)).toBe(false);
    }
  });

  it('keeps every trunk and solid off the streets and out of the buildings', () => {
    for (const t of islaTrunks(plan)) {
      expect(onStreet(t.x, t.z, t.r)).toBe(false);
      expect(inBuilding(t.x, t.z, t.r)).toBe(false);
    }
    for (const b of islaStatics(plan)) {
      expect(onStreet(b.x, b.z)).toBe(false);
      expect(inBuilding(b.x, b.z)).toBe(false);
    }
  });

  it('keeps the lots, walks and walls on the island, clear of the buildings, each lot reached across a sidewalk', () => {
    for (const l of ISLA_LOTS) {
      for (const [x, z] of [[l.w, l.n], [l.e, l.n], [l.w, l.s], [l.e, l.s]] as const) expect(islaInland(x, z)).toBeGreaterThan(8);
      expect(ISLA_BUILDINGS.some((b) => b.x + b.w / 2 > l.w && b.x - b.w / 2 < l.e && b.z + b.d / 2 > l.n && b.z - b.d / 2 < l.s)).toBe(false);
      // The apron touches a road's carriageway.
      const mid = [(l.apron.w + l.apron.e) / 2, (l.apron.n + l.apron.s) / 2] as const;
      const reaches = ISLA_ROADS.some((r) => (r.axis === 'ns' ? Math.min(Math.abs(l.apron.w - (r.at + r.width / 2)), Math.abs(l.apron.e - (r.at - r.width / 2))) < 0.3 && mid[1] > r.from && mid[1] < r.to : Math.min(Math.abs(l.apron.n - (r.at + r.width / 2)), Math.abs(l.apron.s - (r.at - r.width / 2))) < 0.3 && mid[0] > r.from && mid[0] < r.to));
      expect(reaches).toBe(true);
      for (const row of l.rows) expect(stalls(row).length).toBeGreaterThan(3);
    }
    for (const w of ISLA_WALKS) for (const [x, z] of w.points) expect(islaInland(x, z)).toBeGreaterThan(0);
    for (const w of ISLA_WALLS) for (const [x, z] of [[w.x0, w.z0], [w.x1, w.z1]] as const) expect(inBuilding(x, z, -0.01)).toBe(false);
  });

  it("stands no solid on the city's street furniture there", () => {
    const near = knockableProps(CITY_WITH_BASE).filter((p) => p.x > 4580 && p.x < 4850 && p.z > -170 && p.z < 160);
    expect(near.length).toBeGreaterThan(50);
    const solids = [...islaTrunks(plan).map((t) => ({ x: t.x, z: t.z, r: t.r })), ...islaStatics(plan).map((b) => ({ x: b.x, z: b.z, r: Math.max(b.hx, b.hz) }))];
    for (const p of near) for (const s of solids) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(s.r + 0.3);
  });
});
