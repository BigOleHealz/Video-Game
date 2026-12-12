import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BLAST_CHUNK_RADIUS, CITY_WITH_BASE, decodeBlockout, Destruction, frameToWorld, HIMARS_REACH, initPhysics, POLY_INDEX, polyFirstId, polyOfChunk, Simulation, TICK_DT, toppleBlockOf, toppleLandTicks, type DestructibleBuilding, type Topple } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { polySource } from '@game/shared/miami-poly';
import { CollapseView } from './collapse-view';
import { DestructionView } from './destruction-view';
import { MiamiBlockoutView } from './miami/miami-blockout-view';
import { MiamiPolyView } from './miami/miami-poly-view';
import { PolySession } from './poly-session';

/**
 * Real Miami's polygon buildings in a world session's prediction (F6 #1574): the same wiring main.ts makes, on the real
 * blockout, with the real simulation, debris view, collapse view and cut-building view.
 */
beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);
const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall (nine bands), 37 degrees
const BIG = 'dt-w467880491'; // downtown, a thousand chunks
const at = (id: string): number => d.ids.indexOf(id);
const middle = (b: number): { x: number; z: number } => ({ x: (source.bounds[b * 4]! + source.bounds[b * 4 + 2]!) / 2, z: (source.bounds[b * 4 + 1]! + source.bounds[b * 4 + 3]!) / 2 });
const material = () => new THREE.MeshBasicNodeMaterial();

function session() {
  const sim = new Simulation(CITY_WITH_BASE, { deferIsles: true });
  let now = 1000;
  sim.clock = () => now;
  sim.physics.buildZone('miami');
  const colliders = new BlockoutColliders(d);
  colliders.build(sim.physics, [TURNED, TOWER].map((id) => middle(at(id))), 0, 200);
  const debris = new DestructionView(sim.destruction, 80);
  debris.polyTint = () => 0xb3a996;
  const dust: number[][] = [];
  const collapse = new CollapseView(sim.destruction, material(), { dust: (...box) => dust.push(box), smoulder: () => {} });
  collapse.polyTint = () => 0xb3a996;
  const blockout = new MiamiBlockoutView(d, { asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() }, null);
  blockout.buildAll();
  const view = new MiamiPolyView(d, material(), sim.destruction, blockout, null);
  debris.addSkin(view);
  sim.onPolyWake = (b) => view.wake(b);
  sim.onPolyFree = (b) => view.free(b);
  const lands = new Map<number, number>();
  const shown: number[][] = [];
  const poly = new PolySession(sim, lands, {
    fell: (ids) => {
      shown.push([...ids]);
      collapse.fell(ids, false);
      debris.absorb();
    },
    landed: (index) => collapse.landed(index, false),
    forget: (before) => {
      debris.forgetPoly(before);
      collapse.forget((index) => index >= POLY_INDEX);
    },
  });
  /** A frame of the session: the debris view, then the cut buildings' meshes. */
  const frame = (): void => {
    debris.update(1 / 30, []);
    view.update(Infinity, 0, 0);
  };
  return { sim, colliders, debris, collapse, blockout, view, poly, lands, shown, dust, frame, tick: () => void now++, now: () => now };
}

/** A building's ground wall piece facing the way with the most open ground (a blast at its foot). */
const groundWall = (sim: Simulation, b: DestructibleBuilding) => sim.destruction.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 0)!;

