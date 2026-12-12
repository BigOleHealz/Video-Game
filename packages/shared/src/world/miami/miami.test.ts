import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { buildingLadders } from '../building-ladders';
import { dockLadders } from '../dock-ladders';
import { groundPalmPoses, lawnRects, openGround, promenadeBenchPoses } from '../ground-zones';
import { buildLanes } from '../lanes';
import { mapPois, mapRoadGraph } from '../map';
import { buildSidewalks } from '../sidewalks';
import { beachPalmPoses, palmPoses, signalPoses } from '../trees';
import { onFarIsland } from '../block';
import { placeStart } from '../places';
import { insideLand } from '../block';
import { beachGround, carGround, coastWalls, GLADE_ANNEX, inBay, nearestShore, onLandOrWall, seabedY, SEAWALL_THICKNESS, WATER_LEVEL } from '../../water';
import { coastGrid } from '../coast-grid';
import { MIAMI_BANK_BOUNDS, miamiAtlanticShoreX, miamiBankY } from './bank';
import { MIAMI_CHANNEL, MIAMI_ORIGIN, MIAMI_RANGE, MIAMI_RANGE_SLACK, MIAMI_SEA, MIAMI_ZONE_REACH, MSL_NAVD88, miamiToLocal, miamiToWorld, navd88ToGameY } from './frame';
import { BRICKELL, BRICKELL_KEY, DOWNTOWN_MIAMI, MIAMI_BEACH, MIAMI_BEACH_SAND, MIAMI_HULLS, MIAMI_LANDS, miamiCentroid, miamiCoastReady, miamiDistance } from './lands';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { MIAMI_TILE } from './grid';
import { landCentroid } from './map-points';
import { MIAMI_SPOTS } from './map-points';

import { polygonDistance, polygonInside } from '../block';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;

/**
 * Every Miami spot in this file is written in packet-local metres (from Ocean Drive and 5th Street: x east, z south) and
 * placed by the frame, so the tests don't care where in the world Miami stands.
 */
const mx = (x: number): number => x + MIAMI_ORIGIN.x;
const mz = (z: number): number => z + MIAMI_ORIGIN.z;
const mi = (pts: readonly (readonly [number, number])[]): (readonly [number, number])[] => pts.map(([x, z]) => [mx(x), mz(z)] as const);
/** Spots off Miami: the mainland spawn, the channel, Sawgrass Island's north hammock, North Point's tip, the open sea north and east of Miami. */
const AROUND: readonly (readonly [number, number])[] = [[5.75, 36], [2000, -4000], [-300, -4500], [2030, -2680], [4800, -3003], [0, -12000], [6000, -8000]];
/** The room's layout as it was before Miami. */
const without = { ...layout, lands: layout.lands.filter((l) => !l.zone) };

