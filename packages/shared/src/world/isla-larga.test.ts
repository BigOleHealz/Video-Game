import { describe, expect, it } from 'vitest';
import { onLand } from './block';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { AIRPORT_ISLAND, hasIsla, ISLA_LANDS, ISLA_LARGA } from './isla-larga';
import { mapPois } from './map';
import { MAINLAND_LAND } from './mainland';
import { BAY_BOUNDS, FLOOR_DEPTH, LAND_REACH, POCKET_ZONE, SHELF_BOUNDS, seabedY, WATER_LEVEL } from '../water';
import { AIRSPACE_MARGIN } from '../aircraft';
import { DEBRIS_SITE, PLANE } from '../debris-field';
import { REEF_SITES, WRECKS } from '../reefs';
import { GARDENS } from '../gardens';

type Box = { west: number; east: number; north: number; south: number };
const gap = (a: Box, b: Box): number => Math.hypot(Math.max(a.west - b.east, 0, b.west - a.east), Math.max(a.north - b.south, 0, b.north - a.south));
/** The shelf's own (square-cornered) distance from a land to a point. */
const off = (l: Box, x: number, z: number): number => Math.max(l.west - x, 0, x - l.east, l.north - z, z - l.south);
const area = (l: Box): number => (l.east - l.west) * (l.south - l.north);

describe('the eastern islands', () => {
  it('are in every room\'s world, after everything else (so the city\'s and the base\'s lands keep their places), and not in the bare city', () => {
    expect(hasIsla(CITY_WITH_BASE)).toBe(true);
    expect(hasIsla(CITY)).toBe(false);
    expect(CITY_WITH_BASE.lands.slice(-ISLA_LANDS.length)).toEqual([...ISLA_LANDS]);
    expect(CITY_WITH_BASE.lands.slice(0, CITY.lands.length)).toEqual(CITY.lands);
  });

  it('have room for a large city and a long runway', () => {
    expect(area(ISLA_LARGA)).toBeGreaterThan(4.5 * area(MAINLAND_LAND));
    expect(AIRPORT_ISLAND.south - AIRPORT_ISLAND.north).toBeGreaterThan(580);
    expect(AIRPORT_ISLAND.east - AIRPORT_ISLAND.west).toBeGreaterThan(200);
  });

  it('touch no other land: only a boat reaches them until the highway is built', () => {
    for (const isle of ISLA_LANDS) for (const l of CITY_WITH_BASE.lands) if (l !== isle) expect(gap(isle, l), `${isle.name} / ${l.name}`).toBeGreaterThanOrEqual(90);
    // The airport's bridge to come is the bascule bridge's shortest length; the mainland's is longer.
    expect(AIRPORT_ISLAND.west - ISLA_LARGA.east).toBe(90);
    expect(ISLA_LARGA.west - MAINLAND_LAND.east).toBeGreaterThan(90);
  });

  it('stand well inside the widened plateau, and the sea runs out to the airspace\'s edge past them', () => {
    for (const l of ISLA_LANDS) {
      expect(l.east).toBeLessThanOrEqual(SHELF_BOUNDS.east - LAND_REACH - 10);
      expect(l.south).toBeLessThanOrEqual(SHELF_BOUNDS.south - LAND_REACH - 10);
      expect(l.north).toBeGreaterThanOrEqual(SHELF_BOUNDS.north + LAND_REACH + 10);
    }
    const floor = WATER_LEVEL - FLOOR_DEPTH;
    for (const z of [-500, -200, 0, 230]) expect(seabedY(CITY_WITH_BASE.lands, SHELF_BOUNDS.east - 1, z)).toBeCloseTo(floor, 5);
    for (const x of [150, 300, 470, 600, 750]) expect(seabedY(CITY_WITH_BASE.lands, x, SHELF_BOUNDS.south - 1)).toBeCloseTo(floor, 5);
    expect(Math.abs(BAY_BOUNDS.east - AIRPORT_ISLAND.east - AIRSPACE_MARGIN)).toBeLessThan(50);
  });

  it('leave the west of the bay as it was: no shore of theirs shapes the seabed at the old reefs, the pocket rooms or the mainland\'s shelf', () => {
    for (const isle of ISLA_LANDS) {
      for (const r of REEF_SITES) expect(off(isle, r.x, r.z), `${isle.name} / ${r.name}`).toBeGreaterThan(r.radius + LAND_REACH);
      for (const w of WRECKS) expect(off(isle, w.x, w.z)).toBeGreaterThan(LAND_REACH + 10);
      expect(off(isle, POCKET_ZONE.east, POCKET_ZONE.north)).toBeGreaterThan(LAND_REACH);
      expect(off(isle, POCKET_ZONE.east, POCKET_ZONE.south)).toBeGreaterThan(LAND_REACH);
    }
    // The same seabed with and without them, everywhere west of where the old plateau ended less a shelf's reach of Isla Larga.
    for (let x = -300; x <= ISLA_LARGA.west - LAND_REACH - 1; x += 13) for (let z = -560; z <= 230; z += 17) expect(seabedY(CITY_WITH_BASE.lands, x, z)).toBe(seabedY(CITY_WITH_BASE.lands.filter((l) => !ISLA_LANDS.includes(l)), x, z));
  });

  it('keep the debris field on the plateau\'s new edge and the gardens in open water', () => {
    expect(DEBRIS_SITE.x).toBe(SHELF_BOUNDS.east + 22);
    expect(PLANE.x).toBeLessThan(SHELF_BOUNDS.east);
    for (const isle of ISLA_LANDS) {
      expect(off(isle, PLANE.x, PLANE.z)).toBeGreaterThan(LAND_REACH);
      for (const g of GARDENS) expect(off(isle, g.x, g.z), `${isle.name} / garden ${Math.round(g.x)},${Math.round(g.z)}`).toBeGreaterThan(LAND_REACH);
    }
  });

  it('are on the map, each marked on its own ground where a boat lands', () => {
    const pois = mapPois(CITY_WITH_BASE);
    for (const [id, isle] of [['isla-larga', ISLA_LARGA], ['airport-island', AIRPORT_ISLAND]] as const) {
      const poi = pois.find((p) => p.id === id)!;
      expect(onLand(CITY_WITH_BASE, poi.x, poi.z)).toBe(true);
      expect(off(isle, poi.x, poi.z)).toBe(0);
    }
    expect(mapPois(CITY).some((p) => p.id === 'isla-larga' || p.id === 'airport-island')).toBe(false);
  });
});
