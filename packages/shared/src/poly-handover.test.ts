import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { POLY_INDEX, type Chunk, type DestructibleBuilding } from './destruction';
import type { InputCommand } from './input';
import { initPhysics, type PhysicsWorld } from './physics';
import { POLY_COLLIDERS_A_TICK, Simulation } from './sim';
import { CITY_WITH_BASE } from './world/military';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { BlockoutColliders, blockoutColliderParts } from './world/miami/blockout-physics';
import { MIAMI_TILE_SLACK } from './world/miami/residency';
import { polySource } from './world/miami/poly-source';

/**
 * The hand-over of a cut Miami polygon building from its tile's shared collider part to its own chunks' colliders, a
 * slice a tick (F6 #1574, Simulation's hand-over in sim.ts): at every tick of it the building is solid wherever it
 * stands, it leaves its shared part only with its last chunk, a piece that falls meanwhile gets no collider, and at
 * the end the physics world is exactly what cutting it all at once makes. On the real blockout.
 */
beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);

const BIG = 'dt-w467880491'; // downtown, a thousand chunks: four slices
const TOWER = 'bk-w294683622'; // 621 chunks: three slices
const SMALL = 'bk-w640369108'; // 158 chunks: one slice, handed over in the tick of its hit

const at = (id: string): number => {
  const b = d.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
const middle = (b: number): { x: number; z: number } => ({ x: (source.bounds[b * 4]! + source.bounds[b * 4 + 2]!) / 2, z: (source.bounds[b * 4 + 1]! + source.bounds[b * 4 + 3]!) / 2 });

/** A simulation with Miami's zone built, the parts round the given buildings in, the source given, and a clock the test moves. */
function world(ids: readonly string[]): { sim: Simulation; colliders: BlockoutColliders; tick: () => void } {
  const sim = new Simulation(CITY_WITH_BASE);
  let now = 100;
  sim.clock = () => now;
  sim.physics.buildZone('miami');
  const colliders = new BlockoutColliders(d);
  colliders.build(sim.physics, ids.map((id) => middle(at(id))), 0, 200);
  sim.setMiamiPoly({ source, colliders });
  return { sim, colliders, tick: () => void now++ };
}

const normal = (c: Chunk): { x: number; z: number } => ({ x: Math.sin(c.yaw!), z: Math.cos(c.yaw!) });
/** A ray at a wall piece's middle from `back` m outside it, along its inward normal. */
const rayAt = (physics: PhysicsWorld, c: Chunk, back: number, max: number) => {
  const n = normal(c);
  return physics.raycast(c.x + n.x * back, c.y, c.z + n.z * back, -n.x, 0, -n.z, max);
};

/**
 * A building's ground wall pieces with nothing else within 1.5 m of the point a metre in front of them (as a probe
 * fracture has them: `i` is the piece's place in the building, the same once it is cut).
 */
function openWalls(id: string): { i: number; c: Chunk }[] {
  const b = at(id);
  const f = source.fracture(b, 0);
  const out: { i: number; c: Chunk }[] = [];
  f.chunks.forEach((c, i) => {
    if (c.kind !== 'wall' || !c.footed || f.wallLength[i]! < 1.5) return;
    const n = normal(c);
    const x = c.x + n.x;
    const z = c.z + n.z;
    if (source.near(x, z, 1.5, true).every((o) => o === b) && source.distance(b, x, z) > 0.8) out.push({ i, c });
  });
  if (out.length < 8) throw new Error(`${id}: only ${out.length} wall pieces with open ground in front`);
  return out;
}

/** Every open ground wall of a cut (or whole) building stops a ray from a metre out at its face. */
function solid(physics: PhysicsWorld, walls: readonly { i: number; c: Chunk }[], skip: ReadonlySet<number> = new Set()): void {
  for (const { i, c } of walls) {
    if (skip.has(i)) continue;
    const stop = rayAt(physics, c, 1, 3);
    expect(stop, `wall piece ${i}`).not.toBeNull();
    expect(Math.abs(stop!.t - (1 - c.hz)), `wall piece ${i}`).toBeLessThan(0.02);
  }
}

/** The blast that cuts a building: a small charge just outside a wall piece. Returns the chunk ids it reaches. */
function hitWall(sim: Simulation, c: Chunk): number[] {
  const n = normal(c);
  return sim.destruction.near(c.x + n.x * 0.4, c.y, c.z + n.z * 0.4, 0.8);
}

describe("a cut polygon building's colliders go in a slice a tick", () => {
  it('is solid at every tick, stays in its shared part until the last slice, and ends as cutting it at once does', () => {
    const walls = openWalls(BIG);
    const b = at(BIG);
    const { sim, colliders, tick } = world([BIG]);
    const physics = sim.physics;
    const before = physics.colliderCount;
    const meshes = physics.zoneMeshCount('miami');
    solid(physics, walls);

    const target = walls[0]!;
    const reached = hitWall(sim, target.c);
    const building = sim.destruction.building(POLY_INDEX + b)!;
    expect(building.count).toBeGreaterThan(3 * POLY_COLLIDERS_A_TICK);
    expect(reached).toContain(building.first + target.i);
    // The tick of the hit: the first slice is in (nearest the hit), the rest wait, the prism is still in its part.
    const slices = Math.ceil(building.count / POLY_COLLIDERS_A_TICK);
    expect(sim.polyPending).toBe(building.count - POLY_COLLIDERS_A_TICK);
    expect(sim.polyHandingOver(building.index)).toBe(true);
    expect(colliders.excluded(b)).toBe(false);
    expect(physics.colliderCount).toBeGreaterThanOrEqual(before + POLY_COLLIDERS_A_TICK);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    // The piece the blast reached is in the first slice: a ray that starts inside the prism's face (2 cm into the
    // wall, where the prism's own face is behind it) meets nothing of the prism and stops in that chunk.
    const n = normal(target.c);
    const inside = physics.raycast(target.c.x + n.x * (target.c.hz - 0.02), target.c.y, target.c.z + n.z * (target.c.hz - 0.02), -n.x, 0, -n.z, 0.5);
    expect(inside?.chunk).toBe(building.first + target.i);

    // The blast breaks what it reached, and a far piece falls before its turn (it is still waiting).
    const fallen = sim.breakChunks(reached);
    expect(fallen).toContain(building.first + target.i);
    const far = walls.reduce((best, w) => ((w.c.x - target.c.x) ** 2 + (w.c.z - target.c.z) ** 2 > (best.c.x - target.c.x) ** 2 + (best.c.z - target.c.z) ** 2 ? w : best));
    const during = physics.colliderCount;
    const farFell = sim.breakChunks([building.first + far.i]);
    expect(farFell).toContain(building.first + far.i);
    const down = new Set([...fallen, ...farFell].map((id) => id - building.first));
    // (No collider was made for the far piece and then dropped: at most its rubble slab was added.)
    expect(physics.colliderCount - during).toBeLessThanOrEqual(farFell.length);

    // Every tick until the last: all its walls solid (the broken ones too: the hole opens at the end), the prism in.
    for (let k = 1; k < slices; k++) {
      solid(physics, walls);
      expect(colliders.excluded(b)).toBe(false);
      expect(rayAt(physics, target.c, 1, 3)?.chunk).toBeUndefined();
      tick();
      sim.stepPolyHandover();
      // A second call in the same tick of the clock adds nothing.
      const pending = sim.polyPending;
      sim.stepPolyHandover();
      expect(sim.polyPending).toBe(pending);
      expect(pending).toBeLessThanOrEqual(Math.max(0, building.count - (k + 1) * POLY_COLLIDERS_A_TICK));
    }
    // The last slice: out of its shared part, its collision its standing chunks alone, the holes open.
    expect(sim.polyPending).toBe(0);
    expect(sim.polyHandingOver(building.index)).toBe(false);
    expect(colliders.excluded(b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    solid(physics, walls, down);
    for (const { i, c } of walls) if (!down.has(i)) expect(rayAt(physics, c, 1, 3)!.chunk).toBe(building.first + i);
    expect(rayAt(physics, target.c, 1, 2.5)).toBeNull();
    expect(rayAt(physics, far.c, 1, 2.5)).toBeNull();

    // The same hits on a building cut all at once: the same world.
    const ref = world([BIG]);
    const refReached = hitWall(ref.sim, target.c);
    ref.sim.stepPolyHandover(true);
    expect(refReached).toEqual(reached);
    expect(ref.sim.breakChunks(refReached)).toEqual(fallen);
    expect(ref.sim.breakChunks([building.first + far.i])).toEqual(farFell);
    expect(physics.colliderCount).toBe(ref.sim.physics.colliderCount);
    expect([...physics.moundList()].length).toBe([...ref.sim.physics.moundList()].length);

    // Its rebuild puts everything back.
    sim.restoreBuilding(building.index);
    expect(physics.colliderCount).toBe(before);
    expect(colliders.excludedCount).toBe(0);
    solid(physics, walls);
  }, 120_000);

  it('a building of one slice is handed over in the tick of its hit, as before', () => {
    const walls = openWalls(SMALL);
    const { sim, colliders } = world([SMALL]);
    const reached = hitWall(sim, walls[0]!.c);
    const building = sim.destruction.building(POLY_INDEX + at(SMALL))!;
    expect(building.count).toBeLessThanOrEqual(POLY_COLLIDERS_A_TICK);
    expect(sim.polyPending).toBe(0);
    expect(colliders.excluded(at(SMALL))).toBe(true);
    sim.breakChunks(reached);
    expect(rayAt(sim.physics, walls[0]!.c, 1, 2.5)).toBeNull();
  }, 60_000);

  it('buildings cut in one tick share the tick, the first cut first', () => {
    const { sim, colliders, tick } = world([TOWER, BIG]);
    const tower = sim.destruction.ensureBuilding(POLY_INDEX + at(TOWER))!;
    const big = sim.destruction.ensureBuilding(POLY_INDEX + at(BIG))!;
    const total = tower.count + big.count;
    expect(sim.polyPending).toBe(total - POLY_COLLIDERS_A_TICK);
    let ticks = 0;
    let towerDone = -1;
    while (sim.polyPending > 0) {
      tick();
      sim.stepPolyHandover();
      ticks++;
      expect(sim.polyPending).toBe(Math.max(0, total - (ticks + 1) * POLY_COLLIDERS_A_TICK));
      if (towerDone < 0 && colliders.excluded(at(TOWER))) {
        towerDone = ticks;
        expect(colliders.excluded(at(BIG))).toBe(false);
      }
    }
    expect(ticks).toBe(Math.ceil(total / POLY_COLLIDERS_A_TICK) - 1);
    expect(towerDone).toBe(Math.ceil(tower.count / POLY_COLLIDERS_A_TICK) - 1);
    expect(colliders.excluded(at(BIG))).toBe(true);
  }, 60_000);

  it("a player's input moves it on once a tick of the clock (a client's prediction)", () => {
    const { sim, tick } = world([BIG]);
    const spot = middle(at(BIG));
    sim.setPlayer(1, { x: spot.x + 80, y: 0, z: spot.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const building = sim.destruction.ensureBuilding(POLY_INDEX + at(BIG))!;
    const input = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    const left = building.count - POLY_COLLIDERS_A_TICK;
    expect(sim.polyPending).toBe(left);
    // The same tick as the hit: nothing more.
    sim.applyInput(1, input(1), TICK_DT);
    expect(sim.polyPending).toBe(left);
    tick();
    // A snapshot's replay is many inputs in one tick: one slice.
    for (let seq = 2; seq < 8; seq++) sim.applyInput(1, input(seq), TICK_DT);
    expect(sim.polyPending).toBe(left - POLY_COLLIDERS_A_TICK);
  }, 60_000);

  it("a car's hard hit ends the hand-over of the building it hits in that tick, so the car goes through its hole", () => {
    const walls = openWalls(BIG);
    // A wall with 8 m of open ground in front of it for the run-up.
    const wall = walls.find(({ c }) => [3, 5, 8].every((back) => source.near(c.x + normal(c).x * back, c.z + normal(c).z * back, 3, true).every((o) => o === at(BIG))));
    if (!wall) throw new Error('no wall with a run-up');
    const { sim, colliders, tick } = world([BIG]);
    const n = normal(wall.c);
    sim.spawnVehicles();
    const v = sim.vehicles.get(1)!;
    sim.setVehicle({ ...v, x: wall.c.x + n.x * 5, z: wall.c.z + n.z * 5, yaw: Math.atan2(n.x, n.z), speed: 25, driver: 1 });
    sim.setPlayer(1, { x: wall.c.x + n.x * 5, y: 0, z: wall.c.z + n.z * 5, vx: 0, vz: 0, yaw: 0, vehicle: 1 });
    const input = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });
    let cutAt = -1;
    for (let seq = 1; seq <= 20; seq++) {
      sim.applyInput(1, input(seq), TICK_DT);
      if (cutAt < 0 && sim.destruction.polyWakes) {
        cutAt = seq;
        // The tick of the hit: all thousand colliders in, out of its part.
        expect(sim.polyPending).toBe(0);
        expect(colliders.excluded(at(BIG))).toBe(true);
      }
      tick();
    }
    expect(cutAt).toBeGreaterThan(0);
    const building = sim.destruction.building(POLY_INDEX + at(BIG))!;
    expect(sim.destruction.isAlive(building.first + wall.i)).toBe(false);
    const car = sim.vehicles.get(1)!;
    expect((car.x - wall.c.x) * n.x + (car.z - wall.c.z) * n.z).toBeLessThan(2.6);
  }, 60_000);

  it("its tile freed by residency in the middle: the chunks stay and finish, and the tile's parts come back without it", () => {
    const REACH = 300;
    const FREE = REACH + MIAMI_TILE_SLACK;
    const walls = openWalls(BIG);
    const b = at(BIG);
    const here = [middle(b)];
    // (Nobody within reach of any of Miami's tiles.)
    const away = [{ x: here[0]!.x + 50_000, z: here[0]!.z }];
    const parts = blockoutColliderParts(d).filter((p) => p.buildings.includes(b));
    /** A simulation whose colliders hold only the tiles round the building, as a zone's fill makes them. */
    const tiled = (): { sim: Simulation; colliders: BlockoutColliders; tick: () => void } => {
      const sim = new Simulation(CITY_WITH_BASE);
      let now = 100;
      sim.clock = () => now;
      sim.physics.buildZone('miami');
      const colliders = new BlockoutColliders(d);
      colliders.build(sim.physics, here, Infinity, 0, REACH);
      sim.setMiamiPoly({ source, colliders });
      return { sim, colliders, tick: () => void now++ };
    };
    const { sim, colliders, tick } = tiled();
    const physics = sim.physics;
    const partsIn = (): number => parts.filter((p) => physics.hasZoneMesh('miami', p.key)).length;
    const before = physics.colliderCount;
    const meshes = physics.zoneMeshCount('miami');
    expect(partsIn()).toBe(parts.length);
    solid(physics, walls);

    // Cut, one slice in the tick of the hit and one more the next: half way.
    const target = walls[0]!;
    hitWall(sim, target.c);
    const building = sim.destruction.building(POLY_INDEX + b)!;
    const slices = Math.ceil(building.count / POLY_COLLIDERS_A_TICK);
    expect(slices).toBeGreaterThanOrEqual(4);
    tick();
    sim.stepPolyHandover();
    expect(sim.polyPending).toBe(building.count - 2 * POLY_COLLIDERS_A_TICK);
    expect(sim.polyHandingOver(building.index)).toBe(true);
    expect(colliders.excluded(b)).toBe(false);
    solid(physics, walls);

    // Everyone leaves and residency frees the tile: its shared parts go (the prism with them), the chunk colliders
    // already in stay, and the hand-over is still on. What is not in yet is not solid, as nothing of a tile nobody is
    // near is: the whole buildings round it went with the same parts.
    const half = physics.colliderCount;
    expect(colliders.trim(physics, away, FREE)).toBeGreaterThan(0);
    expect(colliders.tileLoaded(parts[0]!.tile)).toBe(false);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(half - meshes);
    expect(sim.polyHandingOver(building.index)).toBe(true);
    expect(colliders.excluded(b)).toBe(false);
    // (The piece the blast reached was in the first slice: it still stops a ray, and it is that chunk.)
    expect(rayAt(physics, target.c, 1, 3)?.chunk).toBe(building.first + target.i);

    // The hand-over goes on at its pace and ends: the building is excluded, and that adds no part of a tile that is out.
    for (let k = 2; k < slices; k++) {
      expect(sim.polyPending).toBeGreaterThan(0);
      tick();
      sim.stepPolyHandover();
      expect(physics.zoneMeshCount('miami')).toBe(0);
    }
    expect(sim.polyPending).toBe(0);
    expect(sim.polyHandingOver(building.index)).toBe(false);
    expect(colliders.excluded(b)).toBe(true);
    expect(partsIn()).toBe(0);
    // Its collision is its standing chunks alone, every one of them: the world a building cut with its tile out has.
    solid(physics, walls);
    for (const { i, c } of walls) expect(rayAt(physics, c, 1, 3)!.chunk).toBe(building.first + i);
    const ref = tiled();
    ref.colliders.trim(ref.sim.physics, away, FREE);
    hitWall(ref.sim, target.c);
    ref.sim.stepPolyHandover(true);
    expect(ref.colliders.excluded(b)).toBe(true);
    expect(physics.colliderCount).toBe(ref.sim.physics.colliderCount);

    // Someone comes back: the tile's parts are made again, without the building. Nothing of it is solid twice: a
    // broken wall is a hole at once (no prism behind it).
    colliders.build(physics, here, Infinity, 0, REACH);
    expect(colliders.done(physics)).toBe(true);
    expect(colliders.excluded(b)).toBe(true);
    const only = parts.filter((p) => p.buildings.length === 1).length;
    expect(physics.zoneMeshCount('miami')).toBe(meshes - only);
    sim.breakChunks([building.first + target.i]);
    expect(rayAt(physics, target.c, 1, 2.5)).toBeNull();
    solid(physics, walls, new Set([target.i]));

    // Its rebuild puts everything back as it was before the hit.
    sim.restoreBuilding(building.index);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(physics.colliderCount).toBe(before);
    solid(physics, walls);

    // The other way round: the tile is freed and loads again before the hand-over ends. The parts come back with the
    // building (it isn't excluded until its last slice: solid twice over meanwhile, as in any hand-over), and the last
    // slice takes it out of them.
    tick();
    hitWall(sim, target.c);
    const again = sim.destruction.building(POLY_INDEX + b)!;
    colliders.trim(physics, away, FREE);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    tick();
    sim.stepPolyHandover();
    colliders.build(physics, here, Infinity, 0, REACH);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(sim.polyHandingOver(again.index)).toBe(true);
    expect(colliders.excluded(b)).toBe(false);
    expect(partsIn()).toBe(parts.length);
    solid(physics, walls);
    for (let k = 2; k < slices; k++) {
      tick();
      sim.stepPolyHandover();
    }
    expect(sim.polyPending).toBe(0);
    expect(colliders.excluded(b)).toBe(true);
    expect(physics.zoneMeshCount('miami')).toBe(meshes - only);
    for (const { i, c } of walls) expect(rayAt(physics, c, 1, 3)!.chunk).toBe(again.first + i);

    // Rebuilt while its tile is out: its chunks go, no part is made for it, and the tile loads whole.
    colliders.trim(physics, away, FREE);
    sim.restoreBuilding(again.index);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.zoneMeshCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(before - meshes);
    colliders.build(physics, here, Infinity, 0, REACH);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
    expect(physics.colliderCount).toBe(before);
    solid(physics, walls);
  }, 120_000);

  it('a free, a rebuild or the source taken away in the middle leaves nothing behind', () => {
    const walls = openWalls(BIG);
    const { sim, colliders, tick } = world([BIG, TOWER]);
    const physics = sim.physics;
    const before = physics.colliderCount;
    const meshes = physics.zoneMeshCount('miami');
    const clean = (): void => {
      expect(sim.polyPending).toBe(0);
      expect(colliders.excludedCount).toBe(0);
      expect(physics.colliderCount).toBe(before);
      expect(physics.zoneMeshCount('miami')).toBe(meshes);
      expect(sim.destruction.polyBuilt()).toEqual([]);
      solid(physics, walls);
    };
    const cut = (id: string): DestructibleBuilding => sim.destruction.ensureBuilding(POLY_INDEX + at(id))!;

    // The sweep frees a whole building one slice in.
    let big = cut(BIG);
    expect(sim.polyPending).toBeGreaterThan(0);
    expect(sim.freePolyBuilding(big.index)).toBe(true);
    clean();
    tick();
    sim.stepPolyHandover();
    clean();

    // A rebuild two slices in, with a piece down: the one behind it in the queue still finishes.
    big = cut(BIG);
    const tower = cut(TOWER);
    tick();
    sim.stepPolyHandover();
    sim.breakChunks([big.first + walls[0]!.i]);
    expect(sim.polyHandingOver(big.index)).toBe(true);
    sim.restoreBuilding(big.index);
    expect(sim.polyHandingOver(big.index)).toBe(false);
    expect(sim.polyHandingOver(tower.index)).toBe(true);
    for (let i = 0; i < 4; i++) {
      tick();
      sim.stepPolyHandover();
    }
    expect(sim.polyPending).toBe(0);
    expect(colliders.excluded(at(TOWER))).toBe(true);
    expect(colliders.excluded(at(BIG))).toBe(false);
    expect(sim.freePolyBuilding(tower.index)).toBe(true);
    clean();

    // The source taken away mid hand-over (the zone going to sleep is freeAllPoly first, then this).
    cut(BIG);
    cut(TOWER);
    sim.freeAllPoly();
    sim.setMiamiPoly(null);
    expect(sim.polyPending).toBe(0);
    expect(colliders.excludedCount).toBe(0);
    expect(physics.colliderCount).toBe(before);
    expect(physics.zoneMeshCount('miami')).toBe(meshes);
  }, 120_000);
});
