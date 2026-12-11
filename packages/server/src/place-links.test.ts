import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, onBoardwalk, isSwimming, MoveMode, PLACES, placeStart, POCKET_ZONE, WATER_LEVEL } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('place links (?at=)', () => {
  let room: Room;
  beforeAll(() => {
    room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
  });

  it('starts every named place on safe ground or a deck, clear of every solid, swimming only at sea spots', async () => {
    const layout = room.sim.layout;
    for (const spec of PLACES) {
      const want = placeStart(layout, spec.id);
      expect(want, spec.id).not.toBeNull();
      await room.prepareStart(spec.id);
      const got = room.startAt(spec.id);
      expect(got, spec.id).not.toBeNull();
      // At the place itself (no hunting round for a clear spot), facing the way the place says.
      expect(Math.hypot(got!.x - want!.x, got!.z - want!.z), spec.id).toBeLessThan(0.01);
      expect(got!.yaw, spec.id).toBeCloseTo(want!.yaw, 6);
      expect(got!.sea, spec.id).toBe(spec.sea === true);
      if (!got!.sea) {
        // On the ground, a deck or a mound: never under the water's surface by more than a wade, nor up on a roof.
        expect(got!.y, spec.id).toBeGreaterThan(WATER_LEVEL - 0.5);
        expect(got!.y, spec.id).toBeLessThan(8);
        expect(room.sim.physics.standingAt(got!.x, got!.z).clear, spec.id).toBe(true);
        // Not inside a building's footprint.
        for (const b of layout.buildings) {
          const inside = Math.abs(got!.x - b.x) < b.w / 2 && Math.abs(got!.z - b.z) < b.d / 2;
          expect(inside, `${spec.id} in ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('names each place once, by an id a link can carry', () => {
    const ids = PLACES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
    for (const id of ['sawgrass', 'airboat', 'gators', 'boardwalk', 'hammock', 'camp', 'palazzo', 'casa-luma', 'casino', 'bank', 'marina', 'shipwreck', 'military', 'north-point', 'palm-cay', 'mangrove-key', 'turtle-rocks', 'whales']) expect(ids).toContain(id);
  });

  it('puts the sawgrass link on the ranger station mound and the boardwalk link out on the boardwalk', () => {
    const mound = room.startAt('sawgrass')!;
    expect(Math.hypot(mound.x - 1810, mound.z + 1070)).toBeLessThan(10);
    expect(mound.y).toBeGreaterThan(2);
    const walk = room.startAt('boardwalk')!;
    expect(onBoardwalk(walk.x, walk.z)).toBe(true);
    expect(walk.y).toBeGreaterThan(WATER_LEVEL);
  });

  it('refuses unknown places and spots off the map or inside the pocket rooms\' fence', () => {
    expect(room.startAt('nowhere')).toBeNull();
    expect(room.startAt('list')).toBeNull();
    expect(room.startAt('')).toBeNull();
    expect(room.startAt('99999,0')).toBeNull();
    // (On the Northgate backdrop, north of the bay and west of the channel to Miami.)
    expect(room.startAt('0,-3000')).toBeNull();
    expect(room.startAt(`${(POCKET_ZONE.west + POCKET_ZONE.east) / 2},${(POCKET_ZONE.north + POCKET_ZONE.south) / 2}`)).toBeNull();
    expect(room.startAt('1,2,3,4')).toBeNull();
    expect(room.startAt('1e3,2')).toBeNull();
    expect(room.startAt('Sawgrass')).toBeNull();
  });

  it('starts a coordinate link on top of what stands there, never inside it', () => {
    // The bank's middle: up on its roof, not in its walls or its rooms.
    const bank = room.sim.layout.buildings.find((b) => b.id === 'bank')!;
    const roof = room.startAt(`${bank.x},${bank.z},1.5`)!;
    expect(roof.y).toBeGreaterThan(bank.h - 1);
    expect(roof.yaw).toBeCloseTo(1.5);
    // Open water: swimming at the surface.
    expect(room.startAt('-60,-640')!.sea).toBe(true);
    // Plain street: on the ground where asked.
    const street = room.startAt('6.5,30')!;
    expect(street).toMatchObject({ x: 6.5, z: 30, sea: false });
    expect(street.y).toBeCloseTo(0, 1);
  });

  it('adds the player where the link says: on foot on the mound, swimming over the wreck', () => {
    const r = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    const walker = r.addPlayer(r.startAt('sawgrass')!).id;
    const w = r.sim.players.get(walker)!;
    expect(w.y).toBeGreaterThan(2);
    expect(w.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
    const diver = r.addPlayer(r.startAt('shipwreck')!).id;
    const d = r.sim.players.get(diver)!;
    expect(isSwimming(d)).toBe(true);
    // A few seconds on, both are still where they started (nobody falls through the deck or the mound).
    for (let k = 0; k < 90; k++) r.step();
    expect(r.state(walker)!.y).toBeGreaterThan(2);
    expect(Math.hypot(r.state(walker)!.x - 1806, r.state(walker)!.z + 1066)).toBeLessThan(1);
    r.dispose();
  });
});