describe('real Miami (docs/MIAMI-ISLAND.md, MI1)', () => {
  it('maps the packet frame to the world by a plain shift: Ocean Drive and 5th north of the original map, nothing rotated or scaled', () => {
    expect(MIAMI_ORIGIN).toEqual({ x: 4500, z: -8188 });
    expect(miamiToWorld(98.37, -673.52)).toEqual({ x: MIAMI_ORIGIN.x + 98.37, z: MIAMI_ORIGIN.z - 673.52 });
    expect(miamiToLocal(mx(98.37), mz(-673.52)).x).toBeCloseTo(98.37, 9);
    // Mean sea level sits on the game's water.
    expect(navd88ToGameY(MSL_NAVD88)).toBeCloseTo(WATER_LEVEL, 9);
    expect(MIAMI_CHANNEL.north).toBe(MIAMI_SEA.south);
  });

  it('appends its lands after every other land, all far, outlined and in the zone, so no other land moves', () => {
    expect(layout.lands.slice(-MIAMI_LANDS.length)).toEqual(MIAMI_LANDS);
    for (const l of MIAMI_LANDS) {
      expect(l.far && l.zone === 'miami' && !!l.outline && (l.kind === 'land' || l.kind === 'sand'), l.name).toBe(true);
      const ring = l.outline!;
      const [x, z] = ring.reduce(([a, b], [px, pz]) => [a + px / ring.length, b + pz / ring.length], [0, 0]);
      if (insideLand(l, x, z)) expect(onFarIsland(layout, x, z)).toBe(true);
    }
    expect(MIAMI_LANDS.filter((l) => l.kind === 'sand')).toEqual([MIAMI_BEACH_SAND]);
    // The map's whole view is still the city's and the base's.
    expect(layout.bounds.south).toBeLessThan(1000);
  });

  it("changes nothing the city works out from its lands: lawns, palms, benches, lanes, sidewalks, ladders, the map", () => {
    expect(openGround(layout)).toEqual(openGround(without));
    expect(lawnRects(layout)).toEqual(lawnRects(without));
    expect(groundPalmPoses(layout)).toEqual(groundPalmPoses(without));
    expect(promenadeBenchPoses(layout)).toEqual(promenadeBenchPoses(without));
    expect(palmPoses(layout)).toEqual(palmPoses(without));
    expect(beachPalmPoses(layout)).toEqual(beachPalmPoses(without));
    expect(signalPoses(layout)).toEqual(signalPoses(without));
    expect(buildLanes(layout)).toEqual(buildLanes(without));
    expect(buildSidewalks(layout)).toEqual(buildSidewalks(without));
    expect(dockLadders(layout.lands)).toEqual(dockLadders(without.lands));
    expect(buildingLadders(layout.lands)).toEqual(buildingLadders(without.lands));
    // The map adds Miami's own places (map.ts, MI3) and moves none of the city's.
    expect(mapPois(layout).filter((p) => !p.id.startsWith('miami-'))).toEqual(mapPois(without));
    expect(mapRoadGraph(layout)).toEqual(mapRoadGraph(without));
  });

  it('is ground to stand on and a beach to wade from, as the lands queries see it', () => {
    expect(onLandOrWall(layout.lands, mx(-200), mz(-1100))).toBe(true);
    expect(onLandOrWall(layout.lands, mx(-1500), mz(-1100))).toBe(false);
    // The sand slopes down into the Atlantic past its edge (the CUSP waterline: local x 391.4 at z -650).
    const wade = beachGround(layout.lands, mx(396), mz(-650));
    expect(wade).toBeDefined();
    expect(wade!).toBeLessThan(0);
    expect(wade!).toBeGreaterThan(-1);
    // ?at=miami starts on Miami Beach's ground, by Ocean Drive and 5th.
    const start = placeStart(layout, 'miami')!;
    expect(miamiDistance(start.x, start.z)).toBe(0);
    expect(carGround(layout.lands, start.x, start.z).y).toBe(0);
  });
});

