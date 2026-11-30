import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHEETAH } from '@game/shared';
import { CHEETAH_STYLE, type CarStyle } from './car-styles';

export interface CarPose {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Body attitude from the suspension, rad: pitch positive nose down, roll positive leaning right. */
  pitch?: number;
  roll?: number;
  /** Front road-wheel angle (rad, positive right; shared `wheelAngle`) and road speed (m/s), for the wheels. */
  wheel?: number;
  speed?: number;
  wrecked: boolean;
  /** Who sits at the wheel when no player does: 0 nobody, else 1 + an index into the street cast. */
  occupant?: number;
  /** A police cruiser, and whether its lights and siren are on. */
  police?: boolean;
  siren?: boolean;
}

/** Police cruisers: a near-black livery so they read as police at a glance among the traffic paints. */
const POLICE_PAINT = 0x0e1117;

/**
 * The driver's hip point in the fitted car frame (forward -Z, road at y = 0): the left seat, low and
 * a little ahead of the centre, as in a mid-engined car.
 */
export const DRIVER_SEAT = CHEETAH_STYLE.seat;

/** Real-world car paints. Traffic picks one by id; the layout's own car (id 1) keeps the model's blue. */
const PAINTS = [0xf2f2ef, 0xb9bcc0, 0x1b1c1e, 0x8f1d1d, 0x5a5f66, 0x2b3a4f, 0x2f4a3a, 0xc9b99a, 0x7a1f2b, 0x3c6e9e, 0xe8e2d0, 0x4b4f54];
const ORIGINAL = -1;
/** Height (m) the body pitches and rolls about: roughly the centre of mass. */
/** A culled car's bounding sphere (m): its half-length plus room for its shadow to fall into view. */
const CULL_RADIUS = 6;
const BODY_PIVOT = 0.45;
/** Wrecks: every part darkened to burnt metal. */
const BURNT = new THREE.Color(0x161412);
/** The Cheetah model's fake contact shadow: a quad wider and longer than the car, so it must not set the fit. */
const SHADOW_MATERIAL = CHEETAH_STYLE.shadow!;
/** Window opacity: still tinted, but a driver reads through it. */
const GLASS_OPACITY = 0.3;

/** Bounds of a model's visible car, leaving out the contact-shadow quad. */
export function carBounds(model: THREE.Object3D, shadow: string | undefined = SHADOW_MATERIAL): THREE.Box3 {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (!Array.isArray(mesh.material) && mesh.material.name === shadow)) return;
    box.expandByObject(mesh, true);
  });
  return box.isEmpty() ? box.setFromObject(model) : box;
}

/**
 * The top of the car's roof in the frame the model sits in (its world matrices): the highest point
 * within `halfX` of the centreline and between `zMin` and `zMax` along it, which keeps a rear wing
 * out of it. A roof light bar sits there. Null if nothing is there.
 */
export function roofTop(model: THREE.Object3D, zMin = -1.2, zMax = 1, halfX = 0.3): { y: number; z: number } | null {
  let top: { y: number; z: number } | null = null;
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (!Array.isArray(mesh.material) && mesh.material.name === SHADOW_MATERIAL)) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(v.x) <= halfX && v.z >= zMin && v.z <= zMax && (!top || v.y > top.y)) top = { y: v.y, z: v.z };
    }
  });
  return top;
}

export function paintFor(id: number): number {
  if (id === 1) return ORIGINAL;
  // Integer hash so neighbouring ids don't get neighbouring paints.
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  return PAINTS[(h >>> 0) % PAINTS.length]!;
}

const KEPT_ATTRIBUTES = ['position', 'normal', 'uv'] as const;

/**
 * A non-indexed copy of the geometry with plain float position, normal and uv. The asset pipeline
 * quantizes vertices (int16 or int8, normalized, with the node scale undoing it), so baking the
 * world matrix into those attributes directly would write metre values into a [-1, 1] integer
 * range and wrap them: the car came out as a torn shell. Dequantizing first keeps every vertex.
 */
