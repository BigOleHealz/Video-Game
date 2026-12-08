import * as THREE from 'three/webgpu';
import { aircraftSpec, gearUp, hoverSet, isHelicopter, nozzle, power, VehicleModel, type VehicleSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';
import { gearPhase, labelTriangles, slideTriangles, splitGearSource, STRIPPED, type BoxCut, type RotorCut } from './airframe-cut';
import { toFloat } from './heli-view';
import { JetExhaust, type Exhaust } from './jet-exhaust';
import { launchPiece, newFlight, stepPiece, sunk, flatAttitude, type PieceFlight, type StepEvent } from './aircraft-breakup';
import { AircraftLights, blackHawkMaterial, f35Material, rotorDiscMaterial, ROTOR_BLADES_UNTIL, ROTOR_DISC_FROM, ROTOR_SMEAR_REV } from './aircraft-look';
import { NavLightKit } from './warship-lights';
import { DoorGunKit, type DoorGunAim, type DoorGunParts } from './door-gun-view';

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
  /** Boxes of triangles moved by `by` (m) before anything is cut: the Black Hawk's cabin doors slid back open. */
  slides?: { cut: BoxCut; by: readonly [number, number, number] }[];
  /** The Black Hawk's door guns and Hellfire racks (door-gun-view.ts). */
  arms?: boolean;
  /**
   * What breaks off when it goes up, each piece the triangles wholly inside its box (if it has one) and the rotors it
   * carries (by index): a helicopter's main rotor and tail boom, the jet's wings and tail.
   */
  breakup?: Breakup[];
}

interface Breakup {
  cut?: BoxCut;
  rotors?: number[];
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

/**
 * Which way a rotor turns seen from its blur disc's own normal (+1 the way the disc's smears trail, -1 the other): the
 * disc is laid in the rotor's plane by a quarter turn about z (an 'x' rotor, normal -x) or x (a 'z' rotor, normal +z).
 * Pure, for tests.
 */
export function discHand(axis: 'x' | 'y' | 'z', rev: number): 1 | -1 {
  const s = rev >= 0 ? 1 : -1;
  return (axis === 'x' ? -s : s) as 1 | -1;
}

export const AIRFRAMES: Record<number, Airframe> = {
  [VehicleModel.Apache]: {
    asset: 'military/ah-64-apache',
    rotors: [
      { cut: { hub: [0, 3.447, -1.92], axis: 'y', radius: 7.3, band: 0.358, core: 1.789, hubFloor: -0.143 }, rev: 4.2 },
      { cut: { hub: [-0.737, 3.003, 7.58], axis: 'x', radius: 1.789, band: 0.179 }, rev: 11 },
    ],
    gear: [],
    doors: [],
    // The Longbow radar dome and the stalk that holds it, above the rotor hub (the hub itself tops out at y 3.8).
    strip: [{ min: [-0.9, 3.78, -2.8], max: [0.9, 5.2, -0.9] }],
    breakup: [
      // The main rotor, whole, off the mast.
      { rotors: [0] },
      // The tail boom from behind the engines, with its fin, tailplane and tail rotor.
      { cut: { min: [-2.6, -0.1, 2.3], max: [2.6, 5, 9.2] }, rotors: [1] },
      // The stub wings and what hangs off them.
      { cut: { min: [-3.3, -0.1, -3.4], max: [-0.95, 2.7, 0.3] } },
      { cut: { min: [0.95, -0.1, -3.4], max: [3.3, 2.7, 0.3] } },
    ],
  },
  [VehicleModel.BlackHawk]: {
    asset: 'military/uh-60-black-hawk',
    rotors: [
      { cut: { hub: [0, 3.908, -1.894], axis: 'y', radius: 8.45, band: 0.4 }, rev: 4 },
      { cut: { hub: [0.294, 3.916, 8.561], axis: 'x', radius: 1.549, band: 0.23, exclude: { min: [0.04, 2.478, 7.465], max: [0.159, 3.471, 8.617] } }, rev: 11 },
    ],
    gear: [],
    doors: [],
    // The cabin's sliding doors (skin, trim and windows, between the gunner's window and the aft cabin) run back along
    // their rails, open, just proud of the skin behind: the doorways for the door gunners.
    slides: [
      { cut: { min: [-1.8, 0.85, -2.95], max: [-1.1, 2.5, -0.95] }, by: [-0.1, 0, 1.85] },
      { cut: { min: [1.1, 0.85, -2.95], max: [1.8, 2.5, -0.95] }, by: [0.1, 0, 1.85] },
    ],
    // The external fuel tanks off the stub wings: an armed Black Hawk carries Hellfire racks there instead (drawn by
    // door-gun-view.ts), and the tanks hid the doorways and blocked the gunners' view. Also the twelve cabin seats
    // (three rows of four, backs and frames) beside the doorways: they filled the gunner's view whenever he swung the
    // gun aft or inboard.
    strip: [
      { min: [2.6, 0.8, -5], max: [3.7, 2.0, 0.5] },
      { min: [-3.7, 0.8, -5], max: [-2.6, 2.0, 0.5] },
      { min: [-1.05, 0.83, -2.85], max: [1.02, 2.35, -0.55] },
    ],
    arms: true,
    breakup: [
      { rotors: [0] },
      { cut: { min: [-2.6, -0.1, 1.9], max: [2.6, 5.4, 10.1] }, rotors: [1] },
    ],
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
    breakup: [
      // Both wings, torn off outboard of the intakes, and the tail (tailplanes, fins and nozzle) off the aft fuselage.
      { cut: { min: [-5.6, -0.1, -0.9], max: [-2.25, 3.4, 4.75] } },
      { cut: { min: [2.25, -0.1, -0.9], max: [5.6, 3.4, 4.75] } },
      { cut: { min: [-4, -0.1, 5.0], max: [4, 4.6, 8] } },
    ],
  },
};

const MODEL_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const MODEL_TURN = new THREE.Quaternion();
const MODEL_AT = new THREE.Vector3();
/** The F-35's main wheels' contact patch, behind the body's middle (built-model metres, z back): it rotates about it. */
const MAIN_GEAR_Z = 1.33;
/** Nose-up attitudes past this (rad) don't lift it further (well past a take-off's, so only on the runway and the flare). */
const MAIN_GEAR_PIVOT_PITCH = 0.25;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) } as const;
/** How long (ms) a model's full LOD may take before its simplest LOD is drawn in its place while it finishes (#930). */
export const STAND_IN_WAIT_MS = 1000;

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
export type AircraftPose = Pick<VehicleSnapshot, 'id' | 'model' | 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll' | 'steer' | 'shift' | 'siren' | 'wrecked' | 'health'> & {
  vy?: number | undefined;
  driver?: number | undefined;
  /** The door guns' aims by seat (a Black Hawk's gunners), left out for an unmanned gun. */
  guns?: ReadonlyMap<number, DoorGunAim>;
};

