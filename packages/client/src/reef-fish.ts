import * as THREE from 'three/webgpu';
import { FISH, fishKey, fishPose, liveStartle, type FishKind, SCHOOLS, TICK_HZ, WATER_LEVEL, type FishPose, type SpearStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';
import { newMount, type Mount } from './speargun';

/** The coral fish model (CC BY, polyplant3d). */
export const FISH_MODEL = 'coral_fish';
/**
 * Each species' model, by FishKind: the coral fish; a sea bream (BlueMesh, CC BY) for the deep-bodied silver
 * spadefish; and the barracuda (BlueMesh, CC BY). All three are authored nose to -X. A missing one falls back to
 * the coral fish.
 */
export const FISH_MODELS: readonly string[] = [FISH_MODEL, 'bream-fish', 'barracuda-fish'];

const pose: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scale = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/** Dead fish on a spear drawn at once, per species (the instanced meshes have room for these). */
const MAX_CARCASSES = 6;
/** A speared fish sinks for this long at most, lies on the bottom this long, then is gone (s). */
const SINK_SECONDS = 6;
const LIE_SECONDS = 9;

/** A fish killed on a spear: limp, rolling belly up and sinking with the shaft still through it. */
interface Carcass {
  kind: FishKind;
  /** Seconds since it was speared; negative while the shaft is still flying to it. */
  age: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Where the seabed is under it. */
  floor: number;
  size: THREE.Vector3;
  vy: number;
  roll: number;
  mount: Mount;
}

/**
 * The reef's fish schools as drawn: one instanced mesh per species, every fish posed each frame by the same
 * fishPose the server spears with, at the tick the client is drawing the world. Speared fish are left out until
 * they restock. Nothing is drawn (and nothing is posed) while the camera is far from every school.
 */
export class ReefFish {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private disposed = false;
  private loading = false;
  /** Fish drawn last frame (for tests and the debug hook). */
  drawn = 0;
  private carcasses: Carcass[] = [];

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly range: number,
  ) {
    this.group.name = 'reef-fish';
  }

  /** Carcasses on a spear now (for tests and the debug hook). */
  get dead(): number {
    return this.carcasses.length;
  }

  /**
   * A fish just speared at (x, y, z) heading `yaw`, `size` metres on each axis: it hangs on the shaft, rolls over and sinks
   * (starting `delay` seconds from now, when the shaft arrives), lies on the bottom a while and goes. Returns the mount the
   * shaft rides, and the shaft's tip and direction in the fish's frame (`dir` is the way the spear was travelling).
   */
  spear(kind: FishKind, x: number, y: number, z: number, yaw: number, size: { x: number; y: number; z: number }, dir: THREE.Vector3, floor: number, delay: number): { mount: Mount; at: THREE.Vector3; dir: THREE.Vector3 } | null {
    if (this.carcasses.length >= MAX_CARCASSES * FISH.length) this.carcasses.shift();
    const c: Carcass = { kind, age: -delay, x, y, z, yaw, floor, size: new THREE.Vector3(size.x, size.y, size.z), vy: 0, roll: 0, mount: newMount() };
    this.carcasses.push(c);
    // Into the fish's frame (it faces yaw, no roll yet): the spear passes through the middle and out the far side.
    const inverse = new THREE.Quaternion().setFromEuler(euler.set(0, yaw, 0)).invert();
    const local = dir.clone().normalize().applyQuaternion(inverse);
    const at = local.clone().multiplyScalar(Math.max(size.z, size.x) * 0.5 + 0.12);
    return { mount: c.mount, at, dir: local };
  }

  private ageCarcasses(dt: number): void {
    for (let i = 0; i < this.carcasses.length; i++) {
      const c = this.carcasses[i]!;
      c.age += dt;
      if (c.age < 0) continue;
      if (c.age > SINK_SECONDS + LIE_SECONDS) {
        // Its shaft goes with it.
        c.mount.live = false;
        this.carcasses.splice(i--, 1);
        continue;
      }
      // Limp: rolls belly up, then sinks, quickening a little, until it rests on the bottom.
      c.roll += (2.9 - c.roll) * Math.min(1, dt * 1.6);
      const bottom = c.floor + c.size.y * 0.5;
      if (c.y > bottom) {
        c.vy = Math.max(-0.55, c.vy - 0.5 * dt);
        c.y = Math.max(bottom, c.y + c.vy * dt);
      } else c.vy = 0;
    }
  }

  /** Each frame: the tick being drawn (fractional), the reef's last state, the camera's position, and the frame time (which sinks the dead). */
  update(tick: number, state: SpearStateMessage | null, camera: THREE.Vector3, dt = 0): void {
    this.ageCarcasses(dt);
    const near = SCHOOLS.some((s) => Math.hypot(s.x - camera.x, s.z - camera.z) < this.range);
    for (const c of this.carcasses) c.mount.live = false;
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
      // Each school on its own: from Lantern Point's streets one school in range drew every fish on the reef (145k on Low).
      if (Math.hypot(school.x - camera.x, school.z - camera.z) > this.range) return;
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
    for (const c of this.carcasses) {
      if (c.age < 0) continue;
      const mesh = this.meshes[c.kind]!;
      // The limp body sways a little as it sinks.
      euler.set(0, c.yaw + Math.sin(c.age * 2.1) * 0.25 * (c.vy < 0 ? 1 : 0.2), c.roll);
      quaternion.setFromEuler(euler);
      position.set(c.x, c.y, c.z);
      mesh.setMatrixAt(counts[c.kind]!++, matrix.compose(position, quaternion, c.size));
      c.mount.matrix.compose(position, quaternion, ONE);
      c.mount.live = near;
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      this.drawn += counts[k]!;
    });
  }

  /** The models (or plain stand-ins without assets), each normalised to a unit box with the nose down -Z. */
  private build(): void {
    if (this.loading || this.disposed) return;
    const assets = this.assets;
    if (!assets?.has(FISH_MODEL)) {
      this.make(FISH.map(() => new THREE.SphereGeometry(0.5, 12, 8)), FISH.map(() => null));
      return;
    }
    this.loading = true;
    const ids = FISH_MODELS.map((id) => (assets.has(id) ? id : FISH_MODEL));
    void Promise.all(ids.map((id) => assets.gltf(id)))
      .then((gltfs) => {
        if (this.disposed) return;
        const meshes = gltfs.map((gltf) => {
          let source: THREE.Mesh | null = null;
          gltf.scene.traverse((o) => {
            if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
          });
          if (!source) throw new Error('reef fish model has no mesh');
          return source as THREE.Mesh;
        });
        this.make(meshes.map((m) => unitFish(m)), meshes.map((m) => m.material as THREE.Material));
      })
      .catch((e: unknown) => {
        console.warn('reef fish failed to load', e);
        if (!this.disposed) this.make(FISH.map(() => new THREE.SphereGeometry(0.5, 12, 8)), FISH.map(() => null));
      })
      .finally(() => {
        this.loading = false;
      });
  }

  private make(geometries: THREE.BufferGeometry[], bases: (THREE.Material | null)[]): void {
    this.geometries = geometries;
    FISH.forEach((_spec, kind) => {
      const total = SCHOOLS.filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
      const base = bases[kind] ?? null;
      const material = base ? base.clone() : new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.2 });
      if (!base) (material as THREE.MeshStandardMaterial).color?.setHex([0xe0904a, 0xb9c2c6, 0x9fb0be][kind]!);
      this.materials.push(material);
      const mesh = new THREE.InstancedMesh(geometries[kind]!, material, Math.max(1, total) + MAX_CARCASSES * FISH.length);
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
    this.carcasses = [];
    for (const g of new Set(this.geometries)) g.dispose();
    this.geometries = [];
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.group.clear();
  }
}

/**
 * A fish model's geometry, copied and normalised: the model's own frame has its length along x with the snout at -x
 * (the node transforms above it only cancel out or move it). Snout to -Z, then centred and scaled to 1 m on every
 * axis, so each species' instance scale is its body size.
 */
function unitFish(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry.clone();
  geometry.rotateY(-Math.PI / 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  geometry.translate(-centre.x, -centre.y, -centre.z);
  geometry.scale(1 / size.x, 1 / size.y, 1 / size.z);
  geometry.computeBoundingSphere();
  return geometry;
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
