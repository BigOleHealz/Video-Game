import * as THREE from 'three/webgpu';
import { aircraftSpec, gearUp, hoverSet, isHelicopter, nozzle, power, VehicleModel, type VehicleSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';
import { gearPhase, labelTriangles, type BoxCut, type RotorCut } from './airframe-cut';
import { toFloat } from './heli-view';
import { JetExhaust, type Exhaust } from './jet-exhaust';

/** How to cut and animate one airframe. Positions are the built model's metres: nose on -Z, wheels at y = 0. */
interface Airframe {
  asset: string;
  rotors: { cut: RotorCut; rev: number }[];
  /** Each landing-gear leg: the boxes of triangles that fold away with it (wheel and strut, then its braces). It folds about the top of its first box. */
  gear: { cuts: BoxCut[] }[];
  /** Gear doors: hang open beside the bay on the ground, swing shut about their hinge (a line along z) once the legs are up. */
  doors: Door[];
  /** Boxes of triangles left out of the model altogether. */
  strip?: BoxCut[];
}

/**
 * A gear door: its triangles, the hinge line's point (along z), the turn that closes it (rad about +z), how far it
 * shortens as it closes (a pair meeting in the middle of a narrow bay), and how far it drops as it closes so it shuts
 * under the bay's ceiling instead of through it.
 */
interface Door {
  cut: BoxCut;
  hinge: readonly [number, number, number];
  close: number;
  squash?: number;
  drop?: number;
}

const AIRFRAMES: Record<number, Airframe> = {
  [VehicleModel.Apache]: {
    asset: 'military/ah-64-apache',
    rotors: [
      { cut: { hub: [0, 3.447, -1.861], axis: 'y', radius: 7.3, band: 0.358, core: 1.789, hubFloor: -0.143 }, rev: 4.2 },
      { cut: { hub: [-0.737, 3.089, 7.372], axis: 'x', radius: 1.789, band: 0.179 }, rev: 11 },
    ],
    gear: [],
    doors: [],
    // The Longbow radar dome and the stalk that holds it, above the rotor hub (the hub itself tops out at y 3.8).
    strip: [{ min: [-0.9, 3.78, -2.8], max: [0.9, 5.2, -0.9] }],
  },
  [VehicleModel.BlackHawk]: {
    asset: 'military/uh-60-black-hawk',
    rotors: [
      { cut: { hub: [0, 3.908, -1.747], axis: 'y', radius: 8.45, band: 0.4 }, rev: 4 },
      { cut: { hub: [0.294, 3.868, 8.704], axis: 'x', radius: 1.549, band: 0.23, exclude: { min: [0.04, 2.478, 7.465], max: [0.159, 3.471, 8.617] } }, rev: 11 },
    ],
    gear: [],
    doors: [],
  },
  [VehicleModel.F35B]: {
    asset: 'military/f-35b',
    rotors: [],
    gear: [
      // The nose leg, and its drag braces up into the bay.
      { cuts: [{ min: [-0.2, -0.01, -5.25], max: [0.2, 1.02, -3.98] }, { min: [-0.06, 0.7, -5.1], max: [0.06, 1.2, -4.28] }] },
      // The main legs, and the side braces and actuators that reach in under the belly.
      { cuts: [{ min: [-1.88, -0.01, 0.6], max: [-1.25, 0.92, 2.05] }, { min: [-1.53, 0.6, 0.63], max: [-0.96, 0.965, 1.6] }, { min: [-1.58, 0.3, 1.37], max: [-1.27, 1.01, 1.73] }] },
      { cuts: [{ min: [1.25, -0.01, 0.6], max: [1.88, 0.92, 2.05] }, { min: [0.96, 0.6, 0.63], max: [1.53, 0.965, 1.6] }, { min: [1.27, 0.3, 1.37], max: [1.58, 1.01, 1.73] }] },
    ],
    doors: [
      // The nose bay's pair: hanging either side of the leg, they fold in under it and meet in the middle.
      { cut: { min: [-0.21, 0.75, -5.26], max: [-0.14, 1.17, -4.09] }, hinge: [-0.175, 1.16, 0], close: Math.PI / 2, squash: 0.48, drop: 0.06 },
      { cut: { min: [0.14, 0.75, -5.26], max: [0.21, 1.17, -4.09] }, hinge: [0.175, 1.16, 0], close: -Math.PI / 2, squash: 0.48, drop: 0.06 },
      // The main bays' outer doors: hinged at the belly's edge, they swing in flat under the bay.
      { cut: { min: [-1.47, 0.38, 0.61], max: [-1.37, 0.95, 2.08] }, hinge: [-1.42, 0.94, 0], close: Math.PI / 2 },
      { cut: { min: [1.37, 0.38, 0.61], max: [1.47, 0.95, 2.08] }, hinge: [1.42, 0.94, 0], close: -Math.PI / 2 },
    ],
  },
};

/** The F-35's main wheels' contact patch, behind the body's middle (built-model metres, z back): it rotates about it. */
const MAIN_GEAR_Z = 1.33;
/** Nose-up attitudes past this (rad) don't lift it further (well past a take-off's, so only on the runway and the flare). */
const MAIN_GEAR_PIVOT_PITCH = 0.25;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** Seconds the F-35's gear takes to fold away (or come down). */
const GEAR_TIME = 1.6;
/** The F-35's exhaust: where the nozzle's exit is (built-model metres) and its radius. */
const NOZZLE = { y: 2.05, z: 7.6, radius: 0.55 };
/** How far the F-35B's swivelling nozzle turns down for the hover (rad): a little past straight down, as the real one. */
const NOZZLE_DOWN = (95 * Math.PI) / 180;
/** Rotor wash reaches the ground from up to this height over it (m). */
const WASH_HEIGHT = 22;
/** A wreck's colours at this share (burnt), and its rotor blades at this share of their length (snapped). */
const CHAR_SHADE = 0.16;
const ROTOR_STUB = 0.24;

/** One aircraft as drawn this frame: the snapshot's pose (or the predicted one for our own). */
export type AircraftPose = Pick<VehicleSnapshot, 'id' | 'model' | 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll' | 'steer' | 'shift' | 'siren' | 'wrecked' | 'health'> & { vy?: number | undefined; driver?: number | undefined };

interface Built {
  /** Per part (0 body, then rotors, then each gear box, then each door): merged geometry per material. */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[][];
  /** Pivot of each rotor, gear box (its leg's) and door hinge, in model metres. */
  pivots: THREE.Vector3[];
}

interface Drawn {
  root: THREE.Group;
  model: number;
  rotors: { group: THREE.Group; axis: 'x' | 'y' | 'z'; rev: number; disc: THREE.Mesh | null }[];
  gear: THREE.Group[];
  doors: { group: THREE.Group; door: Door }[];
  exhaust: Exhaust | null;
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
 * with the gear flag, and its exhaust (jet-exhaust.ts) burns with the throttle, turning down with the nozzle for the hover.
 */
export class AircraftView {
  readonly group = new THREE.Group();
  private drawn = new Map<number, Drawn>();
  private built = new Map<number, Built>();
  private loading = new Set<number>();
  private placeholderGeo = new THREE.BoxGeometry(3, 2.6, 14).translate(0, 1.9, 0);
  private discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private discMat = new THREE.MeshBasicMaterial({ color: 0x15171a, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  private exhaust: JetExhaust;
  /** Burnt copies of the models' materials, shared by every wreck of that model. */
  private charred = new Map<THREE.Material, THREE.Material>();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private e2 = new THREE.Euler(0, 0, 0, 'YXZ');
  private pivot = new THREE.Vector3();
  private lift = new THREE.Vector3();
  private glass = new Map<THREE.Material, THREE.Material>();

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private lod = 0,
    /** Heat shimmer behind the jet's nozzle (tiers that already copy the frame for the water's refraction). */
    shimmer = false,
  ) {
    this.group.name = 'aircraft';
    this.exhaust = new JetExhaust(NOZZLE.radius, shimmer);
  }

  /** Aircraft drawn (for tests). */
  get count(): number {
    return this.drawn.size;
  }

  /**
   * The matrix an aircraft's model is drawn with (the built model's metres: wheels at y = 0, nose on -Z), for seating
   * its pilot; null if it isn't drawn.
   */
  matrixOf(id: number, out: THREE.Matrix4): THREE.Matrix4 | null {
    const d = this.drawn.get(id);
    if (!d) return null;
    d.root.updateMatrixWorld();
    return out.makeTranslation(0, -aircraftSpec({ model: d.model }).centre, 0).premultiply(d.root.matrixWorld);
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
      // The jet rotates for take-off (and lands nose up) on its main wheels, not about its middle: lifted by as much as
      // the nose-up attitude would sink the wheels, so the main gear stays on the runway and the tail clears it.
      if (model === VehicleModel.F35B && p.pitch < 0) {
        const a = Math.max(-MAIN_GEAR_PIVOT_PITCH, p.pitch);
        this.pivot.set(0, -spec.centre, MAIN_GEAR_Z).applyEuler(this.e2.set(-a, 0, 0, 'YXZ'));
        this.lift.set(0, -spec.centre, MAIN_GEAR_Z).sub(this.pivot).applyAxisAngle(Y_AXIS, p.yaw);
        d.root.position.add(this.lift);
      }
      const rpm = p.wrecked ? 0 : power(p);
      d.rotors.forEach((r, i) => {
        d!.spin[i] = (d!.spin[i]! + dt * r.rev * Math.PI * 2 * rpm) % (Math.PI * 2);
        r.group.rotation[r.axis] = d!.spin[i]!;
        if (r.disc) r.disc.visible = rpm > 0.5;
      });
      // Gear: the legs fold up into the bays and hide, then the doors swing shut under them (the reverse coming down).
      const stow = gearUp(p) ? 1 : 0;
      d.stow += Math.sign(stow - d.stow) * Math.min(Math.abs(stow - d.stow), dt / GEAR_TIME);
      const phase = gearPhase(d.stow);
      for (const g of d.gear) {
        g.visible = phase.legs < 0.98;
        g.scale.y = Math.max(0.05, 1 - phase.legs);
      }
      for (const { group, door } of d.doors) {
        group.rotation.z = door.close * phase.doors;
        group.scale.y = 1 - (1 - (door.squash ?? 1)) * phase.doors;
        group.position.y = door.hinge[1] - (door.drop ?? 0) * phase.doors;
      }
      if (d.exhaust) {
        // Running with a pilot aboard (idle shows only shimmer) or with the throttle open; a wreck's is out.
        const running = !p.wrecked && p.health > 0 && (power(p) > 0 || !!p.driver);
        // Aft along +Z, swivelling down toward -Y as the nozzle turns for the hover (its real position, not where it's headed).
        const down = nozzle(p);
        this.exhaust.set(d.exhaust, power(p), down, running, down * NOZZLE_DOWN);
      }
      // A wreck: burnt black all over (its own detail still showing), the blades snapped off short at the hub.
      const charred = !!p.wrecked;
      if (charred !== d.charred && d.built) {
        d.charred = charred;
        this.char(d, charred);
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
    const d: Drawn = { root, model, rotors: [], gear: [], doors: [], exhaust: null, body: [], spin: [], stow: 0, built: false, charred: false };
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
      const mesh = new THREE.Mesh(part.geometry, this.see(part.material));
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
    let box = frame.rotors.length;
    for (const leg of frame.gear) {
      const group = new THREE.Group();
      group.position.copy(b.pivots[box]!);
      for (let k = 0; k < leg.cuts.length; k++, box++) for (const part of b.parts[1 + box]!) group.add(new THREE.Mesh(part.geometry, part.material));
      fit.add(group);
      d.gear.push(group);
    }
    for (const door of frame.doors) {
      const group = new THREE.Group();
      group.position.copy(b.pivots[box]!);
      for (const part of b.parts[1 + box]!) {
        const mesh = new THREE.Mesh(part.geometry, part.material);
        mesh.castShadow = true;
        group.add(mesh);
      }
      box++;
      fit.add(group);
      d.doors.push({ group, door });
    }
    if (d.model === VehicleModel.F35B) {
      const exhaust = this.exhaust.create(d.root.id);
      exhaust.group.position.set(0, NOZZLE.y, NOZZLE.z);
      fit.add(exhaust.group);
      d.exhaust = exhaust;
    }
    d.root.add(fit);
    d.built = true;
  }

  /**
   * Burns an aircraft's look on (or puts it back): every mesh's material swapped for a blackened copy, and the rotor
   * blades cut to stubs. The rotor discs and the jet's exhaust are left alone (they hide on their own once it's dead).
   */
  private char(d: Drawn, on: boolean): void {
    d.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (d.exhaust && mesh.parent === d.exhaust.group) || d.rotors.some((r) => r.disc === mesh)) return;
      const base = (mesh.userData.base ??= mesh.material) as THREE.Material;
      mesh.material = on ? this.burnt(base) : base;
    });
    for (const r of d.rotors) {
      const stub = on ? ROTOR_STUB : 1;
      // Shortened across the blades' plane, not along the shaft.
      r.group.scale.set(r.axis === 'x' ? 1 : stub, r.axis === 'y' ? 1 : stub, r.axis === 'z' ? 1 : stub);
    }
  }

  /** A material as burnt: its colour taken down to soot, matt, glass smoked over. One copy per material. */
  private burnt(m: THREE.Material): THREE.Material {
    let out = this.charred.get(m);
    if (!out) {
      const copy = m.clone() as THREE.MeshStandardMaterial;
      if (copy.color) copy.color.multiplyScalar(/glass/i.test(m.name) ? 0.08 : CHAR_SHADE);
      if ('roughness' in copy) copy.roughness = Math.max(copy.roughness, 0.92);
      if ('metalness' in copy) copy.metalness = Math.min(copy.metalness, 0.25);
      if (copy.emissive) copy.emissive.setScalar(0);
      if (copy.transparent) copy.opacity = Math.max(copy.opacity, 0.85);
      out = copy;
      this.charred.set(m, out);
    }
    return out;
  }

  /** Glass the pilot should show through: the Apache's canopy is painted opaque in its model, so it's drawn tinted see-through. */
  private see(m: THREE.Material): THREE.Material {
    if (!/glass/i.test(m.name) || m.transparent) return m;
    let glass = this.glass.get(m);
    if (!glass) {
      glass = m.clone();
      glass.transparent = true;
      glass.opacity = 0.42;
      glass.depthWrite = false;
      this.glass.set(m, glass);
    }
    return glass;
  }

  private async load(model: number): Promise<void> {
    const frame = AIRFRAMES[model];
    if (!frame || !this.assets?.has(frame.asset)) return;
    this.loading.add(model);
    try {
      const gltf = await this.assets.gltf(frame.asset, this.lod);
      gltf.scene.updateMatrixWorld(true);
      const boxes = [...frame.gear.flatMap((g) => g.cuts), ...frame.doors.map((door) => door.cut)];
      const nParts = 1 + frame.rotors.length + boxes.length;
      const pivots: THREE.Vector3[] = [
        ...frame.rotors.map((r) => new THREE.Vector3(...r.cut.hub)),
        // A leg (every box of it) folds about the top of its first box (the bay).
        ...frame.gear.flatMap((g) => g.cuts.map(() => new THREE.Vector3((g.cuts[0]!.min[0] + g.cuts[0]!.max[0]) / 2, g.cuts[0]!.max[1], (g.cuts[0]!.min[2] + g.cuts[0]!.max[2]) / 2))),
        // A door turns about its hinge: a line along z, so its z is the door's own middle.
        ...frame.doors.map((door) => new THREE.Vector3(door.hinge[0], door.hinge[1], (door.cut.min[2] + door.cut.max[2]) / 2)),
      ];
      const parts: Built['parts'] = Array.from({ length: nParts }, () => []);
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const whole = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
        const flat = whole.index ? whole.toNonIndexed() : whole;
        if (flat !== whole) whole.dispose();
        const pos = flat.getAttribute('position');
        const labels = labelTriangles(pos.array, frame.rotors.map((r) => r.cut), boxes, frame.strip ?? []);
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
    this.exhaust.dispose();
    for (const m of this.charred.values()) m.dispose();
    this.charred.clear();
    for (const g of this.glass.values()) g.dispose();
    this.glass.clear();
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
