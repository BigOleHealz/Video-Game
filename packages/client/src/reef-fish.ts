import * as THREE from 'three/webgpu';
import { dot, Fn, instancedDynamicBufferAttribute, normalGeometry, normalLocal, positionGeometry, sin, smoothstep, uniform, vec3 } from 'three/tsl';
import { FISH, fishKey, fishPose, liveStartle, SCHOOLS, TICK_HZ, WATER_LEVEL, type FishPose, type School, type SpearStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';

/** The coral fish model (CC BY, polyplant3d): the stand-in for any species whose own model is missing. */
export const FISH_MODEL = 'coral_fish';

const pose: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const unit = new THREE.Vector3();

/** A species' plain colour when it has no model (the stand-in sphere). */
const FALLBACK_COLOURS = [0xe0904a, 0xb9c2c6, 0x9fb0be, 0x4a5f78, 0x56606a, 0x3a5a98, 0x9aa6ac, 0xa8a38a, 0x9ca08e, 0xb5502e, 0xc8a23a];

/** How far a school's loop can sit from its centre, for deciding whether the camera is near it. */
const loopReach = (s: School): number => Math.max(s.rx, s.rz) * 1.3 + 3;

/**
 * The reef's fish schools as drawn, one instanced draw per species, every fish posed each frame by the same fishPose
 * the server spears with, at the tick the client is drawing the world. Speared fish are left out until they restock.
 * A species' model is loaded (and its draw built) only once the camera comes within range of one of its schools, and
 * nothing is posed while the camera is far from every school.
 */
export class ReefFish {
  readonly group = new THREE.Group();
  private readonly views: (FishInstances | null)[] = FISH.map(() => null);
  private readonly loading = new Set<number>();
  private disposed = false;
  /** Fish drawn last frame (for tests and the debug hook). */
  drawn = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly range: number,
  ) {
    this.group.name = 'reef-fish';
  }

  /** Species whose model is built, for tests and the debug hook. */
  get loaded(): string[] {
    return FISH.filter((_f, k) => this.views[k]).map((f) => f.id);
  }

  /** Each frame: the tick being drawn (fractional), the reef's last state, and the camera's position. */
  update(tick: number, state: SpearStateMessage | null, camera: THREE.Vector3): void {
    this.drawn = 0;
    const nearSchool = SCHOOLS.map((s) => Math.hypot(s.x - camera.x, s.z - camera.z) < this.range + loopReach(s));
    this.group.visible = nearSchool.some(Boolean);
    if (!this.group.visible) return;
    const seconds = tick / TICK_HZ;
    const speared = new Set<number>();
    for (const f of state?.speared ?? []) if (f.until > tick) speared.add(f.key);
    for (const view of this.views) view?.begin();
    SCHOOLS.forEach((school, s) => {
      if (!nearSchool[s]) return;
      const view = this.views[school.kind] ?? this.build(school.kind);
      if (!view) return;
      const startle = state?.startles[s];
      const live = startle && startle.tick <= tick ? liveStartle(startle, tick) : null;
      // Tail beat: faster for a bolting fish, slower for the big cruisers.
      const rate = live ? 22 : 5 + FISH[school.kind]!.pace * 20;
      for (let i = 0; i < school.count; i++) {
        if (speared.has(fishKey(s, i))) continue;
        fishPose(school, i, seconds, live, pose);
        position.set(pose.x, WATER_LEVEL - pose.depth, pose.z);
        quaternion.setFromEuler(euler.set(0, pose.yaw, pose.roll));
        view.add(matrix.compose(position, quaternion, unit.setScalar(pose.scale)), seconds * rate + i * 1.3, live ? 0.1 : 0.05);
      }
    });
    for (const view of this.views) {
      if (!view) continue;
      view.end();
      this.drawn += view.drawn;
    }
  }

  /** Starts loading a species' body; until it arrives the species isn't drawn. */
  private build(kind: number): FishInstances | null {
    if (this.loading.has(kind) || this.disposed) return null;
    const species = FISH[kind]!;
    const total = SCHOOLS.filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
    const assets = this.assets;
    const standIn = (): void => {
      if (!this.disposed) this.finish(kind, new FishInstances(total, new THREE.SphereGeometry(0.5, 12, 8), null, FALLBACK_COLOURS[kind] ?? 0xaaaaaa, species));
    };
    this.loading.add(kind);
    const id = assets?.has(species.model) ? species.model : assets?.has(FISH_MODEL) ? FISH_MODEL : null;
    if (!assets || !id) {
      standIn();
      return this.views[kind] ?? null;
    }
    void assets
      .gltf(id)
      .then((gltf) => {
        if (this.disposed) return;
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        if (!source) throw new Error('reef fish model has no mesh');
        const mesh = source as THREE.Mesh;
        const base = mesh.material as THREE.MeshStandardMaterial;
        const geometry = unitFish(mesh);
        this.finish(kind, new FishInstances(total, geometry, geometry.getAttribute('uv') && base.map ? base : null, 0xffffff, species));
      })
      .catch((e: unknown) => {
        console.warn('reef fish failed to load', species.id, e);
        standIn();
      });
    return null;
  }

  private finish(kind: number, view: FishInstances): void {
    this.views[kind] = view;
    this.group.add(view.mesh);
    this.loading.delete(kind);
  }

  dispose(): void {
    this.disposed = true;
    for (const v of this.views) v?.dispose();
    this.views.fill(null);
    this.group.clear();
  }
}

