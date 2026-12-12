import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, DISTRICT_REACH, initPhysics, MAX_HEALTH, MessageType, MIAMI_DISTRICT_SLOTS, MIAMI_TEST_DISTRICT, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, withMiamiTestBlock, type RebuildMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const LAYOUT = withMiamiTestBlock(CITY_WITH_BASE);
/**
 * The test block's one district: the grid's canonical `south-beach` (F6 #1574; it was two districts of its own names
 * before). It is the Miami zone's (`room.miami.districts`), so it is built only while the zone is awake.
 */
const BLOCK = MIAMI_TEST_DISTRICT;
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
    const block = d.district(BLOCK)!;
    expect(block.slot).toBe(MIAMI_DISTRICT_SLOTS['south-beach']);
    const player = room.addPlayer();
    for (let i = 0; i < 10; i++) room.step();
    expect(d.built(BLOCK)).toBe(false);
    // Into Miami (its ground wakes first), then up to the block.
    place(room, player.id, block.west - DISTRICT_REACH - 200, block.north);
    // The Miami zone's ground fills in a share a tick (miami-zone.ts): let it finish, so the count below is only ours.
    settle(room);
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(false);
    // (Less the zone's own, which load and free per tile as the player moves round Miami: F4 #1572.)
    const physics = room.sim.physics;
    const ours = () => physics.colliderCount - physics.zoneBuilt('miami') - physics.zoneMeshCount('miami');
    const before = ours();
    place(room, player.id, block.west - DISTRICT_REACH + 50, block.north);
    room.step();
    expect(d.built(BLOCK)).toBe(true);
    expect(room.miami.districts.built).toBe(1);
    expect(ours()).toBeGreaterThan(before);
    // Back out of reach (still inside the Miami zone): it lingers, then goes.
    place(room, player.id, block.west - DISTRICT_REACH - 200, block.north);
    for (let i = 0; i < ticks(LINGER) - 5; i++) room.step();
    expect(d.built(BLOCK)).toBe(true);
    for (let i = 0; i < 10; i++) room.step();
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(false);
    expect(room.miami.districts.frees).toBe(1);
    // (The room's own Districts looks after districts outside Miami: this layout has none.)
    expect(room.districts.frees).toBe(0);
    expect(ours()).toBe(before);
    room.dispose();
  });

  it("is made and freed with the Miami zone: nothing while it sleeps, everything gone when it sleeps again", () => {
    // The district's own linger is ten minutes here: only the zone going to sleep can free it.
    const room = new Room(LAYOUT, { ...quiet, districtLingerSeconds: 600 });
    const d = room.sim.destruction;
    const block = d.district(BLOCK)!;
    const idle = room.sim.physics.colliderCount;
    const player = room.addPlayer();
    room.step();
    // The zone asleep: a blast on one of its buildings builds nothing and breaks nothing.
    const b = LAYOUT.buildings.find((x) => x.district === BLOCK && x.kind === 'storefront')!;
    expect(room.miami.active).toBe(false);
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    expect(d.built(BLOCK)).toBe(false);
    expect(d.order).toEqual([]);
    expect(room.sim.physics.colliderCount).toBe(idle);
    // A player beside it: the zone wakes and the district is built in the same tick; a blast breaks it.
    place(room, player.id, b.x, b.z + 60);
    room.step();
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(true);
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    room.step();
    const building = [...d.loadedBuildings()].find((x) => x.id === b.id)!;
    expect(building.index >>> 10).toBe(MIAMI_DISTRICT_SLOTS['south-beach']);
    expect(d.downIn(building)).toBeGreaterThan(0);
    // They leave Miami: past the district's reach it stays (its linger is long), until the zone itself sleeps.
    place(room, player.id, 0, 0);
    const sent: RebuildMessage[] = [];
    for (let i = 0; i < ticks(LINGER) - 5; i++) room.step();
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(true);
    for (let i = 0; i < 10; i++) {
      room.step();
      room.rebuilds.flush([player.id], (_id, m) => sent.push(m));
    }
    expect(room.miami.active).toBe(false);
    expect(d.built(BLOCK)).toBe(false);
    expect(room.miami.districts.built).toBe(0);
    expect(room.miami.districts.frees).toBe(1);
    expect(sent).toEqual([{ type: MessageType.Rebuild, buildings: [building.index] }]);
    expect(d.order).toEqual([]);
    expect(d.loadedChunks).toBe(d.chunks.length);
    expect(room.sim.physics.colliderCount).toBe(idle);
    expect(block.slot).toBe(1);
    room.dispose();
  });

  it('builds a district a blast reaches with nobody within its reach (the zone awake), and the hit reaches the players as usual', () => {
    const room = new Room(LAYOUT, quiet);
    const d = room.sim.destruction;
    const block = d.district(BLOCK)!;
    const player = room.addPlayer();
    // In Miami's zone, well out of the district's reach.
    place(room, player.id, block.west - DISTRICT_REACH - 200, block.north);
    expect(miamiDistance(block.west - DISTRICT_REACH - 200, block.north)).toBeLessThan(MIAMI_ZONE_REACH);
    room.step();
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(false);
    const b = LAYOUT.buildings.find((x) => x.district === BLOCK)!;
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    expect(d.built(BLOCK)).toBe(true);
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
    const b = LAYOUT.buildings.find((x) => x.district === BLOCK && x.kind === 'storefront')!;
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
    expect(d.built(BLOCK)).toBe(false);
    expect(sent).toEqual([{ type: MessageType.Rebuild, buildings: [building.index] }]);
    expect(d.order).toEqual([]);
    expect(room.takeChunks(watcher.id)).toEqual([]);
    const late = room.addPlayer();
    expect(room.takeChunks(late.id)).toEqual([]);
    room.dispose();
  });

  it('keeps a damaged district while a car stands in one of its ruins and the zone is awake; the zone asleep, it goes', () => {
    const room = new Room(LAYOUT, { ...quiet, carAt: { x: 0, z: 0, yaw: 0 } });
    const d = room.sim.destruction;
    const block = d.district(BLOCK)!;
    const player = room.addPlayer();
    const b = LAYOUT.buildings.find((x) => x.district === BLOCK && x.kind === 'storefront')!;
    // In Miami's zone but out of the district's reach, for as long as the district's linger and more.
    place(room, player.id, block.west - DISTRICT_REACH - 200, block.north);
    room.step();
    room.combat.blast(b.x, 1, b.z + b.d / 2 + 0.5, room.tick);
    expect(d.built(BLOCK)).toBe(true);
    const car = [...room.sim.vehicles.values()].find((v) => !v.police && Math.hypot(v.x, v.z) < 5)!;
    car.x = b.x;
    car.z = b.z;
    for (let i = 0; i < ticks(LINGER) + 40; i++) room.step();
    expect(room.miami.active).toBe(true);
    expect(d.built(BLOCK)).toBe(true);
    // The player leaves Miami: the zone sleeps, its ground goes, and the district with it whatever stands in it.
    place(room, player.id, 0, 0);
    for (let i = 0; i < ticks(LINGER) + 10; i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(d.built(BLOCK)).toBe(false);
    expect(d.order).toEqual([]);
    room.dispose();
  });
});
