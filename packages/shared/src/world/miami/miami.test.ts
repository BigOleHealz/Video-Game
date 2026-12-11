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
import { beachGround, onLandOrWall, WATER_LEVEL } from '../../water';
import { MIAMI_CHANNEL, MIAMI_ORIGIN, MIAMI_SEA, MSL_NAVD88, miamiToLocal, miamiToWorld, navd88ToGameY } from './frame';
import { MIAMI_BEACH, MIAMI_BEACH_SAND, MIAMI_LANDS, miamiDistance } from './lands';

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

  it('appends its lands after every other land, all far and in the zone, so no other land moves', () => {
    expect(layout.lands.slice(-MIAMI_LANDS.length)).toEqual(MIAMI_LANDS);
    for (const l of MIAMI_LANDS) {
      expect(l.far && l.zone === 'miami' && !l.outline, l.name).toBe(true);
      expect(onFarIsland(layout, (l.west + l.east) / 2, (l.north + l.south) / 2)).toBe(true);
    }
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
    expect(mapPois(layout)).toEqual(mapPois(without));
    expect(mapRoadGraph(layout)).toEqual(mapRoadGraph(without));
  });

  it('is ground to stand on and a beach to wade from, as the lands queries see it', () => {
    expect(onLandOrWall(layout.lands, (MIAMI_BEACH.west + MIAMI_BEACH.east) / 2, 3000)).toBe(true);
    expect(onLandOrWall(layout.lands, 3000, 3000)).toBe(false);
    // The sand slopes down into the Atlantic past its edge.
    const wade = beachGround(layout.lands, MIAMI_BEACH_SAND.east + 8, 3000);
    expect(wade).toBeDefined();
    expect(wade!).toBeLessThan(0);
    // ?at=miami starts on the sand.
    const start = placeStart(layout, 'miami')!;
    expect(start.x).toBeGreaterThan(MIAMI_BEACH_SAND.west);
    expect(start.x).toBeLessThan(MIAMI_BEACH_SAND.east);
    expect(miamiDistance(start.x, start.z)).toBe(0);
  });

  it('builds its colliders only on demand, and frees every one of them', () => {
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
