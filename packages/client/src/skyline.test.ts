import { BAY_BOUNDS, FAR_REGIONS, insidePolygon, regionCoast } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { planSkyline, SkyStyle, WATERFRONT_FROM } from './skyline-plan';
import { buildGeometry, Skyline } from './skyline';

const insideBay = (x: number, z: number) => x > BAY_BOUNDS.west + 0.01 && x < BAY_BOUNDS.east - 0.01 && z > BAY_BOUNDS.north + 0.01 && z < BAY_BOUNDS.south - 0.01;

describe('the land across the bay', () => {
  const plan = planSkyline({ rows: 5 });
  const coasts = FAR_REGIONS.map((r) => ({ r, coast: regionCoast(r, 30) }));
  const regionOf = (x: number, z: number) => coasts.find((c) => insidePolygon(c.coast, x, z))?.r;

  it('stands outside the bay, so no island, boat or swimmer is ever inside it', () => {
    // Regression: the first skyline was a ring centred on the player, so it slid along with you and, during a far
    // screenshot, covered the place shot.
    for (const p of plan.parts) expect(insideBay(p.x, p.z), `${p.style} at ${p.x},${p.z}`).toBe(false);
    for (let i = 0; i < plan.land.positions.length; i += 3) expect(insideBay(plan.land.positions[i]!, plan.land.positions[i + 2]!)).toBe(false);
  });

  it('builds on land, never in the water (bridges aside)', () => {
    for (const p of plan.parts) {
      if (p.style === SkyStyle.Plant && p.base !== 0.4) continue;
      expect(regionOf(p.x, p.z), `${p.style} at ${p.x.toFixed(0)},${p.z.toFixed(0)}`).toBeDefined();
    }
  });

  it('gives each region its character: downtown towers west, wild keys left wild', () => {
    const tallest = new Map<string, number>();
    for (const p of plan.parts) {
      const r = regionOf(p.x, p.z);
      if (r && p.style !== SkyStyle.Lamp) tallest.set(r.id, Math.max(tallest.get(r.id) ?? 0, p.y0 + p.h));
    }
    expect(tallest.get('westshore')).toBeGreaterThan(200);
    for (const [id, h] of tallest) expect(h, id).toBeLessThanOrEqual(tallest.get('westshore')!);
    for (const id of ['northgate', 'coral-key', 'palm-isle']) expect(tallest.get(id), id).toBeGreaterThan(20);
    for (const id of ['bird-key', 'pelican-key', 'heron-key']) expect(tallest.get(id) ?? 0, id).toBe(0);
  });

  it('is the same land every time (seeded)', () => {
    const again = planSkyline({ rows: 5 });
    expect(again.parts.length).toBe(plan.parts.length);
    expect(again.parts[123]).toEqual(plan.parts[123]);
    expect(again.land.positions.length).toBe(plan.land.positions.length);
  });

  it('slopes its beaches and seawalls out into the water, not in under the land', () => {
    // Regression: planShore's "outward" normal pointed inland, so every skirt sank under its own region's ground
    // and the far shore had no beach or seawall edge.
    const P = plan.land.positions;
    let feet = 0;
    for (let v = 0; v < P.length / 3; v++) {
      const style = plan.land.styles[v];
      if (style !== SkyStyle.Sand && style !== SkyStyle.Seawall && style !== SkyStyle.Mangrove) continue;
      const [x, y, z] = [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!];
      if (y >= 0) continue; // the inner edge, on the coast itself
      feet++;
      // The skirt's foot stands in the water: outside every region, and never in the playable bay.
      expect(regionOf(x, z), `skirt foot at ${x.toFixed(0)},${z.toFixed(0)}`).toBeUndefined();
      expect(insideBay(x, z), `skirt foot at ${x.toFixed(0)},${z.toFixed(0)}`).toBe(false);
    }
    expect(feet).toBeGreaterThan(1000);
  });

  it('lights the tall towers with beacons and the key with its lighthouse', () => {
    expect(plan.parts.filter((p) => p.style === SkyStyle.Beacon).length).toBeGreaterThan(15);
    expect(plan.parts.some((p) => p.style === SkyStyle.Lamp)).toBe(true);
  });

  it('still shows towers west, north and south on Low, and leaves the Atlantic east of Isla Larga open', () => {
    const towers = planSkyline({ rows: 1, fill: false }).parts.filter((p) => p.y0 + p.h > 60);
    expect(towers.some((p) => p.x < BAY_BOUNDS.west)).toBe(true);
    // North and South Beach were taken away for Isla Larga's barrier island: east of it is open ocean.
    expect(towers.some((p) => p.x > BAY_BOUNDS.east)).toBe(false);
    expect(towers.some((p) => p.z < BAY_BOUNDS.north)).toBe(true);
    expect(towers.some((p) => p.z > BAY_BOUNDS.south)).toBe(true);
  });

  it('stays cheap on every tier: five vertex buffers and a bounded triangle count', () => {
    for (const [rows, fill, cap] of [[1, false, 1_450], [5, true, 32_000], [6, true, 34_000]] as const) {
      const p = planSkyline({ rows, fill });
      const g = buildGeometry(p.parts, p.land);
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
      // Low's triangle budget (800k) is spent: towers only, on coarse flat land, with the sea in 900 m cells.
      expect(g.index!.count / 3 + p.sea.positions.length / 9, `rows ${rows}`).toBeLessThan(cap);
    }
  });

  // #935: Low drew towers only, so from far off (Mangrove Key) they stood straight out of the sea as grey pillars: its
  // flat land is under a pixel tall kilometres away. A waterfront of mid-rises now stands under them.
  it('stands Low\'s towers on a waterfront of mid-rises, on its own land', () => {
    const low = planSkyline({ rows: 1, fill: false });
    const towers = low.parts.filter((p) => p.y0 + p.h > 60);
    const onFront = towers.filter((t) => low.waterfront.some((b) => Math.hypot(b.x - t.x, b.z - t.z) < 450));
    expect(onFront.length / towers.length).toBeGreaterThan(0.95);
    const coarse = FAR_REGIONS.filter((r) => !r.playable).map((r) => regionCoast(r, 320));
    for (const b of low.waterfront) {
      expect(b.h).toBeGreaterThan(12);
      expect(b.h).toBeLessThan(60);
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      // Every corner on the coarse land Low draws, so none stands in the sea from the air.
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const x = b.x + (lx * b.sx * c + lz * b.sz * s) / 2;
        const z = b.z + (-lx * b.sx * s + lz * b.sz * c) / 2;
        expect(coarse.some((coast) => insidePolygon(coast, x, z)), `block at ${b.x.toFixed(0)}, ${b.z.toFixed(0)}`).toBe(true);
      }
    }
    // Medium and High build the real fabric instead.
    expect(planSkyline({ rows: 5 }).waterfront).toEqual([]);
  });

  it("draws Low's waterfront only out of town, so the city's triangle budget doesn't grow", () => {
    const sky = new Skyline({ rows: 1, fill: false });
    const plan = planSkyline({ rows: 1, fill: false });
    const nearTris = sky.triangles;
    expect(nearTris).toBe(buildGeometry(plan.parts, plan.land).index!.count / 3);
    // The furthest of the perf views from the origin (perf/slice.spec.ts, the north drop-off at -60, -600) and the spawn.
    for (const [x, z] of [[0, 0], [-60, -600], [31, -500]] as const) {
      sky.update(x, z);
      expect(sky.waterfrontDrawn).toBe(false);
    }
    expect(Math.hypot(-60, -600)).toBeLessThan(WATERFRONT_FROM);
    // Mangrove Key, where #935 was seen.
    sky.update(1650, -220);
    expect(sky.waterfrontDrawn).toBe(true);
    expect(sky.waterfrontRise).toBe(1);
    // It rises out of its ground just past the edge of town, rather than popping in.
    sky.update(WATERFRONT_FROM + 20, 0);
    expect(sky.waterfrontDrawn).toBe(true);
    expect(sky.waterfrontRise).toBeGreaterThan(0);
    expect(sky.waterfrontRise).toBeLessThan(0.05);
    sky.update(WATERFRONT_FROM - 1, 0);
    expect(sky.waterfrontDrawn).toBe(false);
    sky.dispose();
    const medium = new Skyline({ rows: 5, fill: true });
    medium.update(1650, -220);
    expect(medium.waterfrontDrawn).toBe(false);
    medium.dispose();
  });
});
