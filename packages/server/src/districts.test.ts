import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, DISTRICT_REACH, initPhysics, MAX_HEALTH, MessageType, MIAMI_TEST_DISTRICTS, TICK_DT, withMiamiTestBlock, type RebuildMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const LAYOUT = withMiamiTestBlock(CITY_WITH_BASE);
const [NORTH, SOUTH] = Object.keys(MIAMI_TEST_DISTRICTS) as [string, string];
const LINGER = 2;
const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: LINGER, districtLingerSeconds: LINGER, rebuildAfter: 1e9 } as const;
const ticks = (seconds: number) => Math.round(seconds / TICK_DT);

/** Puts a player at (x, z) on foot. */
function place(room: Room, id: number, x: number, z: number): void {
  room.sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
}

/** Steps until the room's collider count has held for a second (the Miami zone's fill done), at most a minute. */
function settle(room: Room): void {
  let last = -1;
  let held = 0;
  for (let i = 0; i < 1800 && held < 30; i++) {
    room.step();
    const n = room.sim.physics.colliderCount;
    held = n === last ? held + 1 : 0;
    last = n;
  }
}

describe('lazy destruction districts in a room (MI2)', () => {
  it('builds a district when a player comes near, and frees it, collision and all, once they leave', () => {
    const room = new Room(LAYOUT, quiet);
    const d = room.sim.destruction;
    const north = d.district(NORTH)!;
    const player = room.addPlayer();
    for (let i = 0; i < 10; i++) room.step();
    expect(d.built(NORTH)).toBe(false);
    expect(d.built(SOUTH)).toBe(false);
    // Into Miami (its ground wakes first), then up to the block.
    place(room, player.id, north.west - DISTRICT_REACH - 200, north.north);
    // The Miami zone's ground fills in a share a tick (miami-zone.ts): let it finish, so the count below is only ours.
    settle(room);
    expect(d.built(NORTH)).toBe(false);
    // (Less the zone's own, which load and free per tile as the player moves round Miami: F4 #1572.)
    const physics = room.sim.physics;
    const ours = () => physics.colliderCount - physics.zoneBuilt('miami') - physics.zoneMeshCount('miami');
    const before = ours();
    place(room, player.id, north.west - DISTRICT_REACH + 50, north.north);
    room.step();
    expect(d.built(NORTH)).toBe(true);
    expect(ours()).toBeGreaterThan(before);
    // Back out of reach (still inside the Miami zone): it lingers, then goes.
    place(room, player.id, north.west - DISTRICT_REACH - 200, north.north);
    for (let i = 0; i < ticks(LINGER) - 5; i++) room.step();
    expect(d.built(NORTH)).toBe(true);
    for (let i = 0; i < 10; i++) room.step();
    expect(d.built(NORTH)).toBe(false);
    expect(room.districts.frees).toBe(1);
    expect(ours()).toBe(before);
    room.dispose();
  });

  it('builds a district a blast reaches with nobody near, and the hit reaches the players as usual', () => {
    const room = new Room(LAYOUT, quiet);
    const d = room.sim.destruction;
    const player = room.addPlayer();
    room.step();
    const b = LAYOUT.buildings.find((x) => x.district === SOUTH)!;
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    expect(d.built(SOUTH)).toBe(true);
    room.step();
    const sent = room.takeChunks(player.id);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((id) => d.buildingOf(id).id === b.id)).toBe(true);
    room.dispose();
  });

  it('stands its damage up when everyone has left, tells everyone, and a newcomer hears of nothing', () => {
    const room = new Room(LAYOUT, quiet);
    const d = room.sim.destruction;
    const watcher = room.addPlayer();
    const b = LAYOUT.buildings.find((x) => x.district === NORTH && x.kind === 'storefront')!;
    place(room, watcher.id, b.x, b.z + 60);
    room.step();
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    room.step();
    const building = [...d.loadedBuildings()].find((x) => x.id === b.id)!;
    const down = d.downIn(building);
    expect(down).toBeGreaterThan(0);
    expect(room.takeChunks(watcher.id).length).toBe(down);
    // They go home, far from Miami. A long rebuild timer: only the district's emptying stands it up.
    place(room, watcher.id, 0, 0);
    const sent: RebuildMessage[] = [];
    for (let i = 0; i < ticks(LINGER) + 40; i++) {
      room.step();
      room.rebuilds.flush([watcher.id], (_id, m) => sent.push(m));
    }
    expect(d.built(NORTH)).toBe(false);
    expect(sent).toEqual([{ type: MessageType.Rebuild, buildings: [building.index] }]);
    expect(d.order).toEqual([]);
    expect(room.takeChunks(watcher.id)).toEqual([]);
    const late = room.addPlayer();
    expect(room.takeChunks(late.id)).toEqual([]);
    room.dispose();
  });

  it('keeps a damaged district while a car stands in one of its ruins', () => {
    const room = new Room(LAYOUT, { ...quiet, carAt: { x: 0, z: 0, yaw: 0 } });
    const d = room.sim.destruction;
    const player = room.addPlayer();
    const b = LAYOUT.buildings.find((x) => x.district === NORTH && x.kind === 'storefront')!;
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    const car = [...room.sim.vehicles.values()].find((v) => !v.police && Math.hypot(v.x, v.z) < 5)!;
    car.x = b.x;
    car.z = b.z;
    place(room, player.id, 0, 0);
    for (let i = 0; i < ticks(LINGER) + 40; i++) room.step();
    expect(d.built(NORTH)).toBe(true);
    room.dispose();
  });
});
