import * as THREE from 'three/webgpu';
import { isHimars, isTank, POD_HINGE, POD_TURNTABLE_Z, TURRET_RING_BACK, TURRET_RING_HEIGHT, TRUNNION_AHEAD, TRUNNION_UP } from '@game/shared';
import type { AssetLibrary } from './assets';
import { toFloat } from './heli-view';
import { bakePaintFrame, humveeMaterial, tankMaterial, weatheredPaint } from './armor-look';

/**
 * The military base's Humvees, tank and HIMARS, one drawn copy each (there are five in a room, so plain meshes beat
 * instancing).
 *
 * The Humvee is the M998 model with its wheels on hub pivots (tools/assets split-wheels): the fronts steer to the
 * physics' wheel angle and all four roll with its speed. The tank is the old game's Simple Tank model, cut up the way
 * its tank-view.js did: the turret, its fittings and the gun come off the hull onto their own pivots (the turret
 * traverses, the gun elevates), and the track belts split left and right so their texture runs with each track's
 * speed, opposite ways in a pivot turn. The HIMARS is the M142 model with its six wheels on hub pivots and its launcher
 * pod on a hinge at its rear bottom edge (tools/assets split-wheels --box): the pod hangs from a turntable that
 * traverses it, and raises its front about the hinge (shared himars.ts). Wrecks are drawn charred: each copy has its
 * own materials for that.
 */

const HUMVEE_MODEL = 'military/humvee-m998';
const HIMARS_MODEL = 'military/m142-himars';
const TANK_MODEL = 'simple-tank';
/** The tank model is in centimetres with its nose on +Z: scaled and turned to metres, nose -Z, the hull centred. */
const TANK_SCALE = 0.00875;
const TANK_CENTRE_Z = -91;
/** Where the turret ring and the trunnions are in the model's own units (the old tank-view's pivots). */
const RING = new THREE.Vector3(0, 155, -100);
const TRUNNION = new THREE.Vector3(0, 198, 68);
/** Applique and glass hold both hull and turret pieces: a connected piece whose top is over this height (model units) is turret. */
const TURRET_DETAIL_CUTOFF = 181.5;
/** One run round the track loop, m: the texture's V travels once in this distance (tank-model-rig.js). */
const TRACK_LOOP = 16;
/** Half the distance between the track centres, m: a pivot turn runs each track at the turn rate times this. */
const TRACK_HALF = 1.35;
/** The Humvee's tyre radius, m (the model's 0.465 m tyres), and the HIMARS's (0.542 m). */
const TYRE = 0.465;
const HIMARS_TYRE = 0.542;

type Kind = 'tank' | 'humvee' | 'himars';
const kindOf = (p: { model?: number }): Kind => (isTank(p) ? 'tank' : isHimars(p) ? 'himars' : 'humvee');
/** Wrecks are drawn at this share of their colour. */
const CHARRED = 0.3;

export interface ArmorPose {
  id: number;
  model?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  /** Yaw rate, rad/s, positive turning right: runs the tank's tracks apart. */
  spin: number;
  /** The Humvee's front wheel angle (rad, positive right). */
  wheel: number;
  turret?: number;
  gun?: number;
  wrecked?: boolean;
}

interface Drawn {
  root: THREE.Group;
  /** Tank: the turret frame (ring centre, turning about Y) and the gun frame (trunnions, elevating about X). */
  turret?: THREE.Group;
  barrel?: THREE.Group;
  belts?: { uv: THREE.BufferAttribute; base: Float32Array; side: 1 | -1; phase: number }[];
  /** Humvee and HIMARS: hub pivots, front first, and their roll. */
  wheels?: { node: THREE.Object3D; front: boolean }[];
  tyre?: number;
  /** HIMARS: the pod's turntable (traverses about Y) and hinge (raises about X). */
  turntable?: THREE.Object3D;
  pod?: THREE.Object3D;
  roll: number;
  materials: { m: THREE.MeshStandardMaterial; color: THREE.Color }[];
  burnt: boolean;
  built: boolean;
  placeholder: THREE.Mesh | null;
}

interface TankParts {
  hull: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  turret: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  barrel: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  belts: { geometry: THREE.BufferGeometry; material: THREE.Material; side: 1 | -1 }[];
}