interface Built {
  /**
   * Per part (0 the body as broken, then rotors, then each gear box, then each door, then each breakup piece's own
   * triangles): merged geometry per material.
   */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[][];
  /** The body whole (its breakup pieces still on): what's drawn until it goes up, so a whole aircraft costs no extra draws. */
  whole: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  /** Pivot of each rotor, gear box (its leg's), door hinge and breakup piece (its middle), in model metres. */
  pivots: THREE.Vector3[];
}

/** One broken-off piece as drawn. */
interface Piece {
  group: THREE.Group;
  /** Its own triangles (hidden while the body's whole copy draws them). */
  meshes: THREE.Mesh[];
  /** Where it sits on the airframe (in the fitted frame). */
  home: THREE.Vector3;
  /** The shaft of the rotor it is, if it's only a rotor (local axis), for its spin as it flies. */
  shaft: THREE.Vector3 | null;
  /** Its length (m), for the size of its fire. */
  size: number;
  flight: PieceFlight | null;
  /** Its lowest point below its pivot at its current attitude (m), kept up to date while it moves. */
  bottom: number;
  /** Every corner of its bounding box, in its own frame, for `bottom`. */
  corners: THREE.Vector3[];
}

/** A broken-off piece of a wreck, for its fire (Effects.burningPiece). */
export interface WreckPiece {
  key: number;
  x: number; y: number; z: number;
  ground: number;
  size: number;
  flying: boolean;
  /** Seconds since it came to rest. */
  age: number;
}

/** An aircraft going up, as drawn: its body's centre, heading, length and velocity. */
export interface AircraftBlast {
  id: number;
  model: number;
  x: number; y: number; z: number;
  yaw: number;
  half: number;
  vx: number; vy: number; vz: number;
}

