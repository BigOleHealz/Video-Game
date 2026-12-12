import * as THREE from 'three/webgpu';
import { frameToWorld, miamiBaseY, POLY_INDEX, type DestructibleBuilding, type Destruction, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { blockDrop, type SkinTopple } from '../kit/kit-view';
import type { Skin } from '../destruction-view';
import type { MiamiBlockoutView } from './miami-blockout-view';
import { brokenEdges, padColour, polyBlock, polyMeshBuild, polyVisible, type PolyMesh } from './miami-poly-mesh';

/**
 * Real Miami's buildings that are cut into chunks (docs/miami/ARCHITECTURE.md §9, F6 #1574): one merged,
 * vertex-coloured mesh each (miami-poly-mesh.ts) on the massing's own material, in place of the building's triangles
 * in its tile's massing (MiamiBlockoutView.setCut), from the moment its mesh is built until its rebuild.
 *
 * - One draw a cut building in view (and one in the shadow pass, as its tile's massing has): no new material, shader
 *   key or light. Past the far plane it is hidden with everything else there (small-cull.ts pastFar).
 * - A mesh is built over frames (`update`, a budget in ms), the buildings nearest the camera first: a joiner's
 *   baseline can cut 48 at once. Until its mesh is in, a building is still its massing, whole.
 * - It is a `Skin` of the debris view (destruction-view.ts): `refresh` leaves fallen chunks out of the draw, `fall`
 *   draws a storey failure's or a topple's block from the mesh's own buffers under a second index (no copy, no
 *   upload of vertices), and `step` drops or tips it.
 */

/**
 * Past this distance (m, from the camera to the nearest point of a cut building's bounding sphere) only its shell is
 * drawn (PolyMesh.index: the outer faces, the roof, the walls' inner faces and the broken edges), not its floors,
 * ceilings and partitions, and it casts no shadow; it is drawn whole again inside SHELL_FROM - SHELL_BAND. At 150 m a
 * storey's 3 m opening is a few pixels high, where a floor's edge and a dim wall behind read the same as the room.
 */
export const SHELL_FROM = 150;
export const SHELL_BAND = 20;

/** How far the falling block leans by the time it is well down (rad), as the kit's (kit-view.ts). */
const BLOCK_LEAN = 0.035;

interface Block {
  pivot: THREE.Group;
  inner: THREE.Group;
  geometry: THREE.BufferGeometry;
  index: THREE.BufferAttribute;
  t: number;
  depth: number;
  tilt: THREE.Vector3;
  topple: SkinTopple | null;
  axis: THREE.Vector3;
}

interface Entry {
  building: DestructibleBuilding;
  data: PolyMesh;
  geometry: THREE.BufferGeometry;
  live: THREE.BufferAttribute;
  mesh: THREE.Mesh;
  /** How many of its chunks were down when its draw was last written (-1: never written). */
  down: number;
  /** How many of the live index's entries are drawn in all, and how many of them are its shell. */
  count: number;
  shell: number;
  /** Whether only its shell is drawn (far off). */
  far: boolean;
  /** Whether no floor or roof stands over its ground floor (its colour: padColour). */
  open: boolean;
  block: Block | null;
}

interface Job {
  building: DestructibleBuilding;
  run: Generator<void, PolyMesh>;
  /** Time spent building it so far (ms). */
  ms: number;
}

export class MiamiPolyView implements Skin {
  readonly group = new THREE.Group();
  /** Cut buildings' meshes, by blockout index. */
  private readonly entries = new Map<number, Entry>();
  /** Cut buildings whose mesh isn't built yet. */
  private readonly jobs: Job[] = [];
  /** Build times (ms): the last mesh's, the slowest's, and the longest single step (tests and the debug readout). */
  readonly timing = { last: 0, worst: 0, step: 0, built: 0 };

  constructor(
    private readonly d: MiamiBlockout,
    private readonly material: THREE.Material,
    private readonly destruction: Destruction,
    private readonly blockout: Pick<MiamiBlockoutView, 'setCut'>,
    /** The ground heights the buildings' chunks stand on (the field their source was made with). */
    private readonly field: MiamiGroundField | null,
  ) {
    this.group.name = 'miami-poly';
  }

  /** A building was cut into chunks (Simulation.onPolyWake): its mesh is queued. */
  wake(building: DestructibleBuilding): void {
    if (!building.poly) return;
    this.free(building);
    this.jobs.push({ building, run: polyMeshBuild(this.d, building, this.destruction.chunksOf(building), miamiBaseY(this.d, building.poly.b, this.field)), ms: 0 });
  }

  /** A building went back to its prism (Simulation.onPolyFree: its rebuild, a sweep, the source taken away): its mesh goes and its massing comes back. */
  free(building: DestructibleBuilding): void {
    const b = building.poly?.b ?? -1;
    const q = this.jobs.findIndex((j) => j.building.poly!.b === b);
    if (q >= 0) this.jobs.splice(q, 1);
    const e = this.entries.get(b);
    if (!e) return;
    this.entries.delete(b);
    this.drop(e);
    this.blockout.setCut(b, false);
  }

  private drop(e: Entry): void {
    e.mesh.removeFromParent();
    e.block?.pivot.removeFromParent();
    e.block?.geometry.dispose();
    e.geometry.dispose();
  }

  /** Builds queued meshes for up to `budget` ms (a step at least), the buildings nearest (x, y, z) first, and draws each whole or its shell by its distance. */
  update(budget: number, x: number, z: number, y = 0): void {
    if (this.jobs.length) this.build(budget, x, z);
    this.range(x, y, z);
  }

  private build(budget: number, x: number, z: number): void {
    const start = performance.now();
    if (this.jobs.length > 1) {
      const far = (j: Job): number => (j.building.poly!.frame.ox - x) ** 2 + (j.building.poly!.frame.oz - z) ** 2;
      this.jobs.sort((p, q) => far(p) - far(q));
    }
    do {
      const job = this.jobs[0]!;
      const t0 = performance.now();
      const r = job.run.next();
      const took = performance.now() - t0;
      job.ms += took;
      this.timing.step = Math.max(this.timing.step, took);
      if (r.done) {
        this.jobs.shift();
        this.finish(job, r.value);
      }
    } while (this.jobs.length && performance.now() - start < budget);
  }

  /** Builds every queued mesh now (tests, and the draw gate's views). */
  buildAll(): void {
    while (this.jobs.length) this.build(Infinity, 0, 0);
  }

  /** A built mesh joins the scene and its building leaves the massing, in one frame. */
  private finish(job: Job, data: PolyMesh): Entry {
    const { building } = job;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(data.color, 3));
    const live = new THREE.BufferAttribute(new Uint32Array(data.index.length), 1);
    geometry.setIndex(live);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'miami-poly';
    mesh.userData.building = building.id;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // (Whole until the next update says how far it is.)
    mesh.updateMatrix();
    const e: Entry = { building, data, geometry, live, mesh, down: -1, count: 0, shell: 0, far: false, open: false, block: null };
    this.entries.set(building.poly!.b, e);
    this.write(e);
    this.group.add(mesh);
    this.blockout.setCut(building.poly!.b, true);
    this.timing.last = job.ms;
    this.timing.worst = Math.max(this.timing.worst, job.ms);
    this.timing.built++;
    return e;
  }

  /** Writes what stands of a building into its draw. */
  private write(e: Entry): void {
    const { building, data } = e;
    const d = this.destruction;
    const alive = (i: number): boolean => d.isAlive(building.first + i);
    e.down = d.downIn(building);
    const poly = building.poly!;
    const edges = e.down > 0 ? brokenEdges(poly.rule, alive, poly.cell, building.plan.storeys.floorHeight) : new Uint8Array(building.count);
    const { count, shell } = polyVisible(data, alive, edges, e.live.array as Uint32Array);
    e.live.needsUpdate = true;
    [e.count, e.shell] = [count, shell];
    // The floor on the ground: in shade while a floor or roof stands over it, in the sun once none does (padColour).
    let open = true;
    for (let i = 0; open && i < building.count; i++) {
      if (!alive(i)) continue;
      const kind = d.chunk(building.first + i)?.kind;
      if (kind === 'slab' || kind === 'roof') open = false;
    }
    if (open !== e.open) {
      e.open = open;
      const colour = e.geometry.getAttribute('color') as THREE.BufferAttribute;
      const c = padColour(open);
      for (let v = 0; v < data.padVertices; v++) colour.setXYZ(v, c[0], c[1], c[2]);
      colour.needsUpdate = true;
    }
    this.draw(e);
  }

  /** Sets a building's draw: the whole of what stands near, its shell far off (the shell is the live index's prefix). */
  private draw(e: Entry): void {
    const n = e.far ? e.shell : e.count;
    e.geometry.setDrawRange(0, n);
    e.mesh.visible = n > 0;
    e.mesh.castShadow = !e.far;
  }

  /** Whole near the camera at (x, y, z), its shell far off, with SHELL_BAND of hysteresis between. */
  range(x: number, y: number, z: number): void {
    for (const e of this.entries.values()) {
      const s = e.geometry.boundingSphere;
      if (!s) continue;
      const d = Math.max(0, Math.hypot(s.center.x - x, s.center.y - y, s.center.z - z) - s.radius);
      const far = e.far ? d > SHELL_FROM - SHELL_BAND : d > SHELL_FROM;
      if (far === e.far) continue;
      e.far = far;
      this.draw(e);
    }
  }

  /** Chunks fell or stood up again (the debris view's skin): each building whose count changed is written again. */
  refresh(): void {
    for (const e of this.entries.values()) {
      if (this.destruction.building(e.building.index) !== e.building) continue;
      if (this.destruction.downIn(e.building) !== e.down) this.write(e);
    }
  }

  /**
   * Building `index`'s chunks `ids` fell together (a storey failed, or its block topples): drawn as one block from the
   * mesh's own vertex buffers, dropping into the ground or tipping about its hinge. False if the building isn't one of
   * these. A building cut this very frame has its mesh built now, whatever it costs: the block can't wait.
   */
  fall(index: number, ids: ReadonlySet<number>, seed: number, topple?: SkinTopple): boolean {
    const b = index - POLY_INDEX;
    let e = this.entries.get(b);
    if (!e) {
      const q = this.jobs.findIndex((j) => j.building.poly!.b === b);
      if (q < 0) return false;
      const [job] = this.jobs.splice(q, 1) as [Job];
      const t0 = performance.now();
      let r = job.run.next();
      while (!r.done) r = job.run.next();
      job.ms += performance.now() - t0;
      e = this.finish(job, r.value);
    }
    const { building, data } = e;
    if (!e.block) {
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) geometry.setAttribute(name, e.geometry.getAttribute(name));
      const blockIndex = new THREE.BufferAttribute(new Uint32Array(data.index.length), 1);
      geometry.setIndex(blockIndex);
      geometry.boundingSphere = e.geometry.boundingSphere?.clone() ?? null;
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = 'miami-poly:block';
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      const pivot = new THREE.Group();
      const inner = new THREE.Group();
      inner.add(mesh);
      pivot.add(inner);
      pivot.visible = false;
      this.group.add(pivot);
      e.block = { pivot, inner, geometry, index: blockIndex, t: 0, depth: 0, tilt: new THREE.Vector3(), topple: null, axis: new THREE.Vector3(1, 0, 0) };
    }
    const block = e.block;
    const n = polyBlock(data, (i) => ids.has(building.first + i), block.index.array as Uint32Array);
    block.index.needsUpdate = true;
    block.geometry.setDrawRange(0, n);
    if (!n) {
      block.pivot.visible = false;
      return false;
    }
    let top = 0;
    for (const id of ids) {
      const c = this.destruction.chunk(id);
      if (c) top = Math.max(top, c.y + c.hy);
    }
    // Turned about its foot's middle (a drop, with a seeded lean), or about its hinge (a topple).
    const f = building.footprint;
    const mid = frameToWorld(building.poly!.frame, f.x, f.z);
    const foot = miamiBaseY(this.d, building.poly!.b, this.field);
    const [px, py, pz] = topple ? [topple.x, topple.y, topple.z] : [mid.x, foot, mid.z];
    block.pivot.position.set(px, py, pz);
    block.inner.position.set(-px, -py, -pz);
    block.topple = topple ?? null;
    if (topple) {
      // The way it falls in the world (its own frame's axis), else the world's axis its `dir` names; it turns about the
      // level axis at right angles to that (topple-obstacles.ts toppleHinge).
      const [ax, az] = topple.ax !== undefined && topple.az !== undefined ? [topple.ax, topple.az] : topple.dir === 0 ? [1, 0] : topple.dir === 1 ? [-1, 0] : topple.dir === 2 ? [0, 1] : [0, -1];
      block.axis.set(az, 0, -ax).normalize();
    }
    const a = (((seed * 2654435761) >>> 0) / 4294967296) * Math.PI * 2;
    block.tilt.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(BLOCK_LEAN);
    block.t = 0;
    block.depth = top + 1;
    block.pivot.rotation.set(0, 0, 0);
    block.pivot.visible = true;
    return true;
  }

  /** Moves the falling blocks on (the debris view calls this every frame). */
  step(dt: number): void {
    for (const e of this.entries.values()) {
      const block = e.block;
      if (!block?.pivot.visible) continue;
      block.t += dt;
      if (block.topple) {
        if (block.topple.done()) this.endFall(block);
        else block.pivot.quaternion.setFromAxisAngle(block.axis, block.topple.angle());
        continue;
      }
      const drop = blockDrop(block.t);
      if (drop > block.depth) {
        this.endFall(block);
        continue;
      }
      const lean = Math.min(1, block.t / 1.5);
      block.pivot.position.y = -drop;
      block.pivot.rotation.set(block.tilt.x * lean, 0, block.tilt.z * lean);
    }
  }

  private endFall(block: Block): void {
    block.pivot.visible = false;
    block.geometry.setDrawRange(0, 0);
  }

  /** What is held and drawn (tests and the debug readout). */
  get counts(): { meshes: number; pending: number; triangles: number; falling: number; far: number } {
    let [triangles, falling, far] = [0, 0, 0];
    for (const e of this.entries.values()) {
      triangles += e.geometry.drawRange.count / 3;
      if (e.block?.pivot.visible) falling++;
      if (e.far) far++;
    }
    return { meshes: this.entries.size, pending: this.jobs.length, triangles, falling, far };
  }

  /** Each cut building's mesh (tests and the debug readout): its id, triangles drawn and in all, and whether its block is falling. */
  list(): { id: string; b: number; triangles: number; all: number; shell: number; outside: number; falling: boolean; far: boolean }[] {
    return [...this.entries.values()].map((e) => ({ id: e.building.id, b: e.building.poly!.b, triangles: e.geometry.drawRange.count / 3, all: e.data.index.length / 3, shell: e.data.shell / 3, outside: e.data.outside.length, falling: !!e.block?.pivot.visible, far: e.far }));
  }

  /** A cut building's mesh (tests). */
  meshOf(b: number): THREE.Mesh | undefined {
    return this.entries.get(b)?.mesh;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const [b, e] of this.entries) {
      this.drop(e);
      this.blockout.setCut(b, false);
    }
    this.entries.clear();
    this.jobs.length = 0;
  }
}
