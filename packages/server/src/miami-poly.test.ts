import { beforeAll, describe, expect, it } from 'vitest';
import { BLAST_CHUNK_RADIUS, CITY_WITH_BASE, initPhysics, POLY_INDEX, polyOfChunk, TICK_DT, type RebuildMessage } from '@game/shared';
import { BlockoutColliders, blockoutColliderParts } from '@game/shared/miami-blockout-physics';
import { POLY_SWEEP_TICKS } from './miami-zone';
import { facade, MIAMI, outside, polyAt, polyIndex, SOURCE, wakeAt } from './miami-poly-util';
import { Room } from './room';

/**
 * Miami's polygon buildings in a real Room (F6 #1574, docs/miami/ARCHITECTURE.md §9): the zone gives the simulation
 * the polygon source while it is awake and takes everything down when it sleeps; the room's rebuild, the sweep and the
 * cap cover them. On the real blockout.
 */
beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 3 } as const;
const LINGER_TICKS = Math.round(quiet.miamiLingerSeconds / TICK_DT);

const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall (nine bands), 37 degrees

const zeros = { tables: 0, chunks: 0, deferred: 0, empty: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 };
/** A rocket's blast against a building's wall. */
const hit = (room: Room, id: string, edge = 0): number[] => {
  const before = room.sim.destruction.order.length;
  const at = outside(polyAt(id), 0.3, 1.5, edge);
  room.combat.blast(at.x, at.y, at.z, room.tick);
  return room.sim.destruction.order.slice(before);
};
const rebuilt = (room: Room): number[] => {
  const out: number[] = [];
  room.rebuilds.flush([1], (_id, m: RebuildMessage) => out.push(...m.buildings));
  return out;
};