interface Drawn {
  root: THREE.Group;
  model: number;
  /** The model build it was made from: a stand-in (the simplest LOD) is swapped for the full one when that lands. */
  from: Built | null;
  rotors: { group: THREE.Group; axis: 'x' | 'y' | 'z'; rev: number; disc: THREE.Mesh | null }[];
  gear: THREE.Group[];
  doors: { group: THREE.Group; door: Door }[];
  /** The Black Hawk's door guns. */
  guns: DoorGunParts[];
  exhaust: Exhaust | null;
  body: THREE.Mesh[];
  spin: number[];
  /** 0 gear down .. 1 stowed, eased toward the snapshot's state. */
  stow: number;
  built: boolean;
  charred: boolean;
  /** The body whole (pieces on) and as broken. */
  whole: THREE.Mesh[];
  pieces: Piece[];
  broken: boolean;
  /** Seen whole: its breakup is news (otherwise it was already a wreck when we got here). */
  seenWhole: boolean;
  /** Velocity, from its drawn positions frame to frame, for the blast and the pieces' throw. */
  vel: THREE.Vector3;
  last: THREE.Vector3 | null;
  /** Falling out of the sky last frame (a wreck going down), to catch it hitting the ground. */
  falling: boolean;
  /** Frames left drawing the burnt materials at load so their shaders are ready before it ever goes up. */
  warm: THREE.Mesh[];
  warmFrames: number;
  /** Navigation lights and beacons (aircraft-look.ts), null until built. */
  lights: AircraftLights | null;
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
  /** Stand-in builds (the simplest LOD) still drawn while their full model loads (see load). */
  private standIns = new Set<Built>();
  private disposed = false;
  private placeholderGeo = new THREE.BoxGeometry(3, 2.6, 14).translate(0, 1.9, 0);
  private discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private discMat = rotorDiscMaterial();
  private navKit = new NavLightKit();
  /** Seconds of drawn time, for the beacons' flashing. */
  private clock = 0;
  /** Where the camera is, for the sidelights' arcs and the blooms' size. */
  readonly eye = new THREE.Vector3();
  /** Restyled model materials (aircraft-look.ts), by the model's own. */
  private restyled = new Map<THREE.Material, THREE.Material>();
  private exhaust: JetExhaust;
  private arms = new DoorGunKit();
  /** Burnt copies of the models' materials, shared by every wreck of that model. */
  private charred = new Map<THREE.Material, THREE.Material>();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private e2 = new THREE.Euler(0, 0, 0, 'YXZ');
  private pivot = new THREE.Vector3();
  private lift = new THREE.Vector3();
  private glass = new Map<THREE.Material, THREE.Material>();
  private box = new THREE.Box3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();
  /** The height of whatever is under (x, y, z), skipping aircraft `id`'s own collider (the bay's surface over the water). */
  ground: (x: number, y: number, z: number, id: number) => number = () => 0;
  /** Whether (x, z) is open water. */
  water: (x: number, z: number) => boolean = () => false;
  /** Whether an aircraft at (x, z) is near enough to download its model (they stay far from most players' first view). */
  near: (x: number, z: number) => boolean = () => true;
  /** An aircraft just went up (seen whole, now a wreck): for the blast. */
  onBreakup?: (e: AircraftBlast) => void;
  /** A wreck falling out of the sky just hit the ground (or the water): for the second blast where it lands. */
  onCrash?: (e: AircraftBlast & { ground: number }) => void;
  /** An aircraft's model was just made afresh (its stand-in swapped for the full model): for building its shaders at once. */
  onRebuilt?: (root: THREE.Object3D) => void;
  /** A broken-off piece hit the ground hard, came to rest, or went into the bay: for its dust, clang and splash. */
  onPiece?: (event: StepEvent, x: number, y: number, z: number, size: number) => void;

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

  /** A point given in the built model's metres (wheels at y = 0, nose -Z) on an aircraft drawn at `p`, in the world. Pure. */
  static modelPoint(p: Pick<AircraftPose, 'model' | 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll'>, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const centre = aircraftSpec({ model: p.model ?? VehicleModel.Apache }).centre;
    return out.set(x, y - centre, z).applyEuler(MODEL_EULER.set(-p.pitch, p.yaw, -p.roll, 'YXZ')).add(MODEL_AT.set(p.x, p.y + centre, p.z));
  }

  /** A world direction turned into the drawn aircraft's own frame (the inverse of modelPoint's turn). */
  static modelDirection(p: Pick<AircraftPose, 'yaw' | 'pitch' | 'roll'>, v: THREE.Vector3): THREE.Vector3 {
    return v.applyQuaternion(MODEL_TURN.setFromEuler(MODEL_EULER.set(-p.pitch, p.yaw, -p.roll, 'YXZ')).invert());
  }

  /** Where the muzzle of the door gun worked from `seat` is drawn now, or null. */
  doorMuzzle(id: number, seat: number, out: THREE.Vector3): THREE.Vector3 | null {
    const d = this.drawn.get(id);
    const gun = d?.guns.find((g) => g.seat === seat);
    if (!d || !gun) return null;
    d.root.updateMatrixWorld();
    return DoorGunKit.muzzle(gun, out);
  }

  /**
   * A door gunner's seat this frame, in the model's frame (as matrixOf): the gun's local yaw (they turn with it on
   * their seat) and where its grips are, for their hands. Null if there's no such gun drawn.
   */
  doorGunner(id: number, seat: number): { yaw: number; left: THREE.Vector3; right: THREE.Vector3 } | null {
    const d = this.drawn.get(id);
    const gun = d?.guns.find((g) => g.seat === seat);
    const fit = gun?.yaw.parent;
    if (!d || !gun || !fit) return null;
    const left = new THREE.Vector3();
    const right = new THREE.Vector3();
    DoorGunKit.grips(gun, fit, left, right);
    return { yaw: gun.yaw.rotation.y, left, right };
  }

  /** An aircraft's body as drawn, or null. */
  root(id: number): THREE.Object3D | null {
    return this.drawn.get(id)?.root ?? null;
  }

