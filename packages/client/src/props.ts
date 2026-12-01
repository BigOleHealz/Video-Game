import * as THREE from 'three/webgpu';
import { color, instancedBufferAttribute, mix, uniform } from 'three/tsl';
import { palmTrees, signalLight, signalPoses, type BlockLayout, type PropPose as FallPose } from '@game/shared';
import type { AssetLibrary } from './assets';
import { assemble } from './kit/assemble';
import type { Kit } from './kit/kit-view';
import type { Placement } from './kit/plan';

export const PALM_MODEL = 'marina-palm';

/** Indices of the palms (bounding spheres) within `range` (m, on the ground plane) of `eye` that `inView` accepts, in order. */
export function visiblePalms(at: readonly THREE.Sphere[], eye: THREE.Vector3, range: number, inView: (palm: THREE.Sphere) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < at.length; i++) {
    const c = at[i]!.center;
    if (Math.hypot(c.x - eye.x, c.z - eye.z) <= range && inView(at[i]!)) out.push(i);
  }
  return out;
}

/**
 * Street props drawn from the kit and our existing palm: traffic signals (one instanced mesh per kit material,
 * lamps lit by phase) and palms (one instanced mesh per palm sub-mesh). Both are knockable props (shared
 * props.ts): placeSignal and placePalm draw a felled one where its fall left it.
 */
