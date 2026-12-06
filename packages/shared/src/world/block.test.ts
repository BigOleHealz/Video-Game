import { describe, expect, it } from 'vitest';
import type { Footprint } from './block';
import { MAINLAND } from './mainland';
import { towerWalkIn } from './kit-plan';

describe('mainland street lamps', () => {
  it('stand on a sidewalk with the arm reaching over the road', () => {
    expect(MAINLAND.lamps.length).toBeGreaterThan(20);
    for (const lamp of MAINLAND.lamps) {
      // The arm points along local -Z, turned by yaw.
      const armX = -Math.sin(lamp.yaw);
      const armZ = -Math.cos(lamp.yaw);
      const road = MAINLAND.roads.find((r) => {
        const off = r.axis === 'ns' ? lamp.x - r.at : lamp.z - r.at;
        return Math.abs(off) > r.width / 2 && Math.abs(off) < r.width / 2 + MAINLAND.sidewalk;
      });
      expect(road).toBeDefined();
      const toCentre = road!.axis === 'ns' ? Math.sign(road!.at - lamp.x) * armX : Math.sign(road!.at - lamp.z) * armZ;
      expect(toCentre).toBeCloseTo(1, 6);
    }
  });

  it('keep out of building footprints', () => {
    for (const lamp of MAINLAND.lamps) {
      for (const b of MAINLAND.buildings) {
        const inside = Math.abs(lamp.x - b.x) < b.w / 2 && Math.abs(lamp.z - b.z) < b.d / 2;
        expect(inside, `lamp at ${lamp.x},${lamp.z} inside ${b.id}`).toBe(false);
      }
    }
  });
});

describe('mainland layout', () => {
  const { bounds, roads, sidewalk, buildings, spawn, vehicles } = MAINLAND;
  const inside = (b: Footprint, x: number, z: number, pad = 0) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad;
  const onRoad = (x: number, z: number, margin = 0) =>
    roads.some((r) => (r.axis === 'ns' ? Math.abs(x - r.at) < r.width / 2 + margin && z >= r.from && z <= r.to : Math.abs(z - r.at) < r.width / 2 + margin && x >= r.from && x <= r.to));

  it('keeps every building inside the bounds, off the roads and sidewalks, and apart from the others', () => {
    for (const b of buildings) {
      expect(b.h, b.id).toBeGreaterThanOrEqual(6);
      expect(b.x - b.w / 2, b.id).toBeGreaterThanOrEqual(bounds.west);
      expect(b.x + b.w / 2, b.id).toBeLessThanOrEqual(bounds.east);
      expect(b.z - b.d / 2, b.id).toBeGreaterThanOrEqual(bounds.north);
      expect(b.z + b.d / 2, b.id).toBeLessThanOrEqual(bounds.south);
      for (const r of roads) {
        const clear = r.width / 2 + sidewalk;
        const gap = r.axis === 'ns' ? Math.abs(b.x - r.at) - b.w / 2 : Math.abs(b.z - r.at) - b.d / 2;
        expect(gap, `${b.id} on road ${r.axis} ${r.at}`).toBeGreaterThanOrEqual(clear - 1e-9);
      }
      for (const o of buildings) {
        if (o === b) continue;
        const overlap = Math.abs(b.x - o.x) < (b.w + o.w) / 2 && Math.abs(b.z - o.z) < (b.d + o.d) / 2;
        expect(overlap, `${b.id} overlaps ${o.id}`).toBe(false);
      }
    }
    expect(new Set(buildings.map((b) => b.id)).size).toBe(buildings.length);
  });

  it('has the landmarks from the map; its low-rise kit buildings are walk-in destructible, its towers too, all the way down', () => {
    for (const kind of ['hero', 'bank', 'club', 'garage', 'cafe'] as const) expect(buildings.some((b) => b.kind === kind), kind).toBe(true);
    for (const b of buildings.filter((x) => x.destructible)) {
      // Towers and apartment blocks have a lobby and light partitions (towerWalkIn); everything breaks to the street.
      const tower = b.kind === 'tower' || b.kind === 'hero' || b.kind === 'apartments';
      expect(towerWalkIn(b), b.id).toBe(tower);
      expect(b.open || b.bespoke, b.id).toBeFalsy();
    }
    expect(buildings.filter((b) => b.destructible && !towerWalkIn(b)).map((b) => b.id)).toEqual(['biscayne-tower', 'shops-c1', 'cafe', 'shops-s2', 'shops-s1', 'garage']);
    expect(buildings.filter((b) => b.destructible && towerWalkIn(b)).map((b) => b.id)).toEqual(['tower-w1', 'tower-w2', 'apartments-w', 'hero-maravela', 'apartments-c1', 'tower-c1', 'hero-810', 'tower-c2']);
    // Every kit building on the mainland is destructible (the Biscayne Mutual Tower, four storeys of offices, the last).
    expect(buildings.filter((b) => !b.destructible && !b.open && !b.bespoke).map((b) => b.id)).toEqual([]);
  });

  it('spawns players on a sidewalk and parks the car on a road, both clear of buildings', () => {
    for (let i = 0; i < 8; i++) {
      const z = spawn.z + i * 1.2; // Room spreads joiners along the sidewalk.
      expect(onRoad(spawn.x, z)).toBe(false);
      expect(onRoad(spawn.x, z, sidewalk)).toBe(true);
      expect(buildings.some((b) => inside(b, spawn.x, z, 0.5))).toBe(false);
    }
    for (const v of vehicles) {
      expect(onRoad(v.x, v.z)).toBe(true);
      expect(buildings.some((b) => inside(b, v.x, v.z, 2))).toBe(false);
    }
  });
});

