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
import { beachGround, carGround, coastWalls, inBay, nearestShore, onLandOrWall, seabedY, SEAWALL_THICKNESS, WATER_LEVEL } from '../../water';
import { coastGrid } from '../coast-grid';
import { miamiAtlanticShoreX, miamiBankY } from './bank';
import { MIAMI_CHANNEL, MIAMI_ORIGIN, MIAMI_SEA, MSL_NAVD88, miamiToLocal, miamiToWorld, navd88ToGameY } from './frame';
import { BRICKELL, BRICKELL_KEY, DOWNTOWN_MIAMI, MIAMI_BEACH, MIAMI_BEACH_SAND, MIAMI_HULLS, MIAMI_LANDS, miamiCentroid, miamiCoastReady, miamiDistance, provideMiamiCoast } from './lands';
import { COAST_PIECES } from './coast-data';
import { landCentroid } from './map-points';
import { MIAMI_SPOTS } from './map-points';

import { polygonDistance, polygonInside } from '../block';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;
/** The room's layout as it was before Miami. */
const without = { ...layout, lands: layout.lands.filter((l) => !l.zone) };

describe('real Miami (docs/MIAMI-ISLAND.md, MI1)', () => {
  it('maps the packet frame to the world by a plain shift: Ocean Drive and 5th at (4500, 4100), nothing rotated or scaled', () => {
    expect(MIAMI_ORIGIN).toEqual({ x: 4500, z: 4100 });
    expect(miamiToWorld(98.37, -673.52)).toEqual({ x: 4598.37, z: 3426.48 });
    expect(miamiToLocal(4598.37, 3426.48).x).toBeCloseTo(98.37, 9);
    // Mean sea level sits on the game's water.
    expect(navd88ToGameY(MSL_NAVD88)).toBeCloseTo(WATER_LEVEL, 9);
    expect(MIAMI_CHANNEL.south).toBe(MIAMI_SEA.north);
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
    expect(onLandOrWall(layout.lands, 4300, 3000)).toBe(true);
    expect(onLandOrWall(layout.lands, 3000, 3000)).toBe(false);
    // The sand slopes down into the Atlantic past its edge (the CUSP waterline: 4891.4 at z 3450).
    const wade = beachGround(layout.lands, 4896, 3450);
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

  it('measures to the real coast, not the lands\' boxes (Downtown\'s has an empty corner of bay 1,978 m from the spawn)', () => {
    for (const [x, z] of [[5.75, 36], [-800, 1700], [-2000, 1000], [1500, 1500], [-500, 3000], [4300, 3000], [3000, 3000], [-1200, 4684], [6000, 4000], [0, -500]] as const) {
      expect(miamiDistance(x, z)).toBeCloseTo(exact(x, z), 6);
    }
    expect(miamiDistance(5.75, 36)).toBeGreaterThan(2060);
  });

  it('stands in for the coast with each land\'s 8-sided hull until the rings load, never further out than the coast', () => {
    provideMiamiCoast(COAST_PIECES);
    expect(miamiCoastReady()).toBe(true);
    // Idempotent: the same rings stay.
    const ring = MIAMI_BEACH.outline;
    provideMiamiCoast(COAST_PIECES);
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
    for (const [x, z] of [[5.75, 36], [-800, 1700], [-2000, 1000], [1500, 1500], [-500, 3000], [4300, 3000], [3000, 3000], [0, -500]] as const) {
      expect(hullDistance(x, z)).toBeLessThanOrEqual(miamiDistance(x, z) + 1e-6);
    }
    expect(hullDistance(5.75, 36)).toBeGreaterThan(2000);
  });
});

describe('real Miami: the coast as ground (docs/MIAMI-ISLAND.md, MI3)', () => {
  const lands = layout.lands;
  /** The Miami land (x, z) is on, by name, or null in the water. */
  const on = (x: number, z: number): string | null => MIAMI_LANDS.find((l) => insideLand(l, x, z))?.name ?? null;

  it('puts the real places on land, the real water in the water, and the beach in the sand', () => {
    // Ocean Drive and 5th, on its inland side; Lummus Park, west of Ocean Drive and its lawn east of it (town, not beach).
    expect(on(4490, 4105)).toBe(MIAMI_BEACH.name);
    expect(on(4560, 3500)).toBe(MIAMI_BEACH.name);
    expect(on(4660, 3500)).toBe(MIAMI_BEACH.name);
    // Brickell Avenue and SE 8th Street (OSM), and further into Brickell.
    expect(on(-1390, 5077)).toBe(BRICKELL.name);
    expect(on(-2000, 5600)).toBe(BRICKELL.name);
    expect(on(-819, 4943)).toBe(BRICKELL_KEY.name);
    // Bayfront Park (OSM), and Downtown where CUSP's tile was cut off with a straight fake coast (filled to the walls).
    expect(on(-940, 4056)).toBe(DOWNTOWN_MIAMI.name);
    expect(on(-2500, 2300)).toBe(DOWNTOWN_MIAMI.name);
    expect(on(-3550, 6000)).toBe(BRICKELL.name);
    // The Atlantic off South Beach, the Miami River's mouth (between Downtown and Brickell), Biscayne Bay, Government Cut.
    for (const [x, z] of [[4950, 3400], [-1300, 4662], [-1500, 4615], [1500, 5800], [4200, 5200]] as const) {
      expect(on(x, z), `${x},${z}`).toBeNull();
      expect(carGround(lands, x, z).y, `${x},${z}`).toBeLessThan(WATER_LEVEL - 1);
    }
    // The river runs all the way to the sea's west wall.
    expect(on(-3599, 3350)).toBeNull();
    // The beach east of Lummus Park's dunes is sand, flat at street level.
    expect(on(4735, 3450)).toBe(MIAMI_BEACH_SAND.name);
    expect(carGround(lands, 4735, 3450)).toEqual({ y: 0, sand: true });
    expect(carGround(lands, 4600, 3450)).toEqual({ y: 0, sand: false });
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
      expect(walls[i], `${x},${z}`).toBe(water ? 1 : 0);
    }
    // Downtown runs out to the sea's north and west walls: no seawall along them.
    const dg = coastGrid(DOWNTOWN_MIAMI.outline!);
    const dw = coastWalls(lands, DOWNTOWN_MIAMI);
    for (let i = 0; i < dw.length; i++) if (dg.ax[i] === MIAMI_SEA.west && dg.bx[i] === MIAMI_SEA.west) expect(dw[i]).toBe(0);
  });

  it('shelves the seabed from the real coast, and lets swimmers climb out over a slanting seawall', () => {
    // Off Brickell's bay shore (x about -1202.7 at z 5913): the shelf at the wall's foot, then the bay's flats.
    const foot = seabedY(lands, -1202.7 + SEAWALL_THICKNESS + 0.5, 5913);
    expect(foot).toBeLessThan(WATER_LEVEL - 2);
    expect(foot).toBeGreaterThan(WATER_LEVEL - 3.5);
    expect(seabedY(lands, -1000, 5913)).toBeGreaterThan(WATER_LEVEL - 5);
    // Standing just inside the river's south bank (an edge running WNW): the shore's normal is the edge's own, out over the river.
    const stand = nearestShore(lands, -1500, 4649, 1.4)!;
    expect(stand.land).toBe(BRICKELL);
    expect(stand.distance).toBeLessThan(0);
    expect(Math.hypot(stand.nx, stand.nz)).toBeCloseTo(1, 9);
    expect(stand.nz).toBeLessThan(-0.9);
    expect(Math.abs(stand.nx)).toBeGreaterThan(0.2);
    expect(stand.side).toBe(0);
    // Swimming just off it, a metre out, facing it: the same wall, from the water.
    const swim = nearestShore(lands, -1500 + stand.nx, 4649 + stand.nz * 1.5, 1.4)!;
    expect(swim.distance).toBeGreaterThan(0);
    expect(swim.nx).toBeCloseTo(stand.nx, 9);
    // The beach has no wall to climb: none from the sand's edge.
    expect(nearestShore(lands, 4890, 3450, 1.4)).toBeNull();
    // The bank's Atlantic shelf starts at the sand's seaward edge (within a few metres between the bank's samples).
    for (let z = 1950; z <= 5250; z += 50) {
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
    expect(physics.standingAt(4300, 3000).feet ?? -99).toBeLessThan(-0.5);
    expect(physics.buildZone('miami')).toBe(true);
    expect(physics.buildZone('miami')).toBe(false);
    expect(physics.colliderCount).toBe(idle + physics.zoneBuilt('miami'));
    expect(physics.standingAt(4300, 3000).feet).toBeCloseTo(0, 2);
    for (const [x, z] of [[-1390, 5077], [-819, 4943], [-940, 4056], [4735, 3450], [-3550, 6000]] as const) expect(physics.standingAt(x, z).feet, `${x},${z}`).toBeCloseTo(0, 2);
    // Over the river: no ground.
    expect(physics.standingAt(-1300, 4662).feet ?? -99).toBeLessThan(-0.5);
    // A walker heading into the river from its south bank stops at the seawall.
    physics.addCharacter(1, -1500, 0, 4652);
    let at = { x: -1500, z: 4652 };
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
    const { MIAMI_HEROES } = await import('./heroes');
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
    for (const [x, z] of [[-1200, 4651], [-1500, 4618], [-1900, 4803], [-2449, 4200], [-3100, 3700]] as const) {
      expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(5.5);
      expect(depth(x, z), `${x}, ${z}`).toBeLessThan(7.5);
    }
    // Government Cut between South Pointe and Fisher Island, and the Main Channel along Dodge Island.
    for (const [x, z] of [[4400, 5324], [4200, 5233], [2600, 5150], [1800, 5135]] as const) expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(12);
    // The flats off it, and off the river's mouth: as before.
    for (const [x, z] of [[1000, 5500], [-600, 4300], [2000, 6000]] as const) {
      expect(depth(x, z), `${x}, ${z}`).toBeGreaterThan(2);
      expect(depth(x, z), `${x}, ${z}`).toBeLessThan(5);
    }
    // Everywhere in the bank's box (a coarse sweep): no deeper than the cut over the fall into the deep channel.
    for (let x = -3500; x < 5300; x += 97) {
      for (let z = 1400; z < 7500; z += 101) {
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
    const all = physics.zonePending('miami');
    expect(all).toBeGreaterThan(100);
    const at = [{ x: 4580, z: 3765 }];
    // Within the budget (one piece past it at most): a fraction of the whole.
    const spent = physics.fillZone('miami', at, 40);
    expect(spent).toBeGreaterThanOrEqual(40);
    expect(spent).toBeLessThan(200);
    expect(physics.zonePending('miami')).toBeLessThan(all);
    // The ground under the point came first: it's stood on.
    expect(physics.standingAt(at[0]!.x, at[0]!.z).feet).toBeCloseTo(0, 1);
    // Everything within `now` at once, whatever the budget.
    const before = physics.zonePending('miami');
    physics.fillZone('miami', at, 0, 1500);
    expect(physics.zonePending('miami')).toBeLessThan(before);
    while (physics.zonePending('miami')) physics.fillZone('miami', at, 500);
    // Whole: as many colliders as buildZone makes at once.
    const filled = physics.colliderCount;
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(idle);
    physics.buildZone('miami');
    expect(physics.colliderCount).toBe(filled);
    expect(physics.zonePending('miami')).toBe(0);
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
