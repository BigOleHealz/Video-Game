import * as THREE from 'three/webgpu';
import { FISH, fishKey, fishPose, liveStartle, SCHOOLS, TICK_HZ, WATER_LEVEL, type FishPose, type SpearStateMessage } from '@game/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetLibrary } from './assets';

/**
 * One model per species, by manifest id. The coral fish (CC BY, polyplant3d) is a unit-box model stretched to the
 * species' length, height and width; the bream (the spadefish) and the barracuda (both CC BY, BlueMesh) are real
 * proportions, 1 m long with the snout at -x, so they scale uniformly to the species' length.
 */
export const FISH_MODELS: readonly { id: string; stretch: boolean }[] = [
  { id: 'coral_fish', stretch: true },
  { id: 'bream-fish', stretch: false },
  { id: 'barracuda-fish', stretch: false },
];

/** Stand-in colours (no assets, or a model that failed to load), per species. */
const STAND_IN = [0xe0904a, 0xb9c2c6, 0x9fb0be];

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
  /** One instanced mesh per species, once that species' model has loaded. */
  private meshes: (THREE.InstancedMesh | null)[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private disposed = false;
  private started = false;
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
    if (!this.started) this.build();
    if (!this.meshes.some(Boolean)) return;
    const seconds = tick / TICK_HZ;
    const speared = new Set<number>();
    for (const f of state?.speared ?? []) if (f.until > tick) speared.add(f.key);
    const counts = FISH.map(() => 0);
    SCHOOLS.forEach((school, s) => {
      const startle = state?.startles[s];
      const live = startle && startle.tick <= tick ? liveStartle(startle, tick) : null;
      const mesh = this.meshes[school.kind];
      if (!mesh) return;
      const spec = FISH[school.kind]!;
      const stretch = FISH_MODELS[school.kind]?.stretch ?? true;
      for (let i = 0; i < school.count; i++) {
        if (speared.has(fishKey(s, i))) continue;
        fishPose(school, i, seconds, live, pose);
        // A tail beat, faster for a bolting fish.
        const beat = Math.sin(seconds * (live ? 22 : 9) + i * 1.3) * (live ? 0.16 : 0.07);
        position.set(pose.x, WATER_LEVEL - pose.depth, pose.z);
        euler.set(0, pose.yaw + beat, pose.roll);
        quaternion.setFromEuler(euler);
        if (stretch) scale.set(spec.width * pose.scale, spec.height * pose.scale, spec.length * pose.scale);
        else scale.setScalar(spec.length * pose.scale);
        mesh.setMatrixAt(counts[school.kind]!++, matrix.compose(position, quaternion, scale));
      }
    });
    this.meshes.forEach((mesh, k) => {
      if (!mesh) return;
      mesh.count = counts[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      this.drawn += counts[k]!;
    });
  }

  /** Each species' model (or a plain stand-in without assets), normalised with the snout down -Z. */
  private build(): void {
    this.started = true;
    FISH.forEach((_spec, kind) => {
      const model = FISH_MODELS[kind]!;
      if (!this.assets?.has(model.id)) {
        this.make(kind, new THREE.SphereGeometry(0.5, 12, 8), null);
        return;
      }
      void this.assets
        .gltf(model.id)
        .then((gltf) => {
          if (this.disposed) return;
          const meshes: THREE.Mesh[] = [];
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
          });
          if (!meshes.length) throw new Error(`${model.id} has no mesh`);
          // The model's frame: length along x with the snout at -x. One geometry with a group per material, then snout to -Z.
          const parts = meshes.map((m) => {
            // Only what the fish shader reads, as plain floats (a meshopt-quantised part and a float one won't merge).
            const g = new THREE.BufferGeometry();
            const src = m.geometry;
            for (const name of ['position', 'normal', 'uv'] as const) {
              const a = src.getAttribute(name);
              const itemSize = name === 'uv' ? 2 : 3;
              const out = new Float32Array(src.getAttribute('position').count * itemSize);
              if (a) for (let i = 0; i < a.count; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = [a.getX(i), a.getY(i), a.getZ(i)][k]!;
              // An untextured part (an eye) has no UVs: zeros, so it merges.
              g.setAttribute(name, new THREE.Float32BufferAttribute(out, itemSize));
            }
            if (src.index) g.setIndex(src.index.clone());
            // Meshopt quantises positions against a per-node scale and offset: bring each part back to the model's frame.
            g.applyMatrix4(m.matrixWorld);
            return g;
          });
          const geometry = parts.length === 1 ? parts[0]! : mergeGeometries(parts, true);
          if (!geometry) throw new Error(`${model.id} meshes don't share attributes`);
          const materials = meshes.map((m) => m.material as THREE.Material);
          geometry.rotateY(-Math.PI / 2);
          geometry.computeBoundingBox();
          const box = geometry.boundingBox!;
          const centre = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          geometry.translate(-centre.x, -centre.y, -centre.z);
          // A stretched model fills a unit box; the others keep their proportions along a 1 m length.
          if (model.stretch) geometry.scale(1 / size.x, 1 / size.y, 1 / size.z);
          else geometry.scale(1 / size.z, 1 / size.z, 1 / size.z);
          geometry.computeBoundingSphere();
          this.make(kind, geometry, materials.length === 1 ? materials[0]! : materials);
        })
        .catch((e: unknown) => {
          console.warn(`reef fish ${model.id} failed to load`, e);
          if (!this.disposed) this.make(kind, new THREE.SphereGeometry(0.5, 12, 8), null);
        });
    });
  }

  private make(kind: number, geometry: THREE.BufferGeometry, base: THREE.Material | THREE.Material[] | null): void {
    if (this.disposed) {
      geometry.dispose();
      return;
    }
    this.geometries.push(geometry);
    const total = SCHOOLS.filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
    const cloneOf = (m: THREE.Material): THREE.Material => {
      const c = m.clone();
      this.materials.push(c);
      return c;
    };
    let material: THREE.Material | THREE.Material[];
    if (base) material = Array.isArray(base) ? base.map(cloneOf) : cloneOf(base);
    else {
      material = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.2 });
      (material as THREE.MeshStandardMaterial).color.setHex(STAND_IN[kind]!);
      this.materials.push(material);
    }
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, total));
    mesh.name = `reef-fish-${kind}`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.meshes[kind] = mesh;
    this.group.add(mesh);
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.meshes) m?.dispose();
    this.meshes = [];
    for (const g of this.geometries) g.dispose();
    this.geometries = [];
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
