import { describe, expect, it } from 'vitest';
import { CASINO_GARDEN } from '../casino/geometry';
import { CITY } from './city';
import { groundPalmPoses, lawnRects, SEAWALL_WALK } from './ground-zones';

const solid = (x: number, z: number) => CITY.lands.some((l) => l.kind === 'land' && x > l.west && x < l.east && z > l.north && z < l.south);
const onRoad = (x: number, z: number) => CITY.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2 + CITY.sidewalk && (r.axis === 'ns' ? z : x) >= r.from && (r.axis === 'ns' ? z : x) <= r.to);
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
      for (let x = w + 0.5; x < e; x += 1) {
        for (let z = n + 0.5; z < s; z += 1) {
          expect(solid(x, z), `${x},${z}`).toBe(true);
          expect(onRoad(x, z), `${x},${z}`).toBe(false);
          expect(inBuilding(x, z), `${x},${z}`).toBe(false);
          // The promenade along the water stays paved.
          expect(solid(x + SEAWALL_WALK - 0.6, z) && solid(x - SEAWALL_WALK + 0.6, z) && solid(x, z + SEAWALL_WALK - 0.6) && solid(x, z - SEAWALL_WALK + 0.6), `${x},${z}`).toBe(true);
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
