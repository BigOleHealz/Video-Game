import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { KnockableProp, PropPose } from '@game/shared';

/**
 * Knockable props drawn as a few merged meshes (one per material) instead of a mesh each, so a whole beach of sunbeds
 * stays at one draw a material. Each prop owns a vertex range in each mesh, kept in its own frame; moving a prop
 * (a tumble, or back to standing) rewrites only its range. Nothing is drawn per prop, so knocking props over never
 * adds draw calls (street props can reuse this per streamed cell).
 */
export class PropMeshes {
  readonly meshes: THREE.Mesh[] = [];
  /** Per mesh: each prop's first vertex and count. */
  private readonly ranges: Map<number, { start: number; count: number }>[] = [];
  /** Per mesh: positions and normals in each prop's own frame (foot at the origin, unturned). */
  private readonly local: { pos: Float32Array; nrm: Float32Array }[] = [];
  private readonly rest = new Map<number, THREE.Matrix4>();
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /**
   * `parts(prop)` gives, per material, the prop's geometries in its own frame (non-indexed, same attributes across
   * props). Props are placed standing on `groundY`.
   */
  constructor(props: readonly KnockableProp[], materials: readonly THREE.Material[], parts: (prop: KnockableProp) => THREE.BufferGeometry[][], names: readonly string[], groundY = 0) {
    const byMaterial: THREE.BufferGeometry[][] = materials.map(() => []);
    const counts: Map<number, { start: number; count: number }>[] = materials.map(() => new Map());
    const totals = materials.map(() => 0);
    for (const prop of props) {
      this.rest.set(prop.id, new THREE.Matrix4().compose(new THREE.Vector3(prop.x, groundY, prop.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), prop.yaw), this.one));
      parts(prop).forEach((list, k) => {
        if (!list.length) return;
        const merged = list.length === 1 ? list[0]! : mergeGeometries(list);
        if (merged !== list[0]) for (const g of list) g.dispose();
        const count = merged.getAttribute('position').count;
        counts[k]!.set(prop.id, { start: totals[k]!, count });
        totals[k]! += count;
        byMaterial[k]!.push(merged);
      });
    }
    materials.forEach((material, k) => {
      const list = byMaterial[k]!;
      if (!list.length) return;
      const geometry = mergeGeometries(list);
      for (const g of list) g.dispose();
      const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
      const nrm = geometry.getAttribute('normal') as THREE.BufferAttribute;
      pos.setUsage(THREE.DynamicDrawUsage);
      nrm.setUsage(THREE.DynamicDrawUsage);
      this.local.push({ pos: (pos.array as Float32Array).slice(), nrm: (nrm.array as Float32Array).slice() });
      this.ranges.push(counts[k]!);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = names[k] ?? 'props';
      this.meshes.push(mesh);
    });
    for (const prop of props) this.place(prop.id, null);
    for (const mesh of this.meshes) {
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
      // Knocked props fly: grow the bounds by their reach so a prop off the beach isn't culled with it.
      mesh.geometry.boundingSphere!.radius += 30;
      mesh.geometry.boundingBox!.expandByScalar(30);
    }
  }

  /** Puts a prop at `pose` (its foot and rotation), or standing where it belongs for null. */
  place(id: number, pose: PropPose | null): void {
    const m = pose ? this.m.compose(this.p.set(pose.x, pose.y, pose.z), this.q.set(pose.qx, pose.qy, pose.qz, pose.qw), this.one) : this.rest.get(id);
    if (!m) return;
    this.n.getNormalMatrix(m);
    this.meshes.forEach((mesh, k) => {
      const range = this.ranges[k]!.get(id);
      if (!range) return;
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const nrm = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
      const { pos: lp, nrm: ln } = this.local[k]!;
      const a = pos.array as Float32Array;
      const b = nrm.array as Float32Array;
      for (let i = range.start; i < range.start + range.count; i++) {
        const o = i * 3;
        this.v.set(lp[o]!, lp[o + 1]!, lp[o + 2]!).applyMatrix4(m);
        a[o] = this.v.x;
        a[o + 1] = this.v.y;
        a[o + 2] = this.v.z;
        this.v.set(ln[o]!, ln[o + 1]!, ln[o + 2]!).applyMatrix3(this.n).normalize();
        b[o] = this.v.x;
        b[o + 1] = this.v.y;
        b[o + 2] = this.v.z;
      }
      pos.addUpdateRange(range.start * 3, range.count * 3);
      nrm.addUpdateRange(range.start * 3, range.count * 3);
      pos.needsUpdate = true;
      nrm.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
  }
}

const RIG_UP = new THREE.Vector3(0, 1, 0);
const rigScratch = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1), back: new THREE.Matrix4() };

/**
 * A prop drawn as a group of meshes built where it stands in the world (the basketball hoop, the volleyball net):
 * moves the group so the prop's foot follows `pose` (shared/props.ts), or back to standing with null. Only the
 * group's matrix changes, so it adds no draws.
 */
export function placeRig(rig: THREE.Object3D, prop: KnockableProp, pose: PropPose | null): void {
  rig.matrixAutoUpdate = false;
  if (!pose) rig.matrix.identity();
  else {
    const { at, turn, one, back } = rigScratch;
    // world = pose · (standing pose)⁻¹: undo the prop's own spot and turn, then apply the pose.
    back.compose(at.set(prop.x, 0, prop.z), turn.setFromAxisAngle(RIG_UP, prop.yaw), one).invert();
    rig.matrix.compose(at.set(pose.x, pose.y, pose.z), turn.set(pose.qx, pose.qy, pose.qz, pose.qw), one).multiply(back);
  }
  rig.matrixWorldNeedsUpdate = true;
}
