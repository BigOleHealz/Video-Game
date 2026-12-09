import { describe, expect, it } from 'vitest';
import { CASINO_GARDEN } from '../casino/geometry';
import { CITY } from './city';
import { groundPalmPoses, lawnRects, SEAWALL_WALK } from './ground-zones';
import { isleGroundY, WATER_LEVEL } from '../water';

const solid = (x: number, z: number) => CITY.lands.some((l) => l.kind === 'land' && x > l.west && x < l.east && z > l.north && z < l.south);
const onRoad = (x: number, z: number) => CITY.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2 + CITY.sidewalk && (r.axis === 'ns' ? z : x) >= r.from && (r.axis === 'ns' ? z : x) <= r.to);
// The Strip's blocks stand on North Point's isle (made ground, cays.ts): past their edges is the isle's dry ground, not
// the water, so their lawns need no promenade there.
const madeIsles = CITY.lands.filter((l) => l.madeAt);
const onMadeIsle = (x: number, z: number) => madeIsles.some((l) => x > l.west && x < l.east && z > l.north && z < l.south && isleGroundY(l, x, z) > WATER_LEVEL + 0.5);
const inBuilding = (x: number, z: number) => CITY.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);

describe('open ground', () => {
  const lawns = lawnRects(CITY);

  it('leaves the casino garden to its own beds: no lawn or lawn palm in it (a palm grew in its reflecting pool)', () => {
    const g = CASINO_GARDEN;
    for (const [w, n, e, s] of lawns) expect(e <= g.west || w >= g.east || s <= g.north || n >= g.south, `${w},${n},${e},${s}`).toBe(true);
    for (const p of groundPalmPoses(CITY)) expect(p.x > g.west - 1 && p.x < g.east + 1 && p.z > g.north - 1 && p.z < g.south + 1, `${p.x},${p.z}`).toBe(false);
  });

  it('turns the bare paved lots into lawns, clear of roads, sidewalks, buildings and the water', () => {
    const area = lawns.reduce((a, [w, n, e, s]) => a + (e - w) * (s - n), 0);
    // Thousands of square metres of what was bare paving (Lantern Point's two estate lots lay their own lawns, so they're not counted).
    expect(area).toBeGreaterThan(3400);
    for (const [w, n, e, s] of lawns) {
      expect(e - w).toBeGreaterThan(0);
      expect(s - n).toBeGreaterThan(0);
      // The same checks as solid/onRoad/inBuilding, against only what comes near this lawn (the Strip's lawns cover
      // a few hundred thousand square metres, checked a metre at a time).
      const pad = SEAWALL_WALK + 1;
      const near = { w: w - pad, e: e + pad, n: n - pad, s: s + pad };
      const lands = CITY.lands.filter((l) => l.kind === 'land' && l.east > near.w && l.west < near.e && l.south > near.n && l.north < near.s);
      const roads = CITY.roads.filter((r) => (r.axis === 'ns' ? Math.abs(r.at - (w + e) / 2) < (e - w) / 2 + r.width / 2 + CITY.sidewalk + 1 : Math.abs(r.at - (n + s) / 2) < (s - n) / 2 + r.width / 2 + CITY.sidewalk + 1));
      const blocks = CITY.buildings.filter((b) => b.x + b.w / 2 > near.w && b.x - b.w / 2 < near.e && b.z + b.d / 2 > near.n && b.z - b.d / 2 < near.s);
      const solidNear = (x: number, z: number) => lands.some((l) => x > l.west && x < l.east && z > l.north && z < l.south);
      const ashoreNear = (x: number, z: number) => solidNear(x, z) || onMadeIsle(x, z);
      const ashore = (x: number, z: number) => solid(x, z) || onMadeIsle(x, z);
      const onRoadNear = (x: number, z: number) => roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2 + CITY.sidewalk && (r.axis === 'ns' ? z : x) >= r.from && (r.axis === 'ns' ? z : x) <= r.to);
      const inBuildingNear = (x: number, z: number) => blocks.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
      for (let x = w + 0.5; x < e; x += 1) {
        for (let z = n + 0.5; z < s; z += 1) {
          const ok =
            solidNear(x, z) &&
            !onRoadNear(x, z) &&
            !inBuildingNear(x, z) &&
            // The promenade along the water stays paved.
            ashoreNear(x + SEAWALL_WALK - 0.6, z) && ashoreNear(x - SEAWALL_WALK + 0.6, z) && ashoreNear(x, z + SEAWALL_WALK - 0.6) && ashoreNear(x, z - SEAWALL_WALK + 0.6);
          // (On a failure, the full checks say which.)
          if (!ok) expect([solid(x, z), onRoad(x, z), inBuilding(x, z), ashore(x + SEAWALL_WALK - 0.6, z) && ashore(x - SEAWALL_WALK + 0.6, z) && ashore(x, z + SEAWALL_WALK - 0.6) && ashore(x, z - SEAWALL_WALK + 0.6)], `${x},${z}`).toEqual([true, false, false, true]);
        }
      }
    }
  });

  it('plants palms on land, off the roads and out of buildings, the same every time', () => {
    const palms = groundPalmPoses(CITY);
    expect(palms.length).toBeGreaterThan(20);
    for (const p of palms) {
      expect(solid(p.x, p.z)).toBe(true);
      expect(inBuilding(p.x, p.z)).toBe(false);
      expect(CITY.roads.some((r) => Math.abs((r.axis === 'ns' ? p.x : p.z) - r.at) < r.width / 2 && (r.axis === 'ns' ? p.z : p.x) >= r.from && (r.axis === 'ns' ? p.z : p.x) <= r.to)).toBe(false);
    }
    expect(groundPalmPoses(CITY)).toEqual(palms);
    expect(groundPalmPoses(CITY, 28).length).toBeLessThan(palms.length);
  });
});
