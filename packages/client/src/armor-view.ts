import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { BAGGAGE_LOAD, bagSlot, isBaggageTruck, isBus, isHimars, isTank, POD_HINGE, POD_TURNTABLE_Z, TURRET_RING_BACK, TURRET_RING_HEIGHT, TRUNNION_AHEAD, TRUNNION_UP } from '@game/shared';
import type { AssetLibrary } from './assets';
import { toFloat } from './float-geometry';
import { bakePaintFrame, bakeWheelHubs, humveeMaterial, tankMaterial, WHEEL_HUB, weatheredPaint, wheelSpin } from './armor-look';
import { BAGGAGE_TYRE, bagColour, bagGeometry, baggageTruckModel } from './baggage-truck-model';

/**
 * The military base's Humvees, tank and HIMARS, one drawn copy each (there are five in a room, so plain meshes beat
 * instancing).
 *
 * The Humvee is the M998 model with its wheels on hub pivots (tools/assets split-wheels): the fronts steer to the
 * physics' wheel angle and all four roll with its speed. The tank is the M1 Abrams model, cut at build time
 * (tools/assets split-tank) into its hull, its turret on a node at the ring and its gun on a node at the trunnions:
 * the turret traverses and the gun elevates about them (shared tank.ts holds the same pivots for the muzzle). The HIMARS is the M142 model with its six wheels on hub pivots and its launcher
 * pod on a hinge at its rear bottom edge (tools/assets split-wheels --box): the pod hangs from a turntable that
 * traverses it, and raises its front about the hinge (shared himars.ts). Wrecks are drawn charred: each copy has its
 * own materials for that. The airport's shuttle buses are drawn here too, from the RoAZ-5236 city bus model (airport/shuttle-bus, its wheels on
 * the same hub pivots by tools/assets import-model --car), and so are the airport's baggage trucks (baggage-truck-model.ts) with the suitcases they still
 * carry on their beds (one instanced mesh each, as many as the snapshot says).
 */

const HUMVEE_MODEL = 'military/humvee-m998';
const HIMARS_MODEL = 'military/m142-himars';
const TANK_MODEL = 'military/m1-abrams';
/** Half the distance between the M1's track centres, m: a pivot turn runs each track at the turn rate times this. */
const TRACK_HALF = 1.42;
/** The Humvee's tyre radius, m (the model's 0.465 m tyres), and the HIMARS's (0.542 m). */
const TYRE = 0.465;
const HIMARS_TYRE = 0.542;
const BUS_MODEL = 'airport/shuttle-bus';
/** The bus model's tyre radius, m. */
const BUS_TYRE = 0.514;

type Kind = 'tank' | 'humvee' | 'himars' | 'bus' | 'baggage';
const kindOf = (p: { model?: number }): Kind => (isTank(p) ? 'tank' : isHimars(p) ? 'himars' : isBus(p) ? 'bus' : isBaggageTruck(p) ? 'baggage' : 'humvee');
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
  /** A baggage truck's suitcases aboard. */
  bags?: number;
}

interface Drawn {
  root: THREE.Group;
  /** Tank: the turret frame (ring centre, turning about Y) and the gun frame (trunnions, elevating about X). */
  turret?: THREE.Group;
  barrel?: THREE.Group;
  /** Humvee and HIMARS: hub pivots, front first, and their roll. */
  wheels?: { node: THREE.Object3D; front: boolean }[];
  tyre?: number;
  /** Tank: how far each track has run (m, negative forward), rolling its side's wheels (armor-look wheelSpin). */
  tracks?: { left: THREE.UniformNode<"float", number>; right: THREE.UniformNode<"float", number> };
  /** HIMARS: the pod's turntable (traverses about Y) and hinge (raises about X). */
  turntable?: THREE.Object3D;
  pod?: THREE.Object3D;
  roll: number;
  materials: { m: THREE.MeshStandardMaterial; color: THREE.Color }[];
  burnt: boolean;
  built: boolean;
  placeholder: THREE.Mesh | null;
  /** A baggage truck's load: one instance per suitcase, drawn as many as it carries. */
  load?: THREE.InstancedMesh;
}

interface TankParts {
  hull: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  turret: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  barrel: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
}