  update(poses: readonly AircraftPose[], dt: number): void {
    this.clock += dt;
    const night = this.navKit.night > 0.05;
    const keep = new Set(poses.map((p) => p.id));
    for (const [id, d] of this.drawn) if (!keep.has(id)) this.remove(id, d);
    for (const p of poses) {
      const model = p.model ?? VehicleModel.Apache;
      if (!this.built.has(model) && !this.loading.has(model) && this.near(p.x, p.z)) void this.load(model);
      let d = this.drawn.get(p.id);
      if (d && d.model !== model) {
        this.remove(p.id, d);
        d = undefined;
      }
      if (!d) d = this.create(p.id, model);
      if (!d.built && this.built.has(model)) this.build(d, this.built.get(model)!);
      else if (d.from && d.from !== this.built.get(model) && !d.charred && !d.broken) d = this.rebuild(p.id, d);
      const spec = aircraftSpec({ model });
      // Turned about the body box's centre, as the physics turns it.
      d.root.position.set(p.x, p.y + spec.centre, p.z);
      if (d.last && dt > 0) {
        // Smoothed a little: interpolated snapshots step unevenly frame to frame.
        this.v3.subVectors(d.root.position, d.last).divideScalar(dt);
        if (this.v3.lengthSq() < 200 * 200) d.vel.lerp(this.v3, Math.min(1, dt * 12));
      }
      (d.last ??= new THREE.Vector3()).copy(d.root.position);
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
        // Fast enough, the blades give way to the blur disc (screen captures strobe real blades into looking still).
        if (r.disc) {
          r.disc.visible = rpm > ROTOR_DISC_FROM;
          r.disc.rotation.y = (r.disc.rotation.y + Math.sign(r.disc.scale.x) * dt * Math.PI * 2 * ROTOR_SMEAR_REV * rpm) % (Math.PI * 2);
        }
        if (!d!.charred) r.group.visible = rpm < ROTOR_BLADES_UNTIL;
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
      for (const gun of d.guns) DoorGunKit.aim(gun, p.wrecked ? null : (p.guns?.get(gun.seat) ?? null), dt);
      // Lit at night with a crew aboard or the engines running; parked and empty, or a wreck, they're out.
      d.lights?.update(night && !p.wrecked && p.health > 0 && (power(p) > 0 || !!p.driver), this.clock, p, this.eye);
      if (d.exhaust) {
        // Running with a pilot aboard (idle shows only shimmer) or with the throttle open; a wreck's is out.
        const running = !p.wrecked && p.health > 0 && (power(p) > 0 || !!p.driver);
        // Aft along +Z, swivelling down toward -Y as the nozzle turns for the hover (its real position, not where it's headed).
        const down = nozzle(p);
        this.exhaust.set(d.exhaust, power(p), down, running, down * NOZZLE_DOWN);
      }
      if (d.warmFrames > 0 && --d.warmFrames === 0) for (const m of d.warm) m.removeFromParent();
      // A wreck: burnt black all over (its own detail still showing), broken up (or its blades snapped off short).
      const charred = !!p.wrecked;
      if (charred !== d.charred && d.built) {
        d.charred = charred;
        if (charred) {
          this.char(d, true);
          const blast = this.blastOf(p, d);
          this.breakUp(d, d.seenWhole);
          if (d.seenWhole) this.onBreakup?.(blast);
        } else {
          this.mend(d);
          this.char(d, false);
        }
      }
      if (!p.wrecked) d.seenWhole = true;
      // A wreck coming down: when it stops falling it has hit something.
      const falling = !!p.wrecked && (p.vy ?? 0) < -1;
      if (d.falling && !falling && p.wrecked) this.onCrash?.({ ...this.blastOf(p, d), ground: this.ground(p.x, p.y + spec.centre + 1, p.z, p.id) });
      d.falling = falling;
      this.fly(d, p.id, dt);
    }
  }

  /** The broken-off pieces of every wreck, where they are, for their fire. */
  pieces(out: WreckPiece[] = []): WreckPiece[] {
    out.length = 0;
    for (const [id, d] of this.drawn) {
      if (!d.broken) continue;
      d.pieces.forEach((piece, i) => {
        const f = piece.flight;
        if (!f || !piece.group.visible) return;
        out.push({ key: id * 8 + i, x: f.p.x, y: f.p.y - piece.bottom * 0.5, z: f.p.z, ground: f.p.y - piece.bottom, size: piece.size, flying: f.state === 'flying', age: f.state === 'flying' ? 0 : f.age + (f.state === 'resting' ? 0.5 : 0) });
      });
    }
    return out;
  }

  private blastOf(p: AircraftPose, d: Drawn): AircraftBlast {
    return { id: p.id, model: d.model, x: d.root.position.x, y: d.root.position.y, z: d.root.position.z, yaw: p.yaw, half: aircraftSpec({ model: d.model }).halfLength, vx: d.vel.x, vy: d.vel.y, vz: d.vel.z };
  }