describe('polygonDistance on a long coast', () => {
  it('gives exactly the plain loop over every edge, inside and out, near and far', async () => {
    const { polygonDistance } = await import('./block');
    const { CAYS, cayOutline } = await import('./cays');
    const brute = (poly: readonly (readonly [number, number])[], x: number, z: number) => {
      let best = Infinity;
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i]!;
        const [xj, zj] = poly[j]!;
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
        const [ex, ez] = [xi - xj, zi - zj];
        const len2 = ex * ex + ez * ez;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
        best = Math.min(best, Math.hypot(x - (xj + ex * t), z - (zj + ez * t)));
      }
      return inside ? -best : best;
    };
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const c of CAYS) {
      const poly = cayOutline(c);
      expect(poly.length).toBeGreaterThan(64);
      const xs = poly.map((p) => p[0]);
      const zs = poly.map((p) => p[1]);
      const [x0, x1, z0, z1] = [Math.min(...xs) - 200, Math.max(...xs) + 200, Math.min(...zs) - 200, Math.max(...zs) + 200];
      for (let k = 0; k < 4000; k++) {
        const [x, z] = [x0 + rand() * (x1 - x0), z0 + rand() * (z1 - z0)];
        expect(polygonDistance(poly, x, z)).toBe(brute(poly, x, z));
      }
      // Right on the coast's own points too.
      for (const [x, z] of poly.slice(0, 50)) expect(polygonDistance(poly, x, z)).toBe(brute(poly, x, z));
    }
    // A big island (a ragged 700 m disc): deep inside, the rings give up and use each cell's list of edges that can be
    // nearest. Many points per cell, as a heightfield asks, including the cells' corners and edges.
    const big: [number, number][] = [];
    for (let i = 0; i < 2400; i++) {
      const a = (i / 2400) * Math.PI * 2;
      const r = 700 + 60 * Math.sin(a * 7) + 25 * Math.sin(a * 31) + 8 * Math.sin(a * 97);
      big.push([1000 + r * Math.cos(a), -300 + r * Math.sin(a)]);
    }
    for (let k = 0; k < 6000; k++) {
      const [x, z] = [1000 + (rand() - 0.5) * 1800, -300 + (rand() - 0.5) * 1800];
      expect(polygonDistance(big, x, z)).toBe(brute(big, x, z));
    }
    for (let x = 900; x <= 1100; x += 4) for (let z = -400; z <= -200; z += 4) expect(polygonDistance(big, x, z)).toBe(brute(big, x, z));
    // polygonInside is the sign of the distance (the boundary itself counts as outside), on short and long coasts.
    const { polygonInside } = await import('./block');
    const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    for (const poly of [big, square, cayOutline(CAYS[0]!)])
      for (let k = 0; k < 3000; k++) {
        const xs = poly.map((p) => p[0]);
        const zs = poly.map((p) => p[1]);
        const [x, z] = [Math.min(...xs) - 50 + rand() * (Math.max(...xs) - Math.min(...xs) + 100), Math.min(...zs) - 50 + rand() * (Math.max(...zs) - Math.min(...zs) + 100)];
        expect(polygonInside(poly, x, z)).toBe(polygonDistance(poly, x, z) < 0);
      }
  });
});

describe('polygonDistanceWithin', () => {
  it('is polygonDistance under the cap and ±cap past it, on a long coast and a short one', async () => {
    const { polygonDistance, polygonDistanceWithin } = await import('./block');
    const ring = (n: number, r: number) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * r * (1 + 0.2 * Math.sin(i * 0.7)), Math.sin((i / n) * 2 * Math.PI) * r] as const);
    for (const poly of [ring(600, 300), ring(20, 50)]) {
      for (let x = -420; x <= 420; x += 7.3)
        for (let z = -420; z <= 420; z += 7.3) {
          const d = polygonDistance(poly, x, z);
          const want = Math.max(-25, Math.min(25, d));
          expect(polygonDistanceWithin(poly, x, z, 25), `${x} ${z}`).toBe(want);
        }
    }
  });
});
