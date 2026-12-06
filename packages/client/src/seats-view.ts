import * as THREE from 'three/webgpu';
import { isSeatKind, type KnockableProp, type PropPose } from '@game/shared';
import type { AssetLibrary } from './assets';

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

/** A cluster of seats builds when the camera comes this close to it (m), and frees beyond the second distance. */
const BUILD_RANGE = 90;
const FREE_RANGE = 180;
/**
 * A cluster whose seats are all walled in (a house's rooms, Club Lucero's bar) builds only this close: from further off
 * they're out of sight behind the walls, or a few pixels through a window. Club Lucero's tub chairs and stools, 80 m from
 * the spawn behind shut doors, were ~0.23 MB of the first download.
 */
const ROOM_BUILD_RANGE = 50;
/** Seats are grouped by 48 m cell so each draw covers one room's worth and frustum culling still works. */
const CELL = 48;

interface Cluster {
  /** Its seats, in instance order per model. */
  byModel: Map<string, KnockableProp[]>;
  /** The cluster's centre, for the distance test. */
  x: number;
  z: number;
  group: THREE.Group | null;
  loading: boolean;
  /** Its group is in the scene (pipelines built). */
  shown: boolean;
  /** Per model and height: its instanced meshes (with the mesh's own matrix) once built. */
  meshes: Map<string, { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]>;
  /** Its seats are in the casino's pocket room, out over the bay: drawn only while the player is in there. */
  pocket: boolean;
  /** Every seat in it stands in a walled room (ROOM_BUILD_RANGE). */
  indoor: boolean;
}

/**
 * The loose chairs and stools indoors (shared/props.ts looseSeats): one instanced draw per model mesh per room-sized
 * cluster, built as the camera nears and freed when it leaves. A knocked seat only moves its own instance. The models
 * are the ones the houses and the bank already draw their fixed furniture from, so nothing new downloads.
 */
export class SeatsView {
  readonly group = new THREE.Group();
  private readonly clusters = new Map<string, Cluster>();
  /** Prop id to its cluster, model and instance index. */
  private readonly slot = new Map<number, { cluster: Cluster; model: string; index: number }>();
  /** Where each knocked seat lies now (applied when its cluster builds, too). */
  private readonly poses = new Map<number, THREE.Matrix4>();
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private disposed = false;
  /** True once `update` has run and every cluster in range of the camera is built and in the scene (the perf check waits for it). */
  ready = false;
  /**
   * The player is inside the casino's pocket room. Its wings' chairs and stools stand where that room is, over open
   * water south of the map, so outside it they would float on the bay with no room round them: they draw only from in it.
   */
  inPocket = false;