export class ArmorView {
  readonly group = new THREE.Group();
  private drawn = new Map<number, Drawn>();
  private tank: TankParts | null = null;
  private humvee: THREE.Object3D | null = null;
  private himars: THREE.Object3D | null = null;
  private bus: THREE.Object3D | null = null;
  private baggage: { model: THREE.Group; geometries: THREE.BufferGeometry[]; material: THREE.Material; bag: THREE.BufferGeometry; bagMaterial: THREE.Material } | null = null;
  private loading = new Set<string>();
  private placeholderGeo = { tank: new THREE.BoxGeometry(3.66, 2.4, 7.86).translate(0, 1.2, 0), humvee: new THREE.BoxGeometry(2.31, 1.9, 4.93).translate(0, 0.95, 0), himars: new THREE.BoxGeometry(2.42, 2.58, 7).translate(0, 1.29, 0), bus: new THREE.BoxGeometry(2.55, 2.72, 11).translate(0, 1.36, 0), baggage: new THREE.BoxGeometry(1.6, 1.7, 4.4).translate(0, 0.85, 0) };
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private axle = new THREE.Vector3(1, 0, 0);
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    /** The Humvee, HIMARS and tank models' LOD (0 on High, 1 on Medium, 2 on Low): the motor pool sits ~250 m from the spawn, at the edge of BASE_MODEL_RANGE, and LOD 0 cost Low ~117k triangles in view. */
    private lod: number,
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
        else if (kind === 'bus' && this.bus) this.buildWheeled(d, this.bus, BUS_TYRE);
        else if (kind === 'baggage' && this.baggage) this.buildBaggage(d, p.id);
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
      if (d.tracks && !p.wrecked) {
        // Each track runs at the hull's speed plus or minus the turn: turning right (spin > 0) slows the right one.
        d.tracks.left.value -= (p.speed + TRACK_HALF * p.spin) * dt;
        d.tracks.right.value -= (p.speed - TRACK_HALF * p.spin) * dt;
      }
      if (d.wheels) {
        if (!p.wrecked) d.roll -= (p.speed * dt) / (d.tyre ?? TYRE);
        for (const w of d.wheels) {
          this.qa.setFromAxisAngle(this.up, w.front ? -p.wheel : 0);
          this.qb.setFromAxisAngle(this.axle, d.roll);
          w.node.quaternion.copy(this.qa).multiply(this.qb);
        }
      }
      if (d.load) d.load.count = Math.max(0, Math.min(BAGGAGE_LOAD, p.bags ?? 0));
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
    // The baggage truck is built in code: nothing to download.
    if (kind === 'baggage') {
      if (!this.baggage) {
        const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
        const bagMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
        this.baggage = { ...baggageTruckModel(material), material, bag: bagGeometry(), bagMaterial };
      }
      return;
    }
    const id = kind === 'tank' ? TANK_MODEL : kind === 'himars' ? HIMARS_MODEL : kind === 'bus' ? BUS_MODEL : HUMVEE_MODEL;
    if (!this.assets || this.loading.has(id) || !this.assets.has(id)) return;
    this.loading.add(id);
    if (kind === 'bus') {
      void this.assets.instantiate(BUS_MODEL).then((model) => {
        this.bus = model;
      }).catch((e: unknown) => console.warn('bus model failed to load', e));
    } else if (kind === 'himars') {
      void this.assets.instantiate(HIMARS_MODEL, this.lod).then((model) => {
        bakePaintFrame(model);
        restyleModel(model, himarsMaterial);
        this.himars = model;
      }).catch((e: unknown) => console.warn('himars model failed to load', e));
    } else if (kind === 'tank') {
      void this.assets.gltf(TANK_MODEL, this.lod).then((gltf) => {
        this.tank = cutTank(gltf.scene, new Map());
      }).catch((e: unknown) => console.warn('tank model failed to load', e));
    } else {
      void this.assets.instantiate(HUMVEE_MODEL, this.lod).then((model) => {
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
    // Each part's geometry is in its own node's frame (split-tank): the hull's middle, the ring's centre, the trunnions.
    const turret = new THREE.Group();
    turret.position.set(0, TURRET_RING_HEIGHT, TURRET_RING_BACK);
    d.root.add(turret);
    const barrel = new THREE.Group();
    barrel.position.set(0, TRUNNION_UP, -TRUNNION_AHEAD);
    turret.add(barrel);
    d.tracks = { left: uniform(0), right: uniform(0) };
    for (const p of parts.hull) {
      const mesh = this.mesh(d, p.geometry, p.material, d.root);
      // This tank's own copy of the material rolls its wheels by its own tracks.
      if (p.geometry.getAttribute(WHEEL_HUB)) (mesh.material as THREE.MeshStandardNodeMaterial).positionNode = wheelSpin(d.tracks.left, d.tracks.right);
    }
    for (const p of parts.turret) this.mesh(d, p.geometry, p.material, turret);
    for (const p of parts.barrel) this.mesh(d, p.geometry, p.material, barrel);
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

  /** A baggage truck: wheeled, with its full load of suitcases laid on the bed (the pose's count shows how many). */
  private buildBaggage(d: Drawn, id: number): void {
    const b = this.baggage!;
    this.buildWheeled(d, b.model, BAGGAGE_TYRE);
    const load = new THREE.InstancedMesh(b.bag, this.own(d, b.bagMaterial), BAGGAGE_LOAD);
    load.name = 'baggage-load';
    load.castShadow = this.shadows;
    load.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    for (let i = 0; i < BAGGAGE_LOAD; i++) {
      const s = bagSlot(i);
      load.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(this.up, s.yaw), new THREE.Vector3(1, 1, 1)));
      load.setColorAt(i, c.setHex(bagColour(id, i)));
    }
    load.count = 0;
    d.root.add(load);
    d.load = load;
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
    // The geometries are shared with the loaded model; materials are per copy.
    for (const { m } of d.materials) m.dispose();
    d.load?.dispose();
    this.drawn.delete(id);
  }

  dispose(): void {
    for (const [id, d] of this.drawn) this.remove(id, d);
    if (this.tank) for (const list of [this.tank.hull, this.tank.turret, this.tank.barrel]) for (const p of list) p.geometry.dispose();
    this.placeholderGeo.tank.dispose();
    this.placeholderGeo.humvee.dispose();
    this.placeholderGeo.himars.dispose();
    this.placeholderGeo.bus.dispose();
    this.placeholderGeo.baggage.dispose();
    if (this.baggage) {
      for (const g of this.baggage.geometries) g.dispose();
      this.baggage.bag.dispose();
      this.baggage.material.dispose();
      this.baggage.bagMaterial.dispose();
    }
    this.baggage = null;
    this.bus = null;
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

/** Each tank part's pivot in the model's frame (the hull's middle on the ground, nose -Z). */
const TANK_PIVOTS = {
  hull: new THREE.Vector3(),
  turret: new THREE.Vector3(0, TURRET_RING_HEIGHT, TURRET_RING_BACK),
  barrel: new THREE.Vector3(0, TURRET_RING_HEIGHT + TRUNNION_UP, TURRET_RING_BACK - TRUNNION_AHEAD),
};

/**
 * The tank model's parts (its scene as loaded: nodes Hull, Turret and Gun, from tools/assets split-tank), each
 * geometry baked into its part's frame (the hull's middle, the ring's centre, the trunnions: the shared tank.ts
 * pivots), with the tank's materials restyled (armor-look.ts). Baked from the model's own frame, not the nodes': the
 * pipeline's quantizing folds offsets and scales into the nodes.
 */
function cutTank(scene: THREE.Object3D, painted: Map<THREE.Material, THREE.Material>): TankParts {
  const parts: TankParts = { hull: [], turret: [], barrel: [] };
  scene.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const m = new THREE.Matrix4();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    // The part is the nearest of its node and its ancestors named for one.
    let node: THREE.Object3D | null = mesh;
    while (node && !/^(Hull|Turret|Gun)$/.test(node.name)) node = node.parent;
    const part = node?.name === 'Gun' ? 'barrel' : node?.name === 'Turret' ? 'turret' : 'hull';
    const pivot = TANK_PIVOTS[part];
    m.makeTranslation(-pivot.x, -pivot.y, -pivot.z).multiply(toModel).multiply(mesh.matrixWorld);
    const geometry = toFloat(mesh.geometry).applyMatrix4(m);
    if (part === 'hull' && !mesh.material.transparent) bakeWheelHubs(geometry);
    let material = painted.get(mesh.material);
    if (!material) painted.set(mesh.material, (material = tankMaterial(mesh.material)));
    parts[part].push({ geometry, material });
  });
  return parts;
}