  /**
   * Breaks the airframe up: the body drawn without its pieces, and each piece let go into the world. Seen going up
   * (`thrown`), each is thrown clear of the blast; a wreck that was already down when we got here has its pieces lying
   * round it where they'd have come down.
   */
  private breakUp(d: Drawn, thrown: boolean): void {
    if (!d.pieces.length || d.broken) return;
    d.broken = true;
    for (const m of d.whole) m.visible = false;
    for (const m of d.body) m.visible = true;
    d.root.updateMatrixWorld(true);
    const centre = d.root.position;
    d.pieces.forEach((piece, i) => {
      for (const m of piece.meshes) m.visible = true;
      this.group.attach(piece.group);
      piece.group.updateMatrixWorld();
      const at = piece.group.position;
      const flight = newFlight(at, piece.group.quaternion);
      const shaft = piece.shaft ? this.v4.copy(piece.shaft).applyQuaternion(piece.group.quaternion) : null;
      launchPiece(d.root.id % 100000, i, centre, at, d.vel, shaft, flight);
      if (!thrown) {
        // Already down: where its throw would roughly have put it, lying flat.
        const t = 1.6;
        flight.p.set(at.x + flight.v.x * t, 0, at.z + flight.v.z * t);
        flatAttitude(flight.q, flight.q);
        piece.bottom = this.bottomOf(piece, flight.q);
        const ground = this.ground(flight.p.x, centre.y + 2, flight.p.z, -1);
        if (this.water(flight.p.x, flight.p.z)) piece.group.visible = false;
        flight.p.y = ground + piece.bottom;
        flight.state = 'resting';
        flight.age = 60;
        flight.v.set(0, 0, 0);
        flight.w.set(0, 0, 0);
      }
      piece.flight = flight;
      piece.bottom = this.bottomOf(piece, flight.q);
      piece.group.position.copy(flight.p);
      piece.group.quaternion.copy(flight.q);
    });
  }

  /** Puts a broken airframe back together (a new aircraft on its pad). */
  private mend(d: Drawn): void {
    d.seenWhole = false;
    if (!d.broken) return;
    d.broken = false;
    for (const m of d.whole) m.visible = true;
    for (const m of d.body) m.visible = false;
    const fit = d.root.children[0]!;
    for (const piece of d.pieces) {
      fit.add(piece.group);
      piece.group.position.copy(piece.home);
      piece.group.quaternion.identity();
      piece.group.visible = true;
      for (const m of piece.meshes) m.visible = false;
      piece.flight = null;
    }
  }

  /** Each broken-off piece's flight this frame: tumbling, bouncing, settling flat, or sinking. */
  private fly(d: Drawn, id: number, dt: number): void {
    if (!d.broken) return;
    for (const piece of d.pieces) {
      const f = piece.flight;
      if (!f || !piece.group.visible || f.state === 'resting') continue;
      const ground = f.state === 'sinking' ? -Infinity : this.ground(f.p.x, f.p.y + 1.5, f.p.z, id);
      const water = this.water(f.p.x, f.p.z);
      const event = stepPiece(f, dt, piece.bottom, ground, water);
      if (f.state === 'flying' || f.state === 'settling') piece.bottom = this.bottomOf(piece, f.q);
      piece.group.position.copy(f.p);
      piece.group.quaternion.copy(f.q);
      if (event !== 'none') this.onPiece?.(event, f.p.x, f.p.y - piece.bottom, f.p.z, piece.size);
      if (sunk(f)) piece.group.visible = false;
    }
  }