describe('real Miami: how far it is (lands.ts miamiDistance)', () => {
  /** The plain answer: every land's polygon, every edge. */
  const exact = (x: number, z: number) => Math.min(...MIAMI_LANDS.map((l) => (polygonInside(l.outline!, x, z) ? 0 : polygonDistance(l.outline!, x, z))));

  it('measures to the real coast, not the lands\' boxes', () => {
    for (const [x, z] of [...AROUND, ...mi([[-200, -1100], [-1500, -1100], [-5700, 584], [-5200, -2000]])]) {
      expect(miamiDistance(x, z)).toBeCloseTo(exact(x, z), 6);
    }
  });

  it('stands north of the original map, further from every land of it than the client builds or the zone wakes', () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    // The mainland spawn is kilometres off.
    expect(miamiDistance(5.75, 36)).toBeGreaterThan(4500);
    // Every land that isn't Miami's (corners, edge middles and outline vertices): past the client's range and its slack,
    // so nobody on the original map builds, draws or wakes Miami.
    let nearest = Infinity;
    for (const l of without.lands) {
      const pts: (readonly [number, number])[] = l.outline ? [...l.outline] : [[l.west, l.north], [l.east, l.north], [(l.west + l.east) / 2, l.north]];
      for (const [x, z] of pts) nearest = Math.min(nearest, miamiDistance(x, z));
      // And all of it south of the Miami sea.
      expect(l.north, l.name).toBeGreaterThan(MIAMI_SEA.south);
    }
    expect(nearest).toBeGreaterThan(MIAMI_RANGE + MIAMI_RANGE_SLACK);
    expect(nearest).toBeGreaterThan(MIAMI_ZONE_REACH + 500);
    // The move's rule (tools/miami/py/reframe.py): whole Miami tiles from where the data was first laid (4500, 4100).
    expect(Math.abs((MIAMI_ORIGIN.x - 4500) % 256)).toBe(0);
    expect(Math.abs((MIAMI_ORIGIN.z - 4100) % 256)).toBe(0);
    // The channel is the glade annex's width and starts at its north wall.
    expect([MIAMI_CHANNEL.west, MIAMI_CHANNEL.east, MIAMI_CHANNEL.south]).toEqual([GLADE_ANNEX.west, GLADE_ANNEX.east, GLADE_ANNEX.north]);
  });

  it('stands in for the coast with each land\'s 8-sided hull until the rings load, never further out than the coast', () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    expect(miamiCoastReady()).toBe(true);
    // Idempotent: the same rings stay.
    const ring = MIAMI_BEACH.outline;
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    expect(MIAMI_BEACH.outline).toBe(ring);
    const area = (r: readonly (readonly [number, number])[]) => r.reduce((a, [x0, z0], i) => { const [x1, z1] = r[(i + 1) % r.length]!; return a + x0 * z1 - x1 * z0; }, 0);
    MIAMI_LANDS.forEach((l, i) => {
      const hull = MIAMI_HULLS[i]!;
      expect(hull.length).toBeGreaterThanOrEqual(3);
      expect(hull.length).toBeLessThanOrEqual(8);
      // The rings' winding, and the same box.
      expect(Math.sign(area(hull))).toBe(Math.sign(area(l.outline!)));
      expect(Math.min(...hull.map((p) => p[0]))).toBeCloseTo(l.west, 6);
      expect(Math.max(...hull.map((p) => p[1]))).toBeCloseTo(l.south, 6);
      // Every vertex of the ring inside (or on) its hull.
      for (const [x, z] of l.outline!) if (!polygonInside(hull, x, z)) expect(polygonDistance(hull, x, z)).toBeLessThan(0.01);
      // The table's centroid is the ring's.
      const c = miamiCentroid(l)!;
      const real = landCentroid({ ...l, name: `${l.name} copy` });
      expect(Math.hypot(c.x - real.x, c.z - real.z)).toBeLessThan(0.1);
    });
    // So a distance to the hulls (what the client measures before the rings come) never exceeds the coast's.
    const hullDistance = (x: number, z: number) => Math.min(...MIAMI_HULLS.map((h) => (polygonInside(h, x, z) ? 0 : polygonDistance(h, x, z))));
    for (const [x, z] of [...AROUND, ...mi([[-200, -1100], [-1500, -1100]])]) {
      expect(hullDistance(x, z)).toBeLessThanOrEqual(miamiDistance(x, z) + 1e-6);
    }
    expect(hullDistance(5.75, 36)).toBeGreaterThan(4500);
  });
});

