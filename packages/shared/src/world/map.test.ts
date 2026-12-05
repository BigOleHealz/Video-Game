import { describe, expect, it } from 'vitest';
import { onLand } from './block';
import { CITY } from './city';
import { MAINLAND } from './mainland';
import { mapPois, mapRoadGraph, PoiKind } from './map';
import { CITY_WITH_BASE, MILITARY_ISLAND } from './military';
import { DIVE_TOWER } from '../dive';
import { REEF } from '../reef';
import { buildRoadGraph, routeAlongRoads, routeTo, straightRoute } from './route';

describe('map places', () => {
  const pois = mapPois(CITY);
  const find = (id: string) => pois.find((p) => p.id === id)!;

  it('marks the military base only in its own rooms, on the island', () => {
    expect(pois.some((p) => p.kind === PoiKind.Base)).toBe(false);
    const base = mapPois(CITY_WITH_BASE).find((p) => p.kind === PoiKind.Base)!;
    expect(onLand({ lands: [MILITARY_ISLAND] }, base.x, base.z)).toBe(true);
  });

  it('marks each stunt ramp, only in the rooms that have them', () => {
    expect(pois.some((p) => p.kind === PoiKind.Stunt)).toBe(false);
    const ramps = mapPois(CITY_WITH_BASE).filter((p) => p.kind === PoiKind.Stunt);
    expect(ramps.length).toBeGreaterThan(0);
    for (const p of ramps) expect(onLand(CITY_WITH_BASE, p.x, p.z), p.id).toBe(true);
  });

  it('marks every activity the map promises, once each', () => {
    const kinds = new Set(pois.map((p) => p.kind));
    // The base is only in the military rooms' layout (tested above).
    for (const k of Object.values(PoiKind)) if (k !== PoiKind.Base && k !== PoiKind.Stunt) expect(kinds.has(k), k).toBe(true);
    expect(new Set(pois.map((p) => p.id)).size).toBe(pois.length);
    expect(find('jetty').name).toContain('Jetty');
  });

  it('puts every place on land, or on the water for the sea ones', () => {
    for (const p of pois) {
      if (p.sea) expect(onLand(CITY, p.x, p.z), p.id).toBe(false);
      else expect(onLand(CITY, p.x, p.z), p.id).toBe(true);
    }
  });

  it('follows the island: shifting Lantern Point and East Quay moves its places with them', () => {
    const SHIFT = -18;
    const moved = {
      ...CITY,
      lands: CITY.lands.map((l) => (l.west >= -70 && l.north < -340 && (l.name.startsWith('Lantern Point') || l.name.startsWith('East Quay')) ? { ...l, north: l.north + SHIFT, south: l.south + SHIFT } : l)),
      buildings: CITY.buildings.map((b) => (b.z < -380 ? { ...b, z: b.z + SHIFT } : b)),
    };
    const after = mapPois(moved);
    // (The high dive and the reef sit at their own constants, which move with the island in the same change.)
    for (const id of ['jetty', 'marina', 'estate-palazzo-mare']) {
      const was = pois.find((p) => p.id === id)!;
      const now = after.find((p) => p.id === id)!;
      expect(now.x, id).toBeCloseTo(was.x, 6);
      expect(now.z, id).toBeCloseTo(was.z + SHIFT, 6);
    }
  });

  it('puts the high dive and the reef where they are', () => {
    expect(pois.find((p) => p.id === 'high-dive')).toMatchObject({ x: DIVE_TOWER.x, z: DIVE_TOWER.z });
    expect(pois.find((p) => p.id === 'reef')).toMatchObject({ x: REEF.x, z: REEF.z, sea: true });
  });

  it('leaves out places whose land the layout lacks', () => {
    const ids = mapPois(MAINLAND).map((p) => p.id);
    // The bank is on Harbor Key.
    expect(ids).not.toContain('bank');
    expect(mapPois(CITY).map((p) => p.id)).toContain('bank');
    expect(ids).not.toContain('jetty');
    expect(ids).not.toContain('reef');
  });
});

describe('routes', () => {
  const g = buildRoadGraph(CITY.roads);
  const spawn = { x: CITY.spawn.x, z: CITY.spawn.z };

  it('follows the roads from the mainland to Lantern Point over both bridges', () => {
    const to = { x: 25, z: -453 };
    const r = routeAlongRoads(g, spawn, to)!;
    expect(r).not.toBeNull();
    expect(r.length).toBeGreaterThan(Math.hypot(to.x - spawn.x, to.z - spawn.z));
    // Every middle segment runs along a road's centre line.
    for (let i = 1; i < r.points.length - 2; i++) {
      const a = r.points[i]!;
      const b = r.points[i + 1]!;
      const along = CITY.roads.some((rd) => (rd.axis === 'ns' ? a.x === rd.at && b.x === rd.at : a.z === rd.at && b.z === rd.at));
      expect(along, `${a.x},${a.z} -> ${b.x},${b.z}`).toBe(true);
    }
    expect(r.off[0]).toBe(true);
    expect(r.off[r.off.length - 1]).toBe(true);
    expect(r.off.slice(1, -1).every((o) => !o)).toBe(true);
  });

  it('reaches every land place from the spawn by road', () => {
    for (const p of mapPois(CITY)) {
      if (p.sea) continue;
      const r = routeTo(g, spawn, p);
      expect(r.length, p.id).toBeGreaterThan(0);
      expect([r.points.at(-1)!.x, r.points.at(-1)!.z], p.id).toEqual([p.x, p.z]);
    }
  });

  it('routes across the high bridge to Isla Larga, and up the ramps and over the drawbridge to the airport', () => {
    const full = mapRoadGraph(CITY);
    const pois = mapPois(CITY);
    const isla = pois.find((p) => p.id === 'isla-larga')!;
    const airport = pois.find((p) => p.id === 'airport')!;
    expect(isla && airport).toBeTruthy();
    const toIsla = routeAlongRoads(full, spawn, isla)!;
    expect(toIsla, 'a road route to Isla Larga').not.toBeNull();
    // Along the highway: the route runs out past the channel on z -9.
    expect(toIsla.points.some((p) => p.x > 2600 && p.z === -9)).toBe(true);
    const toAirport = routeAlongRoads(full, spawn, airport)!;
    expect(toAirport, 'a road route to the airport').not.toBeNull();
    // Out along the highway and down a ramp: points off the road strips, south of the highway, before the spur.
    expect(toAirport.points.some((p) => p.z < -30 || (p.z > 0 && p.z < 120 && p.x > 600))).toBe(true);
    expect(toAirport.length).toBeLessThan(2500);
    // The street-only graph can't get there at all.
    expect(routeAlongRoads(g, spawn, airport)).toBeNull();
  });

  it('goes the short way along one road, and straight over the water or a short hop', () => {
    const a = { x: 0, z: 40 };
    const b = { x: 0, z: -60 };
    const r = routeAlongRoads(g, a, b)!;
    expect(r.length).toBeCloseTo(100, 6);
    expect(routeTo(g, a, { x: 115, z: -448 })).toEqual(straightRoute(a, { x: 115, z: -448 }));
    expect(routeTo(g, a, { x: 5, z: 40 }).points).toHaveLength(2);
  });

  it('draws a straight line when no road is near either end', () => {
    expect(routeAlongRoads(g, { x: 500, z: 500 }, spawn)).toBeNull();
    expect(routeTo(g, { x: 500, z: 500 }, spawn).points).toHaveLength(2);
  });
});
