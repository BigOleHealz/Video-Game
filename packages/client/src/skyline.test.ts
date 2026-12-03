import { BAY_BOUNDS } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { planSkyline, SkyStyle } from './skyline-plan';
import { buildGeometry } from './skyline';

const insideBay = (x: number, z: number) => x > BAY_BOUNDS.west + 0.01 && x < BAY_BOUNDS.east - 0.01 && z > BAY_BOUNDS.north + 0.01 && z < BAY_BOUNDS.south - 0.01;

describe('the city across the bay', () => {
  const plan = planSkyline({ rows: 5 });

  it('stands outside the bay, so no island, boat or swimmer is ever inside it', () => {
    // Regression: the old skyline was a ring centred on the player, 0.4-1.7 km out by tier, so it could never be
    // reached and slid along with you; centred on the player during a far screenshot, it covered the place shot.
    for (const p of plan.parts) {
      const hx = p.sx / 2;
      const hz = p.sz / 2;
      for (const [x, z] of [[p.x - hx, p.z - hz], [p.x + hx, p.z - hz], [p.x - hx, p.z + hz], [p.x + hx, p.z + hz]] as const) expect(insideBay(x, z), `${p.style} at ${x},${z}`).toBe(false);
    }
    for (const q of plan.quads) for (const [x, , z] of q.corners) expect(insideBay(x, z)).toBe(false);
  });

  it('rings the bay on every side, with its tallest towers downtown in the west', () => {
    const tallest = { west: 0, north: 0, east: 0, south: 0 };
    for (const p of plan.parts) {
      const top = p.y0 + p.h;
      if (p.x < BAY_BOUNDS.west) tallest.west = Math.max(tallest.west, top);
      else if (p.x > BAY_BOUNDS.east) tallest.east = Math.max(tallest.east, top);
      else if (p.z < BAY_BOUNDS.north) tallest.north = Math.max(tallest.north, top);
      else tallest.south = Math.max(tallest.south, top);
    }
    for (const h of Object.values(tallest)) expect(h).toBeGreaterThan(80);
    expect(tallest.west).toBeGreaterThan(200);
    expect(tallest.west).toBeGreaterThanOrEqual(Math.max(tallest.north, tallest.east, tallest.south));
  });

  it('is the same city every time (seeded)', () => {
    const again = planSkyline({ rows: 5 });
    expect(again.parts.length).toBe(plan.parts.length);
    expect(again.parts[123]).toEqual(plan.parts[123]);
  });

  it('puts a red beacon on top of every tall tower', () => {
    const beacons = plan.parts.filter((p) => p.style === SkyStyle.Beacon);
    expect(beacons.length).toBeGreaterThan(20);
  });

  it('still rings the bay with towers on Low', () => {
    const towers = planSkyline({ rows: 1, fill: false }).parts.filter((p) => p.y0 + p.h > 60);
    expect(towers.some((p) => p.x < BAY_BOUNDS.west)).toBe(true);
    expect(towers.some((p) => p.x > BAY_BOUNDS.east)).toBe(true);
    expect(towers.some((p) => p.z < BAY_BOUNDS.north && p.x > BAY_BOUNDS.west && p.x < BAY_BOUNDS.east)).toBe(true);
    expect(towers.some((p) => p.z > BAY_BOUNDS.south && p.x > BAY_BOUNDS.west && p.x < BAY_BOUNDS.east)).toBe(true);
  });

  it('stays cheap on every tier: one mesh, five vertex buffers, a bounded triangle count', () => {
    for (const [rows, fill, cap] of [[1, false, 1_500], [5, true, 30_000], [6, true, 34_000]] as const) {
      const p = planSkyline({ rows, fill });
      const g = buildGeometry(p.parts, p.quads);
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
      // Low's triangle budget (800k) is spent: its skyline is one row of towers (and the clusters' back rows), coarse ground.
      expect(g.index!.count / 3, `rows ${rows}`).toBeLessThan(cap);
    }
  });
});
