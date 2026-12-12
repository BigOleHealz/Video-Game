import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, decodeBlockout, frameToWorld, initPhysics, POLY_INDEX, polyFirstId, polyOfChunk, Simulation, toppleBlockOf, toppleLandTicks, type DestructibleBuilding, type Topple } from '@game/shared';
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
});