export function toFloatGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = source.index;
  const count = index ? index.count : source.getAttribute('position').count;
  const out = new THREE.BufferGeometry();
  for (const name of KEPT_ATTRIBUTES) {
    const attr = source.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!attr) continue;
    const size = attr.itemSize;
    const array = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      const v = index ? index.getX(i) : i;
      for (let c = 0; c < size; c++) array[i * size + c] = attr.getComponent(v, c);
    }
    out.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
  }
  return out;
}

/** Where a part rides: the sprung body, or one corner's wheel (spinning) or brake caliper (steering only). */
type Corner = 'FL' | 'FR' | 'RL' | 'RR';
type Mount = { kind: 'body' } | { kind: 'wheel' | 'caliper'; corner: Corner };

interface Part {
  mesh: THREE.InstancedMesh;
  body: boolean;
  mount: Mount;
}

const CORNERS: readonly Corner[] = ['FL', 'FR', 'RL', 'RR'];

/**
 * The turn about the vertical (rotateY, rad) that squares a wheel (its geometries, in the hub's frame) to the car's axes:
 * the one at which its width along X is smallest (a wheel is thinner than it is tall). Searched within 45 degrees.
 */
export function wheelToe(parts: readonly THREE.BufferGeometry[]): number {
  let best = 0;
  let bestWidth = Infinity;
  for (let d = -45; d <= 45; d += 0.25) {
    const a = (d * Math.PI) / 180;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    let lo = Infinity;
    let hi = -Infinity;
    for (const g of parts) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) * cos + pos.getZ(i) * sin;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
    }
    if (hi - lo < bestWidth - 1e-6) {
      bestWidth = hi - lo;
      best = a;
    }
  }
  return best;
}

/** Which part of the car a mesh belongs to, from the model's node names (Wheel_FL > Wh_FL, Static_FL). */
export function mountOf(o: THREE.Object3D): Mount {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) {
    const m = /^(Wh|Static)_(FL|FR|RL|RR)$/.exec(n.name);
    if (m) return { kind: m[1] === 'Wh' ? 'wheel' : 'caliper', corner: m[2] as Corner };
  }
  return { kind: 'body' };
}

/** Each corner's hub in the car's frame (metres, road at y = 0), and its tyre's radius. */
interface Hub {
  at: THREE.Vector3;
  radius: number;
}

/**
 * Every car in a handful of draw calls. The car model is merged into one geometry per material at
 * load, and each of those is an InstancedMesh over all cars, so ten cars cost the same draws as
 * one. Paint is the instance colour on the body material; wrecks darken every part. Until the
 * model loads (or without assets) a dev-only box stands in.
 *
 * The wheels and calipers are split out per corner (about a dozen more draws, still independent
 * of the car count) so they stay on the road while the body pitches and rolls on its springs: the
 * fronts steer to the physics' wheel angle and every wheel spins with road speed.
 */
export class CarFleet {
  readonly group = new THREE.Group();
  private parts: Part[] = [];
  private placeholder: THREE.InstancedMesh;
  private placeholderGeometry = new THREE.BoxGeometry(CHEETAH.halfWidth * 2, 1.2, CHEETAH.halfLength * 2).translate(0, 0.6, 0);
  private owned: { dispose(): void }[] = [];
  private bodyBase = new THREE.Color(1, 1, 1);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private e = new THREE.Euler();
  /** Pivot the body about a point near its centre of mass, not the road. */
  /** The fitted car's roof top (height above the road and place along the car, m): police light bars sit there. */
  roof = { y: 1.1, z: 0.12 };
  private drop = new THREE.Matrix4().makeTranslation(0, -BODY_PIVOT, 0);
  private c = new THREE.Color();
  private hubs = new Map<Corner, Hub>();
  /** Each car's wheel rotation (rad) per corner, by car id: rolled on from its speed every frame. */
  private rolled = new Map<number, Float64Array>();
  private seen = new Set<number>();
  private base = new THREE.Matrix4();
  private wheelM = new THREE.Matrix4();
  private steerQ = new THREE.Quaternion();
  private spinQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private axle = new THREE.Vector3(1, 0, 0);
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  /** Cars drawn last frame (for tests and the perf readout). */
  drawn = 0;