describe("the zone owns Miami's polygon destruction", () => {
  it('gives the source while awake; asleep it holds nothing, everyone is told the rebuild, and a second wake works again', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const physics = room.sim.physics;
    const d = room.sim.destruction;
    const idle = physics.colliderCount;
    room.addPlayer();
    for (let i = 0; i < 5; i++) room.step();
    expect(room.sim.miamiPolyOn).toBe(false);
    // Nothing of Miami is destructible while the zone sleeps: a blast there finds nothing.
    const wall = outside(polyAt(TURNED), 0.3);
    room.combat.blast(wall.x, wall.y, wall.z, room.tick);
    expect(d.polyCounts).toEqual(zeros);

    const visitor = await wakeAt(room, polyAt(TURNED));
    expect(room.miami.active).toBe(true);
    expect(room.sim.miamiPolyOn).toBe(true);
    expect(room.miami.polyState).toEqual({ given: true, excluded: 0 });
    for (let i = 0; i < 1500 && !room.miami.filled; i++) room.step();
    const meshes = physics.zoneMeshCount('miami');
    // Every part of the tiles loaded round the visitor (per-tile residency, F4 #1572), and not all of Miami's.
    const loaded = new Set((room.miami as unknown as { colliders: BlockoutColliders }).colliders.loadedTiles().map((t) => t.key));
    expect(loaded.size).toBeGreaterThan(0);
    expect(meshes).toBe(blockoutColliderParts(MIAMI).filter((part) => loaded.has(part.tile)).length);
    expect(meshes).toBeLessThan(new BlockoutColliders(MIAMI).meshCount);

    // A rocket on its wall, another on the tower's: both cut, both damaged.
    const fell = hit(room, TURNED);
    expect(fell.length).toBeGreaterThan(0);
    expect(fell.map(polyOfChunk)).toContain(polyAt(TURNED));
    expect(hit(room, TOWER).length).toBeGreaterThan(0);
    expect(d.polyCounts.tables).toBeGreaterThanOrEqual(2);
    // Their chunks' colliders go in a slice a tick; each leaves its shared part with its last.
    for (let i = 0; i < 12; i++) room.step();
    expect(room.sim.polyPending).toBe(0);
    expect(room.miami.polyState.excluded).toBe(d.polyCounts.tables);
    // (A rocket on a wall reaches the building next door too.)
    const damaged = [...new Set(d.order.map((id) => POLY_INDEX + polyOfChunk(id)))].sort((p, q) => p - q);
    expect(damaged).toContain(polyIndex(TURNED));
    expect(damaged).toContain(polyIndex(TOWER));
    expect(room.rebuilds.polyDamaged).toBe(damaged.length);
    expect(rebuilt(room)).toEqual([]);

    // The visitor leaves; the zone lingers, then sleeps: nothing is left, and the two damaged buildings are in one Rebuild.
    room.removePlayer(visitor);
    for (let i = 0; i < LINGER_TICKS + 2; i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(room.sim.miamiPolyOn).toBe(false);
    expect(d.polyCounts).toEqual(zeros);
    expect(d.order.filter((id) => polyOfChunk(id) >= 0)).toEqual([]);
    expect(d.topples.size).toBe(0);
    expect(room.miami.polyState).toEqual({ given: false, excluded: 0 });
    expect(physics.zoneMeshCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(idle);
    expect(room.rebuilds.polyDamaged).toBe(0);
    expect(rebuilt(room).sort((p, q) => p - q)).toEqual(damaged);

    // Awake again at the same spot: filled, every mesh a fresh wake makes is in, and a blast cuts the building again.
    const again = await wakeAt(room, polyAt(TURNED));
    for (let i = 0; i < 1500 && !room.miami.filled; i++) room.step();
    expect(room.miami.wakes).toBe(2);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(room.miami.polyState).toEqual({ given: true, excluded: 0 });
    expect(hit(room, TURNED)).toEqual(fell);
    expect(d.polyCounts.tables).toBeGreaterThanOrEqual(1);
    room.removePlayer(again);
    room.dispose();
  }, 120_000);

  it("keeps a damaged building's own colliders when its tile is freed, and brings the tile back without it (F4 #1572)", async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const physics = room.sim.physics;
    const idle = physics.colliderCount;
    const b = polyAt(TURNED);
    const visitor = await wakeAt(room, b);
    for (let i = 0; i < 1500 && !room.miami.filled; i++) room.step();
    const colliders = (room.miami as unknown as { colliders: BlockoutColliders }).colliders;
    const parts = blockoutColliderParts(MIAMI).filter((part) => part.buildings.includes(b));
    const tile = parts[0]!.tile;
    const partsIn = (): number => parts.filter((part) => physics.hasZoneMesh('miami', part.key)).length;
    expect(colliders.tileLoaded(tile)).toBe(true);
    expect(partsIn()).toBe(parts.length);
    // A rocket opens its wall; its chunks' colliders go in and it leaves its shared parts.
    const wall = outside(b, 0.3, 1.5);
    const f = facade(b);
    const through = () => physics.raycast(wall.x + f.nx * 2, wall.y, wall.z + f.nz * 2, -f.nx, 0, -f.nz, 4);
    expect(through()).not.toBeNull();
    expect(hit(room, TURNED).length).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) room.step();
    expect(room.sim.polyPending).toBe(0);
    expect(colliders.excluded(b)).toBe(true);
    expect(through()).toBeNull();
    const cut = room.sim.destruction.polyCounts.tables;
    const own = (): number => physics.colliderCount - physics.zoneBuilt('miami') - physics.zoneMeshCount('miami');
    const chunks = own();
    expect(chunks).toBeGreaterThan(idle);

    // The visitor goes to Ocean Drive, kilometres off and still in Miami: the zone stays awake and frees Brickell's tiles.
    await room.prepareStart('ocean-drive');
    const ocean = room.startAt('ocean-drive')!;
    room.sim.setPlayer(visitor, { ...room.sim.players.get(visitor)!, x: ocean.x, y: ocean.y, z: ocean.z, vx: 0, vz: 0 });
    for (let i = 0; i < 600 && colliders.tileLoaded(tile); i++) room.step();
    for (let i = 0; i < 600 && !room.miami.filled; i++) room.step();
    expect(room.miami.active).toBe(true);
    expect(colliders.tileLoaded(tile)).toBe(false);
    expect(partsIn()).toBe(0);
    // The damage is the server's until the rebuild or the sleep: the tables, the exclusion and the chunks' colliders stay.
    expect(room.sim.destruction.polyCounts.tables).toBe(cut);
    expect(room.miami.polyState.excluded).toBe(cut);
    expect(own()).toBe(chunks);
    expect(room.rebuilds.polyDamaged).toBeGreaterThan(0);

    // Back at the building: its tile's parts are made again without it, so the hole is still a hole and the wall
    // beside it is still its chunks.
    const back = outside(b, 25);
    room.sim.setPlayer(visitor, { ...room.sim.players.get(visitor)!, x: back.x, y: 0, z: back.z, vx: 0, vz: 0 });
    for (let i = 0; i < 5; i++) room.step();
    for (let i = 0; i < 1500 && !room.miami.filled; i++) room.step();
    expect(colliders.tileLoaded(tile)).toBe(true);
    expect(colliders.excluded(b)).toBe(true);
    expect(partsIn()).toBe(parts.filter((part) => part.buildings.length > 1).length);
    expect(through()).toBeNull();
    expect(own()).toBe(chunks);

    // The zone's sleep takes everything down, as ever.
    room.removePlayer(visitor);
    for (let i = 0; i < LINGER_TICKS + 2; i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(room.miami.polyState).toEqual({ given: false, excluded: 0 });
    expect(room.sim.destruction.polyCounts).toEqual(zeros);
    expect(physics.colliderCount).toBe(idle);
    room.dispose();
  }, 180_000);

  it('dispose with buildings damaged and one toppling leaks nothing', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    await wakeAt(room, polyAt(TURNED));
    expect(hit(room, TURNED).length).toBeGreaterThan(0);
    expect(room.knockOutHalfBase(TOWER, 0)).toBeGreaterThan(0);
    expect(d.topples.size).toBe(1);
    room.step();
    expect(d.polyCounts.tables).toBeGreaterThanOrEqual(2);
    room.dispose();
    expect(d.polyCounts).toEqual(zeros);
    expect(d.topples.size).toBe(0);
    expect(room.miami.polyState).toEqual({ given: false, excluded: 0 });
    expect(room.sim.miamiPolyOn).toBe(false);
  }, 120_000);

  it('sweeps a building a blast cut but did not break back to its prism, and leaves a damaged one alone', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    await wakeAt(room, polyAt(TURNED));
    // In the air a metre off its eaves: the blast's reach covers the footprint's edge in plan and comes down to just
    // under the roof's top (so the building is cut), but no piece of it is that close.
    const air = outside(polyAt(TURNED), 1, SOURCE.top[polyAt(TURNED)]! + BLAST_CHUNK_RADIUS - 0.01);
    expect(SOURCE.near(air.x, air.z, BLAST_CHUNK_RADIUS)).toContain(polyAt(TURNED));
    room.combat.blast(air.x, air.y, air.z, room.tick);
    expect(d.building(polyIndex(TURNED))).toBeDefined();
    expect(d.order.length).toBe(0);
    const whole = d.polyCounts.tables;
    expect(room.miami.polyState.excluded).toBe(whole);
    expect(hit(room, TOWER).length).toBeGreaterThan(0);
    const damaged = new Set(d.order.map(polyOfChunk)).size;
    for (let i = 0; i < POLY_SWEEP_TICKS + 1; i++) room.step();
    expect(d.building(polyIndex(TURNED))).toBeUndefined();
    expect(d.building(polyIndex(TOWER))).toBeDefined();
    expect(room.miami.swept).toBeGreaterThanOrEqual(whole);
    expect(d.polyCounts.tables).toBe(damaged);
    expect(room.miami.polyState.excluded).toBe(damaged);
    room.dispose();
  }, 120_000);
});