/**
 * One species' instanced draw. Per instance: the three rows of its affine matrix (position, heading and size) and its
 * swimming state (tail phase, tail amplitude). The vertex stage bends the body side to side, a wave that grows towards
 * the tail, then applies the matrix itself (InstancedMesh's own matrix runs before positionNode and would be
 * overwritten: see sea-life/manatee.ts). The model is a unit box nose to -Z; the species' length, height and width are
 * a uniform here, so the bend is in metres.
 */
class FishInstances {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly rows: THREE.InstancedBufferAttribute[];
  private readonly state: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(
    readonly capacity: number,
    source: THREE.BufferGeometry,
    base: THREE.MeshStandardMaterial | null,
    colour: number,
    species: (typeof FISH)[number],
  ) {
    const cap = Math.max(1, capacity);
    this.rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('position', source.getAttribute('position'));
    // A body without normals (an older model) is shaded flat from the screen-space slope, as it always was.
    const flat = !source.getAttribute('normal');
    if (!flat) this.geometry.setAttribute('normal', source.getAttribute('normal'));
    if (base && source.getAttribute('uv')) this.geometry.setAttribute('uv', source.getAttribute('uv'));
    this.geometry.setIndex(source.getIndex());
    this.geometry.setAttribute('fRow0', this.rows[0]!);
    this.geometry.setAttribute('fRow1', this.rows[1]!);
    this.geometry.setAttribute('fRow2', this.rows[2]!);
    this.geometry.setAttribute('fState', this.state);
    this.geometry.instanceCount = 0;
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.material = swimMaterial(this.rows, this.state, base, colour, new THREE.Vector3(species.width, species.height, species.length), flat);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = `reef-fish-${species.id}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
  }

  begin(): void {
    this.count = 0;
  }

  /** One fish: its matrix (position, heading, uniform size), tail phase and tail amplitude (fraction of its length). */
  add(m: THREE.Matrix4, phase: number, amplitude: number): void {
    if (this.count >= this.capacity) return;
    const e = m.elements;
    const i = this.count++;
    // Rows of the column-major matrix: row r is elements r, r + 4, r + 8 and the translation r + 12.
    for (let r = 0; r < 3; r++) this.rows[r]!.setXYZW(i, e[r]!, e[r + 4]!, e[r + 8]!, e[r + 12]!);
    this.state.setXYZW(i, phase, amplitude, 0, 0);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const a of [...this.rows, this.state]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4);
      a.needsUpdate = true;
    }
  }

  get drawn(): number {
    return this.count;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

function swimMaterial(
  rows: THREE.InstancedBufferAttribute[],
  state: THREE.InstancedBufferAttribute,
  base: THREE.MeshStandardMaterial | null,
  colour: number,
  dims: THREE.Vector3,
  flat: boolean,
): THREE.MeshStandardNodeMaterial {
  // Skin is matte and never metal (a metal fish goes black without an environment map); the model's own colour map and
  // its alpha handling carry over, so the material pipeline does the colour space and blending.
  const material = new THREE.MeshStandardNodeMaterial({ roughness: Math.min(base?.roughness ?? 0.5, 0.7), metalness: 0, flatShading: flat });
  if (base?.map) {
    material.map = base.map;
    material.color.copy(base.color);
    material.transparent = base.transparent;
    material.opacity = base.opacity;
    material.alphaTest = base.alphaTest;
    material.depthWrite = base.depthWrite;
    material.side = base.side;
  } else {
    material.color.setHex(colour);
  }
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const swim = instancedDynamicBufferAttribute(state, 'vec4' as const);
  const size = uniform(dims);
  material.positionNode = Fn(() => {
    const p = positionGeometry;
    const t = p.z.add(0.5); // 0 at the nose, 1 at the tail tip
    // A wave down the body, growing from the head's slight counter-sway to the tail's full sweep.
    const sway = smoothstep(0.1, 1, t).pow(1.6).add(0.12);
    const bend = sway.mul(swim.y).mul(size.z).mul(sin(swim.x.sub(t.mul(4.2))));
    const local = vec3(p.x.mul(size.x).add(bend), p.y.mul(size.y), p.z.mul(size.z));
    // Normals through the species' scale, then the instance's rotation (its scale is uniform).
    if (!flat) {
      const n = normalGeometry.div(size).normalize();
      normalLocal.assign(vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)).normalize());
    }
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();
  return material;
}

/**
 * A fish model's geometry, copied and normalised: the model's own frame has its length along x with the snout at -x
 * (the node transforms above it only cancel out or move it). Snout to -Z, then centred and scaled to 1 m on every
 * axis, so each species' size is its body size.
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

/** Where every fish of `kind` is as drawn at `tick` (for tests and screenshots): position and heading, speared ones left out. */
export function fishOfKind(kind: number, tick: number, state: SpearStateMessage | null): { x: number; y: number; z: number; yaw: number; school: number }[] {
  const speared = new Set((state?.speared ?? []).filter((f) => f.until > tick).map((f) => f.key));
  const out: { x: number; y: number; z: number; yaw: number; school: number }[] = [];
  SCHOOLS.forEach((school, s) => {
    if (school.kind !== kind) return;
    const startle = state?.startles[s];
    const live = startle && startle.tick <= tick ? liveStartle(startle, tick) : null;
    for (let i = 0; i < school.count; i++) {
      if (speared.has(fishKey(s, i))) continue;
      fishPose(school, i, tick / TICK_HZ, live, pose);
      out.push({ x: pose.x, y: WATER_LEVEL - pose.depth, z: pose.z, yaw: pose.yaw, school: s });
    }
  });
  return out;
}
