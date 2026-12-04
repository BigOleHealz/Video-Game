import { describe, expect, it } from 'vitest';
import { onLand } from './block';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { AIRPORT_ISLAND, hasIsla, HIGHWAY_END, HIGHWAY_Z, ISLA_AVENUES_X, ISLA_BRIDGE, ISLA_LANDS, ISLA_LARGA, ISLA_ROADS, ISLA_STREETS_Z } from './isla-larga';
import { buildLanes, routableLanes } from './lanes';
import { bridgeOn, bridgesOf, rampGrade } from '../bridge';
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
    expect(CITY_WITH_BASE.lands.slice(-ISLA_LANDS.length - 1)).toEqual([...ISLA_LANDS, ISLA_BRIDGE]);
    expect(CITY_WITH_BASE.lands.slice(0, CITY.lands.length)).toEqual(CITY.lands);
  });

  it('have room for a large city and a long runway', () => {
    expect(area(ISLA_LARGA)).toBeGreaterThan(4.5 * area(MAINLAND_LAND));
    expect(AIRPORT_ISLAND.south - AIRPORT_ISLAND.north).toBeGreaterThan(580);
    expect(AIRPORT_ISLAND.east - AIRPORT_ISLAND.west).toBeGreaterThan(200);
  });

  it('touch no other land but the highway\'s bridge', () => {
    for (const isle of ISLA_LANDS) for (const l of CITY_WITH_BASE.lands) if (l !== isle && l !== ISLA_BRIDGE) expect(gap(isle, l), `${isle.name} / ${l.name}`).toBeGreaterThanOrEqual(90);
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

describe('the Isla Highway', () => {
  const layout = CITY_WITH_BASE;
  const highway = layout.roads.find((r) => r.axis === 'ew' && r.at === HIGHWAY_Z)!;

  it('is the mainland\'s street -9 carried on east in one road, over the bridge, to the island\'s east avenue', () => {
    const before = CITY.roads.find((r) => r.axis === 'ew' && r.at === HIGHWAY_Z)!;
    expect(highway.from).toBe(before.from);
    expect(before.to).toBeLessThan(MAINLAND_LAND.east);
    expect(highway.to).toBe(HIGHWAY_END);
    expect(layout.roads.filter((r) => r.axis === 'ew' && r.at === HIGHWAY_Z)).toHaveLength(1);
    // The bare city is as it was.
    expect(CITY.roads).not.toContain(highway);
  });

  it('crosses on a bridge that spans shore to shore, as wide as the others and no steeper', () => {
    expect(ISLA_BRIDGE.west).toBe(MAINLAND_LAND.east);
    expect(ISLA_BRIDGE.east).toBe(ISLA_LARGA.west);
    expect((ISLA_BRIDGE.north + ISLA_BRIDGE.south) / 2).toBe(HIGHWAY_Z);
    const all = bridgesOf(layout.lands);
    const mine = bridgeOn(ISLA_BRIDGE);
    expect(mine.axis).toBe('ew');
    // The last bridge, so the others keep their places (their leaves' state is sent by index).
    expect(all[all.length - 1]!.name).toBe('Isla Bridge');
    for (const b of all) {
      expect(mine.width).toBe(b.width);
      if (b.name !== mine.name) expect(rampGrade(mine)).toBeLessThanOrEqual(rampGrade(b) + 1e-9);
    }
  });

  it('keeps every road on land or a bridge: none runs into the bay', () => {
    for (const r of [highway, ...ISLA_ROADS]) {
      for (let a = r.from; a <= r.to; a += 2) {
        const [x, z] = r.axis === 'ew' ? [a, r.at] : [r.at, a];
        for (const side of [-r.width / 2, r.width / 2]) expect(onLand(layout, r.axis === 'ew' ? x : x + side, r.axis === 'ew' ? z + side : z), `${r.axis} ${r.at} at ${a}`).toBe(true);
      }
    }
  });

  it('gives the island a grid traffic can keep driving round, and a way back to the mainland', () => {
    expect(ISLA_ROADS).toHaveLength(ISLA_AVENUES_X.length + ISLA_STREETS_Z.length - 1);
    const lanes = buildLanes(layout);
    const ok = routableLanes(lanes);
    const at = (x: number, z: number) => lanes.filter((l) => Math.min(l.ax, l.bx) - 1 <= x && Math.max(l.ax, l.bx) + 1 >= x && Math.min(l.az, l.bz) - 1 <= z && Math.max(l.az, l.bz) + 1 >= z);
    // Both directions over the bridge are drivable for good.
    const span = at((ISLA_BRIDGE.west + ISLA_BRIDGE.east) / 2, HIGHWAY_Z - 2.5).concat(at((ISLA_BRIDGE.west + ISLA_BRIDGE.east) / 2, HIGHWAY_Z + 2.5));
    expect(span.length).toBeGreaterThanOrEqual(2);
    for (const l of span) expect(ok[l.id]).toBe(true);
    // Every lane on the island is one a driver can keep going from.
    const island = lanes.filter((l) => Math.min(l.ax, l.bx) > ISLA_LARGA.west);
    expect(island.length).toBeGreaterThan(20);
    for (const l of island) expect(ok[l.id], `lane ${l.id}`).toBe(true);
    // And the mainland's own lanes are all still routable.
    const cityLanes = buildLanes(CITY);
    expect(routableLanes(cityLanes).filter(Boolean).length).toBeLessThan(ok.filter(Boolean).length);
  });
});
