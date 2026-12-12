import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { POLY_INDEX, RUBBLE_HEIGHT, frameToWorld, polyOfChunk, rubbleBox, rubbleHull, worldToFrame, type Chunk, type DestructibleBuilding } from './destruction';
import type { InputCommand } from './input';
import { initPhysics, PhysicsWorld } from './physics';
import { chunkLumps } from './rubble-fall';
import { Simulation } from './sim';
import { CITY_WITH_BASE } from './world/military';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { BlockoutColliders, blockoutColliderParts, type ZoneMeshHost } from './world/miami/blockout-physics';
import { MIAMI_TILE_SLACK } from './world/miami/residency';
import { polySource } from './world/miami/poly-source';

/**
 * Miami's polygon buildings in the physics world and the simulation (F6 #1574, docs/miami/ARCHITECTURE.md section 9):
 * a cut building's colliders are its chunks (turned boxes, clipped tiles' own shapes), it is in no shared part while it
 * is cut, and its rebuild puts everything back as it was. On the real blockout.
 */
beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);

const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const DIAGONAL = 'ot-w435807518'; // seven corners, two diagonal walls: clipped floor and roof tiles
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall, 37 degrees

const at = (id: string): number => {
  const b = d.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
/** The middle of a building's box in plan. */
const middle = (b: number): { x: number; z: number } => ({ x: (source.bounds[b * 4]! + source.bounds[b * 4 + 2]!) / 2, z: (source.bounds[b * 4 + 1]! + source.bounds[b * 4 + 3]!) / 2 });

/** A simulation with Miami's zone built, its buildings' parts in round the given buildings, and the polygon source given. */
function world(ids: readonly string[], options: { miamiDestruction?: boolean } = {}): { sim: Simulation; colliders: BlockoutColliders } {
  const sim = new Simulation(CITY_WITH_BASE, options);
  sim.physics.buildZone('miami');
  const colliders = new BlockoutColliders(d);
  colliders.build(sim.physics, ids.map((id) => middle(at(id))), 0, 200);
  sim.setMiamiPoly({ source, colliders });
  return { sim, colliders };
}
/** Cuts a building and puts all its chunks' colliders in at once (the hand-over a slice a tick is poly-handover.test.ts). */
const cut = (sim: Simulation, id: string): DestructibleBuilding => {
  const b = sim.destruction.ensureBuilding(POLY_INDEX + at(id))!;
  sim.stepPolyHandover(true);
  return b;
};
/** A wall piece's outward normal in the world (its local +z). */
const normal = (c: Chunk): { x: number; z: number } => ({ x: Math.sin(c.yaw!), z: Math.cos(c.yaw!) });
/** A ray at a wall piece's middle from `back` m outside it, along its inward normal. */
const rayAt = (physics: PhysicsWorld, c: Chunk, back: number, max: number) => {
  const n = normal(c);
  return physics.raycast(c.x + n.x * back, c.y, c.z + n.z * back, -n.x, 0, -n.z, max);
};
/** Whether (x, z) is inside a convex polygon (either winding). */
function inConvex(poly: readonly (readonly [number, number])[], x: number, z: number, pad = 0): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i]!;
    const [bx, bz] = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const cross = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / len;
    if (Math.abs(cross) <= pad) continue;
    if (sign !== 0 && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** A ground wall piece of the turned rectangle on a side with open ground in front of it (its neighbours stand close on the others). */
const streetWall = (): Chunk => {
  const f = source.fracture(at(TURNED), 0);
  const wall = f.chunks.find((c, i) => {
    if (c.kind !== 'wall' || !c.footed || f.wallLength[i]! < 2) return false;
    const n = { x: Math.sin(c.yaw!), z: Math.cos(c.yaw!) };
    return [2, 5, 8].every((back) => source.near(c.x + n.x * back, c.z + n.z * back, 3.5, true).every((o) => o === at(TURNED)) && source.distance(at(TURNED), c.x + n.x * back, c.z + n.z * back) > back - 0.5);
  });
  if (!wall) throw new Error('no wall with open ground in front of it');
  return wall;
};

describe('a cut polygon building collides as its chunks, and only where they stand', () => {
  it('a blast opens a wall: a ray through the hole passes, the wall beside it stops one, and no shared part holds the building', () => {
    const { sim, colliders } = world([TURNED]);
    const physics = sim.physics;
    const b = at(TURNED);
    const meshes = physics.zoneMeshCount('miami');
    const before = physics.colliderCount;
    const mounds = [...physics.moundList()].length;
    // Whole, it is its prism in the shared part: a ray at where a ground wall piece will be meets a wall, no chunk.
    const probe = sim.destruction.polys!.fracture(b, 0);
    const wall0 = streetWall();
    const whole = rayAt(physics, wall0, 3, 6)!;
    expect(whole.chunk).toBeUndefined();
    expect(whole.t).toBeCloseTo(3 - wall0.hz, 1);
    expect(colliders.excluded(b)).toBe(false);

    // A small charge against the middle of that piece (from just outside it).
    const woken: string[] = [];
    const freed: string[] = [];
    sim.onPolyWake = (building) => woken.push(building.id);
    sim.onPolyFree = (building) => freed.push(building.id);
    const n = normal(wall0);
    const hit = sim.destruction.near(wall0.x + n.x * 0.4, wall0.y, wall0.z + n.z * 0.4, 0.8);
    expect(woken).toEqual([TURNED]);
    const building = sim.destruction.building(POLY_INDEX + b)!;
    const wall = sim.destruction.chunk(building.first + (wall0.id - probe.chunks[0]!.id))!;
    expect(hit).toContain(wall.id);
    // Cut but not yet broken: every chunk has its collider, the prism is out of its part, the part count is the same.
    expect(colliders.excluded(b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(physics.colliderCount).toBeGreaterThanOrEqual(before + building.count);
    expect(rayAt(physics, wall, 3, 6)).toMatchObject({ chunk: wall.id });
    const fallen = sim.breakChunks(hit);
    expect(fallen).toContain(wall.id);
    expect(fallen.length).toBeLessThan(12);

    // Through the hole: nothing for a metre and a half past where the wall was (no collider where no wall is drawn).
    expect(rayAt(physics, wall, 3, 4.5)).toBeNull();
    // The wall beside it on the same side still stands, and stops a ray as that chunk.
    const side = building.poly!.wallSide[wall.id - building.first]!;
    const beside = sim.destruction.chunksOf(building).filter((c, i) => c.kind === 'wall' && c.footed && building.poly!.wallSide[i] === side && sim.destruction.isAlive(c.id));
    expect(beside.length).toBeGreaterThan(1);
    for (const c of beside) {
      const stop = rayAt(physics, c, 3, 6)!;
      expect(stop.chunk).toBe(c.id);
      expect(stop.t).toBeCloseTo(3 - c.hz, 2);
    }
    // Its floor and roof tiles are solid from above (a ray down onto the middle of the roof).
    const roof = sim.destruction.chunksOf(building).find((c) => c.kind === 'roof' && sim.destruction.isAlive(c.id))!;
    expect(physics.raycast(roof.x, roof.y + 5, roof.z, 0, -1, 0, 20)).toMatchObject({ chunk: roof.id });
    // The broken piece left a heap, turned as the wall was: solid along the wall, nothing where an unturned heap would lie.
    const heap = rubbleBox(wall);
    expect(heap.yaw).toBe(wall.yaw);
    expect(rubbleHull(heap).length).toBe(24);
    const along = { x: Math.cos(wall.yaw!), z: -Math.sin(wall.yaw!) };
    const reach = heap.hx - 0.38; // just inside its flat top
    expect(reach).toBeGreaterThan(1);
    const onHeap = physics.raycast(wall.x + along.x * reach, 1, wall.z + along.z * reach, 0, -1, 0, 3)!;
    expect(1 - onHeap.t).toBeCloseTo(RUBBLE_HEIGHT, 2);
    // The same distance along the world's x axis, on the street side: past the turned heap's foot, so the bare ground.
    const street = Math.sign(n.x) || 1;
    expect(Math.abs(reach * n.x)).toBeGreaterThan(heap.hz);
    const unturned = physics.raycast(wall.x + street * reach, 1, wall.z, 0, -1, 0, 3)!;
    expect(1 - unturned.t).toBeLessThan(0.05);

    // Its rebuild: stood up and freed. The prism is solid again, no chunk collider is left, the counts are what they were.
    const restored = sim.restoreBuilding(building.index);
    expect(restored.ids.sort((p, q) => p - q)).toEqual([...fallen].sort((p, q) => p - q));
    expect(restored.building).toBe(building);
    expect(restored.freed).toBe(true);
    expect(freed).toEqual([TURNED]);
    expect(sim.destruction.polyBuilt()).toEqual([]);
    expect(sim.destruction.building(building.index)).toBeUndefined();
    expect(colliders.excluded(b)).toBe(false);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(physics.colliderCount).toBe(before);
    expect([...physics.moundList()].length).toBe(mounds);
    const again = rayAt(physics, wall0, 3, 6)!;
    expect(again.chunk).toBeUndefined();
    expect(again.t).toBeCloseTo(whole.t, 6);
    expect(physics.raycast(wall.x + along.x * reach, 1, wall.z + along.z * reach, 0, -1, 0, 3)!.t).toBeGreaterThan(0.95);
    expect(sim.destruction.polyCounts).toEqual({ tables: 0, chunks: 0, deferred: 0, empty: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 });
    expect(sim.destruction.order).toEqual([]);
  }, 60_000);

  it("a clipped tile's collider covers its pieces and not the cell's corner outside the outline", () => {
    const { sim } = world([DIAGONAL]);
    const building = cut(sim, DIAGONAL);
    const roofs = sim.destruction.chunksOf(building).filter((c) => c.kind === 'roof' && c.pieces);
    expect(roofs.length).toBeGreaterThan(3);
    let outside = 0;
    for (const tile of roofs) {
      expect(tile.pieces).toBe(building.poly!.pieces[tile.id - building.first]);
      const from = tile.y + tile.hy + 2;
      // Inside each piece (its corners' middle): the roof, as this chunk, at its top.
      for (const piece of tile.pieces!) {
        const x = piece.reduce((s, p) => s + p[0], 0) / piece.length;
        const z = piece.reduce((s, p) => s + p[1], 0) / piece.length;
        const hit = sim.physics.raycast(x, from, z, 0, -1, 0, 4)!;
        expect(hit.chunk).toBe(tile.id);
        expect(hit.t).toBeCloseTo(2, 2);
      }
      // The corners of its box in the frame, a little in: where no piece comes near, nothing of this tile is solid.
      const r = building.poly!.rule[tile.id - building.first]!;
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const p = frameToWorld(building.poly!.frame, r.x + su * (r.hx - 0.25), r.z + sv * (r.hz - 0.25));
        if (tile.pieces!.some((piece) => inConvex(piece, p.x, p.z, 0.2))) continue;
        outside++;
        const hit = sim.physics.raycast(p.x, from, p.z, 0, -1, 0, 0.5 + tile.hy * 2 + 2);
        expect(hit?.chunk).not.toBe(tile.id);
      }
    }
    expect(outside).toBeGreaterThanOrEqual(2);
    // Every collider of a clipped tile answers to its chunk, and goes with it.
    const tile = roofs.find((c) => c.pieces!.length > 1) ?? roofs[0]!;
    const count = sim.physics.colliderCount;
    sim.physics.removeChunk(tile.id, false);
    expect(sim.physics.colliderCount).toBe(count - tile.pieces!.length);
    const piece = tile.pieces![0]!;
    const hit = sim.physics.raycast(piece.reduce((s, p) => s + p[0], 0) / piece.length, tile.y + tile.hy + 2, piece.reduce((s, p) => s + p[1], 0) / piece.length, 0, -1, 0, 2.5);
    expect(hit?.chunk).not.toBe(tile.id);
  }, 60_000);

  it('a collapsed low-rise leaves a mound turned with its frame; a toppled tower a field along its fall', () => {
    const { sim } = world([TURNED, TOWER]);
    const physics = sim.physics;
    const low = cut(sim, TURNED);
    sim.breakChunks(sim.destruction.chunksOf(low).filter((c) => c.footed).map((c) => c.id));
    expect(sim.destruction.downIn(low)).toBe(low.count);
    const m = sim.destruction.mound(low)!;
    expect(m.yaw).toBe(low.poly!.frame.yaw);
    expect([...physics.moundList()].map((e) => e.mound)).toContainEqual(m);
    // Its flat top is the mound's box in its own turn: full height at each corner of it, the ground past its foot.
    const local = (u: number, v: number): { x: number; z: number } => ({ x: m.x + u * Math.cos(m.yaw!) + v * Math.sin(m.yaw!), z: m.z - u * Math.sin(m.yaw!) + v * Math.cos(m.yaw!) });
    for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const corner = local(su * (m.hx - 0.1), sv * (m.hz - 0.1));
      const hit = physics.raycast(corner.x, 10, corner.z, 0, -1, 0, 20)!;
      expect(10 - hit.t).toBeCloseTo(m.h, 1);
      const past = local(su * (m.hx + m.spread + 0.6), sv * (m.hz - 0.1));
      expect(10 - physics.raycast(past.x, 10, past.z, 0, -1, 0, 20)!.t).toBeLessThan(RUBBLE_HEIGHT + 0.05);
    }
    expect(m.hx).not.toBeCloseTo(m.hz, 0);
    // No chunk collider of it is left; a fallen piece under the mound left no heap of its own.
    for (const c of sim.destruction.chunksOf(low).slice(0, 40)) expect(sim.destruction.inMound(c.id, m)).toBe(true);

    // The tower: its base band's +u side and the near ends beside it gone, it topples toward +u; landed, its field stands.
    const tower = cut(sim, TOWER);
    const f = tower.footprint;
    const walls = sim.destruction.chunksOf(tower).filter((c) => c.kind === 'wall' && c.storey === 0 && tower.poly!.rule[c.id - tower.first]!.x - f.x > -0.3 * (f.w / 2));
    sim.breakChunks(walls.map((c) => c.id));
    const t = sim.destruction.topples.get(tower.index)!;
    expect(t).toMatchObject({ storey: 0, dir: 0 });
    expect(sim.destruction.mound(tower)).toBeNull();
    sim.destruction.setTopple({ ...t, stop: 90 });
    expect(sim.landTopple(tower.index)).toBe(true);
    const field = sim.destruction.field(tower)!;
    expect(field.yaw).toBe(tower.poly!.frame.yaw);
    expect([...physics.moundList()].map((e) => e.mound)).toContainEqual(field);
    // Out along +u from the tower (the frame's u axis in the world), a field's height over the street.
    const out = worldToFrame(tower.poly!.frame, field.x, field.z);
    expect(out.x).toBeGreaterThan(f.x + f.w / 2 + 3);
    expect(Math.abs(out.z - f.z)).toBeLessThan(0.05);
    const on = physics.raycast(field.x, 30, field.z, 0, -1, 0, 60)!;
    expect(30 - on.t).toBeCloseTo(field.h, 1);
    // Rebuilt: mound, field and every chunk collider gone.
    const before = [...physics.moundList()].length;
    sim.restoreBuilding(tower.index);
    sim.restoreBuilding(low.index);
    expect([...physics.moundList()].length).toBe(before - 2);
    expect(sim.destruction.topples.size).toBe(0);
    expect(sim.destruction.polyBuilt()).toEqual([]);
  }, 60_000);
});

describe("the simulation gives and takes Miami's polygon buildings", () => {
  const throttle = (seq: number, moveZ = -1): InputCommand => ({ seq, moveX: 0, moveZ, yaw: 0, buttons: 0 });
  /** A car `back` m outside the middle of a ground wall piece of the building, heading at it at `speed`, driven by player 1. */
  const carAt = (sim: Simulation, wall: Chunk, speed: number): void => {
    sim.spawnVehicles();
    const v = sim.vehicles.get(1)!;
    const n = { x: Math.sin(wall.yaw!), z: Math.cos(wall.yaw!) };
    sim.setVehicle({ ...v, x: wall.x + n.x * 5, z: wall.z + n.z * 5, yaw: Math.atan2(n.x, n.z), speed, driver: 1 });
    sim.setPlayer(1, { x: wall.x + n.x * 5, y: 0, z: wall.z + n.z * 5, vx: 0, vz: 0, yaw: 0, vehicle: 1 });
  };
  it("a car's hard hit on a whole building's wall cuts it and breaks the wall there; a slow nudge cuts nothing", () => {
    const wall = streetWall();
    {
      const { sim, colliders } = world([TURNED]);
      carAt(sim, wall, 25);
      const fallen: number[] = [];
      sim.onChunksFallen = (ids) => fallen.push(...ids);
      for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
      expect(sim.destruction.polyWakes).toBe(1);
      expect(sim.destruction.polyBuilt().map((b) => b.id)).toEqual([TURNED]);
      expect(colliders.excluded(at(TURNED))).toBe(true);
      expect(fallen.length).toBeGreaterThanOrEqual(1);
      expect(fallen.every((id) => polyOfChunk(id) === at(TURNED))).toBe(true);
      // The piece it drove at is down, and the car is through its outer face, slowed.
      const building = sim.destruction.polyBuilt()[0]!;
      expect(sim.destruction.isAlive(building.first + wall.id)).toBe(false);
      const v = sim.vehicles.get(1)!;
      const n = { x: Math.sin(wall.yaw!), z: Math.cos(wall.yaw!) };
      expect((v.x - wall.x) * n.x + (v.z - wall.z) * n.z).toBeLessThan(2.6);
      expect(v.speed).toBeLessThan(20);
    }
    {
      const { sim } = world([TURNED]);
      carAt(sim, wall, 3);
      for (let seq = 1; seq <= 60; seq++) sim.applyInput(1, throttle(seq, 0), TICK_DT);
      expect(sim.destruction.polyWakes).toBe(0);
      expect(sim.destruction.destroyedCount).toBe(0);
    }
    // Miami's destruction switched off for the room: the same crash is a plain crash into a solid wall.
    {
      const { sim, colliders } = world([TURNED], { miamiDestruction: false });
      expect(sim.miamiDestruction).toBe(false);
      expect(sim.miamiPolyOn).toBe(false);
      expect(sim.destruction.polys).toBeNull();
      carAt(sim, wall, 25);
      for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
      expect(sim.destruction.polyWakes).toBe(0);
      expect(colliders.excludedCount).toBe(0);
      const v = sim.vehicles.get(1)!;
      const n = { x: Math.sin(wall.yaw!), z: Math.cos(wall.yaw!) };
      expect((v.x - wall.x) * n.x + (v.z - wall.z) * n.z).toBeGreaterThan(1.5);
      expect(sim.destruction.near(wall.x, 1, wall.z, 5)).toEqual([]);
    }
  }, 120_000);

  it('taking the source away drops every cut building and keeps its holes for the next; freeAllPoly stands everything up', () => {
    const { sim, colliders } = world([TURNED, TOWER]);
    const physics = sim.physics;
    const before = physics.colliderCount;
    const meshes = physics.zoneMeshCount('miami');
    const woken: string[] = [];
    const freed: string[] = [];
    sim.onPolyWake = (b) => woken.push(b.id);
    sim.onPolyFree = (b) => freed.push(b.id);
    const low = cut(sim, TURNED);
    const tower = cut(sim, TOWER);
    const wall = sim.destruction.chunk(low.first + streetWall().id)!;
    const fallen = sim.breakChunks([wall.id, wall.id + 1]);
    expect(fallen.length).toBeGreaterThanOrEqual(2);
    expect(woken).toEqual([TURNED, TOWER]);
    // A whole cut building (a blast reached it and broke nothing) is freed by the sweep; a damaged one is not.
    expect(sim.freePolyBuilding(low.index)).toBe(false);
    expect(sim.freePolyBuilding(tower.index)).toBe(true);
    expect(freed).toEqual([TOWER]);
    expect(colliders.excluded(at(TOWER))).toBe(false);
    expect(sim.freePolyBuilding(tower.index)).toBe(false);

    // The client walks out of range: the source goes, the building's collision with it, its holes are kept.
    expect(sim.setMiamiPoly(null)).toEqual([]);
    expect(sim.miamiPolyOn).toBe(false);
    expect(freed).toEqual([TOWER, TURNED]);
    expect(sim.destruction.polyBuilt()).toEqual([]);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.colliderCount).toBe(before);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(sim.destruction.polyCounts.deferred).toBe(1);
    expect(sim.destruction.near(wall.x, 1, wall.z, 3)).toEqual([]);
    // ...and back in: cut again, the same pieces down, their colliders gone and the rest in.
    const back = sim.setMiamiPoly({ source, colliders });
    expect([...back].sort((p, q) => p - q)).toEqual([...fallen].sort((p, q) => p - q));
    expect(woken).toEqual([TURNED, TOWER, TURNED]);
    sim.stepPolyHandover(true);
    expect(colliders.excluded(at(TURNED))).toBe(true);
    expect(physics.raycast(wall.x + Math.sin(wall.yaw!) * 3, wall.y, wall.z + Math.cos(wall.yaw!) * 3, -Math.sin(wall.yaw!), 0, -Math.cos(wall.yaw!), 4.5)).toBeNull();
    // Giving the same source again changes nothing.
    expect(sim.setMiamiPoly({ source, colliders })).toEqual([]);
    expect(sim.destruction.polyWakes).toBe(3);

    // The zone going to sleep (the server): everything cut is stood up and freed, the damaged ones named.
    cut(sim, TOWER);
    const cursor = sim.destruction.order.length;
    const { restored, remap } = sim.freeAllPoly();
    expect(restored).toEqual([POLY_INDEX + at(TURNED)]);
    expect(remap(cursor)).toBe(0);
    expect(sim.destruction.order).toEqual([]);
    expect(sim.destruction.polyBuilt()).toEqual([]);
    expect(sim.destruction.polyCounts.deferred).toBe(0);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.colliderCount).toBe(before);
    expect(sim.setMiamiPoly(null)).toEqual([]);
    expect(sim.destruction.near(wall.x, 1, wall.z, 3)).toEqual([]);
    expect(sim.destruction.polyWakes).toBe(4);
  }, 60_000);

  it("a rebuild heard far from Miami drops what was kept aside; the server's chunk ids cut the building on a client", () => {
    const server = world([TURNED]).sim;
    const low = cut(server, TURNED);
    const fallen = server.breakChunks(server.destruction.chunksOf(low).filter((c) => c.kind === 'wall' && c.footed).slice(0, 3).map((c) => c.id));
    // A client in range: the ids alone cut it there, with its collision.
    const near = world([TURNED]);
    const woken: string[] = [];
    near.sim.onPolyWake = (b) => woken.push(b.id);
    expect(near.sim.applyDestroyed(fallen)).toEqual(fallen);
    expect(woken).toEqual([TURNED]);
    expect(near.colliders.excluded(at(TURNED))).toBe(true);
    expect(near.sim.destruction.chunksOf(near.sim.destruction.building(low.index)!).filter((c) => !near.sim.destruction.isAlive(c.id)).map((c) => c.id)).toEqual([...fallen].sort((p, q) => p - q));
    // A client with no source (far away): nothing is cut, and the rebuild forgets the ids.
    const far = new Simulation(CITY_WITH_BASE);
    expect(far.applyDestroyed(fallen)).toEqual([]);
    expect(far.destruction.polyCounts.deferred).toBe(1);
    expect(far.restoreBuilding(low.index)).toMatchObject({ ids: [] });
    expect(far.destruction.polyCounts.deferred).toBe(0);
    // The in-range client's rebuild frees it.
    expect(near.sim.restoreBuilding(low.index)).toMatchObject({ freed: true });
    expect(near.colliders.excludedCount).toBe(0);
  }, 60_000);
});

