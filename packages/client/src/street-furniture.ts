import * as THREE from 'three/webgpu';
import { STREET_MODEL, type KnockableProp, type PropKind, type PropPose } from '@game/shared';
import type { AssetLibrary } from './assets';

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** How far the camera moves (m) before the drawn items are picked again. */
const REPICK = 4;
/** Frames every item is drawn after the models arrive, so each model is on the GPU before any is picked out by range. */
const WARM_FRAMES = 3;

/**
 * The street furniture (bins, hydrants, parking meters, benches, café tables and chairs: shared/props.ts
 * streetFurniture), drawn from the sourced models in props/street/*. One instanced draw per model mesh; a knocked
 * item only moves its own instance, so knocking things over never adds draws. Models load with `load()`, after the
 * first download (they'd push it over budget); until then the props still collide, they just aren't drawn.
 *
 * Only the items within `range` of the camera are drawn (`update`): every bin and meter in the city in every frame was
 * ~140k triangles a pass on Low, most of them a few pixels across or behind buildings. Shadows only where the tier
 * gives props shadows.
 */
export class StreetFurnitureView {
  readonly group = new THREE.Group();
  /** Per kind: its props in instance order, and the instanced meshes once loaded. */
  private readonly kinds = new Map<PropKind, { props: KnockableProp[]; meshes: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] }>();
  /** The furniture's prop ids. */
  private readonly ids = new Set<number>();
  /** Where each knocked prop lies now (applied when its model arrives, too). */
  private readonly poses = new Map<number, THREE.Matrix4>();
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private loading = false;
  /** Where the drawn set was last picked from, and whether something moved since (a knocked item, a new model). */
  private readonly from = new THREE.Vector2(Infinity, Infinity);
  private dirty = true;
  /** Items drawn last pick, over all kinds (for tests). */
  drawn = 0;
  /** True once every model has loaded (or was found missing), its pipelines are built and every item has been drawn. */
  ready = false;
  /** In the scene but not yet drawn with every item: frames left before picking by range (see load). */
  private warm = -1;
  private disposed = false;

  constructor(
    props: readonly KnockableProp[],
    /** Drawn within this distance of the camera, m (Infinity: all). */
    private readonly range = Infinity,
    private readonly shadows = true,
    /** Which LOD of each model (the Low tier draws the lighter one, where a model has it). */
    private readonly lod = 0,
  ) {
    this.group.name = 'street-furniture';
    for (const p of props) {
      if (!STREET_MODEL[p.kind]) continue;
      let k = this.kinds.get(p.kind);
      if (!k) this.kinds.set(p.kind, (k = { props: [], meshes: [] }));
      this.ids.add(p.id);
      k.props.push(p);
    }
  }

  /**
   * Fetches the models, then hands the filled group to `show`, which builds its pipelines off the frame and puts it in
   * the scene (so the first frame with it drawn doesn't stall on compiling). Safe to call more than once.
   */
  async load(assets: AssetLibrary, show: (group: THREE.Group) => Promise<void>): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    await Promise.all(
      [...this.kinds].map(async ([kind, k]) => {
        const id = STREET_MODEL[kind]!;
        if (!assets.has(id)) return;
        const gltf = await assets.gltf(id, this.lod);
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          const src = o as THREE.Mesh;
          if (!src.isMesh) return;
          // Geometry and material stay the asset library's; only the instance buffer is ours.
          const mesh = new THREE.InstancedMesh(src.geometry, src.material, k.props.length);
          mesh.name = `street:${id.split('/').pop()}`;
          mesh.castShadow = this.shadows;
          mesh.receiveShadow = true;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          k.meshes.push({ mesh, local: src.matrixWorld.clone() });
          this.group.add(mesh);
        });
      }),
    );
    if (this.disposed) return;
    // Every item drawn for the first frames: a model with nothing in range would otherwise upload its buffers and textures
    // only when the camera first comes near one, minutes in (a hitch, and GPU memory that seems to grow in the soak).
    this.pick(this.from.x, this.from.y, Infinity);
    await show(this.group);
    if (!this.disposed) this.warm = WARM_FRAMES;
  }

  private rest(p: KnockableProp): THREE.Matrix4 {
    return new THREE.Matrix4().compose(this.at.set(p.x, 0, p.z), this.turn.setFromAxisAngle(UP, p.yaw), ONE);
  }

  /** A knocked item at `pose` (its foot and rotation), or standing again with null. */
  place(id: number, pose: PropPose | null): void {
    if (!this.ids.has(id)) return;
    if (pose) {
      const world = this.poses.get(id) ?? new THREE.Matrix4();
      world.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), ONE);
      this.poses.set(id, world);
    } else {
      this.poses.delete(id);
    }
    this.dirty = true;
  }

  /** Picks the items drawn around the camera at (x, z): again only once it has moved a few metres or something was knocked. */
  update(x: number, z: number): void {
    if (this.warm > 0) {
      this.warm--;
      return;
    }
    if (this.warm === 0) {
      this.warm = -1;
      this.dirty = true;
      this.ready = true;
    }
    if (!this.dirty && Math.hypot(x - this.from.x, z - this.from.y) < REPICK) return;
    this.pick(x, z);
  }

  /** `reach` defaults to a little past the range, so an item doesn't blink at its edge between picks. */
  private pick(x: number, z: number, reach = this.range + REPICK): void {
    this.from.set(x, z);
    this.dirty = false;
    let drawn = 0;
    for (const k of this.kinds.values()) {
      if (!k.meshes.length) continue;
      let n = 0;
      for (const p of k.props) {
        const pose = this.poses.get(p.id);
        const px = pose ? pose.elements[12]! : p.x;
        const pz = pose ? pose.elements[14]! : p.z;
        if (Math.hypot(px - x, pz - z) > reach) continue;
        const world = pose ?? this.rest(p);
        for (const { mesh, local } of k.meshes) mesh.setMatrixAt(n, this.m.multiplyMatrices(world, local));
        n++;
      }
      for (const { mesh } of k.meshes) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        // A bin can fly out past the instances' old bounds, and the drawn set changes: bounds again from these.
        mesh.computeBoundingSphere();
      }
      drawn += n;
    }
    this.drawn = drawn;
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kinds.values()) for (const { mesh } of k.meshes) mesh.dispose();
    this.group.removeFromParent();
  }
}