  constructor(
    readonly capacity: number,
    placeholderMaterial: THREE.Material,
    /** What this fleet draws: one model, its paint and glass materials. The default is the Cheetah. */
    readonly style: CarStyle = CHEETAH_STYLE,
    /** False keeps the wheels out of the shadow pass (Low): four small draws per style, and a wheel's shadow is lost in the car's. */
    private readonly wheelShadows = true,
  ) {
    this.placeholder = new THREE.InstancedMesh(this.placeholderGeometry, placeholderMaterial, capacity);
    this.placeholder.count = 0;
    this.placeholder.castShadow = true;
    this.placeholder.frustumCulled = false;
    this.group.add(this.placeholder);
    this.group.name = 'cars';
  }

  get loaded(): boolean {
    return this.parts.length > 0;
  }

  /** Builds the instanced parts from the loaded car model (fitted to the collision box, as the old game did). */
  setModel(model: THREE.Object3D): void {
    // Fit the body to the collision box. The shadow quad is far bigger than the car, and fitting
    // to it drew every car at 70% of its box: a hand shorter than it hits, and too low for a driver.
    const size = carBounds(model, this.style.shadow).getSize(new THREE.Vector3());
    const root = new THREE.Group();
    root.add(model);
    model.scale.setScalar((CHEETAH.halfLength * 2) / Math.max(size.x, size.z));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    model.position.y -= carBounds(model, this.style.shadow).min.y;
    root.updateMatrixWorld(true);
    this.roof = roofTop(root) ?? this.roof;
    // Hubs: the Wheel_XX pivots, in the fitted car frame.
    const hubAt = new Map<Corner, THREE.Vector3>();
    model.traverse((o) => {
      const m = /^Wheel_(FL|FR|RL|RR)$/.exec(o.name);
      if (m) hubAt.set(m[1] as Corner, o.getWorldPosition(new THREE.Vector3()));
    });
    const groups = new Map<string, { material: THREE.Material; mount: Mount; geometries: THREE.BufferGeometry[] }>();
    const wheelBox = new Map<Corner, THREE.Box3>();
    const wheelParts = new Map<Corner, THREE.BufferGeometry[]>();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      let mount = mountOf(mesh);
      // A wheel part without its hub pivot can't move on its own: it rides with the body.
      const hub = mount.kind === 'body' ? undefined : hubAt.get(mount.corner);
      if (!hub) mount = { kind: 'body' };
      const g = toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
      if (hub && mount.kind !== 'body') {
        g.translate(-hub.x, -hub.y, -hub.z);
        if (mount.kind === 'wheel') {
          g.computeBoundingBox();
          const box = wheelBox.get(mount.corner) ?? new THREE.Box3();
          wheelBox.set(mount.corner, box.union(g.boundingBox!));
          wheelParts.set(mount.corner, [...(wheelParts.get(mount.corner) ?? []), g]);
        }
      }
      const where = mount.kind === 'body' ? 'body' : `${mount.kind}:${mount.corner}`;
      const key = `${where}:${mesh.material.uuid}:${Object.keys(g.attributes).sort().join(',')}`;
      const entry = groups.get(key) ?? { material: mesh.material, mount, geometries: [] };
      entry.geometries.push(g);
      groups.set(key, entry);
    });
    // Some scanned cars were exported with their front wheels already steered (15 to 25 degrees): drawn as they are,
    // those wheels sit toed out at straight ahead and swing about the wrong line when the car steers. Turn each wheel
    // square to the car before it is merged.
    for (const [corner, parts] of wheelParts) {
      const turn = wheelToe(parts);
      if (Math.abs(turn) < 1e-3) continue;
      const box = new THREE.Box3();
      for (const g of parts) {
        g.rotateY(turn);
        g.computeBoundingBox();
        box.union(g.boundingBox!);
      }
      wheelBox.set(corner, box);
    }
    for (const [corner, at] of hubAt) {
      const box = wheelBox.get(corner);
      if (box) this.hubs.set(corner, { at, radius: Math.max(0.05, (box.max.y - box.min.y) / 2) });
    }
    // One clone per material, shared by the body and every corner that uses it.
    const clones = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    for (const { material, mount, geometries } of groups.values()) {
      const merged = mergeGeometries(geometries);
      for (const g of geometries) g.dispose();
      if (!merged) continue;
      const body = this.style.body.includes(material.name);
      let mat = clones.get(material);
      if (!mat) {
        mat = material.clone() as THREE.MeshStandardMaterial;
        // The scan's windows are half-opaque smoked glass: light the tint so the driver shows through.
        if (this.style.glass.includes(material.name)) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.opacity = Math.min(mat.opacity, GLASS_OPACITY);
          // Smooth glass: the scan's rough clearcoat read as a milky grey sheet that hid the cabin.
          mat.metalness = 0;
          mat.roughness = 0.05;
          (mat as THREE.MeshPhysicalMaterial).clearcoat = 0;
        }
        if (body && mat.color) {
          this.bodyBase.copy(mat.color);
          mat.color.set(0xffffff);
        }
        clones.set(material, mat);
        this.owned.push(mat);
      }
      const mesh = new THREE.InstancedMesh(merged, mat, this.capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = mount.kind === 'body' || this.wheelShadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const placed: Mount = mount.kind !== 'body' && this.hubs.has(mount.corner) ? mount : { kind: 'body' };
      mesh.name = placed.kind === 'body' ? `body:${material.name}` : `${placed.kind}:${placed.corner}`;
      this.parts.push({ mesh, body, mount: placed });
      this.owned.push(merged);
    }
    this.placeholder.count = 0;
  }

  /**
   * The ground's tilt under a car (nose-up pitch, right-side-up roll), where it isn't flat: a beach's slope. Unset,
   * every car stands level.
   */
  ground?: (x: number, z: number, yaw: number) => { pitch: number; roll: number };

  /** The matrix that places a car's body (fitted frame) in the world: yaw, the ground's tilt, then suspension pitch and roll about its pivot. */
  bodyMatrix(car: CarPose, out: THREE.Matrix4): THREE.Matrix4 {
    const tilt = this.ground?.(car.x, car.z, car.yaw);
    this.e.set((tilt?.pitch ?? 0) - (car.pitch ?? 0), car.yaw, (tilt?.roll ?? 0) - (car.roll ?? 0), 'YXZ');
    return out.compose(this.p.set(car.x, car.y + BODY_PIVOT, car.z), this.q.setFromEuler(this.e), this.one).multiply(this.drop);
  }

  /**
   * Draws the cars; `dt` (s) rolls the wheels on by each car's speed. With a `camera`, only cars
   * within `range` of it and inside its view are drawn: the instanced meshes can't be culled per car,
   * and with traffic scaled to the road network every car on the map would go through the main and
   * shadow passes. The sphere is generous so a car just off screen still casts its shadow in.
   */
  update(cars: readonly CarPose[], dt = 0, camera?: THREE.Camera, range = Infinity): void {
    const meshes: readonly Part[] = this.parts.length ? this.parts : [{ mesh: this.placeholder, body: true, mount: { kind: 'body' } }];
    camera?.updateMatrixWorld();
    if (camera) this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera ? camera.getWorldPosition(this.p) : null;
    const ex = eye?.x ?? 0;
    const ez = eye?.z ?? 0;
    this.seen.clear();
    let n = 0;
    for (const car of cars) {
      if (n >= this.capacity) break;
      if (camera) {
        if (Math.hypot(car.x - ex, car.z - ez) > range) continue;
        if (!this.frustum.intersectsSphere(this.sphere.set(this.sphere.center.set(car.x, car.y + 1, car.z), CULL_RADIUS))) continue;
      }
      const i = n++;
      this.seen.add(car.id);
      // Yaw, then the body's pitch (about its right axis) and roll (about its length). The car's
      // forward is -Z, so a nose-down pitch is a negative rotation about +X, and a lean to the
      // right a negative one about +Z.
      const tilt = this.ground?.(car.x, car.z, car.yaw);
      this.q.setFromEuler(this.e.set(tilt?.pitch ?? 0, car.yaw, tilt?.roll ?? 0, 'YXZ'));
      this.base.compose(this.p.set(car.x, car.y, car.z), this.q, this.one);
      this.bodyMatrix(car, this.m);
      const turns = this.roll(car, dt);
      const paint = car.police ? POLICE_PAINT : this.style.repaint ? paintFor(car.id) : ORIGINAL;
      for (const part of meshes) {
        if (part.mount.kind === 'body') part.mesh.setMatrixAt(i, this.m);
        else part.mesh.setMatrixAt(i, this.wheelMatrix(part.mount.kind, part.mount.corner, car, turns));
        if (car.wrecked) this.c.copy(BURNT);
        else if (part.body && this.parts.length) this.c.set(paint === ORIGINAL ? this.bodyBase : paint);
        else if (part.body) this.c.set(paint === ORIGINAL ? 0xffffff : paint);
        else this.c.setRGB(1, 1, 1);
        part.mesh.setColorAt(i, this.c);
      }
    }
    this.drawn = n;
    // A style with no car in view costs nothing.
    this.group.visible = n > 0;
    for (const id of this.rolled.keys()) if (!this.seen.has(id)) this.rolled.delete(id);
    for (const part of meshes) {
      part.mesh.count = n;
      part.mesh.instanceMatrix.needsUpdate = true;
      if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Rolls a car's wheels on by its speed this frame and returns their angles (rad, per corner). */
  private roll(car: CarPose, dt: number): Float64Array {
    let turns = this.rolled.get(car.id);
    if (!turns) this.rolled.set(car.id, (turns = new Float64Array(CORNERS.length)));
    if (dt > 0 && !car.wrecked && car.speed) {
      for (let k = 0; k < CORNERS.length; k++) {
        const hub = this.hubs.get(CORNERS[k]!);
        // Forward (-Z) rolls the top of the tyre forward: a negative turn about the axle (+X).
        if (hub) turns[k] = (turns[k]! - (car.speed * dt) / hub.radius) % (Math.PI * 2);
      }
    }
    return turns;
  }

  /** A wheel or caliper: on its hub (so it stays on the road under the moving body), steered if at the front, spun if a wheel. */
  private wheelMatrix(kind: 'wheel' | 'caliper', corner: Corner, car: CarPose, turns: Float64Array): THREE.Matrix4 {
    const hub = this.hubs.get(corner)!;
    // Positive wheel angle steers right: from forward -Z toward +X, a negative turn about +Y.
    this.steerQ.setFromAxisAngle(this.up, corner[0] === 'F' && !car.wrecked ? -(car.wheel ?? 0) : 0);
    if (kind === 'wheel') this.steerQ.multiply(this.spinQ.setFromAxisAngle(this.axle, turns[CORNERS.indexOf(corner)]!));
    this.wheelM.compose(hub.at, this.steerQ, this.one);
    return this.wheelM.premultiply(this.base);
  }

  dispose(): void {
    for (const part of this.parts) part.mesh.dispose();
    for (const o of this.owned) o.dispose();
    this.placeholder.dispose();
    this.placeholderGeometry.dispose();
  }
}