describe("the shared collider parts' exclusion set", () => {
  it('makes parts without excluded buildings in any order, empties a part whose buildings are all out, and survives the zone being freed', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    physics.buildZone('miami');
    const colliders = new BlockoutColliders(d);
    const b = at(TURNED);
    const mid = middle(b);
    const roofY = source.top[b]!;
    /** Whether the building's prism is solid: a ray down onto its middle meets its roof. */
    const solid = (): boolean => {
      const hit = physics.raycast(mid.x, roofY + 5, mid.z, 0, -1, 0, roofY + 4);
      return !!hit && Math.abs(hit.t - 5) < 0.05;
    };
    // Excluded before its part is in: the part is made without it when its turn comes.
    expect(colliders.exclude(physics, b)).toBe(true);
    expect(colliders.exclude(physics, b)).toBe(false);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    colliders.build(physics, [mid], 0, 100);
    const some = physics.zoneMeshCount('miami');
    expect(some).toBeGreaterThan(0);
    expect(solid()).toBe(false);
    // Included: its part is made again with it, at once; the count is the same.
    expect(colliders.include(physics, b)).toBe(true);
    expect(colliders.include(physics, b)).toBe(false);
    expect(physics.zoneMeshCount('miami')).toBe(some);
    expect(solid()).toBe(true);
    // Excluded while in: out at once.
    colliders.exclude(physics, b);
    expect(physics.zoneMeshCount('miami')).toBe(some);
    expect(solid()).toBe(false);
    // Every building of its part out: the part has no mesh, and the fill still finishes.
    const part = blockoutColliderParts(d).find((p) => p.buildings.includes(b))!;
    for (const o of part.buildings) colliders.exclude(physics, o);
    expect(colliders.excludedCount).toBe(part.buildings.length);
    expect(physics.hasZoneMesh('miami', part.key)).toBe(false);
    expect(physics.zoneMeshCount('miami')).toBe(some - 1);
    while (!colliders.done(physics)) expect(colliders.build(physics, [mid], 50_000)).toBeGreaterThan(0);
    expect(physics.zoneMeshCount('miami')).toBe(colliders.meshCount - 1);
    expect(colliders.build(physics, [mid], 50_000)).toBe(0);
    // One back: the part exists again with just that building.
    const other = part.buildings.find((o) => o !== b);
    if (other !== undefined) {
      colliders.include(physics, other);
      expect(physics.hasZoneMesh('miami', part.key)).toBe(true);
      expect(colliders.done(physics)).toBe(true);
      expect(solid()).toBe(false);
    }
    // The zone freed and opened again: the set is as it was (freeZone clears nothing), so the building stays out.
    physics.freeZone('miami');
    expect(colliders.excluded(b)).toBe(true);
    expect(colliders.include(physics, part.buildings.find((o) => o !== b && o !== other) ?? b)).toBe(part.buildings.length > 2 || other === undefined);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    physics.buildZone('miami');
    colliders.build(physics, [mid], 0, 100);
    if (part.buildings.length > 1) expect(physics.hasZoneMesh('miami', part.key)).toBe(true);
    expect(solid()).toBe(false);
    for (const o of part.buildings) colliders.include(physics, o);
    expect(colliders.excludedCount).toBe(0);
    expect(solid()).toBe(true);
    // removeZoneMesh: one mesh out by key, once.
    const count = physics.colliderCount;
    expect(physics.removeZoneMesh('miami', part.key)).toBe(true);
    expect(physics.removeZoneMesh('miami', part.key)).toBe(false);
    expect(physics.colliderCount).toBe(count - 1);
    expect(solid()).toBe(false);
  }, 120_000);
});