  /** `lod`: the models' LOD (Low draws the lighter one: a cafe's or a dining room's chairs are tens of thousands of triangles). */
  constructor(props: readonly KnockableProp[], private readonly lod = 0) {
    this.group.name = 'seats';
    for (const p of props) {
      if (!isSeatKind(p.kind) || !p.seat) continue;
      const pocket = !!p.seat.pocket;
      const cell = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}${pocket ? ':pocket' : ''}`;
      let c = this.clusters.get(cell);
      if (!c) this.clusters.set(cell, (c = { byModel: new Map(), x: 0, z: 0, group: null, loading: false, shown: false, meshes: new Map(), pocket, indoor: true }));
      if (!p.seat.room) c.indoor = false;
      // One instanced draw per model and fitted height (the casino's bar stools stand at three heights).
      const key = `${p.seat.model}@${p.seat.h}`;
      const list = c.byModel.get(key) ?? [];
      this.slot.set(p.id, { cluster: c, model: key, index: list.length });
      list.push(p);
      c.byModel.set(key, list);
    }
    for (const c of this.clusters.values()) {
      let [sx, sz, n] = [0, 0, 0];
      for (const list of c.byModel.values()) for (const p of list) {
          sx += p.x;
          sz += p.z;
          n++;
        }
      c.x = sx / n;
      c.z = sz / n;
    }
  }

  /**
   * Builds the clusters near the camera and frees the far ones. `show` takes a built group, compiles its pipelines off
   * the frame and puts it in the scene (so the first frame with it drawn doesn't stall).
   */
  update(assets: AssetLibrary, camX: number, camZ: number, show: (group: THREE.Group) => Promise<void>): void {
    let waiting = false;
    for (const c of this.clusters.values()) {
      const d = c.pocket && !this.inPocket ? Infinity : Math.hypot(c.x - camX, c.z - camZ);
      const reach = c.indoor ? ROOM_BUILD_RANGE : BUILD_RANGE;
      if (d < reach && (!c.group || !c.shown)) waiting = true;
      if (!c.group && !c.loading && d < reach) void this.build(assets, c, show).catch((e: unknown) => {
          c.loading = false;
          c.shown = true;
          console.warn('seats failed to load', e);
        });
      else if (c.group && d > FREE_RANGE) this.free(c);
    }
    this.ready = !waiting;
  }

  private async build(assets: AssetLibrary, c: Cluster, show: (group: THREE.Group) => Promise<void>): Promise<void> {
    c.loading = true;
    const group = new THREE.Group();
    const meshes = new Map<string, { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]>();
    await Promise.all(
      [...c.byModel].map(async ([key, list]) => {
        const model = list[0]!.seat!.model;
        if (!assets.has(model)) return;
        const gltf = await assets.gltf(model, this.lod);
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        // Fitted as the houses fit theirs: scaled to the piece's height, centred on its footprint, base on y = 0.
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        const k = size.y > 0.01 ? list[0]!.seat!.h / size.y : 1;
        const base = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
        const out: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] = [];
        root.traverse((o) => {
          const src = o as THREE.Mesh;
          if (!src.isMesh) return;
          // Geometry and material stay the asset library's; only the instance buffer is ours.
          const mesh = new THREE.InstancedMesh(src.geometry, src.material, list.length);
          mesh.name = `seat:${model.split('/').pop()}`;
          mesh.receiveShadow = true;
          const entry = { mesh, local: new THREE.Matrix4().multiplyMatrices(base, src.matrixWorld) };
          list.forEach((p, i) => mesh.setMatrixAt(i, this.m.multiplyMatrices(this.poses.get(p.id) ?? this.rest(p), entry.local)));
          mesh.computeBoundingSphere();
          group.add(mesh);
          out.push(entry);
        });
        meshes.set(key, out);
      }),
    );
    c.loading = false;
    if (this.disposed) return;
    c.meshes = meshes;
    c.group = group;
    await show(group);
    c.shown = true;
    if (this.disposed || c.group !== group) group.removeFromParent();
    else if (c.pocket && !this.inPocket) this.free(c);
  }

  /** How many seat clusters are built (for tests and `__game`), and how many of those are the pocket room's. */
  get built(): { clusters: number; pocket: number } {
    const on = [...this.clusters.values()].filter((c) => c.group);
    return { clusters: on.length, pocket: on.filter((c) => c.pocket).length };
  }

  private free(c: Cluster): void {
    for (const list of c.meshes.values()) for (const { mesh } of list) mesh.dispose();
    c.group?.removeFromParent();
    c.group = null;
    c.shown = false;
    c.meshes = new Map();
  }

  private rest(p: KnockableProp): THREE.Matrix4 {
    return new THREE.Matrix4().compose(this.at.set(p.x, 0, p.z), this.turn.setFromAxisAngle(UP, p.yaw), ONE);
  }

  /** A knocked seat at `pose` (its foot and rotation), or standing again with null. */
  place(id: number, pose: PropPose | null): void {
    const s = this.slot.get(id);
    if (!s) return;
    let world: THREE.Matrix4 | null = null;
    if (pose) {
      world = this.poses.get(id) ?? new THREE.Matrix4();
      world.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), ONE);
      this.poses.set(id, world);
    } else this.poses.delete(id);
    const list = s.cluster.meshes.get(s.model);
    if (!list) return;
    const w = world ?? this.rest(s.cluster.byModel.get(s.model)![s.index]!);
    for (const { mesh, local } of list) {
      mesh.setMatrixAt(s.index, this.m.multiplyMatrices(w, local));
      mesh.instanceMatrix.needsUpdate = true;
      // A chair can fly out past the instances' old bounds.
      mesh.boundingSphere = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const c of this.clusters.values()) this.free(c);
    this.group.removeFromParent();
  }
}
