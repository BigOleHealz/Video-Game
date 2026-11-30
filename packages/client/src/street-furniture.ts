import * as THREE from 'three/webgpu';
import { STREET_MODEL, type KnockableProp, type PropKind, type PropPose } from '@game/shared';
import type { AssetLibrary } from './assets';

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * The street furniture (bins, hydrants, parking meters, benches, café tables and chairs: shared/props.ts
 * streetFurniture), drawn from the sourced models in props/street/*. One instanced draw per model mesh; a knocked
 * item only moves its own instance, so knocking things over never adds draws. Models load with `load()`, after the
 * first download (they'd push it over budget); until then the props still collide, they just aren't drawn.
 */
export class StreetFurnitureView {
  readonly group = new THREE.Group();
  /** Per kind: its props in instance order, and the instanced meshes once loaded. */
  private readonly kinds = new Map<PropKind, { props: KnockableProp[]; meshes: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] }>();
  /** Prop id to its kind and instance index. */
  private readonly slot = new Map<number, { kind: PropKind; index: number }>();
  /** Where each knocked prop lies now (applied when its model arrives, too). */
  private readonly poses = new Map<number, THREE.Matrix4>();
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private loading = false;
  /** True once every model has loaded (or was found missing), its pipelines are built and every item is drawn. */
  ready = false;
  private disposed = false;

  constructor(props: readonly KnockableProp[]) {
    this.group.name = 'street-furniture';
    for (const p of props) {
      if (!STREET_MODEL[p.kind]) continue;
      let k = this.kinds.get(p.kind);
      if (!k) this.kinds.set(p.kind, (k = { props: [], meshes: [] }));
      this.slot.set(p.id, { kind: p.kind, index: k.props.length });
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
        const gltf = await assets.gltf(id);
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          const src = o as THREE.Mesh;
          if (!src.isMesh) return;
          // Geometry and material stay the asset library's; only the instance buffer is ours.
          const mesh = new THREE.InstancedMesh(src.geometry, src.material, k.props.length);
          mesh.name = `street:${id.split('/').pop()}`;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const entry = { mesh, local: src.matrixWorld.clone() };
          k.meshes.push(entry);
          k.props.forEach((p, i) => mesh.setMatrixAt(i, this.m.multiplyMatrices(this.poses.get(p.id) ?? this.rest(p), entry.local)));
          mesh.computeBoundingSphere();
          this.group.add(mesh);
        });
      }),
    );
    if (this.disposed) return;
    await show(this.group);
    this.ready = !this.disposed;
  }

  private rest(p: KnockableProp): THREE.Matrix4 {
    return new THREE.Matrix4().compose(this.at.set(p.x, 0, p.z), this.turn.setFromAxisAngle(UP, p.yaw), ONE);
  }

  /** A knocked item at `pose` (its foot and rotation), or standing again with null. */
  place(id: number, pose: PropPose | null): void {
    const s = this.slot.get(id);
    if (!s) return;
    const k = this.kinds.get(s.kind)!;
    let world: THREE.Matrix4;
    if (pose) {
      world = this.poses.get(id) ?? new THREE.Matrix4();
      world.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), ONE);
      this.poses.set(id, world);
    } else {
      this.poses.delete(id);
      world = this.rest(k.props[s.index]!);
    }
    for (const { mesh, local } of k.meshes) {
      mesh.setMatrixAt(s.index, this.m.multiplyMatrices(world, local));
      mesh.instanceMatrix.needsUpdate = true;
      // A bin can fly out past the instances' old bounds.
      mesh.boundingSphere = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kinds.values()) for (const { mesh } of k.meshes) mesh.dispose();
    this.group.removeFromParent();
  }
}
