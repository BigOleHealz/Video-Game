import * as THREE from 'three/webgpu';
import { FISH, fishKey, fishPose, liveStartle, SCHOOLS, TICK_HZ, WATER_LEVEL, type FishPose, type SpearStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';

/** The coral fish model (CC BY, polyplant3d). Every species is drawn from it, scaled and tinted. */
export const FISH_MODEL = 'coral_fish';

/** Per species: a tint over the model's own texture (the coral fish keeps its colours). */
const TINTS = [0xffffff, 0xb9c2c6, 0x9fb0be];

const pose: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scale = new THREE.Vector3();

/**
 * The reef's fish schools as drawn: one instanced mesh per species, every fish posed each frame by the same
 * fishPose the server spears with, at the tick the client is drawing the world. Speared fish are left out until
 * they restock. Nothing is drawn (and nothing is posed) while the camera is far from every school.
 */
export class ReefFish {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private geometry: THREE.BufferGeometry | null = null;
  private materials: THREE.Material[] = [];
  private disposed = false;
  private loading = false;
  /** Fish drawn last frame (for tests and the debug hook). */
  drawn = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly range: number,
  ) {
    this.group.name = 'reef-fish';
  }

  /** Each frame: the tick being drawn (fractional), the reef's last state, and the camera's position. */
  update(tick: number, state: SpearStateMessage | null, camera: THREE.Vector3): void {
    const near = SCHOOLS.some((s) => Math.hypot(s.x - camera.x, s.z - camera.z) < this.range);
    this.group.visible = near;
    this.drawn = 0;
    if (!near) return;
    if (!this.meshes.length) {
      this.build();
      if (!this.meshes.length) return;
    }
    const seconds = tick / TICK_HZ;
    const speared = new Set<number>();
    for (const f of state?.speared ?? []) if (f.until > tick) speared.add(f.key);
    const counts = this.meshes.map(() => 0);
    SCHOOLS.forEach((school, s) => {
      const startle = state?.startles[s];
      const live = startle && startle.tick <= tick ? liveStartle(startle, tick) : null;
      const mesh = this.meshes[school.kind]!;
      const spec = FISH[school.kind]!;
      for (let i = 0; i < school.count; i++) {
        if (speared.has(fishKey(s, i))) continue;
        fishPose(school, i, seconds, live, pose);
        // A tail beat, faster for a bolting fish.
        const beat = Math.sin(seconds * (live ? 22 : 9) + i * 1.3) * (live ? 0.16 : 0.07);
        position.set(pose.x, WATER_LEVEL - pose.depth, pose.z);
        euler.set(0, pose.yaw + beat, pose.roll);
        quaternion.setFromEuler(euler);
        scale.set(spec.width * pose.scale, spec.height * pose.scale, spec.length * pose.scale);
        mesh.setMatrixAt(counts[school.kind]!++, matrix.compose(position, quaternion, scale));
      }
    });
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      this.drawn += counts[k]!;
    });
  }

  /** The model (or a plain stand-in without assets), normalised to a unit box with the nose down -Z. */
  private build(): void {
    if (this.loading || this.disposed) return;
    if (!this.assets?.has(FISH_MODEL)) {
      this.make(new THREE.SphereGeometry(0.5, 12, 8), null);
      return;
    }
    this.loading = true;
    void this.assets
      .gltf(FISH_MODEL)
      .then((gltf) => {
        if (this.disposed) return;
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        const mesh = source as THREE.Mesh | null;
        if (!mesh) throw new Error('coral fish has no mesh');
        // The mesh's own frame: length along x with the snout at -x, height y, width z (the node transforms
        // above it only cancel out or move it). Snout to -Z, then centred and scaled to 1 m on every axis.
        const geometry = mesh.geometry.clone();
        geometry.rotateY(-Math.PI / 2);
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const centre = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        geometry.translate(-centre.x, -centre.y, -centre.z);
        geometry.scale(1 / size.x, 1 / size.y, 1 / size.z);
        geometry.computeBoundingSphere();
        this.make(geometry, mesh.material as THREE.Material);
      })
      .catch((e: unknown) => {
        console.warn('reef fish failed to load', e);
        if (!this.disposed) this.make(new THREE.SphereGeometry(0.5, 12, 8), null);
      })
      .finally(() => { this.loading = false; });
  }

  private make(geometry: THREE.BufferGeometry, base: THREE.Material | null): void {
    this.geometry = geometry;
    FISH.forEach((_spec, kind) => {
      const total = SCHOOLS.filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
      const material = base ? base.clone() : new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.2 });
      (material as THREE.MeshStandardMaterial).color?.setHex(base ? TINTS[kind]! : [0xe0904a, 0xb9c2c6, 0x9fb0be][kind]!);
      this.materials.push(material);
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, total));
      mesh.name = `reef-fish-${kind}`;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.push(mesh);
      this.group.add(mesh);
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.meshes) m.dispose();
    this.meshes = [];
    this.geometry?.dispose();
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.group.clear();
  }
}

/** The nearest fish still swimming to (x, y, z) as drawn at `tick`, for tests that aim the speargun. */
export function nearestFish(x: number, y: number, z: number, tick: number, state: SpearStateMessage | null): { x: number; y: number; z: number; key: number; distance: number } | null {
  const speared = new Set((state?.speared ?? []).filter((f) => f.until > tick).map((f) => f.key));
  let best: { x: number; y: number; z: number; key: number; distance: number } | null = null;
  SCHOOLS.forEach((school, s) => {
    const startle = state?.startles[s];
    const live = startle && startle.tick <= tick ? liveStartle(startle, tick) : null;
    for (let i = 0; i < school.count; i++) {
      if (speared.has(fishKey(s, i))) continue;
      fishPose(school, i, tick / TICK_HZ, live, pose);
      const fy = WATER_LEVEL - pose.depth;
      const distance = Math.hypot(pose.x - x, fy - y, pose.z - z);
      if (!best || distance < best.distance) best = { x: pose.x, y: fy, z: pose.z, key: fishKey(s, i), distance };
    }
  });
  return best;
}