/** Buildings round `id` (within `within` m of its wall) that a rocket on their own longest wall reaches alone, nearest first. */
const loners = (id: string, within: number, count: number): number[] => {
  const from = outside(polyAt(id), 0);
  const out: number[] = [];
  for (const b of SOURCE.near(from.x, from.z, within)) {
    const at = outside(b, 0.3);
    const reached = SOURCE.near(at.x, at.z, BLAST_CHUNK_RADIUS + 0.5);
    if (reached.length === 1 && reached[0] === b && SOURCE.top[b]! < 12) out.push(b);
    if (out.length === count) break;
  }
  if (out.length < count) throw new Error(`only ${out.length} lone buildings round ${id}`);
  return out;
};
const hitAt = (room: Room, b: number): number => {
  const before = room.sim.destruction.order.length;
  const at = outside(b, 0.3);
  room.combat.blast(at.x, at.y, at.z, room.tick);
  return room.sim.destruction.order.length - before;
};

describe("an e2e server's scheduled blast and topple (BLAST_AT, TOPPLE_AT) in Miami", () => {
  it('wait for a player to arrive, then go off their seconds later: a hole in the wall, a tower toppling along its own frame', async () => {
    const wall = outside(polyAt(TURNED), 0.3, 1.5);
    const room = new Room(CITY_WITH_BASE, { ...quiet, blastAt: { ...wall, tick: 60 }, toppleAt: { building: TOWER, dir: 0, tick: 90 } });
    const d = room.sim.destruction;
    room.addPlayer();
    // Long past both ticks with nobody in Miami: nothing happened, and nothing was thrown away.
    for (let i = 0; i < 200; i++) room.step();
    expect(room.miami.active).toBe(false);
    expect(d.order.length).toBe(0);
    // A player arrives (a place link's join): the buildings are given, and the clock of both starts.
    await wakeAt(room, polyAt(TURNED));
    expect(room.sim.miamiPolyOn).toBe(true);
    const given = room.tick;
    for (let i = 0; i < 50; i++) room.step();
    expect(d.order.length).toBe(0);
    while (room.tick < given + 62) room.step();
    // The blast: a hole in that wall.
    expect(d.order.length).toBeGreaterThan(0);
    expect(d.order.map(polyOfChunk)).toContain(polyAt(TURNED));
    expect(d.topples.size).toBe(0);
    const afterBlast = d.order.length;
    while (room.tick < given + 95) room.step();
    // The topple: the tower's base band gone on its +u side, and it is falling that way.
    expect(d.order.length).toBeGreaterThan(afterBlast);
    const topple = d.topples.get(polyIndex(TOWER));
    expect(topple?.dir).toBe(0);
    // Each goes off once: no second hole in the low building while the tower comes down beside it.
    const holed = (): number => d.order.filter((id) => polyOfChunk(id) === polyAt(TURNED)).length;
    const once = holed();
    for (let i = 0; i < 150; i++) room.step();
    expect(holed()).toBe(once);
    room.dispose();
  }, 120_000);

  it('several blasts each go off once, at their own time after the arrival', async () => {
    const [first, second] = [outside(polyAt(TURNED), 0.3, 1.5), outside(polyAt(TOWER), 0.3, 1.5)];
    const room = new Room(CITY_WITH_BASE, { ...quiet, blastAt: [{ ...first, tick: 30 }, { ...second, tick: 60 }] });
    const d = room.sim.destruction;
    room.addPlayer();
    for (let i = 0; i < 100; i++) room.step();
    expect(d.order.length).toBe(0);
    await wakeAt(room, polyAt(TURNED));
    const given = room.tick;
    while (room.tick < given + 32) room.step();
    const downIn = (id: string): number => d.order.filter((c) => polyOfChunk(c) === polyAt(id)).length;
    // The first: a hole in the low building, the tower untouched until its own time.
    expect(downIn(TURNED)).toBeGreaterThan(0);
    // (The clock started when the zone got its buildings, a few ticks before wakeAt returned.)
    while (room.tick < given + 45) room.step();
    expect(downIn(TOWER)).toBe(0);
    while (room.tick < given + 62) room.step();
    expect(downIn(TOWER)).toBeGreaterThan(0);
    // Neither goes off again: once what they broke has come down, nothing more falls.
    for (let i = 0; i < 150; i++) room.step();
    const settled = [downIn(TURNED), downIn(TOWER)];
    for (let i = 0; i < 150; i++) room.step();
    expect([downIn(TURNED), downIn(TOWER)]).toEqual(settled);
    room.dispose();
  }, 120_000);

  it('at a kit building go off at their tick of the room, as before', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, blastAt: { x: 8, y: 13.4, z: 42, tick: 20 } });
    for (let i = 0; i < 19; i++) room.step();
    expect(room.sim.destruction.order.length).toBe(0);
    room.step();
    expect(room.sim.destruction.order.length).toBeGreaterThan(0);
    room.dispose();
  }, 60_000);
});

