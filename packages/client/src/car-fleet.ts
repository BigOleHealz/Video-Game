import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHEETAH } from '@game/shared';

export interface CarPose {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Body attitude from the suspension, rad: pitch positive nose down, roll positive leaning right. */
  pitch?: number;
  roll?: number;
  /** Front wheel steer -1..1 and road speed (m/s), for the wheels. */
  steer?: number;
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
export const DRIVER_SEAT = new THREE.Vector3(-0.37, 0.23, -0.22);

/** Real-world car paints. Traffic picks one by id; the layout's own car (id 1) keeps the model's blue. */
const PAINTS = [0xf2f2ef, 0xb9bcc0, 0x1b1c1e, 0x8f1d1d, 0x5a5f66, 0x2b3a4f, 0x2f4a3a, 0xc9b99a, 0x7a1f2b, 0x3c6e9e, 0xe8e2d0, 0x4b4f54];
const ORIGINAL = -1;
const BODY_MATERIAL = 'Cheetah_Body';
/** Height (m) the body pitches and rolls about: roughly the centre of mass. */
const BODY_PIVOT = 0.45;
/** Wrecks: every part darkened to burnt metal. */
const BURNT = new THREE.Color(0x161412);
/** The model's fake contact shadow: a quad wider and longer than the car, so it must not set the fit. */
const SHADOW_MATERIAL = 'Cheetah_Shadow';
const GLASS_MATERIAL = 'Cheetah_Glass';
/** Window opacity: still tinted, but a driver reads through it. */
const GLASS_OPACITY = 0.3;

/** Bounds of a model's visible car, leaving out the contact-shadow quad. */
export function carBounds(model: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (!Array.isArray(mesh.material) && mesh.material.name === SHADOW_MATERIAL)) return;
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

interface Part {
  mesh: THREE.InstancedMesh;
  body: boolean;
}

/**
 * Every car in a handful of draw calls. The car model is merged into one geometry per material at
 * load, and each of those is an InstancedMesh over all cars, so ten cars cost the same draws as
 * one. Paint is the instance colour on the body material; wrecks darken every part. Until the
 * model loads (or without assets) a dev-only box stands in.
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

  constructor(readonly capacity: number, placeholderMaterial: THREE.Material) {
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
    const size = carBounds(model).getSize(new THREE.Vector3());
    const root = new THREE.Group();
    root.add(model);
    model.scale.setScalar((CHEETAH.halfLength * 2) / Math.max(size.x, size.z));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    model.position.y -= carBounds(model).min.y;
    root.updateMatrixWorld(true);
    this.roof = roofTop(root) ?? this.roof;
    const groups = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const g = toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
      const key = `${mesh.material.uuid}:${Object.keys(g.attributes).sort().join(',')}`;
      const entry = groups.get(key) ?? { material: mesh.material, geometries: [] };
      entry.geometries.push(g);
      groups.set(key, entry);
    });
    for (const { material, geometries } of groups.values()) {
      const merged = mergeGeometries(geometries);
      for (const g of geometries) g.dispose();
      if (!merged) continue;
      const body = material.name === BODY_MATERIAL;
      const mat = material.clone() as THREE.MeshStandardMaterial;
      // The scan's windows are half-opaque smoked glass: light the tint so the driver shows through.
      if (material.name === GLASS_MATERIAL) {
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
      const mesh = new THREE.InstancedMesh(merged, mat, this.capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.parts.push({ mesh, body });
      this.owned.push(merged, mat);
    }
    this.placeholder.count = 0;
  }

  /** The matrix that places a car's body (fitted frame) in the world: yaw, then suspension pitch and roll about its pivot. */
  bodyMatrix(car: CarPose, out: THREE.Matrix4): THREE.Matrix4 {
    this.e.set(-(car.pitch ?? 0), car.yaw, -(car.roll ?? 0), 'YXZ');
    return out.compose(this.p.set(car.x, car.y + BODY_PIVOT, car.z), this.q.setFromEuler(this.e), this.one).multiply(this.drop);
  }

  update(cars: readonly CarPose[]): void {
    const n = Math.min(cars.length, this.capacity);
    const meshes = this.parts.length ? this.parts : [{ mesh: this.placeholder, body: true }];
    for (let i = 0; i < n; i++) {
      const car = cars[i]!;
      // Yaw, then the body's pitch (about its right axis) and roll (about its length). The car's
      // forward is -Z, so a nose-down pitch is a negative rotation about +X, and a lean to the
      // right a negative one about +Z.
      this.bodyMatrix(car, this.m);
      const paint = car.police ? POLICE_PAINT : paintFor(car.id);
      for (const part of meshes) {
        part.mesh.setMatrixAt(i, this.m);
        if (car.wrecked) this.c.copy(BURNT);
        else if (part.body && this.parts.length) this.c.set(paint === ORIGINAL ? this.bodyBase : paint);
        else if (part.body) this.c.set(paint === ORIGINAL ? 0xffffff : paint);
        else this.c.setRGB(1, 1, 1);
        part.mesh.setColorAt(i, this.c);
      }
    }
    for (const part of meshes) {
      part.mesh.count = n;
      part.mesh.instanceMatrix.needsUpdate = true;
      if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const part of this.parts) part.mesh.dispose();
    for (const o of this.owned) o.dispose();
    this.placeholder.dispose();
    this.placeholderGeometry.dispose();
  }
}