describe('real Miami: the coast as ground (docs/MIAMI-ISLAND.md, MI3)', () => {
  const lands = layout.lands;
  /** The Miami land (x, z) is on, by name, or null in the water. */
  const on = (x: number, z: number): string | null => MIAMI_LANDS.find((l) => insideLand(l, x, z))?.name ?? null;

  it('puts the real places on land, the real water in the water, and the beach in the sand', () => {
    // Ocean Drive and 5th, on its inland side; Lummus Park, west of Ocean Drive and its lawn east of it (town, not beach).
    expect(on(mx(-10), mz(5))).toBe(MIAMI_BEACH.name);
    expect(on(mx(60), mz(-600))).toBe(MIAMI_BEACH.name);
    expect(on(mx(160), mz(-600))).toBe(MIAMI_BEACH.name);
    // Brickell Avenue and SE 8th Street (OSM), and further into Brickell.
    expect(on(mx(-5890), mz(977))).toBe(BRICKELL.name);
    expect(on(mx(-6500), mz(1500))).toBe(BRICKELL.name);
    expect(on(mx(-5319), mz(843))).toBe(BRICKELL_KEY.name);
    // Bayfront Park (OSM), and Downtown where CUSP's tile was cut off with a straight fake coast (filled to the walls).
    expect(on(mx(-5440), mz(-44))).toBe(DOWNTOWN_MIAMI.name);
    expect(on(mx(-7000), mz(-1800))).toBe(DOWNTOWN_MIAMI.name);
    expect(on(mx(-8050), mz(1900))).toBe(BRICKELL.name);
    // The Atlantic off South Beach, the Miami River's mouth (between Downtown and Brickell), Biscayne Bay, Government Cut.
    for (const [x, z] of mi([[450, -700], [-5800, 562], [-6000, 515], [-3000, 1700], [-300, 1100]])) {
      expect(on(x, z), `${x},${z}`).toBeNull();
      expect(carGround(lands, x, z).y, `${x},${z}`).toBeLessThan(WATER_LEVEL - 1);
    }
    // The river runs all the way to the sea's west wall.
    expect(on(mx(-8099), mz(-750))).toBeNull();
    // The beach east of Lummus Park's dunes is sand, flat at street level.
    expect(on(mx(235), mz(-650))).toBe(MIAMI_BEACH_SAND.name);
    expect(carGround(lands, mx(235), mz(-650))).toEqual({ y: 0, sand: true });
    expect(carGround(lands, mx(100), mz(-650))).toEqual({ y: 0, sand: false });
  });

  it("walls the town's coasts and leaves the beach open", () => {
    const walled = (l: (typeof MIAMI_LANDS)[number]) => coastWalls(lands, l).reduce((n, w) => n + w, 0);
    expect(walled(MIAMI_BEACH_SAND)).toBe(0);
    for (const l of MIAMI_LANDS.filter((k) => k.kind === 'land')) expect(walled(l), l.name).toBeGreaterThan(0);
    const g = coastGrid(MIAMI_BEACH.outline!);
    const walls = coastWalls(lands, MIAMI_BEACH);
    for (let i = 0; i < walls.length; i++) {
      // A metre out from each edge's middle: a wall exactly where that is water (the channel north of the Miami sea too).
      const [x, z] = [(g.ax[i]! + g.bx[i]!) / 2 + g.nxs[i]!, (g.az[i]! + g.bz[i]!) / 2 + g.nzs[i]!];
      const water = on(x, z) === null && inBay(x, z);
      // (But where a crossing lands: the MacArthur's road comes down onto it at Fifth Street, crossings.ts.)
      const gap = MIAMI_BEACH.seawallGaps?.get(i);
      expect(walls[i], `${x},${z}`).toBe(water ? (gap ?? 1) : 0);
    }
    // Downtown runs out to the sea's north and west walls: no seawall along them.
    const dg = coastGrid(DOWNTOWN_MIAMI.outline!);
    const dw = coastWalls(lands, DOWNTOWN_MIAMI);
    for (let i = 0; i < dw.length; i++) if (dg.ax[i] === MIAMI_SEA.west && dg.bx[i] === MIAMI_SEA.west) expect(dw[i]).toBe(0);
  });

  it('shelves the seabed from the real coast, and lets swimmers climb out over a slanting seawall', () => {
    // Off Brickell's bay shore (local x about -5702.7 at z 1813): the shelf at the wall's foot, then the bay's flats.
    const foot = seabedY(lands, mx(-5702.7) + SEAWALL_THICKNESS + 0.5, mz(1813));
    expect(foot).toBeLessThan(WATER_LEVEL - 2);
    expect(foot).toBeGreaterThan(WATER_LEVEL - 3.5);
    expect(seabedY(lands, mx(-5500), mz(1813))).toBeGreaterThan(WATER_LEVEL - 5);
    // Standing just inside the river's south bank (an edge running WNW): the shore's normal is the edge's own, out over the river.
    const stand = nearestShore(lands, mx(-6000), mz(549), 1.4)!;
    expect(stand.land).toBe(BRICKELL);
    expect(stand.distance).toBeLessThan(0);
    expect(Math.hypot(stand.nx, stand.nz)).toBeCloseTo(1, 9);
    expect(stand.nz).toBeLessThan(-0.9);
    expect(Math.abs(stand.nx)).toBeGreaterThan(0.2);
    expect(stand.side).toBe(0);
    // Swimming just off it, a metre out, facing it: the same wall, from the water.
    const swim = nearestShore(lands, mx(-6000) + stand.nx, mz(549) + stand.nz * 1.5, 1.4)!;
    expect(swim.distance).toBeGreaterThan(0);
    expect(swim.nx).toBeCloseTo(stand.nx, 9);
    // The beach has no wall to climb: none from the sand's edge.
    expect(nearestShore(lands, mx(390), mz(-650), 1.4)).toBeNull();
    // The bank's Atlantic shelf starts at the sand's seaward edge (within a few metres between the bank's samples).
    for (let z = mz(-2150); z <= mz(1150); z += 50) {
      let edge = MIAMI_BEACH_SAND.west;
      for (let x = MIAMI_BEACH_SAND.west; x <= MIAMI_BEACH_SAND.east + 1; x += 0.5) if (insideLand(MIAMI_BEACH_SAND, x, z)) edge = x;
      expect(Math.abs(miamiAtlanticShoreX(z) - edge), `z ${z}`).toBeLessThan(12);
    }
  });

  it("builds the coast's colliders only on demand, stands people on it, walls it, and frees every one of them", () => {
    const physics = new PhysicsWorld(layout);
    const idle = physics.colliderCount;
    expect(physics.zones).toEqual(['miami']);
    expect(physics.zoneBuilt('miami')).toBe(0);
    // Without the zone, nothing to stand on in Miami.
    expect(physics.standingAt(mx(-200), mz(-1100)).feet ?? -99).toBeLessThan(-0.5);
    expect(physics.buildZone('miami')).toBe(true);
    expect(physics.buildZone('miami')).toBe(false);
    expect(physics.colliderCount).toBe(idle + physics.zoneBuilt('miami'));
    expect(physics.standingAt(mx(-200), mz(-1100)).feet).toBeCloseTo(0, 2);
    for (const [x, z] of mi([[-5890, 977], [-5319, 843], [-5440, -44], [235, -650], [-8050, 1900]])) expect(physics.standingAt(x, z).feet, `${x},${z}`).toBeCloseTo(0, 2);
    // Over the river: no ground.
    expect(physics.standingAt(mx(-5800), mz(562)).feet ?? -99).toBeLessThan(-0.5);
    // A walker heading into the river from its south bank stops at the seawall.
    physics.addCharacter(1, mx(-6000), 0, mz(552));
    let at = { x: mx(-6000), z: mz(552) };
    for (let i = 0; i < 40; i++) at = physics.moveCharacter(1, 0, -0.2);
    expect(insideLand(BRICKELL, at.x, at.z)).toBe(true);
    physics.removeCharacter(1);
    expect(physics.freeZone('miami')).toBe(true);
    expect(physics.colliderCount).toBe(idle);
    expect(physics.freeZone('miami')).toBe(false);
    // The same layout without Miami has exactly the colliders an idle zone leaves.
    const before = new PhysicsWorld(without);
    expect(before.colliderCount).toBe(idle);
    physics.dispose();
    before.dispose();
  });
});