describe("the warm-up's made-up first hit", () => {
  it('cuts, breaks and rebuilds two made-up buildings and leaves the room as it was, the zone asleep', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const physics = room.sim.physics;
    const d = room.sim.destruction;
    const idle = physics.colliderCount;
    const woken: string[] = [];
    const freed: string[] = [];
    let fell = 0;
    let towerFell = 0;
    room.sim.onPolyWake = (b) => woken.push(b.id);
    room.sim.onPolyFree = (b) => freed.push(b.id);
    const told = room.sim.onChunksFallen;
    room.sim.onChunksFallen = (fallen, ids, by) => {
      fell += fallen.length;
      towerFell += fallen.filter((id) => polyOfChunk(id) === 1).length;
      told?.(fallen, ids, by);
    };
    room.miami.prime(await import('@game/shared/miami-poly'));
    // Both were cut and freed every round, and pieces came down each time (the tower's too: a tower's rules ran).
    expect(woken.length).toBeGreaterThanOrEqual(8);
    expect(new Set(woken)).toEqual(new Set(['prime-block', 'prime-tower']));
    expect(freed.length).toBe(woken.length);
    expect(fell).toBeGreaterThan(400);
    expect(towerFell).toBeGreaterThan(100);
    // Nothing is left: no source, no table, no collider, nothing down, the zone asleep.
    expect(room.sim.miamiPolyOn).toBe(false);
    expect(room.miami.active).toBe(false);
    expect(d.polyCounts).toEqual(zeros);
    expect(d.destroyedCount).toBe(0);
    expect(d.topples.size).toBe(0);
    expect(room.sim.polyPending).toBe(0);
    expect(physics.colliderCount).toBe(idle);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    for (let i = 0; i < 40; i++) room.step();
    expect(rebuilt(room)).toEqual([]);
    // A room whose Miami buildings can't be destroyed primes nothing.
    const off = new Room(CITY_WITH_BASE, { ...quiet, miamiDestruction: false });
    off.sim.onPolyWake = (b) => woken.push(b.id);
    const before = woken.length;
    off.miami.prime(await import('@game/shared/miami-poly'));
    expect(woken.length).toBe(before);
    off.dispose();
    room.dispose();
  }, 120_000);
});

