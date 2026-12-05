import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, decode, encode, initPhysics, MAX_HEALTH, MessageType, MoveMode, onLandOrWall, PALM_CAY, REEF, seabedY, startSwimming, SWIM_DRAFT, TREASURE_ACTIVE, TREASURE_RESPAWN_TICKS, TREASURE_VALUES, TREASURE_VIEW, treasureSpots, TreasureKind, WATER_LEVEL, insideWreck, wreckFloorY, WRECK_TREASURE_ACTIVE, WRECK_TREASURE_SPOTS, DEEP_WRECK_SITE } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A diver treading water over the reef. */
function diver() {
  const room = new Room(CITY, { police: false, traffic: 0, peds: 0, cruisers: false });
  const p = room.addPlayer();
  room.sim.setPlayer(p.id, { x: REEF.x, y: 0, z: REEF.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const me = room.sim.players.get(p.id)!;
  startSwimming(me, REEF.x, REEF.z);
  room.step();
  return { room, p, me };
}

/** The caches on the reef (the wreck's lies far off on the deep floor). */
const reef = (room: Room) => room.treasure.list().filter((t) => Math.hypot(t.x - REEF.x, t.z - REEF.z) < 40);
const inWreck = (room: Room) => room.treasure.list().filter((t) => Math.hypot(t.x - DEEP_WRECK_SITE.x, t.z - DEEP_WRECK_SITE.z) < DEEP_WRECK_SITE.radius);

/** Puts the diver's body (lying flat: feet plus SWIM_DRAFT) at (x, y, z). */
function swimTo(me: { x: number; y: number; z: number; mode?: number }, x: number, y: number, z: number) {
  Object.assign(me, { x, y: y - SWIM_DRAFT, z, mode: MoveMode.Swim });
}

describe('reef treasure', () => {
  it('uses the existing nearby snapshot and cash award for the dry Sunbreak cache', () => {
    const layout = {
      ...CITY,
      lands: [PALM_CAY.land],
      dryCaches: [PALM_CAY.cache!],
      spawn: { x: PALM_CAY.cache!.x + 4, z: PALM_CAY.cache!.z, yaw: 0 },
    };
    const room = new Room(layout, { police: false, traffic: 0, peds: 0, cruisers: false });
    const player = room.addPlayer();
    const site = PALM_CAY.cache!;
    const cache = room.treasuresFor(player.id).find((t) => t.x === site.x && t.z === site.z);
    expect(cache).toMatchObject(site);
    room.sim.setPlayer(player.id, { x: site.x + 3, y: site.y - 0.7, z: site.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    room.treasure.step(1);
    expect(room.economy.cash(player.id)).toBe(0);
    room.sim.setPlayer(player.id, { x: site.x, y: site.y - 0.7, z: site.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    room.treasure.step(2);
    expect(room.economy.cash(player.id)).toBe(TREASURE_VALUES[TreasureKind.Coins]);
    expect(room.treasure.list().some((t) => t.id === cache!.id)).toBe(false);
    room.sim.setPlayer(player.id, { x: site.x + 3, y: site.y - 0.7, z: site.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    room.treasure.step(2 + TREASURE_RESPAWN_TICKS);
    expect(room.treasure.list().some((t) => t.x === site.x && t.z === site.z)).toBe(true);
    room.dispose();
  });
  it('lies on the reef bottom, under water and clear of the quay', () => {
    const spots = treasureSpots(CITY.lands);
    expect(spots).toHaveLength(16);
    for (const s of spots) {
      expect(onLandOrWall(CITY.lands, s.x, s.z)).toBe(false);
      expect(s.y).toBeLessThan(WATER_LEVEL - 2.5);
      expect(s.y).toBeCloseTo(seabedY(CITY.lands, s.x, s.z) + 0.12, 5);
    }
    const { room } = diver();
    expect(reef(room)).toHaveLength(TREASURE_ACTIVE);
    expect(new Set(reef(room).map((t) => `${t.x},${t.z}`)).size).toBe(TREASURE_ACTIVE);
  });

  it('pays a diver who swims down to a cache, and puts another out later somewhere free', () => {
    const { room, p, me } = diver();
    const [cache] = reef(room);
    // Hovering above it at the surface: too far.
    swimTo(me, cache!.x, WATER_LEVEL - 0.5, cache!.z);
    room.step();
    expect(room.economy.cash(p.id)).toBe(0);
    swimTo(me, cache!.x + 0.6, cache!.y + 0.8, cache!.z);
    room.step();
    expect(room.economy.cash(p.id)).toBe(TREASURE_VALUES[cache!.kind]);
    expect(reef(room)).toHaveLength(TREASURE_ACTIVE - 1);
    expect(reef(room).some((t) => t.id === cache!.id)).toBe(false);
    for (let i = 0; i < TREASURE_RESPAWN_TICKS; i++) room.step();
    const after = reef(room);
    expect(after).toHaveLength(TREASURE_ACTIVE);
    expect(new Set(after.map((t) => `${t.x},${t.z}`)).size).toBe(TREASURE_ACTIVE);
  });

  it('is sent to clients nearby, round-trips the wire, and isn’t in a layout without the reef', () => {
    const { room, p, me } = diver();
    expect(room.treasuresFor(p.id)).toHaveLength(TREASURE_ACTIVE);
    const snap = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 0, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], treasures: room.treasuresFor(p.id) }));
    if (snap.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(snap.treasures).toEqual(room.treasuresFor(p.id).map((t) => ({ ...t, x: Math.fround(t.x), y: Math.fround(t.y), z: Math.fround(t.z) })));
    me.x = REEF.x - TREASURE_VIEW - REEF.radius - 5;
    expect(room.treasuresFor(p.id)).toHaveLength(0);
    const bare = new Room({ ...CITY, lands: CITY.lands.filter((l) => !l.name.startsWith('East Quay')) }, { traffic: 0, peds: 0 });
    expect(reef(bare)).toHaveLength(0);
    expect(bare.treasure.list()).toHaveLength(WRECK_TREASURE_ACTIVE);
  });

  it('hides one cache of jewels or gold deep inside the shipwreck, on a floor and clear of the steel', () => {
    for (const s of WRECK_TREASURE_SPOTS) {
      expect(insideWreck(s.x, s.y + 0.05, s.z)).toBe(false);
      expect(insideWreck(s.x, s.y + 0.6, s.z)).toBe(false);
      expect(s.y - wreckFloorY(s.x, s.z, s.y)).toBeCloseTo(0.12, 5);
    }
    const { room, p, me } = diver();
    const wreck = inWreck(room);
    expect(wreck).toHaveLength(WRECK_TREASURE_ACTIVE);
    const cache = wreck[0]!;
    expect([TreasureKind.Jewels, TreasureKind.Gold]).toContain(cache.kind);
    expect(WRECK_TREASURE_SPOTS.some((s) => s.x === cache.x && s.z === cache.z)).toBe(true);
    // Sent to a diver down by the wreck, and taken by one who reaches it.
    swimTo(me, cache.x + 0.5, cache.y + 0.6, cache.z);
    expect(room.treasuresFor(p.id).map((t) => t.id)).toContain(cache.id);
    room.step();
    expect(room.economy.cash(p.id)).toBe(TREASURE_VALUES[cache.kind]);
    expect(room.treasure.list().some((t) => t.id === cache.id)).toBe(false);
    // (Off back to the reef while it turns up again.)
    swimTo(me, REEF.x, WATER_LEVEL - 1, REEF.z);
    for (let i = 0; i < TREASURE_RESPAWN_TICKS; i++) room.step();
    expect(inWreck(room)).toHaveLength(WRECK_TREASURE_ACTIVE);
  });
});