describe('Miami hero places (MI5)', () => {
  it('drops a player across Ocean Drive from each hero hotel with a place, facing it', async () => {
    const { MIAMI_HEROES } = await import('./hero-list');
    for (const h of MIAMI_HEROES.filter((x) => x.place)) {
      const start = placeStart(layout, h.place!);
      expect(start, h.place).not.toBeNull();
      expect(start!.sea, h.place).toBe(false);
      expect(miamiDistance(start!.x, start!.z), h.place).toBe(0);
    }
  });
});
describe('real Miami: the dredged channels (bank.ts CHANNELS)', () => {
  const depth = (x: number, z: number) => WATER_LEVEL - seabedY(layout.lands, x, z);

  it('runs the Miami River at about 6 m, Government Cut at about 13 m, and leaves the bay flats at 3 to 4 m', () => {
    // The river mid-stream: at its mouth, by the Brickell bank, and up past the bends.
    for (const [x, z] of mi([[-5700, 551], [-6000, 518], [-6400, 703], [-6949, 100], [-7600, -400]])) {
      expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(5.5);
      expect(depth(x, z), `${x}, ${z}`).toBeLessThan(7.5);
    }
    // Government Cut between South Pointe and Fisher Island, and the Main Channel along Dodge Island.
    for (const [x, z] of mi([[-100, 1224], [-300, 1133], [-1900, 1050], [-2700, 1035]])) expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(12);
    // The flats off it, and off the river's mouth: as before.
    for (const [x, z] of mi([[-3500, 1400], [-5100, 200], [-2500, 1900]])) {
      expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(2);
      expect(depth(x, z), `${x}, ${z}`).toBeLessThan(5);
    }
    // Everywhere in the bank's box (a coarse sweep): no deeper than the cut over the fall into the deep channel.
    for (let x = MIAMI_BANK_BOUNDS.west + 100; x < MIAMI_BANK_BOUNDS.east; x += 97) {
      for (let z = MIAMI_BANK_BOUNDS.north; z < MIAMI_BANK_BOUNDS.south; z += 101) {
        const y = miamiBankY(x, z);
        expect(y).toBeGreaterThanOrEqual(WATER_LEVEL - 13 - 70 - 1e-9);
      }
    }
  });
});

