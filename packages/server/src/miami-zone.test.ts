import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { CITY_WITH_BASE, decodeBlockout, initPhysics, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_RANGE, MIAMI_RANGE_SLACK, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, resolvePlace, TICK_DT, tileAt, tileKey, boxDistance2, MIAMI_SEA, MIAMI_SERVER_REACH, MIAMI_TILE_SLACK } from '@game/shared';

const tileKeyAt = (x: number, z: number): number => {
  const t = tileAt(x, z);
  return tileKey(t.tx, t.tz);
};
import { Room } from './room';
import { MiamiZone } from './miami-zone';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 3 } as const;
const LINGER = quiet.miamiLingerSeconds;

describe('the Miami zone (docs/MIAMI-ISLAND.md, MI1)', () => {
  it('builds nothing until a player comes near, then frees every collider it made once nobody has been near for a minute', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const physics = room.sim.physics;
    expect(physics.zones).toEqual(['miami']);
    const idle = physics.colliderCount;
    // A player at the spawn: nothing of Miami.
    const home = room.addPlayer();
    for (let i = 0; i < 30; i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(physics.zoneBuilt('miami')).toBe(0);
    // A second player starts on Miami Beach (?at=miami): the zone wakes before they're placed, and they stand on its ground.
    // (Its buildings' data loads at the first wake: the join waits for it, Room.prepareStart.)
    await room.prepareStart('miami');
    const start = room.startAt('miami');
    expect(start).not.toBeNull();
    expect(start!.sea).toBe(false);
    expect(start!.y).toBeCloseTo(0, 1);
    expect(room.miami.active).toBe(true);
    const visitor = room.addPlayer(start!);
    for (let i = 0; i < 30; i++) room.step();
    expect(physics.zoneBuilt('miami')).toBeGreaterThan(MIAMI_LANDS.length);
    // The buildings round the start came with the wake; the rest fill in a share a tick (MI3: every building solid).
    const nearStart = physics.zoneMeshCount('miami');
    expect(nearStart).toBeGreaterThan(0);
    for (let i = 0; i < 1500 && !room.miami.filled; i++) room.step();
    expect(room.miami.filled).toBe(true);
    // Only the tiles round the player (F4 #1572): a fraction of Miami's buildings and ground.
    expect(physics.zoneMeshCount('miami')).toBeGreaterThan(nearStart);
    expect(physics.zoneMeshCount('miami')).toBeLessThan(new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA)).meshCount / 3);
    expect(room.miami.tiles.ground.loaded).toBeLessThan(room.miami.tiles.ground.total / 3);
    // Standing on the slab, not sunk into the sea.
    expect(room.sim.players.get(visitor.id)!.y).toBeGreaterThan(-0.2);
    // They go home: the zone lingers a minute, then everything it made is gone.
    room.removePlayer(visitor.id);
    for (let i = 0; i < Math.round((LINGER - 1) / TICK_DT); i++) room.step();
    expect(room.miami.active).toBe(true);
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(physics.colliderCount).toBe(idle);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    expect(room.sim.players.has(home.id)).toBe(true);
    room.dispose();
  }, 120_000);

  it('wakes for anyone within its reach of the Miami sea and is freed with the room', () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    // Out on the water north of North Point, at the channel's south end: still too far.
    const p = room.addPlayer({ x: 4300, z: MIAMI_CHANNEL.south - 100, yaw: 0 });
    expect(miamiDistance(4300, MIAMI_CHANNEL.south - 100)).toBeGreaterThan(MIAMI_ZONE_REACH);
    room.step();
    expect(room.miami.active).toBe(false);
    // Swum north up the channel to within reach of Fisher Island and South Pointe.
    const s = room.sim.players.get(p.id)!;
    while (miamiDistance(s.x, s.z) > MIAMI_ZONE_REACH - 10) s.z -= 10;
    expect(s.z).toBeLessThan(MIAMI_CHANNEL.south - 1000);
    room.step();
    expect(room.miami.active).toBe(true);
    room.dispose();
    expect(room.miami.active).toBe(false);
  }, 120_000);

  it("starts each MI3 place link on the street, among the buildings' colliders, not on a roof or in the water", async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    for (const id of ['miami', 'ocean-drive', 'lummus-park', 'south-beach', 'miami-river', 'brickell-key', 'brickell-ave', 'bay-skyline']) {
      await room.prepareStart(id);
      const start = room.startAt(id);
      expect(start, id).not.toBeNull();
      expect(start!.sea, id).toBe(false);
      expect(Math.abs(start!.y), id).toBeLessThan(0.1);
    }
    expect(room.sim.physics.zoneMeshCount('miami')).toBeGreaterThan(4);
    room.dispose();
  }, 120_000);

  it('never lets a player fall through or be pushed: started at each place link, they stand still for 5 s (F4 #1572)', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    for (const id of ['miami', 'ocean-drive', 'lummus-park', 'south-beach', 'miami-river', 'brickell-key', 'brickell-ave', 'bay-skyline']) {
      await room.prepareStart(id);
      const start = room.startAt(id)!;
      const p = room.addPlayer(start);
      for (let i = 0; i < Math.round(5 / TICK_DT); i++) room.step();
      const s = room.sim.players.get(p.id)!;
      expect(s.y, id).toBeGreaterThan(start.y - 0.2);
      expect(Math.hypot(s.x - start.x, s.z - start.z), id).toBeLessThan(0.5);
      room.removePlayer(p.id);
    }
    room.dispose();
  }, 180_000);

  it('never drops a player through a pier: from each marina link they walk straight out along it from the first tick (#1510, #1511)', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    for (const id of ['miami-marina', 'miamarina']) {
      await room.prepareStart(id);
      const start = room.startAt(id)!;
      expect(start.sea, id).toBe(false);
      const p = room.addPlayer(start);
      // Walk (no sprint) toward the place's look from the very first tick: up the gangway, over the parapet, onto the deck.
      let low = Infinity;
      for (let i = 1; i <= Math.round(6 / TICK_DT); i++) {
        room.sim.applyInput(p.id, { seq: i, moveX: 0, moveZ: -1, yaw: start.yaw, buttons: 0 }, TICK_DT);
        room.step();
        low = Math.min(low, room.sim.players.get(p.id)!.y);
      }
      const s = room.sim.players.get(p.id)!;
      expect(Math.hypot(s.x - start.x, s.z - start.z), id).toBeGreaterThan(10);
      expect(low, id).toBeGreaterThan(-0.05);
      // Out over the water, on the deck (0.45 above the street).
      expect(s.y, id).toBeCloseTo(0.45, 1);
      room.removePlayer(p.id);
    }
    room.dispose();
  }, 180_000);

  it('loads the tiles round each player as they move, frees those nobody is near, and keeps those round a vehicle left in Miami (F4 #1572)', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const ocean = resolvePlace(CITY_WITH_BASE, 'ocean-drive')!;
    const brickell = resolvePlace(CITY_WITH_BASE, 'brickell-ave')!;
    await room.prepareStart('ocean-drive');
    const p = room.addPlayer(room.startAt('ocean-drive')!);
    for (let i = 0; i < 600 && !room.miami.filled; i++) room.step();
    expect(room.sim.physics.zoneTileLoaded('miami', tileKeyAt(ocean.x, ocean.z))).toBe(true);
    // They leave and someone starts at Brickell, 6 km off: Ocean Drive's tiles go, Brickell's come.
    room.removePlayer(p.id);
    room.addPlayer(room.startAt('brickell-ave')!);
    for (let i = 0; i < 300; i++) room.step();
    expect(room.sim.physics.zoneTileLoaded('miami', tileKeyAt(brickell.x, brickell.z))).toBe(true);
    // Every tile still loaded is near the Brickell player, or near a vehicle parked in Miami (Ocean Drive's supercars).
    const holders = [...room.sim.vehicles.values()].filter((v) => v.x >= MIAMI_SEA.west && v.x <= MIAMI_SEA.east && v.z >= MIAMI_SEA.north && v.z <= MIAMI_SEA.south);
    const loaded = room.sim.physics.zoneLoadedTiles('miami');
    expect(loaded.length).toBeLessThan(room.miami.tiles.ground.total / 4);
    for (const t of loaded) {
      const fromPlayer = Math.sqrt(boxDistance2(t.box, brickell.x, brickell.z));
      const fromHolder = Math.min(Infinity, ...holders.map((v) => Math.sqrt(boxDistance2(t.box, v.x, v.z))));
      expect(fromPlayer <= MIAMI_SERVER_REACH + MIAMI_TILE_SLACK || fromHolder <= 60 + MIAMI_TILE_SLACK, `tile ${t.key}`).toBe(true);
    }
    room.dispose();
    // A car left on Ocean Drive (a holder) keeps its tiles while a player near Miami keeps the zone awake; a holder
    // alone doesn't wake it.
    const zone = new MiamiZone(new Room(CITY_WITH_BASE, quiet).sim.physics, { lingerSeconds: 1 });
    zone.update([], [ocean]);
    expect(zone.active).toBe(false);
    for (let i = 0; i < 60; i++) zone.update([brickell], [ocean]);
    expect(zone.tiles.ground.loaded).toBeGreaterThan(0);
    const physics = (zone as unknown as { physics: Room['sim']['physics'] }).physics;
    expect(physics.zoneTileLoaded('miami', tileKeyAt(ocean.x, ocean.z))).toBe(true);
    for (let i = 0; i < 300; i++) zone.update([brickell], []);
    expect(physics.zoneTileLoaded('miami', tileKeyAt(ocean.x, ocean.z))).toBe(false);
    zone.dispose();
  }, 120_000);

  it("doesn't hold a failed blockout load for good: a later wake tries again", async () => {
    const physics = new Room(CITY_WITH_BASE, quiet).sim.physics;
    let calls = 0;
    const zone = new MiamiZone(physics, {
      load: () => {
        calls++;
        return calls === 1 ? Promise.reject(new Error('network')) : Promise.resolve(decodeBlockout(MIAMI_BLOCKOUT_DATA));
      },
    });
    await expect(zone.ready()).rejects.toThrow('network');
    await zone.ready();
    expect(calls).toBe(2);
    zone.dispose();
  });

  it('lingers a minute by default, and the spawn, the mainland shore and the airport island are all out of its reach', () => {
    expect(MIAMI_ZONE_LINGER).toBe(60);
    for (const [x, z] of [[0, 0], [0, 78], [160, 445], [750, 445]] as const) expect(miamiDistance(x, z)).toBeGreaterThan(MIAMI_ZONE_REACH);
  });

  it('keeps the spawn and every perf view out of reach of the lazy view and the zone', () => {
    // The perf spec's cameras and where they look (perf/slice.spec.ts VIEWS: [x, y, z, targetX, targetY, targetZ]).
    const spec = readFileSync(new URL('../../../perf/slice.spec.ts', import.meta.url), 'utf8');
    const block = spec.slice(spec.indexOf('const VIEWS = {'), spec.indexOf('} as const;', spec.indexOf('const VIEWS = {')));
    const views = [...block.matchAll(/\[(-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\]/g)].map((m) => m.slice(1).map(Number));
    expect(views.length).toBeGreaterThanOrEqual(10);
    const points = [[CITY_WITH_BASE.spawn.x, CITY_WITH_BASE.spawn.z], ...views.flatMap((v) => [[v[0]!, v[2]!], [v[3]!, v[5]!]])];
    for (const [x, z] of points) {
      const d = miamiDistance(x!, z!);
      expect(d, `${x}, ${z}`).toBeGreaterThan(MIAMI_RANGE + MIAMI_RANGE_SLACK);
      expect(d, `${x}, ${z}`).toBeGreaterThan(MIAMI_ZONE_REACH);
    }
  });
});