/** A copy of a geometry with only the triangles `keep` says (by triangle index). */
function pick(geometry: THREE.BufferGeometry, keep: (t: number) => boolean): THREE.BufferGeometry | null {
  const index = geometry.getIndex();
  const tris = index ? index.count / 3 : geometry.getAttribute('position').count / 3;
  const out: number[] = [];
  for (let t = 0; t < tris; t++) {
    if (!keep(t)) continue;
    for (let k = 0; k < 3; k++) out.push(index ? index.getX(t * 3 + k) : t * 3 + k);
  }
  if (!out.length) return null;
  const g = geometry.clone();
  g.setIndex(out);
  return g;
}

/** Triangle t's vertex k. */
const vert = (g: THREE.BufferGeometry, t: number, k: number): number => (g.index ? g.index.getX(t * 3 + k) : t * 3 + k);

/**
 * Splits a model-unit geometry into hull and turret pieces: connected pieces (by shared vertices) whose top is over
 * `cutoff` go with the turret. Pure, for tests.
 */
export function splitDetail(g: THREE.BufferGeometry, cutoff = TURRET_DETAIL_CUTOFF): { fixed: THREE.BufferGeometry | null; moving: THREE.BufferGeometry | null } {
  const pos = g.getAttribute('position');
  const parent = Int32Array.from({ length: pos.count }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const tris = (g.index ? g.index.count : pos.count) / 3;
  for (let t = 0; t < tris; t++) {
    const a = find(vert(g, t, 0));
    parent[a] = find(vert(g, t, 1));
    parent[find(vert(g, t, 1))] = find(vert(g, t, 2));
  }
  const top = new Float32Array(pos.count).fill(-Infinity);
  for (let i = 0; i < pos.count; i++) {
    const r = find(i);
    top[r] = Math.max(top[r]!, pos.getY(i));
  }
  const up = (t: number): boolean => top[find(vert(g, t, 0))]! > cutoff;
  return { fixed: pick(g, (t) => !up(t)), moving: pick(g, up) };
}

/** Splits the track belts' mesh (model units) into the two sides by the sign of x. Model +x is the tank's left once turned nose -Z. */
export function splitBelts(g: THREE.BufferGeometry): { left: THREE.BufferGeometry | null; right: THREE.BufferGeometry | null } {
  const pos = g.getAttribute('position');
  const side = (t: number): number => pos.getX(vert(g, t, 0)) + pos.getX(vert(g, t, 1)) + pos.getX(vert(g, t, 2));
  return { left: pick(g, (t) => side(t) >= 0), right: pick(g, (t) => side(t) < 0) };
}

/** How far a belt's texture moves on (in loops) for a step: its track's speed is the hull's plus or minus the turn. */
export function beltTravel(speed: number, spin: number, side: 1 | -1, dt: number): number {
  // Turning right (spin > 0) runs the right track (side 1) slower, or backwards on the spot.
  return ((speed - side * TRACK_HALF * spin) * dt) / TRACK_LOOP;
}

export class ArmorView {
  readonly group = new THREE.Group();
  private drawn = new Map<number, Drawn>();
  private tank: TankParts | null = null;
  private humvee: THREE.Object3D | null = null;
  private himars: THREE.Object3D | null = null;
  private loading = new Set<string>();
  private placeholderGeo = { tank: new THREE.BoxGeometry(3.76, 2.4, 7.56).translate(0, 1.2, 0), humvee: new THREE.BoxGeometry(2.31, 1.9, 4.93).translate(0, 0.95, 0), himars: new THREE.BoxGeometry(2.42, 2.58, 7).translate(0, 1.29, 0) };
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private axle = new THREE.Vector3(1, 0, 0);
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    /** The tank model's LOD (0 on High). */
    private tankLod: number,
    private shadows: boolean,
    /** The ground's tilt under a vehicle (beaches, bridge decks), as the cars get it. */
    private ground?: (x: number, z: number, yaw: number) => { pitch: number; roll: number },
  ) {
    this.group.name = 'armor';
  }

  get count(): number {
    return this.drawn.size;
  }

  /** Whether a vehicle at (x, z) is near enough to download its model (the motor pool is far from most players' first view). */
  near: (x: number, z: number) => boolean = () => true;

  update(poses: readonly ArmorPose[], dt: number): void {
    const keep = new Set<number>();
    for (const p of poses) {
      keep.add(p.id);
      const kind = kindOf(p);
      const near = this.near(p.x, p.z);
      if (near) this.load(kind);
      let d = this.drawn.get(p.id);
      if (!d) {
        d = { root: new THREE.Group(), roll: 0, materials: [], burnt: false, built: false, placeholder: null };
        d.root.name = kind;
        this.group.add(d.root);
        this.drawn.set(p.id, d);
      }
      if (!d.built) {
        if (kind === 'tank' && this.tank) this.buildTank(d, this.tank);
        else if (kind === 'humvee' && this.humvee) this.buildWheeled(d, this.humvee, TYRE);
        else if (kind === 'himars' && this.himars) this.buildHimars(d, this.himars);
        else if (!d.placeholder && near) {
          d.placeholder = new THREE.Mesh(this.placeholderGeo[kind], this.placeholderMaterial);
          d.root.add(d.placeholder);
        }
      }
      const tilt = this.ground?.(p.x, p.z, p.yaw);
      this.e.set((tilt?.pitch ?? 0) - p.pitch, p.yaw, (tilt?.roll ?? 0) - p.roll, 'YXZ');
      d.root.position.set(p.x, p.y, p.z);
      d.root.quaternion.setFromEuler(this.e);
      if (d.turret && d.barrel) {
        // A wreck's turret sits knocked askew and its gun droops (the old game's wreck pose).
        d.turret.rotation.set(0, p.turret ?? 0, p.wrecked ? 0.2 : 0);
        d.barrel.rotation.x = p.wrecked ? -0.12 : (p.gun ?? 0);
      }
      if (d.turntable && d.pod) {
        d.turntable.rotation.y = p.turret ?? 0;
        d.pod.rotation.x = p.gun ?? 0;
      }
      if (d.belts && !p.wrecked) {
        for (const b of d.belts) {
          const travel = beltTravel(p.speed, p.spin, b.side, dt);
          if (Math.abs(travel) < 1e-7) continue;
          b.phase = (b.phase - travel) % 1;
          const arr = b.uv.array as Float32Array;
          for (let i = 1; i < arr.length; i += 2) arr[i] = b.base[i]! + b.phase;
          b.uv.needsUpdate = true;
        }
      }
      if (d.wheels) {
        if (!p.wrecked) d.roll -= (p.speed * dt) / (d.tyre ?? TYRE);
        for (const w of d.wheels) {
          this.qa.setFromAxisAngle(this.up, w.front ? -p.wheel : 0);
          this.qb.setFromAxisAngle(this.axle, d.roll);
          w.node.quaternion.copy(this.qa).multiply(this.qb);
        }
      }
      if (d.burnt !== !!p.wrecked) {
        d.burnt = !!p.wrecked;
        for (const { m, color } of d.materials) m.color.copy(color).multiplyScalar(d.burnt ? CHARRED : 1);
      }
    }
    for (const [id, d] of this.drawn) if (!keep.has(id)) this.remove(id, d);
  }

  /**
   * Where a driver goes: the Humvee's body frame, or the tank's turret frame (its commander stands in the turret's
   * hatch and turns with it). Null for a vehicle that isn't drawn.
   */
  seatFrame(id: number, out: THREE.Matrix4): THREE.Matrix4 | null {
    const d = this.drawn.get(id);
    if (!d) return null;
    const frame = d.turret ?? d.root;
    frame.updateWorldMatrix(true, false);
    return out.copy(frame.matrixWorld);
  }

  private load(kind: Kind): void {
    const id = kind === 'tank' ? TANK_MODEL : kind === 'himars' ? HIMARS_MODEL : HUMVEE_MODEL;
    if (!this.assets || this.loading.has(id) || !this.assets.has(id)) return;
    this.loading.add(id);
    if (kind === 'himars') {
      void this.assets.instantiate(HIMARS_MODEL).then((model) => {
        bakePaintFrame(model);
        restyleModel(model, himarsMaterial);
        this.himars = model;
      }).catch((e: unknown) => console.warn('himars model failed to load', e));
    } else if (kind === 'tank') {
      void this.assets.gltf(TANK_MODEL, this.tankLod).then((gltf) => {
        this.tank = cutTank(gltf.scene, new Map());
      }).catch((e: unknown) => console.warn('tank model failed to load', e));
    } else {
      void this.assets.instantiate(HUMVEE_MODEL).then((model) => {
        restyleModel(model, humveeMaterial);
        this.humvee = model;
      }).catch((e: unknown) => console.warn('humvee model failed to load', e));
    }
  }

  /** A copy of a material for one vehicle (so it can be charred alone). */
  private own(d: Drawn, material: THREE.Material): THREE.Material {
    const m = material.clone() as THREE.MeshStandardMaterial;
    if (m.color) d.materials.push({ m, color: m.color.clone() });
    return m;
  }

  private mesh(d: Drawn, geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.own(d, material));
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private clearPlaceholder(d: Drawn): void {
    if (d.placeholder) d.root.remove(d.placeholder);
    d.placeholder = null;
  }

  private buildTank(d: Drawn, parts: TankParts): void {
    this.clearPlaceholder(d);
    // The hull's own parts, in model units: turned nose -Z and scaled to metres, the hull centred on the origin.
    const hull = new THREE.Group();
    hull.scale.setScalar(TANK_SCALE);
    hull.rotation.y = Math.PI;
    hull.position.z = TANK_CENTRE_Z * TANK_SCALE;
    d.root.add(hull);
    // The turret frame at the ring's centre (metres), with the turret's parts placed so the ring lands on it.
    const turret = new THREE.Group();
    turret.position.set(0, TURRET_RING_HEIGHT, TURRET_RING_BACK);
    d.root.add(turret);
    const turretModel = new THREE.Group();
    turretModel.scale.setScalar(TANK_SCALE);
    turretModel.rotation.y = Math.PI;
    turretModel.position.set(0, -RING.y * TANK_SCALE, RING.z * TANK_SCALE);
    turret.add(turretModel);
    // The gun frame at the trunnions.
    const barrel = new THREE.Group();
    barrel.position.set(0, TRUNNION_UP, -TRUNNION_AHEAD);
    turret.add(barrel);
    const barrelModel = new THREE.Group();
    barrelModel.scale.setScalar(TANK_SCALE);
    barrelModel.rotation.y = Math.PI;
    barrelModel.position.set(0, -TRUNNION.y * TANK_SCALE, TRUNNION.z * TANK_SCALE);
    barrel.add(barrelModel);
    for (const p of parts.hull) this.mesh(d, p.geometry, p.material, hull);
    for (const p of parts.turret) this.mesh(d, p.geometry, p.material, turretModel);
    for (const p of parts.barrel) this.mesh(d, p.geometry, p.material, barrelModel);
    d.belts = [];
    for (const p of parts.belts) {
      // Each tank runs its own belts: a geometry of its own with a float UV it can move.
      const g = p.geometry.clone();
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      const moving = new THREE.BufferAttribute(new Float32Array(uv.array as ArrayLike<number>), 2).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('uv', moving);
      this.mesh(d, g, p.material, hull);
      d.belts.push({ uv: moving, base: Float32Array.from(moving.array as Float32Array), side: p.side, phase: 0 });
    }
    d.turret = turret;
    d.barrel = barrel;
    d.built = true;
  }

  /** The Humvee or the HIMARS: a copy with its own materials, the wheels on their hubs. */
  private buildWheeled(d: Drawn, model: THREE.Object3D, tyre: number): THREE.Object3D {
    this.clearPlaceholder(d);
    const copy = model.clone(true);
    d.wheels = [];
    d.tyre = tyre;
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        mesh.material = this.own(d, mesh.material);
        mesh.castShadow = this.shadows;
        mesh.receiveShadow = true;
      }
      const m = /^Wh_(FL|FR|ML|MR|RL|RR)$/.exec(o.name);
      if (m) d.wheels!.push({ node: o, front: m[1]!.startsWith('F') });
    });
    d.root.add(copy);
    d.built = true;
    return copy;
  }

  /** The HIMARS: wheeled, and its pod moved from the hinge onto a turntable over the pod's middle. */
  private buildHimars(d: Drawn, model: THREE.Object3D): void {
    const copy = this.buildWheeled(d, model, HIMARS_TYRE);
    const pod = copy.getObjectByName('Pod');
    if (!pod) return;
    const turntable = new THREE.Group();
    turntable.name = 'pod-turntable';
    turntable.position.set(0, POD_HINGE.y, POD_TURNTABLE_Z);
    copy.add(turntable);
    turntable.add(pod);
    pod.position.set(0, 0, POD_HINGE.z - POD_TURNTABLE_Z);
    d.turntable = turntable;
    d.pod = pod;
  }

  private remove(id: number, d: Drawn): void {
    this.group.remove(d.root);
    // The geometries are shared with the loaded model, except the belts' own copies; materials are per copy.
    d.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && d.belts?.some((b) => mesh.geometry.getAttribute('uv') === b.uv)) mesh.geometry.dispose();
    });
    for (const { m } of d.materials) m.dispose();
    this.drawn.delete(id);
  }

  dispose(): void {
    for (const [id, d] of this.drawn) this.remove(id, d);
    if (this.tank) for (const list of [this.tank.hull, this.tank.turret, this.tank.barrel, this.tank.belts]) for (const p of list) p.geometry.dispose();
    this.placeholderGeo.tank.dispose();
    this.placeholderGeo.humvee.dispose();
    this.placeholderGeo.himars.dispose();
    this.tank = null;
    this.humvee = null;
    this.himars = null;
  }
}