describe("the exclusion set under per-tile residency (F4 #1572)", () => {
  const REACH = 300;
  const FREE = REACH + MIAMI_TILE_SLACK;

  it('leaves residency to decide which parts are in: a tile that is out gets nothing from exclude or include, and comes back without the excluded', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    physics.buildZone('miami');
    const colliders = new BlockoutColliders(d);
    const b = at(TURNED);
    const mid = middle(b);
    const parts = blockoutColliderParts(d).filter((p) => p.buildings.includes(b));
    const tile = parts[0]!.tile;
    const roofY = source.top[b]!;
    /** Whether the building's prism is solid: a ray down onto its middle meets its roof. */
    const solid = (): boolean => {
      const hit = physics.raycast(mid.x, roofY + 5, mid.z, 0, -1, 0, roofY + 4);
      return !!hit && Math.abs(hit.t - 5) < 0.05;
    };
    const partsIn = (): number => parts.filter((p) => physics.hasZoneMesh('miami', p.key)).length;
    // Someone in South Beach, kilometres from the building in Brickell: its tile is not loaded.
    const far = [middle(at(DIAGONAL))];
    expect(Math.hypot(far[0]!.x - mid.x, far[0]!.z - mid.z)).toBeGreaterThan(2 * FREE);
    colliders.build(physics, far, Infinity, 0, REACH);
    expect(colliders.done(physics)).toBe(true);
    const elsewhere = physics.zoneMeshCount('miami');
    expect(elsewhere).toBeGreaterThan(0);
    expect(colliders.tileLoaded(tile)).toBe(false);

    // Excluded and included while its tile is out: the set changes, no mesh is made.
    expect(colliders.exclude(physics, b)).toBe(true);
    expect(colliders.excluded(b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(elsewhere);
    expect(colliders.include(physics, b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(elsewhere);
    expect(colliders.tileLoaded(tile)).toBe(false);
    expect(partsIn()).toBe(0);

    // Excluded, then its tile loads: its parts are made without it.
    colliders.exclude(physics, b);
    colliders.build(physics, [...far, mid], Infinity, 0, REACH);
    expect(colliders.tileLoaded(tile)).toBe(true);
    expect(colliders.done(physics)).toBe(true);
    const both = physics.zoneMeshCount('miami');
    expect(both).toBeGreaterThan(elsewhere);
    expect(solid()).toBe(false);

    // The tile freed (everyone near it left): its parts go, the building stays excluded.
    expect(colliders.trim(physics, far, FREE)).toBeGreaterThan(0);
    expect(colliders.tileLoaded(tile)).toBe(false);
    expect(partsIn()).toBe(0);
    expect(physics.zoneMeshCount('miami')).toBe(elsewhere);
    expect(colliders.excluded(b)).toBe(true);
    expect(colliders.excludedCount).toBe(1);
    // ... and made again when the tile loads again, still without it.
    colliders.build(physics, [...far, mid], Infinity, 0, REACH);
    expect(physics.zoneMeshCount('miami')).toBe(both);
    expect(solid()).toBe(false);
    // Included while its tile is in: solid at once.
    colliders.include(physics, b);
    expect(physics.zoneMeshCount('miami')).toBe(both);
    expect(solid()).toBe(true);

    // Included while its tile is out: nothing until the tile loads, then it is in its part.
    colliders.exclude(physics, b);
    colliders.trim(physics, far, FREE);
    colliders.include(physics, b);
    expect(partsIn()).toBe(0);
    expect(colliders.tileLoaded(tile)).toBe(false);
    colliders.build(physics, [...far, mid], Infinity, 0, REACH);
    expect(solid()).toBe(true);

    // Its tile loaded but its parts still waiting their turn (no budget): neither makes one out of turn.
    colliders.trim(physics, far, FREE);
    colliders.build(physics, [...far, mid], 0, 0, REACH);
    expect(colliders.tileLoaded(tile)).toBe(true);
    expect(colliders.done(physics)).toBe(false);
    colliders.exclude(physics, b);
    expect(partsIn()).toBe(0);
    colliders.include(physics, b);
    expect(partsIn()).toBe(0);
    colliders.exclude(physics, b);
    colliders.build(physics, [...far, mid], Infinity, 0, REACH);
    expect(colliders.done(physics)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(both);
    expect(solid()).toBe(false);

    // The zone freed and opened again: the tiles start over, the set is as it was.
    physics.freeZone('miami');
    expect(colliders.include(physics, b)).toBe(true);
    expect(colliders.exclude(physics, b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    physics.buildZone('miami');
    expect(colliders.tileLoaded(tile)).toBe(false);
    colliders.build(physics, [mid], Infinity, 0, REACH);
    expect(colliders.tileLoaded(tile)).toBe(true);
    expect(solid()).toBe(false);
    colliders.include(physics, b);
    expect(solid()).toBe(true);
    expect(colliders.excludedCount).toBe(0);
  }, 120_000);

  it('takes a building split over several parts out of every one of them, whenever it is excluded', () => {
    // (A host that keeps each mesh's size by key, in place of the physics world.)
    const host = (): ZoneMeshHost & { meshes: Map<number, number> } => {
      const meshes = new Map<number, number>();
      return { meshes, zoneOpen: () => true, zoneEpoch: () => 1, addZoneMesh: (_zone, m) => !meshes.has(m.key) && !!meshes.set(m.key, m.indices.length), removeZoneMesh: (_zone, key) => meshes.delete(key), hasZoneMesh: (_zone, key) => meshes.has(key), zoneMeshCount: () => meshes.size };
    };
    const all = blockoutColliderParts(d);
    const split = new Map<number, number>();
    for (const p of all) for (const o of p.buildings) split.set(o, (split.get(o) ?? 0) + 1);
    const b = [...split].find(([o, n]) => n > 2 && d.destructible[o])![0];
    const parts = all.filter((p) => p.buildings.includes(b));
    expect(parts.length).toBeGreaterThan(2);

    const whole = host();
    new BlockoutColliders(d).build(whole, [], Infinity);
    expect(whole.meshes.size).toBe(all.length);
    // Excluded once everything is in.
    const after = host();
    const late = new BlockoutColliders(d);
    late.build(after, [], Infinity);
    expect(late.exclude(after, b)).toBe(true);
    // Excluded before anything is.
    const before = host();
    const early = new BlockoutColliders(d);
    expect(early.exclude(before, b)).toBe(true);
    early.build(before, [], Infinity);
    expect(early.done(before)).toBe(true);
    expect([...after.meshes].sort((p, q) => p[0] - q[0])).toEqual([...before.meshes].sort((p, q) => p[0] - q[0]));
    for (const p of parts) {
      // A part that held only this building has no mesh; any other is smaller by its prisms.
      if (p.buildings.length === 1) expect(after.meshes.has(p.key)).toBe(false);
      else expect(after.meshes.get(p.key)!).toBeLessThan(whole.meshes.get(p.key)!);
    }
    for (const p of all) if (!parts.includes(p)) expect(after.meshes.get(p.key)).toBe(whole.meshes.get(p.key));
    // Back in: every mesh as it was.
    expect(late.include(after, b)).toBe(true);
    expect([...after.meshes].sort((p, q) => p[0] - q[0])).toEqual([...whole.meshes].sort((p, q) => p[0] - q[0]));
  }, 120_000);
});

describe("a turned chunk's lumps", () => {
  it('are the unturned chunk\'s, each placed in the chunk\'s own turn', () => {
    const plain: Chunk = { id: 4_200_123, building: 'x', x: 100, y: 6, z: -50, hx: 1.6, hy: 1.4, hz: 0.15, kind: 'wall', storey: 1 };
    const flat = chunkLumps(plain);
    expect(chunkLumps({ ...plain, yaw: 0 })).toEqual(flat);
    for (const yaw of [0.65, -2.2, Math.PI / 2]) {
      const turned = chunkLumps({ ...plain, yaw });
      expect(turned.length).toBe(flat.length);
      turned.forEach((l, i) => {
        const o = flat[i]!;
        const [dx, dz] = [o.x - plain.x, o.z - plain.z];
        expect(l.x).toBeCloseTo(plain.x + dx * Math.cos(yaw) + dz * Math.sin(yaw), 9);
        expect(l.z).toBeCloseTo(plain.z - dx * Math.sin(yaw) + dz * Math.cos(yaw), 9);
        expect({ ...l, x: 0, z: 0 }).toEqual({ ...o, x: 0, z: 0 });
      });
      // Along the wall, not across the world's axes: every lump is within the wall's thickness of its line.
      const [ax, az] = [Math.cos(yaw), -Math.sin(yaw)];
      for (const l of turned) expect(Math.abs((l.x - plain.x) * az - (l.z - plain.z) * ax)).toBeLessThan(plain.hz + 1e-9);
    }
  });
});
