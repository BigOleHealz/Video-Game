import * as THREE from 'three/webgpu';
import { aircraftSpec, gearUp, hoverSet, isHelicopter, nozzle, power, VehicleModel, type VehicleSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';
import { labelTriangles, type BoxCut, type RotorCut } from './airframe-cut';
import { toFloat } from './heli-view';

/** How to cut and animate one airframe. Positions are the built model's metres: nose on -Z, wheels at y = 0. */
interface Airframe {
  asset: string;
  rotors: { cut: RotorCut; rev: number }[];
  gear: BoxCut[];
}

const AIRFRAMES: Record<number, Airframe> = {
  [VehicleModel.Apache]: {
    asset: 'military/ah-64-apache',
    rotors: [
      { cut: { hub: [0, 3.447, -1.861], axis: 'y', radius: 7.3, band: 0.358, core: 1.789, hubFloor: -0.143 }, rev: 4.2 },
      { cut: { hub: [-0.737, 3.089, 7.372], axis: 'x', radius: 1.789, band: 0.179 }, rev: 11 },
    ],
    gear: [],
  },
  [VehicleModel.BlackHawk]: {
    asset: 'military/uh-60-black-hawk',
    rotors: [
      { cut: { hub: [0, 3.908, -1.747], axis: 'y', radius: 8.45, band: 0.4 }, rev: 4 },
      { cut: { hub: [0.294, 3.868, 8.704], axis: 'x', radius: 1.549, band: 0.23, exclude: { min: [0.04, 2.478, 7.465], max: [0.159, 3.471, 8.617] } }, rev: 11 },
    ],
    gear: [],
  },
  [VehicleModel.F35B]: {
    asset: 'military/f-35b',
    rotors: [],
    gear: [
      { min: [-0.2, -0.01, -5.25], max: [0.2, 1.02, -3.98] },
      { min: [-1.88, -0.01, 0.6], max: [-1.25, 0.92, 2.05] },
      { min: [1.25, -0.01, 0.6], max: [1.88, 0.92, 2.05] },
    ],
  },
};

/** Seconds the F-35's gear takes to fold away (or come down). */
const GEAR_TIME = 1.6;
/** The F-35's exhaust: where the nozzle is (built-model metres) and the flame's length at full power. */
const NOZZLE = { y: 2.05, z: 7.6, length: 5.5, radius: 0.55 };
/** Rotor wash reaches the ground from up to this height over it (m). */
const WASH_HEIGHT = 22;

/** One aircraft as drawn this frame: the snapshot's pose (or the predicted one for our own). */
export type AircraftPose = Pick<VehicleSnapshot, 'id' | 'model' | 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll' | 'steer' | 'shift' | 'siren' | 'wrecked' | 'health'> & { vy?: number | undefined };

interface Built {
  /** Per part (0 body, then rotors, then gear): merged geometry per material. */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[][];
  /** Pivot of each rotor and gear leg, in model metres. */
  pivots: THREE.Vector3[];
}

interface Drawn {
  root: THREE.Group;
  model: number;
  rotors: { group: THREE.Group; axis: 'x' | 'y' | 'z'; rev: number; disc: THREE.Mesh | null }[];
  gear: THREE.Group[];
  flame: THREE.Mesh | null;
  body: THREE.Mesh[];
  spin: number[];
  /** 0 gear down .. 1 stowed, eased toward the snapshot's state. */
  stow: number;
  built: boolean;
  charred: boolean;
}

/**
 * The military aircraft: the Apache, the Black Hawk and the F-35B, each a model with its rotors (or the jet's gear)
 * cut out at load time and animated from the snapshot: rotors spin with the rotor rpm, the F-35's gear folds away
 * with the gear flag, and its exhaust burns with the throttle (pointing down in the hover).
 */
export class AircraftView {
  readonly group = new THREE.Group();
  private drawn = new Map<number, Drawn>();
  private built = new Map<number, Built>();
  private loading = new Set<number>();
  private placeholderGeo = new THREE.BoxGeometry(3, 2.6, 14).translate(0, 1.9, 0);
  private discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private discMat = new THREE.MeshBasicMaterial({ color: 0x15171a, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  private flameGeo = new THREE.ConeGeometry(1, 1, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  private flameMat = new THREE.MeshBasicMaterial({ color: 0xffa24d, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  private charMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.95, metalness: 0.1 });
  private e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private lod = 0,
  ) {
    this.group.name = 'aircraft';
  }

  /** Aircraft drawn (for tests). */
  get count(): number {
    return this.drawn.size;
  }

  /** An aircraft's body as drawn, or null. */
  root(id: number): THREE.Object3D | null {
    return this.drawn.get(id)?.root ?? null;
  }

  update(poses: readonly AircraftPose[], dt: number): void {
    const keep = new Set(poses.map((p) => p.id));
    for (const [id, d] of this.drawn) if (!keep.has(id)) this.remove(id, d);
    for (const p of poses) {
      const model = p.model ?? VehicleModel.Apache;
      if (!this.built.has(model) && !this.loading.has(model)) void this.load(model);
      let d = this.drawn.get(p.id);
      if (d && d.model !== model) {
        this.remove(p.id, d);
        d = undefined;
      }
      if (!d) d = this.create(p.id, model);
      if (!d.built && this.built.has(model)) this.build(d, this.built.get(model)!);
      const spec = aircraftSpec({ model });
      // Turned about the body box's centre, as the physics turns it.
      d.root.position.set(p.x, p.y + spec.centre, p.z);
      d.root.quaternion.setFromEuler(this.e.set(-p.pitch, p.yaw, -p.roll, 'YXZ'));
      const rpm = p.wrecked ? 0 : power(p);
      d.rotors.forEach((r, i) => {
        d!.spin[i] = (d!.spin[i]! + dt * r.rev * Math.PI * 2 * rpm) % (Math.PI * 2);
        r.group.rotation[r.axis] = d!.spin[i]!;
        if (r.disc) r.disc.visible = rpm > 0.5;
      });
      // Gear: folds up into the bays, then hides.
      const stow = gearUp(p) ? 1 : 0;
      d.stow += Math.sign(stow - d.stow) * Math.min(Math.abs(stow - d.stow), dt / GEAR_TIME);
      for (const g of d.gear) {
        g.visible = d.stow < 0.98;
        g.scale.y = Math.max(0.05, 1 - d.stow);
      }
      if (d.flame) {
        const thrust = p.wrecked || p.health <= 0 ? 0 : power(p);
        const down = hoverSet(p) ? 1 : nozzle(p);
        d.flame.visible = thrust > 0.15;
        // Aft along +Z, swivelling down toward -Y as the nozzle turns for the hover.
        d.flame.rotation.x = (down * Math.PI) / 2;
        const len = NOZZLE.length * (0.35 + thrust * 0.65);
        d.flame.scale.set(NOZZLE.radius, NOZZLE.radius, len);
      }
      const charred = p.wrecked || p.health <= 0;
      if (charred !== d.charred && d.built) {
        d.charred = charred;
        const parts = this.built.get(model)?.parts[0];
        d.body.forEach((m, i) => (m.material = charred ? this.charMat : parts?.[i]?.material ?? m.material));
      }
    }
  }

  /** Where rotor wash and engine sound come from: the aircraft's lift (0..1) under it. Pure. */
  static washStrength(p: AircraftPose, ground: number): number {
    if (p.wrecked || p.health <= 0) return 0;
    const height = p.y - ground;
    if (height > WASH_HEIGHT) return 0;
    const lift = isHelicopter(p) ? Math.max(0, (power(p) - 0.5) / 0.5) : hoverSet(p) || nozzle(p) > 0.5 ? power(p) : 0;
    return lift * (1 - height / WASH_HEIGHT);
  }

  private create(id: number, model: number): Drawn {
    const root = new THREE.Group();
    root.name = `aircraft-${id}`;
    const d: Drawn = { root, model, rotors: [], gear: [], flame: null, body: [], spin: [], stow: 0, built: false, charred: false };
    if (!this.assets?.has(AIRFRAMES[model]!.asset)) {
      const box = new THREE.Mesh(this.placeholderGeo, this.placeholderMaterial);
      box.position.y = -aircraftSpec({ model }).centre;
      root.add(box);
      d.built = true;
    }
    this.group.add(root);
    this.drawn.set(id, d);
    return d;
  }

  private build(d: Drawn, b: Built): void {
    const frame = AIRFRAMES[d.model]!;
    const fit = new THREE.Group();
    fit.position.y = -aircraftSpec({ model: d.model }).centre;
    for (const part of b.parts[0]!) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.castShadow = true;
      d.body.push(mesh);
      fit.add(mesh);
    }
    frame.rotors.forEach((r, i) => {
      const group = new THREE.Group();
      group.position.copy(b.pivots[i]!);
      for (const part of b.parts[1 + i]!) group.add(new THREE.Mesh(part.geometry, part.material));
      // A faint disc in the blades' plane (it doesn't spin with them), so the turning rotor reads as a blur.
      const disc = new THREE.Mesh(this.discGeo, this.discMat);
      disc.scale.setScalar(r.cut.radius * 0.97);
      if (r.cut.axis === 'x') disc.rotation.z = Math.PI / 2;
      if (r.cut.axis === 'z') disc.rotation.x = Math.PI / 2;
      disc.position.copy(b.pivots[i]!);
      fit.add(disc);
      fit.add(group);
      d.rotors.push({ group, axis: r.cut.axis, rev: r.rev, disc });
      d.spin.push((d.root.id * 0.7) % (Math.PI * 2));
    });
    frame.gear.forEach((_, j) => {
      const group = new THREE.Group();
      const pivot = b.pivots[frame.rotors.length + j]!;
      group.position.copy(pivot);
      for (const part of b.parts[1 + frame.rotors.length + j]!) group.add(new THREE.Mesh(part.geometry, part.material));
      fit.add(group);
      d.gear.push(group);
    });
    if (d.model === VehicleModel.F35B) {
      const flame = new THREE.Mesh(this.flameGeo, this.flameMat);
      flame.position.set(0, NOZZLE.y, NOZZLE.z);
      flame.visible = false;
      flame.frustumCulled = false;
      fit.add(flame);
      d.flame = flame;
    }
    d.root.add(fit);
    d.built = true;
  }

  private async load(model: number): Promise<void> {
    const frame = AIRFRAMES[model];
    if (!frame || !this.assets?.has(frame.asset)) return;
    this.loading.add(model);
    try {
      const gltf = await this.assets.gltf(frame.asset, this.lod);
      gltf.scene.updateMatrixWorld(true);
      const nParts = 1 + frame.rotors.length + frame.gear.length;
      const pivots: THREE.Vector3[] = [
        ...frame.rotors.map((r) => new THREE.Vector3(...r.cut.hub)),
        // A leg folds about the top of its box (the bay).
        ...frame.gear.map((g) => new THREE.Vector3((g.min[0] + g.max[0]) / 2, g.max[1], (g.min[2] + g.max[2]) / 2)),
      ];
      const parts: Built['parts'] = Array.from({ length: nParts }, () => []);
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const whole = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
        const flat = whole.index ? whole.toNonIndexed() : whole;
        if (flat !== whole) whole.dispose();
        const pos = flat.getAttribute('position');
        const labels = labelTriangles(pos.array, frame.rotors.map((r) => r.cut), frame.gear);
        for (let part = 0; part < nParts; part++) {
          const geo = pick(flat, labels, part);
          if (!geo) continue;
          if (part > 0) geo.translate(-pivots[part - 1]!.x, -pivots[part - 1]!.y, -pivots[part - 1]!.z);
          parts[part]!.push({ geometry: geo, material: mesh.material as THREE.Material });
        }
        flat.dispose();
      });
      this.built.set(model, { parts, pivots });
    } catch (e) {
      console.warn('aircraft failed to load', e);
    } finally {
      this.loading.delete(model);
    }
  }

  private remove(id: number, d: Drawn): void {
    this.group.remove(d.root);
    this.drawn.delete(id);
  }

  dispose(): void {
    for (const [id, d] of [...this.drawn]) this.remove(id, d);
    for (const b of this.built.values()) for (const list of b.parts) for (const p of list) p.geometry.dispose();
    this.built.clear();
    this.placeholderGeo.dispose();
    this.discGeo.dispose();
    this.discMat.dispose();
    this.flameGeo.dispose();
    this.flameMat.dispose();
    this.charMat.dispose();
  }
}

/** The triangles of `flat` labelled `part`, as a new geometry, or null if there are none. */
function pick(flat: THREE.BufferGeometry, labels: Uint8Array, part: number): THREE.BufferGeometry | null {
  let n = 0;
  for (const l of labels) if (l === part) n++;
  if (!n) return null;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(flat.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const size = a.itemSize;
    const src = a.array as Float32Array;
    const data = new Float32Array(n * 3 * size);
    let o = 0;
    for (let t = 0; t < labels.length; t++) {
      if (labels[t] !== part) continue;
      data.set(src.subarray(t * 3 * size, (t + 1) * 3 * size), o);
      o += 3 * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return out;
}