export class StreetProps {
  readonly group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  /** Lamp brightness per group: x = red, y = amber, z = green. */
  private phase = [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())];

  /** Palm trunks' positions and, per palm sub-mesh, every palm's matrix (for culling by {@link cullPalms}). */
  private palms: { at: THREE.Sphere[]; scale: number[]; parts: { mesh: THREE.InstancedMesh; src: THREE.Matrix4; matrices: THREE.Matrix4[] }[] } = { at: [], scale: [], parts: [] };
  /** The signals: one instanced mesh per kit material, and each signal's standing matrix. */
  private signals: { meshes: THREE.InstancedMesh[]; rest: THREE.Matrix4[]; lit: THREE.InstancedBufferAttribute | null } = { meshes: [], rest: [], lit: null };
  /** Knocked palms waiting for the palm model (placed as it loads). */
  private pendingPalms = new Map<number, FallPose>();
  /** Each palm's standing pose (before the sub-mesh's own transform). */
  private palmRest: THREE.Matrix4[] = [];
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private eye = new THREE.Vector3();
  private readonly scratch = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  constructor(kit: Kit, layout: BlockLayout, private quality: { propShadows: boolean; palmRange: number }) {
    this.group.name = 'street-props';
    const signals = signalPoses(layout);
    if (signals.length) {
      // One signal at the origin, drawn once per corner (instanced: a knocked one moves on its own). Each instance
      // carries its phase group (x) and whether it still has power (y: a felled signal goes dark).
      const one: Placement[] = [{ piece: 'traffic-signal', x: 0, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint: 0xffffff, accent: 0x2b2d2f, lit: 0 }];
      const lit = new THREE.InstancedBufferAttribute(new Float32Array(signals.length * 2), 2);
      signals.forEach((s, i) => lit.setXY(i, s.group, 1));
      this.signals.lit = lit;
      const up = new THREE.Vector3(0, 1, 0);
      this.signals.rest = signals.map((s) => new THREE.Matrix4().compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion().setFromAxisAngle(up, s.yaw), new THREE.Vector3(1, 1, 1)));
      const lamp: Record<string, [number, 'x' | 'y' | 'z']> = { 'signal-red': [0xff2a12, 'x'], 'signal-amber': [0xffa21a, 'y'], 'signal-green': [0x2bff8a, 'z'] };
      const state = instancedBufferAttribute(lit, 'vec2' as const);
      for (const [name, part] of assemble(kit.pieces, one)) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
        g.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
        g.setIndex(new THREE.BufferAttribute(part.index, 1));
        this.disposables.push(g);
        let material: THREE.Material;
        const spec = lamp[name];
        if (spec) {
          const m = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.2 });
          // This instance's group picks its lamp state; a signal without power shows nothing.
          const on = mix(this.phase[0]![spec[1]], this.phase[1]![spec[1]], state.x).mul(state.y);
          m.emissiveNode = color(spec[0]).mul(on).mul(4);
          this.disposables.push(m);
          material = m;
        } else {
          material = kit.material(name);
        }
        const mesh = new THREE.InstancedMesh(g, material, signals.length);
        this.signals.rest.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.name = `signals:${name}`;
        mesh.castShadow = !spec && quality.propShadows;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.signals.meshes.push(mesh);
        this.disposables.push(mesh);
        this.group.add(mesh);
      }
    }
  }

  /** Stands signal `i` (signalPoses order) back up (null) or lays it where its fall has it (a knocked prop's pose). */
  placeSignal(i: number, pose: FallPose | null): void {
    const rest = this.signals.rest[i];
    if (!rest || !this.signals.lit) return;
    const m = pose ? this.scratch.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), this.size.set(1, 1, 1)) : rest;
    for (const mesh of this.signals.meshes) {
      mesh.setMatrixAt(i, m);
      mesh.instanceMatrix.needsUpdate = true;
      // A fallen mast can lie outside the old bounds.
      mesh.boundingSphere = null;
    }
    this.signals.lit.setY(i, pose ? 0 : 1);
    this.signals.lit.needsUpdate = true;
  }

  /** Whether signal `i` is drawn standing (tests). */
  signalStanding(i: number): boolean {
    const mesh = this.signals.meshes[0];
    if (!mesh) return false;
    mesh.getMatrixAt(i, this.scratch);
    return this.scratch.elements[5]! > 0.9;
  }

  /** Stands palm `i` (palmTrees order) back up (null) or lays it where the tank left it. */
  placePalm(i: number, pose: FallPose | null): void {
    if (!this.palms.parts.length) {
      if (pose) this.pendingPalms.set(i, { ...pose });
      else this.pendingPalms.delete(i);
      return;
    }
    const s = this.palms.scale[i];
    if (s === undefined) return;
    // The standing matrix is pose x the sub-mesh's own transform; rebuild the pose part from the fall.
    const placed = pose ? this.scratch.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), this.size.set(s, s, s)) : null;
    for (const part of this.palms.parts) {
      const m = part.matrices[i]!;
      m.copy(placed ?? this.palmRest[i]!).multiply(part.src);
      if (!Number.isFinite(this.quality.palmRange)) {
        part.mesh.setMatrixAt(i, m);
        part.mesh.instanceMatrix.needsUpdate = true;
        part.mesh.boundingSphere = null;
      }
    }
  }

  /** Whether palm `i` is drawn standing (tests). */
  palmStanding(i: number): boolean {
    const m = this.palms.parts[0]?.matrices[i];
    if (!m) return false;
    // The trunk's up axis, after the sub-mesh transform: standing palms keep it near vertical.
    const e = m.elements;
    return e[5]! / Math.hypot(e[4]!, e[5]!, e[6]!) > 0.9;
  }

  /** Adds palms once the palm model has loaded. Every tier draws every palm: each one is solid. */
  async addPalms(assets: AssetLibrary, layout: BlockLayout): Promise<void> {
    if (!assets.has(PALM_MODEL)) return;
    const poses = palmTrees(layout);
    if (!poses.length) return;
    const gltf = await assets.gltf(PALM_MODEL);
    gltf.scene.updateMatrixWorld(true);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.palmRest = poses.map((p) => new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale)));
    this.palms.scale = poses.map((p) => p.scale);
    gltf.scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const inst = new THREE.InstancedMesh(src.geometry, src.material, poses.length);
      inst.name = 'palms';
      const matrices = this.palmRest.map((rest, i) => {
        const m = rest.clone().multiply(src.matrixWorld);
        inst.setMatrixAt(i, m);
        return m;
      });
      this.palms.parts.push({ mesh: inst, src: src.matrixWorld.clone(), matrices });
      inst.castShadow = this.quality.propShadows;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
      // Geometry and material belong to the asset library's cache; only the instance buffer is ours.
      this.disposables.push(inst);
    });
    // The palm's bounds, placed and scaled like each palm (yaw only turns it about its trunk, so the sphere holds).
    const bounds = new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
    this.palms.at = poses.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, bounds.center.y * p.scale, p.z), (bounds.radius + Math.hypot(bounds.center.x, bounds.center.z)) * p.scale));
    for (const [i, pose] of this.pendingPalms) this.placePalm(i, pose);
    this.pendingPalms.clear();
  }

  /**
   * Draws only the palms within the tier's `palmRange` of `camera` and in its view (Low): every palm
   * on the map is otherwise drawn every frame, most of them far behind the camera. Call once a frame.
   */
  cullPalms(camera: THREE.Camera): void {
    const range = this.quality.palmRange;
    if (!Number.isFinite(range) || !this.palms.parts.length) return;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const shown = visiblePalms(this.palms.at, camera.getWorldPosition(this.eye), range, (palm) => this.frustum.intersectsSphere(palm));
    for (const { mesh, matrices } of this.palms.parts) {
      shown.forEach((index, i) => mesh.setMatrixAt(i, matrices[index]!));
      mesh.count = shown.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Signal phases from shared game time (seconds), so every client shows the same lights. */
  update(seconds: number): void {
    for (const group of [0, 1] as const) {
      // The same lights the server's traffic obeys.
      const light = signalLight(group, seconds);
      this.phase[group]!.value.set(light === 'red' ? 1 : 0, light === 'amber' ? 1 : 0, light === 'green' ? 1 : 0);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