describe('real Miami: its zone made a share at a time (Physics.openZone, fillZone)', () => {
  it('opens with nothing made, then makes its ground and seawalls nearest first, within the budget, all within `now` at once', () => {
    const physics = new PhysicsWorld(layout);
    const idle = physics.colliderCount;
    expect(physics.openZone('miami')).toBe(true);
    expect(physics.openZone('miami')).toBe(false);
    expect(physics.colliderCount).toBe(idle);
    // Nothing is wanted until a fill names its points.
    expect(physics.zonePending('miami')).toBe(0);
    const at = [{ x: mx(80), z: mz(-335) }];
    // Within the budget (a piece that would overrun it waits, unless it's the first): a fraction of the tiles in reach.
    const spent = physics.fillZone('miami', at, 40, 0, 600);
    expect(spent).toBeGreaterThan(0);
    expect(spent).toBeLessThan(120);
    const inReach = physics.zonePending('miami');
    expect(inReach).toBeGreaterThan(5);
    const tiles = physics.zoneTiles('miami');
    expect(tiles.loaded).toBeGreaterThan(2);
    expect(tiles.loaded).toBeLessThan(tiles.total / 4);
    // The ground under the point came first: it's stood on.
    expect(physics.standingAt(at[0]!.x, at[0]!.z).feet).toBeCloseTo(0, 1);
    // Everything within `now` at once, whatever the budget.
    physics.fillZone('miami', at, 0, 300, 600);
    expect(physics.zonePending('miami')).toBeLessThan(inReach);
    while (physics.zonePending('miami')) physics.fillZone('miami', at, 500, 0, 600);
    expect(physics.zoneTiles('miami').loaded).toBe(tiles.loaded);
    // Whole (no reach): as many colliders as buildZone makes at once.
    while (physics.fillZone('miami', at, 500) || physics.zonePending('miami'));
    expect(physics.zoneTiles('miami').loaded).toBe(tiles.total);
    const filled = physics.colliderCount;
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(idle);
    physics.buildZone('miami');
    expect(physics.colliderCount).toBe(filled);
    expect(physics.zonePending('miami')).toBe(0);
    physics.dispose();
  });

  it('cuts its ground along the 256 m tiles with no crack on a tile edge (F4 #1572)', () => {
    const physics = new PhysicsWorld(layout);
    physics.buildZone('miami');
    // Along every tile edge across Miami Beach and Brickell, a point every 7 m: wherever it's well inside a Miami land
    // (a metre or more from its coast), it's stood on at street level, as it was when each land was one mesh.
    let checked = 0;
    for (const land of layout.lands.filter((l) => l.zone === 'miami' && l.outline)) {
      for (let x = Math.ceil(land.west / MIAMI_TILE) * MIAMI_TILE; x <= land.east; x += MIAMI_TILE) {
        for (let z = land.north; z <= land.south; z += 7) {
          if (!polygonInside(land.outline!, x, z) || Math.abs(polygonDistance(land.outline!, x, z)) < 1) continue;
          expect(physics.standingAt(x, z).feet, `x edge ${x},${z}`).toBeCloseTo(0, 2);
          checked++;
        }
      }
      for (let z = Math.ceil(land.north / MIAMI_TILE) * MIAMI_TILE; z <= land.south; z += MIAMI_TILE) {
        for (let x = land.west; x <= land.east; x += 7) {
          if (!polygonInside(land.outline!, x, z) || Math.abs(polygonDistance(land.outline!, x, z)) < 1) continue;
          expect(physics.standingAt(x, z).feet, `z edge ${x},${z}`).toBeCloseTo(0, 2);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
    physics.dispose();
  });
});

describe('real Miami on the map (docs/MIAMI-ISLAND.md, MI3)', () => {
  const pois = mapPois(layout).filter((p) => p.id.startsWith('miami-'));

  it('marks its districts, parks and islands by their real names, once each', () => {
    const names = pois.map((p) => p.name).sort();
    expect(names).toEqual(
      ['Bayfront Park', 'Brickell', 'Brickell Key', 'Downtown Miami', 'Fisher Island', 'Lummus Park', 'Miami River', 'Ocean Drive', 'PortMiami', 'South Beach', 'Venetian Islands', 'Watson Island'].sort(),
    );
    expect(new Set(mapPois(layout).map((p) => p.id)).size).toBe(mapPois(layout).length);
  });

  it('puts every one of them on Miami land, the islands on their own', () => {
    for (const p of pois) expect(MIAMI_LANDS.some((l) => insideLand(l, p.x, p.z)), p.id).toBe(true);
    const on = (id: string, name: string) => expect(insideLand(MIAMI_LANDS.find((l) => l.name === name)!, pois.find((p) => p.id === id)!.x, pois.find((p) => p.id === id)!.z), id).toBe(true);
    on('miami-port', 'Dodge Island');
    on('miami-fisher-island', 'Fisher Island');
    on('miami-venetian-islands', 'Di Lido Island');
    on('miami-watson-island', 'Watson Island');
    on('miami-brickell-key', BRICKELL_KEY.name);
    on('miami-brickell', BRICKELL.name);
    on('miami-downtown', DOWNTOWN_MIAMI.name);
    on('miami-bayfront-park', DOWNTOWN_MIAMI.name);
    on('miami-lummus-park', MIAMI_BEACH.name);
  });

  it('marks the places the ?at= starts use at the same spots', () => {
    for (const [id, at] of [['ocean-drive', MIAMI_SPOTS.oceanDrive], ['lummus-park', MIAMI_SPOTS.lummusPark], ['south-beach', MIAMI_SPOTS.southBeach]] as const) {
      const s = placeStart(layout, id)!;
      expect(Math.hypot(s.x - at.x, s.z - at.z), id).toBeLessThan(2);
    }
  });

  it('leaves Miami off a layout without it', () => {
    expect(mapPois(without).some((p) => p.id.startsWith('miami-'))).toBe(false);
  });
});