describe("Miami's polygon buildings in the prediction (F6 #1574)", () => {
  it('cuts a building at a blast, draws it by its own mesh, and at its rebuild puts everything back', () => {
    const s = session();
    const base = s.sim.physics.colliderCount;
    s.poly.install(source, s.colliders);
    expect(s.poly.on).toBe(true);
    const b = at(TURNED);
    // The server's chunk ids come in a snapshot: the building is cut here, its mesh queued, its massing still whole.
    const first = polyFirstId(b);
    const fell = s.sim.applyDestroyed([first + 3, first + 4]);
    expect(fell.length).toBe(2);
    const building = s.sim.destruction.building(POLY_INDEX + b)!;
    expect(building.poly!.b).toBe(b);
    expect(s.view.counts.pending).toBe(1);
    expect(s.blockout.isCut(b)).toBe(false);
    s.frame();
    // Built: drawn by its mesh, out of the massing, out of its shared collider part; two heaps turned with the building.
    expect(s.view.counts).toMatchObject({ meshes: 1, pending: 0 });
    expect(s.blockout.isCut(b)).toBe(true);
    expect(s.colliders.excluded(b)).toBe(true);
    const rubble = s.debris.group.children.find((c) => (c as THREE.Mesh).geometry?.getAttribute('position') && c.visible && !(c as THREE.InstancedMesh).isInstancedMesh) as THREE.Mesh;
    expect(rubble.geometry.getAttribute('position').count).toBe(2 * 5 * 6);
    // The rebuild: the mesh and the heaps go, the massing and the shared part are back, nothing is held.
    const index = POLY_INDEX + b;
    const { ids, remap } = s.sim.restoreBuilding(index);
    s.debris.restore(building.id, ids, remap);
    s.collapse.restore(index);
    expect(s.sim.destruction.building(index)).toBeUndefined();
    expect(s.view.counts).toMatchObject({ meshes: 0, pending: 0 });
    expect(s.blockout.isCut(b)).toBe(false);
    expect(s.colliders.excludedCount).toBe(0);
    expect(s.sim.destruction.polyCounts).toMatchObject({ tables: 0, chunks: 0, deferred: 0 });
    s.frame();
    expect(s.debris.debrisCount).toBe(0);
    expect(rubble.visible).toBe(false);
    // The next blast after the rebuild is seen (the debris view's place in the destruction log moved with it).
    expect(s.sim.applyDestroyed([first + 5]).length).toBe(1);
    s.frame();
    expect(s.debris.debrisCount).toBeGreaterThan(0);
    s.poly.drop();
    expect(s.sim.physics.colliderCount).toBe(base);
  });

  it('keeps a topple told before the blockout is in, and stands its field when the source comes', () => {
    const s = session();
    const b = at(TOWER);
    const index = POLY_INDEX + b;
    // What the server knows of the tower: a probe cut of it (another world), half its base knocked out toward +u.
    const probe = new Simulation(CITY_WITH_BASE, { deferIsles: true });
    probe.setMiamiPoly({ source, colliders: { exclude: () => false, include: () => false } });
    const tower = probe.destruction.ensureBuilding(index)!;
    const walls = probe.destruction.chunksOf(tower).filter((c) => c.kind === 'wall' && c.storey === 0);
    const u = (c: { id: number }): number => tower.poly!.rule[c.id - tower.first]!.x;
    walls.sort((p, q) => u(q) - u(p) || p.id - q.id);
    const down = probe.breakChunks(walls.slice(0, Math.ceil(walls.length * 0.6)).map((c) => c.id));
    const toppled = probe.destruction.takeTopples();
    expect(toppled).toEqual([index]);
    const t = probe.destruction.topples.get(index)!;
    const topple: Topple = { building: index, storey: t.storey, dir: t.dir, seed: 5, start: s.now() - 2000, stop: 80 };
    // Here: no source yet (the client is far from Miami). The chunk ids are kept aside and the topple is kept.
    expect(s.sim.applyDestroyed(down)).toEqual([]);
    expect(s.sim.destruction.ensureBuilding(index)).toBeUndefined();
    expect(s.poly.topple(topple)).toBe(true);
    expect(s.poly.topple({ ...topple, building: 3 })).toBe(false);
    expect([...s.poly.pending.keys()]).toEqual([index]);
    expect(s.lands.size).toBe(0);
    // The blockout comes: the building is cut with its chunks down (shown as old damage: no flying debris), and the
    // topple has its landing tick, long past.
    s.poly.install(source, s.colliders);
    expect(s.shown.length).toBe(1);
    expect(s.shown[0]!.length).toBe(down.length);
    expect(s.poly.pending.size).toBe(0);
    const cut = s.sim.destruction.building(index)!;
    expect(s.lands.get(index)).toBe(topple.start + toppleLandTicks(toppleBlockOf(cut, topple.storey, topple.dir).height, topple.stop));
    expect(s.debris.debrisCount).toBe(0);
    expect(s.sim.destruction.topples.get(index)).toMatchObject({ storey: t.storey, dir: t.dir, landed: false });
    // The session lands it (main.ts landTopples): its field stands in the physics and is drawn, turned with the building.
    expect(s.sim.landTopple(index)).toBe(true);
    s.collapse.landed(index, false);
    const field = s.sim.destruction.field(cut)!;
    expect(field.yaw).toBeCloseTo(cut.poly!.frame.yaw, 9);
    const mesh = s.collapse.group.children.find((c) => c.name === `field:${cut.id}`) as THREE.Mesh;
    expect(mesh.position.x).toBeCloseTo(field.x, 6);
    expect(mesh.position.z).toBeCloseTo(field.z, 6);
    expect(mesh.rotation.y).toBeCloseTo(field.yaw!, 9);
    // The field's far end lies along the building's own +u or -u, not the world's x.
    const f = cut.footprint;
    const mid = frameToWorld(cut.poly!.frame, f.x, f.z);
    const along = { x: cut.poly!.frame.cos, z: -cut.poly!.frame.sin };
    const off = { x: field.x - mid.x, z: field.z - mid.z };
    expect(Math.abs(off.x * along.z - off.z * along.x)).toBeLessThan(1);
    expect(Math.abs(off.x * along.x + off.z * along.z)).toBeGreaterThan(5);
    s.frame();
    expect(s.view.counts.meshes).toBe(1);
    // Leaving Miami: everything of it goes, the damage and the landed topple kept aside in the simulation...
    s.poly.drop();
    expect(s.view.counts).toMatchObject({ meshes: 0, pending: 0 });
    expect(s.collapse.count).toBe(0);
    expect(s.sim.destruction.polyCounts).toMatchObject({ tables: 0, chunks: 0, deferred: 1 });
    expect(s.sim.destruction.order.some((id) => polyOfChunk(id) >= 0)).toBe(false);
    // ...and coming back shows it again as it was: the hole, the field, no debris thrown.
    s.poly.install(source, s.colliders);
    s.frame();
    expect(s.view.counts.meshes).toBe(1);
    expect(s.collapse.group.children.some((c) => c.name === `field:${cut.id}`)).toBe(true);
    expect(s.debris.debrisCount).toBe(0);
    expect(s.sim.destruction.downIn(s.sim.destruction.building(index)!)).toBe(down.length);
    // The server's rebuild while it is cut here, then one for a building that isn't: nothing is left either way.
    s.poly.drop();
    expect(s.poly.rebuiltUncut(index)).toBe(true);
    expect(s.sim.destruction.polyCounts.deferred).toBe(0);
    expect(s.sim.destruction.topples.has(index)).toBe(false);
    s.poly.install(source, s.colliders);
    expect(s.sim.destruction.building(index)).toBeUndefined();
    expect(s.view.counts.meshes + s.view.counts.pending).toBe(0);
  });

  it('leaves nothing behind when the world session ends: no table, mesh, exclusion or collider of a polygon building', () => {
    const s = session();
    const base = s.sim.physics.colliderCount;
    s.poly.install(source, s.colliders);
    for (const id of [TURNED, TOWER]) {
      const b = s.sim.destruction.ensureBuilding(POLY_INDEX + at(id))!;
      s.sim.breakChunks([groundWall(s.sim, b).id]);
    }
    for (let i = 0; i < 6; i++) {
      s.tick();
      s.sim.stepPolyHandover();
    }
    s.frame();
    expect(s.sim.polyPending).toBe(0);
    expect(s.sim.physics.colliderCount).toBeGreaterThan(base);
    expect(s.view.counts.meshes).toBe(2);
    expect(s.colliders.excludedCount).toBe(2);
    const geometries = s.view.group.children.map((m) => (m as THREE.Mesh).geometry);
    let disposed = 0;
    for (const g of geometries) g.addEventListener('dispose', () => disposed++);
    // The order main.ts tears down in: the source out of the prediction (the meshes go with it), then the view.
    s.poly.drop();
    s.debris.removeSkin(s.view);
    s.view.dispose();
    expect(disposed).toBe(2);
    expect(s.view.counts).toMatchObject({ meshes: 0, pending: 0, triangles: 0 });
    expect(s.blockout.cutCount).toBe(0);
    expect(s.colliders.excludedCount).toBe(0);
    expect(s.sim.polyPending).toBe(0);
    expect(s.sim.destruction.polyCounts).toMatchObject({ tables: 0, chunks: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 });
    // Every chunk collider and heap of theirs is out, and each building is back in its shared part: the count it began with.
    expect(s.sim.physics.colliderCount).toBe(base);
    expect(s.debris.debrisCount).toBe(0);
    s.blockout.dispose();
    s.sim.dispose();
  });

  it('does nothing in a room whose Hello switches Miami\'s destruction off', () => {
    const s = session();
    s.sim.miamiDestruction = false;
    s.poly.install(source, s.colliders);
    expect(s.poly.on).toBe(false);
    expect(s.sim.destruction.ensureBuilding(POLY_INDEX + at(TURNED))).toBeUndefined();
  });

  it('sweeps a building that was cut here and not broken back into its massing', () => {
    const s = session();
    s.poly.install(source, s.colliders);
    const whole = s.sim.destruction.ensureBuilding(POLY_INDEX + at(TURNED))!;
    const hit = s.sim.destruction.ensureBuilding(POLY_INDEX + at(TOWER))!;
    s.sim.breakChunks([groundWall(s.sim, hit).id]);
    for (let i = 0; i < 6; i++) {
      s.tick();
      s.sim.stepPolyHandover();
    }
    s.frame();
    expect(s.view.counts.meshes).toBe(2);
    expect(s.poly.sweep()).toBe(1);
    expect(s.sim.destruction.building(whole.index)).toBeUndefined();
    expect(s.sim.destruction.building(hit.index)).toBe(hit);
    expect(s.view.list().map((e) => e.id)).toEqual([TOWER]);
    expect(s.blockout.isCut(whole.poly!.b)).toBe(false);
  });

  it('a late joiner catches up on old damage at install: it walks through a hole in the first tick, whatever else is damaged', () => {
    const s = session();
    const b = at(TURNED);
    // What the server has: a HIMARS rocket's hole in a ground wall of the building with open street before it, and
    // two bigger buildings (1,000 and 621 chunks) damaged before it, which the hand-over's slices would have done first.
    const probe = new Destruction(CITY_WITH_BASE);
    probe.setPolySource(source);
    const turned = probe.ensureBuilding(POLY_INDEX + b)!;
    const f = turned.footprint;
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const side = sides.find(([su, sv]) => [1, 3, 5].every((out) => {
      const p = frameToWorld(turned.poly!.frame, f.x + su * (f.w / 2 + out), f.z + sv * (f.d / 2 + out));
      return source.near(p.x, p.z, 1.2, true).every((o) => o === b);
    }));
    if (!side) throw new Error('no open side');
    const [su, sv] = side;
    const wall = frameToWorld(turned.poly!.frame, f.x + (su * f.w) / 2, f.z + (sv * f.d) / 2);
    const out = frameToWorld(turned.poly!.frame, f.x + su * (f.w / 2 + 1), f.z + sv * (f.d / 2 + 1));
    const n = { x: out.x - wall.x, z: out.z - wall.z };
    const hole = probe.destroy(probe.near(wall.x + n.x * 0.3, 1, wall.z + n.z * 0.3, BLAST_CHUNK_RADIUS * HIMARS_REACH, true));
    expect(hole.length).toBeGreaterThan(2);
    const first = (id: string): number => polyFirstId(at(id));
    // The join's snapshot: every id before the source is in (kept aside), the big ones first.
    s.sim.applyDestroyed([first(BIG), first(TOWER), ...hole]);
    expect(s.sim.destruction.polyCounts.deferred).toBe(3);
    // The player stands at the hole, facing it.
    s.sim.setPlayer(1, { x: wall.x + n.x * 0.4, y: 0, z: wall.z + n.z * 0.4, vx: 0, vz: 0, yaw: Math.atan2(n.x, n.z), vehicle: 0 });
    s.poly.install(source, s.colliders, { x: wall.x + n.x * 0.4, z: wall.z + n.z * 0.4 });
    // Every damaged building is its chunks alone at once, nothing is held back, and the session stops holding the player.
    expect(s.sim.polyHandovers).toBe(0);
    expect(s.sim.polyPending).toBe(0);
    expect(s.colliders.excluded(b)).toBe(true);
    expect(s.poly.catchingUp).toBe(false);
    // From the first tick after install it walks in through the hole, as the server lets it: every tick takes it
    // further in, never held at the wall's face (the slices held the prism there: it stood still at the face for two
    // ticks), and it is well inside after a second and a half.
    const me = (): number => {
      const p = s.sim.players.get(1)!;
      return (p.x - wall.x) * n.x + (p.z - wall.z) * n.z;
    };
    let was = me();
    for (let seq = 1; seq <= 45; seq++) {
      s.sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw: Math.atan2(n.x, n.z), buttons: 0 }, TICK_DT);
      s.tick();
      if (seq <= 16) expect(was - me(), `tick ${seq}`).toBeGreaterThan(0.015);
      was = me();
    }
    expect(me()).toBeLessThan(-1.5);
  }, 60_000);

  it('catches up on a big backlog nearest the player first, a few frames of CATCH_UP_MS, holding the player meanwhile; live damage keeps its slices', () => {
    const s = session();
    // 48 damaged towers over 50 m (about 39,000 chunks), the join's damage, kept aside until the source is in.
    const mid = middle(at(TOWER));
    const towers: number[] = [];
    for (let b = 0; b < source.count; b++) if (source.destructible[b] && source.top[b]! > 50) towers.push(b);
    towers.sort((p, q) => Math.hypot(middle(p).x - mid.x, middle(p).z - mid.z) - Math.hypot(middle(q).x - mid.x, middle(q).z - mid.z));
    const picked = towers.slice(0, 48);
    s.sim.applyDestroyed(picked.map((b) => polyFirstId(b)));
    // A clock that moves 5 ms for each step of the catch-up: six steps a frame.
    let ms = 0;
    const clock = (): number => (ms += 5);
    const focus = middle(picked[47]!);
    s.poly.install(source, s.colliders, focus, clock);
    expect(s.sim.destruction.polyBuilt().length).toBe(48);
    // Still catching up after the first frame (the hold stays on), with the building nearest the player done.
    expect(s.poly.catchingUp).toBe(true);
    expect(s.sim.polyHandingOver(POLY_INDEX + picked[47]!)).toBe(false);
    let frames = 1;
    while (s.poly.catchingUp && frames < 100) {
      s.poly.catchUp(focus, clock);
      frames++;
    }
    expect(s.poly.catchingUp).toBe(false);
    expect(s.sim.polyPending).toBe(0);
    // 39,000 colliders at 500 a step, six steps a frame.
    expect(frames).toBeGreaterThan(5);
    expect(frames).toBeLessThan(20);
    // Live damage after that: slices of POLY_COLLIDERS_A_TICK a tick, the building nearest the player first.
    const near = picked[1]!;
    const far = picked[0]!;
    const fresh = s.sim.destruction;
    for (const b of [far, near]) {
      s.sim.restoreBuilding(POLY_INDEX + b);
      expect(fresh.building(POLY_INDEX + b)).toBeUndefined();
    }
    s.tick();
    s.poly.catchUp(middle(near), clock);
    s.sim.applyDestroyed([polyFirstId(far) + 1, polyFirstId(near) + 1]);
    expect(s.poly.catchingUp).toBe(false);
    let ticks = 0;
    while (s.sim.polyHandingOver(POLY_INDEX + near) && ticks < 10) {
      s.tick();
      s.sim.stepPolyHandover();
      ticks++;
    }
    expect(s.sim.polyHandingOver(POLY_INDEX + far)).toBe(true);
  }, 60_000);
});