describe("the room's rebuild covers polygon buildings", () => {
  it('stands a damaged building up after the rebuild time once nobody is within 150 m of it (in the world, not its frame), tells everyone and frees its table', async () => {
    const AFTER = 90;
    const room = new Room(CITY_WITH_BASE, { ...quiet, rebuildAfter: AFTER });
    const d = room.sim.destruction;
    // Someone at the spawn the whole time: thousands of metres away, and at the origin of every building's own frame
    // numbers if those were read as the world's.
    room.addPlayer();
    const b = polyAt(TURNED);
    const visitor = await wakeAt(room, b, 25);
    expect(hit(room, TURNED).length).toBeGreaterThan(0);
    const damaged = [...new Set(d.order.map((id) => POLY_INDEX + polyOfChunk(id)))].sort((p, q) => p - q);
    room.step();
    const hitTick = room.rebuilds.lastDamage(polyIndex(TURNED));
    expect(hitTick).toBe(room.tick);
    // Past the rebuild time with the visitor 25 m away: it waits.
    for (let i = 0; i < AFTER + 60; i++) room.step();
    expect(d.building(polyIndex(TURNED))).toBeDefined();
    expect(rebuilt(room)).toEqual([]);
    // The visitor goes 200 m up the street (still in the zone): within the next second's check it stands.
    const far = outside(b, 200);
    room.sim.setPlayer(visitor, { x: far.x, y: 0, z: far.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
    for (let i = 0; i < 45; i++) room.step();
    expect(room.miami.active).toBe(true);
    expect(d.building(polyIndex(TURNED))).toBeUndefined();
    expect(rebuilt(room).sort((p, q) => p - q)).toEqual(damaged);
    expect(d.polyCounts).toEqual(zeros);
    expect(d.order).toEqual([]);
    expect(room.rebuilds.lastDamage(polyIndex(TURNED))).toBe(-1);
    expect(room.miami.polyState).toEqual({ given: true, excluded: 0 });
    // Solid again as its prism: a ray from the street at its wall stops on it.
    const from = outside(b, 1, 1.5);
    const f = facade(b);
    const ray = room.sim.physics.raycast(from.x, from.y, from.z, -f.nx, 0, -f.nz, 10);
    expect(ray?.t).toBeCloseTo(1, 1);
    expect(ray?.chunk).toBeUndefined();
    room.dispose();
  }, 120_000);

  it('waits while someone stands in the building', async () => {
    const AFTER = 60;
    const room = new Room(CITY_WITH_BASE, { ...quiet, rebuildAfter: AFTER });
    const d = room.sim.destruction;
    const b = polyAt(TURNED);
    await wakeAt(room, b, 200);
    expect(hit(room, TURNED).length).toBeGreaterThan(0);
    // A second player in the middle of its floor (its bounding box's middle: it is a rectangle).
    const inside = room.addPlayer({ x: (SOURCE.bounds[b * 4]! + SOURCE.bounds[b * 4 + 2]!) / 2, z: (SOURCE.bounds[b * 4 + 1]! + SOURCE.bounds[b * 4 + 3]!) / 2, yaw: 0 });
    expect(SOURCE.distance(b, room.sim.players.get(inside.id)!.x, room.sim.players.get(inside.id)!.z)).toBe(0);
    for (let i = 0; i < AFTER + 90; i++) room.step();
    // (They are within 150 m too; out of the room, only the footprint test is left for the next building.)
    expect(d.building(polyIndex(TURNED))).toBeDefined();
    room.removePlayer(inside.id);
    for (let i = 0; i < 45; i++) room.step();
    expect(d.building(polyIndex(TURNED))).toBeUndefined();
    room.dispose();
  }, 120_000);

  it('holds at most the cap of damaged buildings: past it the one damaged longest ago stands up early, watched or not, but not round someone', async () => {
    const CAP = 3;
    const room = new Room(CITY_WITH_BASE, { ...quiet, miamiPolyCap: CAP });
    const d = room.sim.destruction;
    const visitor = await wakeAt(room, polyAt(TURNED), 25);
    const [b1, b2, b3, b4, b5, b6] = loners(TURNED, 140, 6) as [number, number, number, number, number, number];
    const stand = (b: number): boolean => d.building(POLY_INDEX + b) === undefined;
    for (const b of [b1, b2, b3]) {
      expect(hitAt(room, b)).toBeGreaterThan(0);
      for (let i = 0; i < 10; i++) room.step();
    }
    expect(room.rebuilds.polyDamaged).toBe(CAP);
    expect(rebuilt(room)).toEqual([]);
    // A fourth: the first hit stands up in the same tick, with the visitor well within 150 m of it.
    expect(hitAt(room, b4)).toBeGreaterThan(0);
    room.step();
    expect(room.rebuilds.polyDamaged).toBe(CAP);
    expect(stand(b1)).toBe(true);
    expect([b2, b3, b4].some(stand)).toBe(false);
    expect(rebuilt(room)).toEqual([POLY_INDEX + b1]);
    expect(d.polyCounts.tables).toBe(CAP);
    // Someone standing in the oldest one left: it is passed over and the next oldest goes.
    const [x0, z0, x1, z1] = [0, 1, 2, 3].map((k) => SOURCE.bounds[b2 * 4 + k]!) as [number, number, number, number];
    let spot: { x: number; z: number } | null = null;
    for (let i = 1; i < 20 && !spot; i++) for (let j = 1; j < 20 && !spot; j++) if (SOURCE.distance(b2, x0 + ((x1 - x0) * i) / 20, z0 + ((z1 - z0) * j) / 20) === 0) spot = { x: x0 + ((x1 - x0) * i) / 20, z: z0 + ((z1 - z0) * j) / 20 };
    room.sim.setPlayer(visitor, { x: spot!.x, y: 0, z: spot!.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
    expect(hitAt(room, b5)).toBeGreaterThan(0);
    room.step();
    expect(stand(b2)).toBe(false);
    expect(stand(b3)).toBe(true);
    expect(rebuilt(room)).toEqual([POLY_INDEX + b3]);
    // A hit on a building already damaged makes it the newest, and adds nothing to the count.
    expect(hitAt(room, b4)).toBeGreaterThanOrEqual(0);
    room.step();
    expect(room.rebuilds.polyDamaged).toBe(CAP);
    expect(rebuilt(room)).toEqual([]);
    expect(hitAt(room, b6)).toBeGreaterThan(0);
    room.step();
    expect(room.rebuilds.polyDamaged).toBe(CAP);
    expect(stand(b2)).toBe(false);
    room.dispose();
  }, 120_000);
});