/** Restyles a loaded model's materials in place (one restyled copy per material), where `look` gives one. */
function restyleModel(model: THREE.Object3D, look: (m: THREE.Material) => THREE.Material | null): void {
  const done = new Map<THREE.Material, THREE.Material>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let out = done.get(mesh.material);
    if (!out) done.set(mesh.material, (out = look(mesh.material) ?? mesh.material));
    mesh.material = out;
  });
}

/**
 * The HIMARS's materials weathered (armor-look.ts): its olive paint and dark fittings, and its tyres (Protecror) lightly dusted.
 * The lamps, glass and black trim are left as they are.
 */
function himarsMaterial(m: THREE.Material): THREE.Material | null {
  const base = m as THREE.MeshStandardMaterial;
  if (!base.color) return null;
  if (/^(lambert1|Kolpak)$/.test(m.name)) return weatheredPaint(base);
  if (m.name === 'Protecror') return weatheredPaint(base, 0.25);
  if (/^(material|FaraCorpus|Provoda)$/.test(m.name)) return weatheredPaint(base, 0.6);
  return null;
}

/**
 * Cuts the tank model (its scene as loaded: ten meshes, one per material, no moving parts) into the hull, the turret,
 * the gun and the two belts, each geometry baked into the model's own units (centimetres, nose +Z).
 */
function cutTank(scene: THREE.Object3D, painted: Map<THREE.Material, THREE.Material>): TankParts {
  const parts: TankParts = { hull: [], turret: [], barrel: [], belts: [] };
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const name = mesh.material.name;
    const g = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    let material = painted.get(mesh.material);
    if (!material) painted.set(mesh.material, (material = tankMaterial(mesh.material)));
    if (name.startsWith('Tracks')) {
      const { left, right } = splitBelts(g);
      if (left) parts.belts.push({ geometry: left, material, side: -1 });
      if (right) parts.belts.push({ geometry: right, material, side: 1 });
      g.dispose();
    } else if (name.startsWith('Applique') || name.startsWith('Glass')) {
      const { fixed, moving } = splitDetail(g);
      if (fixed) parts.hull.push({ geometry: fixed, material });
      if (moving) parts.turret.push({ geometry: moving, material });
      g.dispose();
    } else if (name.startsWith('Cannon')) parts.barrel.push({ geometry: g, material });
    else if (name.startsWith('Turret') || name.startsWith('Gear')) parts.turret.push({ geometry: g, material });
    else parts.hull.push({ geometry: g, material });
  });
  return parts;
}