  /** How far a piece's lowest point is below its pivot at attitude `q`. */
  private bottomOf(piece: Piece, q: THREE.Quaternion): number {
    let low = 0;
    for (const c of piece.corners) low = Math.min(low, this.v3.copy(c).applyQuaternion(q).y);
    return -low;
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
    const d: Drawn = {
      root, model, from: null, rotors: [], gear: [], doors: [], guns: [], exhaust: null, body: [], spin: [], stow: 0, built: false, charred: false,
      whole: [], pieces: [], broken: false, seenWhole: false, vel: new THREE.Vector3(), last: null, falling: false, warm: [], warmFrames: 0, lights: null,
    };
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

  /**
   * Swaps an aircraft drawn from the stand-in build for one from the full build, keeping how it moves (its gear, its
   * rotors' turn, its speed) so the swap doesn't show; then lets the stand-in go once nothing is drawn from it.
   */
  private rebuild(id: number, old: Drawn): Drawn {
    this.remove(id, old);
    const d = this.create(id, old.model);
    d.root.position.copy(old.root.position);
    d.root.quaternion.copy(old.root.quaternion);
    this.build(d, this.built.get(old.model)!);
    d.stow = old.stow;
    d.spin = old.spin.slice(0, d.spin.length);
    d.vel.copy(old.vel);
    d.last = old.last;
    d.seenWhole = old.seenWhole;
    this.retire(old.from);
    this.onRebuilt?.(d.root);
    return d;
  }

  /** Frees a stand-in build's geometry once no aircraft is drawn from it. */
  private retire(b: Built | null): void {
    if (!b || [...this.built.values()].includes(b) || [...this.drawn.values()].some((d) => d.from === b)) return;
    for (const list of b.parts) for (const p of list) p.geometry.dispose();
    for (const p of b.whole) p.geometry.dispose();
    this.standIns.delete(b);
  }

  private build(d: Drawn, b: Built): void {
    d.from = b;
    const frame = AIRFRAMES[d.model]!;
    const fit = new THREE.Group();
    fit.position.y = -aircraftSpec({ model: d.model }).centre;
    const breakup = frame.breakup ?? [];
    // The body as broken only draws once it has broken up; until then the whole one does, pieces and all.
    for (const part of b.parts[0]!) {
      const mesh = new THREE.Mesh(part.geometry, this.see(part.material));
      mesh.castShadow = true;
      mesh.visible = !breakup.length;
      d.body.push(mesh);
      fit.add(mesh);
    }
    if (breakup.length) {
      for (const part of b.whole) {
        const mesh = new THREE.Mesh(part.geometry, this.see(part.material));
        mesh.castShadow = true;
        d.whole.push(mesh);
        fit.add(mesh);
      }
    }
    const pieceBase = 1 + frame.rotors.length + frame.gear.reduce((n, g) => n + g.cuts.length, 0) + frame.doors.length;
    const pivotBase = pieceBase - 1;
    // Each piece: a group at its middle that its triangles (and any rotor it carries) hang from.
    breakup.forEach((brk, k) => {
      const group = new THREE.Group();
      const home = b.pivots[pivotBase + k]!.clone();
      group.position.copy(home);
      const meshes: THREE.Mesh[] = [];
      for (const part of b.parts[pieceBase + k] ?? []) {
        const mesh = new THREE.Mesh(part.geometry, this.see(part.material));
        mesh.castShadow = true;
        mesh.visible = false;
        meshes.push(mesh);
        group.add(mesh);
      }
      fit.add(group);
      const only = !brk.cut && brk.rotors?.length === 1 ? frame.rotors[brk.rotors[0]!]! : null;
      d.pieces.push({ group, meshes, home, shaft: only ? AXES[only.cut.axis].clone() : null, size: 1, flight: null, bottom: 0, corners: [] });
    });
    frame.rotors.forEach((r, i) => {
      const group = new THREE.Group();
      group.position.copy(b.pivots[i]!);
      for (const part of b.parts[1 + i]!) group.add(new THREE.Mesh(part.geometry, part.material));
      // A faint disc in the blades' plane, so the turning rotor reads as a blur. It is laid in the plane by its frame and
      // turns (slowly, see ROTOR_SMEAR_REV) about its own normal, mirrored for a rotor that turns the other way so the
      // smears trail the blades.
      const frame3 = new THREE.Group();
      if (r.cut.axis === 'x') frame3.rotation.z = Math.PI / 2;
      if (r.cut.axis === 'z') frame3.rotation.x = Math.PI / 2;
      frame3.position.copy(b.pivots[i]!);
      const disc = new THREE.Mesh(this.discGeo, this.discMat);
      disc.scale.set(r.cut.radius * 0.97 * discHand(r.cut.axis, r.rev), r.cut.radius * 0.97, r.cut.radius * 0.97);
      frame3.add(disc);
      fit.add(frame3);
      // A rotor that breaks off hangs from its piece (the tail rotor from the tail boom).
      const k = breakup.findIndex((brk) => brk.rotors?.includes(i));
      if (k >= 0) {
        group.position.sub(d.pieces[k]!.home);
        d.pieces[k]!.group.add(group);
      } else fit.add(group);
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
    if (frame.arms) d.guns = this.arms.attach(fit);
    d.lights = AircraftLights.create(this.navKit, d.model, d.root.id);
    if (d.lights) fit.add(d.lights.group);
    if (d.model === VehicleModel.F35B) {
      const exhaust = this.exhaust.create(d.root.id);
      exhaust.group.position.set(0, NOZZLE.y, NOZZLE.z);
      fit.add(exhaust.group);
      d.exhaust = exhaust;
    }
    d.root.add(fit);
    // Each piece's extent in its own frame, for where its lowest point is as it tumbles, and its size for its fire.
    for (const piece of d.pieces) {
      piece.group.updateMatrixWorld(true);
      this.box.makeEmpty();
      const inv = new THREE.Matrix4().copy(piece.group.matrixWorld).invert();
      piece.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.computeBoundingBox();
        const local = mesh.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
        this.box.union(local);
      });
      if (this.box.isEmpty()) continue;
      const { min, max } = this.box;
      for (let c = 0; c < 8; c++) piece.corners.push(new THREE.Vector3(c & 1 ? max.x : min.x, c & 2 ? max.y : min.y, c & 4 ? max.z : min.z));
      piece.size = Math.max(1, this.box.getSize(this.v3).length() * 0.7);
    }
    // Draws the burnt look once, too small to see, so its shaders are compiled before the first time it goes up.
    if (!d.charred) {
      const seen = new Set<THREE.Material>();
      fit.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || d.rotors.some((r) => r.disc === mesh) || (d.exhaust && mesh.parent === d.exhaust.group)) return;
        if ((mesh as unknown as THREE.Sprite).isSprite) return;
        const base = mesh.material as THREE.Material;
        if (seen.has(base)) return;
        seen.add(base);
        const warm = new THREE.Mesh(mesh.geometry, this.burnt(base));
        warm.scale.setScalar(1e-4);
        warm.frustumCulled = false;
        warm.castShadow = true;
        d.warm.push(warm);
        d.root.add(warm);
      });
      d.warmFrames = 4;
    }
    d.built = true;
  }

  /**
   * Burns an aircraft's look on (or puts it back): every mesh's material swapped for a blackened copy, and the rotor
   * blades cut to stubs. The rotor discs and the jet's exhaust are left alone (they hide on their own once it's dead).
   */
  private char(d: Drawn, on: boolean): void {
    d.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (d.exhaust && mesh.parent === d.exhaust.group) || d.rotors.some((r) => r.disc === mesh) || d.warm.includes(mesh)) return;
      const base = (mesh.userData.base ??= mesh.material) as THREE.Material;
      mesh.material = on ? this.burnt(base) : base;
    });
    for (const r of d.rotors) {
      // Rotors that break off fly off whole.
      if (d.pieces.length && d.pieces.some((piece) => r.group.parent === piece.group)) continue;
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
      // A node-painted skin (the F-35's) draws its own colour: burnt, it's plain soot.
      const painted = copy as unknown as THREE.MeshStandardNodeMaterial;
      if (painted.colorNode) {
        painted.colorNode = null;
        painted.roughnessNode = null;
        painted.metalnessNode = null;
        copy.color.setRGB(0.07, 0.075, 0.08);
      }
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

  /**
   * A model's material as restyled for the game (aircraft-look.ts: the F-35's paint, canopy and lamps, the Black Hawk's
   * olive drab), one copy each.
   */
  private restyle(frame: Airframe, m: THREE.Material): THREE.Material {
    const look = frame === AIRFRAMES[VehicleModel.F35B] ? f35Material : frame === AIRFRAMES[VehicleModel.BlackHawk] ? blackHawkMaterial : null;
    if (!look) return m;
    let out = this.restyled.get(m);
    if (!out) {
      out = look(m) ?? m;
      this.restyled.set(m, out);
    }
    return out;
  }

  /** Night 0..1: the aircraft's navigation lights glow by it. */
  setNight(night: number): void {
    this.navKit.setNight(night);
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

  /**
   * Loads a model. Its full LOD can take a long time where its file holds KTX2 textures: GLTFLoader waits for every
   * texture, and those wait their turn in the transcoder's queue behind the whole city's (the Apache and Black Hawk sat
   * undrawn on their pads for 30 s on a slow CPU, #930). So if it isn't in after STAND_IN_WAIT_MS, the simplest LOD
   * (small, WebP textures only) is built and drawn in its place until the full one lands.
   */
  private async load(model: number): Promise<void> {
    const frame = AIRFRAMES[model];
    const assets = this.assets;
    if (!frame || !assets?.has(frame.asset)) return;
    this.loading.add(model);
    try {
      const full = this.process(frame, this.lod, true);
      const simplest = assets.lods(frame.asset) - 1;
      if (simplest > this.lod) {
        let landed = false;
        void full.then(() => { landed = true; }, () => {});
        await Promise.race([full, new Promise((r) => setTimeout(r, STAND_IN_WAIT_MS))]);
        if (!landed) {
          const standIn = await Promise.race([this.process(frame, simplest), full]);
          if (!landed && !this.disposed) {
            this.standIns.add(standIn);
            this.built.set(model, standIn);
          }
        }
      }
      const b = await full;
      if (this.disposed) return;
      const was = this.built.get(model);
      this.built.set(model, b);
      if (was && was !== b) this.retire(was);
    } catch (e) {
      console.warn('aircraft failed to load', e);
    } finally {
      this.loading.delete(model);
    }
  }

  /**
   * One LOD of a model cut into its parts (rotors, gear, doors, breakup pieces) and merged per material. With `fineGear`,
   * a simplified LOD takes its landing gear and gear doors from the full model instead: the simplifier's error is a share
   * of the whole mesh, so on Low's LOD it crushed the F-35's wheels into angular lumps, the first thing seen up close.
   */
  private async process(frame: Airframe, lod: number, fineGear = false): Promise<Built> {
    const gltf = await this.assets!.gltf(frame.asset, lod);
    gltf.scene.updateMatrixWorld(true);
    const fine = fineGear && lod > 0 && frame.gear.length ? await this.assets!.gltf(frame.asset, 0) : null;
    fine?.scene.updateMatrixWorld(true);
    /** The labels of the gear legs' boxes and the doors: the parts a fine source stands in for. */
    const gearFrom = 1 + frame.rotors.length;
    const gearTo = gearFrom + frame.gear.reduce((n, g) => n + g.cuts.length, 0) + frame.doors.length;
    const breakup = frame.breakup ?? [];
    const cutPieces = breakup.flatMap((brk, k) => (brk.cut ? [k] : []));
    const boxes = [...frame.gear.flatMap((g) => g.cuts), ...frame.doors.map((door) => door.cut), ...cutPieces.map((k) => breakup[k]!.cut!)];
    /** The label of the first piece box: labels from here on are breakup pieces (cutPieces' order). */
    const firstPiece = 1 + frame.rotors.length + boxes.length - cutPieces.length;
    const pieceBase = firstPiece;
    const nParts = firstPiece + breakup.length;
    // First pass: every mesh flattened into the model's frame and labelled, and each piece's extent.
    const meshes: { flat: THREE.BufferGeometry; labels: Uint8Array; material: THREE.Material }[] = [];
    const extent = breakup.map(() => new THREE.Box3());
    const visit = (fromFine: boolean) => (o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const whole = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
      const flat = whole.index ? whole.toNonIndexed() : whole;
      if (flat !== whole) whole.dispose();
      const pos = flat.getAttribute('position');
      if (frame.slides) slideTriangles(pos.array as Float32Array, frame.slides);
      const labels = labelTriangles(pos.array, frame.rotors.map((r) => r.cut), boxes, frame.strip ?? []);
      // With a fine source, the gear comes from it alone: dropped here from the simplified LOD, and only the gear kept from it.
      if (fine) splitGearSource(labels, gearFrom, gearTo, fromFine);
      // Breakup labels move up to one per piece (by its index in breakup, not among the cut ones).
      for (let t = 0; t < labels.length; t++) {
        const l = labels[t]!;
        if (l < firstPiece || l === STRIPPED) continue;
        const k = cutPieces[l - firstPiece]!;
        labels[t] = pieceBase + k;
        for (let c = 0; c < 3; c++) extent[k]!.expandByPoint(this.lift.fromBufferAttribute(pos, t * 3 + c));
      }
      meshes.push({ flat, labels, material: this.restyle(frame, mesh.material as THREE.Material) });
    };
    gltf.scene.traverse(visit(false));
    fine?.scene.traverse(visit(true));
    const pivots: THREE.Vector3[] = [
      ...frame.rotors.map((r) => new THREE.Vector3(...r.cut.hub)),
      // A leg (every box of it) folds about the top of its first box (the bay).
      ...frame.gear.flatMap((g) => g.cuts.map(() => new THREE.Vector3((g.cuts[0]!.min[0] + g.cuts[0]!.max[0]) / 2, g.cuts[0]!.max[1], (g.cuts[0]!.min[2] + g.cuts[0]!.max[2]) / 2))),
      // A door turns about its hinge: a line along z, so its z is the door's own middle.
      ...frame.doors.map((door) => new THREE.Vector3(door.hinge[0], door.hinge[1], (door.cut.min[2] + door.cut.max[2]) / 2)),
      // A piece tumbles about its middle; a rotor on its own about its hub.
      ...breakup.map((brk, k) => (extent[k]!.isEmpty() ? new THREE.Vector3(...frame.rotors[brk.rotors?.[0] ?? 0]!.cut.hub) : extent[k]!.getCenter(new THREE.Vector3()))),
    ];
    const parts: Built['parts'] = Array.from({ length: nParts }, () => []);
    const wholeBody: Built['whole'] = [];
    for (const { flat, labels, material } of meshes) {
      for (let part = 0; part < nParts; part++) {
        const geo = pick(flat, labels, (l) => l === part);
        if (!geo) continue;
        if (part > 0) geo.translate(-pivots[part - 1]!.x, -pivots[part - 1]!.y, -pivots[part - 1]!.z);
        parts[part]!.push({ geometry: geo, material });
      }
      if (breakup.length) {
        const geo = pick(flat, labels, (l) => l === 0 || (l >= pieceBase && l !== STRIPPED));
        if (geo) wholeBody.push({ geometry: geo, material });
      }
      flat.dispose();
    }
    return { parts, whole: wholeBody, pivots };
  }

  private remove(id: number, d: Drawn): void {
    this.group.remove(d.root);
    for (const piece of d.pieces) if (piece.group.parent === this.group) this.group.remove(piece.group);
    this.drawn.delete(id);
  }

  dispose(): void {
    this.disposed = true;
    for (const [id, d] of [...this.drawn]) this.remove(id, d);
    for (const b of new Set([...this.built.values(), ...this.standIns])) {
      for (const list of b.parts) for (const p of list) p.geometry.dispose();
      for (const p of b.whole) p.geometry.dispose();
    }
    this.built.clear();
    this.standIns.clear();
    this.placeholderGeo.dispose();
    this.discGeo.dispose();
    this.discMat.dispose();
    this.navKit.dispose();
    for (const [base, m] of this.restyled) if (m !== base) m.dispose();
    this.restyled.clear();
    this.exhaust.dispose();
    this.arms.dispose();
    for (const m of this.charred.values()) m.dispose();
    this.charred.clear();
    for (const g of this.glass.values()) g.dispose();
    this.glass.clear();
  }
}

/** The triangles of `flat` labelled `part`, as a new geometry, or null if there are none. */
function pick(flat: THREE.BufferGeometry, labels: Uint8Array, keep: (label: number) => boolean): THREE.BufferGeometry | null {
  let n = 0;
  for (const l of labels) if (keep(l)) n++;
  if (!n) return null;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(flat.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const size = a.itemSize;
    const src = a.array as Float32Array;
    const data = new Float32Array(n * 3 * size);
    let o = 0;
    for (let t = 0; t < labels.length; t++) {
      if (!keep(labels[t]!)) continue;
      data.set(src.subarray(t * 3 * size, (t + 1) * 3 * size), o);
      o += 3 * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return out;
}
