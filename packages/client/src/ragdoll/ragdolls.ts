import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three/webgpu';
import { Axle, axlesCrossed, beachSlabs, BLAST_RADIUS, BODY_BUMP_MIN_SPEED, CHEETAH, KNOCKDOWN_TICKS, TICK_DT, WATER_LEVEL, type PhysicsWorld } from '@game/shared';
import { buildRig, GROUP, groups, type Rig } from './rig';
import { CAUSE_WINDOW, carContact, carDistance, chooseImpact, contactPoint, SHOT_WINDOW, shotPush, standClear, type BlastRecord, type CarPoseLite, type Impact, type ShotRecord } from './impact';

/** The ragdoll world steps at a fixed 60 Hz, at most this many steps a frame (a long stall drops time instead of piling up work). */
export const RAGDOLL_STEP = 1 / 60;
const MAX_STEPS = 4;
/** Seconds to blend a knocked-down body back into its animation, when its clips have no stand-up. */
export const GETUP_SECONDS = 1.1;
/** Getting up starts this long before the server lets them go. */
const GETUP_EARLY = 0.66;

/** Starts a person's stand-up clip; returns its blend-in and total seconds, or null to blend straight into the clips. */
export type GetUp = () => { blend: number; total: number } | null;
/**
 * Seconds a fresh ragdoll ignores cars, when the car that hit them wasn't found to start them at its bumper (it's
 * usually overlapping them then). A body started at the bumper meets the car's body at once and rolls over it.
 */
const CAR_GRACE = 0.3;
/** How fast a body thrown through a windscreen turns over forward (rad/s): about a turn a second. */
const EJECT_SPIN = 6;
/**
 * A car seen to hit someone here goes ahead and throws them down (the server's word takes a round trip and the
 * interpolation delay, by which time the car is through them); if the server hasn't said they're down this long
 * after, it missed them and they get up.
 */
const CONFIRM_SECONDS = 0.6;
/** Static world copied in around each active ragdoll (half extents) and how often that is refreshed. */
const STATIC_HALF = 8;
const STATIC_REFRESH = 0.5;
/** Cars this close to an active ragdoll become kinematic boxes in its world. */
const CAR_RANGE = 12;
/** A car's floor height (m) and its body's half height above it, and its wheels (radius, half width) in the ragdoll world. */
const CAR_FLOOR = 0.3;
const CAR_FLOOR_HALF = 0.3;
const WHEEL_RADIUS = 0.34;
/** Paint and glass are slick: a body thrown onto a car that keeps going slides back over it and off, not riding along. */
const CAR_FRICTION = 0.05;
/**
 * The windscreen in the car's frame (forward is -Z): from the bonnet's top at its base to the roof's front edge, a
 * rake of about 30°. Its centre, half length and tilt about the car's cross axis.
 */
const WINDSCREEN = (() => {
  const base = { y: CAR_FLOOR + 2 * CAR_FLOOR_HALF, z: -1.25 };
  const top = { y: 1.2, z: 0.25 - CHEETAH.halfLength * 0.42 };
  const rake = Math.atan2(top.y - base.y, top.z - base.z);
  // Thick (a fast car moves a third of a metre a step), its top face on the glass: the centre sits below it.
  const thick = 0.15;
  return { thick, y: (base.y + top.y) / 2 - thick * Math.cos(rake), z: (base.z + top.z) / 2 + thick * Math.sin(rake), half: Math.hypot(top.y - base.y, top.z - base.z) / 2, q: { x: Math.sin(-rake / 2), y: 0, z: 0, w: Math.cos(-rake / 2) } };
})();
const WHEEL_HALF_WIDTH = 0.13;
/** A cylinder's axis turned from up (Y) to across the car (X): a quarter turn about Z. */
const AXLE_ACROSS = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
/** Dead bodies' poses are kept this long after they leave the drawn set, so one coming back into view lies where it fell. */
const CACHE_SECONDS = 30;
const SHOT_PUSH = 3.5;
/** Seconds of the server's slide read to find a shove nobody here saw the cause of, and the most it can add (m/s). */
const SHOVE_READ = 0.12;
const SHOVE_MAX = 8;
/** A bail's tumble: the lift out of the door (m/s), and how hard the body is steered back onto the server's slide. */
const BAIL_LIFT = 1.2;
const FOLLOW_GAIN = 1.5;
const FOLLOW_TIME = 0.35;
const FOLLOW_MAX = 3;
/** Seconds down before a body starts settling. */
const SETTLE_AFTER = 1.6;
/** A body still moving this long after its last throw freezes anyway. */
const FREEZE_AFTER = 7;
/** Joint friction (a velocity motor toward zero): dead weight, not a rubber doll. */
const JOINT_FRICTION = 0.6;
/**
 * In the bay (below the water's surface; the street is above it) bodies float: buoyancy a little
 * over their weight (a person, lungs full, floats face down just awash), and water drag on
 * every part. There's no bay floor in the physics, so without this a body would sink for ever.
 */
const BUOYANCY = 1.08;
const WATER_DRAG = 2.5;
const WATER_SPIN_DRAG = 2;
/** Something holding a body (a shark's jaws) pulls the pelvis like a stiff, damped spring (per second², per second). */
const HOLD_STIFFNESS = 45;
const HOLD_DAMPING = 11;
const HOLD_MASS = 75;

export type Mode = 'anim' | 'limp' | 'blend';

/**
 * A body crushed under rubble is flattened: drawn this tall (a share of itself, from the ground it lies on) and this
 * much wider, splayed out under the weight, reached in CRUSH_SECONDS (as fast as the masonry comes down).
 */
export const CRUSH_FLAT = 0.16;
export const CRUSH_SPREAD = 1.3;
export const CRUSH_SECONDS = 0.12;

/** How far (0 none, 1 flat) a body crushed `age` seconds ago is flattened: fast, with a little bounce of give at the end. */
export function crushSquash(age: number): number {
  if (age <= 0) return 0;
  if (age >= CRUSH_SECONDS * 2) return 1;
  const t = age / CRUSH_SECONDS;
  return t < 1 ? t * t : 1 + 0.08 * Math.sin((t - 1) * Math.PI);
}

export interface PersonState {
  /** Shot target id: players and pedestrians share one id space. */
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  alive: boolean;
  down: boolean;
  /** The server tick this state is drawn at, to match events against. */
  tick: number;
  /**
   * Just bailed out of a moving car: the slide the server gave them (shared `bailVelocity`). When they go down they
   * tumble along with it, not as if their own car had hit them, and the body is kept near the server's slide so
   * they get up where the server has them.
   */
  launch?: Launch | null;
}

/**
 * A body leaving a vehicle with the server's velocity: a bail's slide out of the door, a carjack's shove (`thrown`),
 * or a throw out through the windscreen (`eject`, with the server's upward speed `vy`: fall.ts isThrown).
 */
export interface Launch {
  vx: number;
  vz: number;
  vy?: number;
  thrown?: boolean;
  eject?: boolean;
}

interface Pose { p: THREE.Vector3; q: THREE.Quaternion }

interface Torn {
  part: string;
  bone: THREE.Bone;
  scale: THREE.Vector3;
  cap: THREE.Object3D | null;
}

/** A part just cut off: where it joined (world), the way out of the stump (world, unit) and the wound drawn there. */
export interface Severed {
  at: THREE.Vector3;
  axis: THREE.Vector3;
  cap: THREE.Object3D | null;
}

/** The wound on a stump, sized by the joint's radius (m); `part` is the ragdoll part that came off ('head' for the neck). */
export type StumpFactory = (radius: number, part: string) => THREE.Object3D;

/** Joint radius (m) where each part comes off, for the wound; the neck is thinner than the head's body. */
export function stumpRadius(part: string, bodyRadius: number): number {
  return part === 'head' ? 0.068 : bodyRadius * 0.95;
}

interface Limp {
  /** Null once frozen: the pose stays, the bodies are gone. */
  bodies: RAPIER.RigidBody[] | null;
  /** Each part's bone world scale, kept from when it went limp. */
  scales: THREE.Vector3[];
  /** Last body poses (world). */
  poses: Pose[];
  age: number;
  /** Seconds since it was last thrown: drives settling. */
  still: number;
  /** Seconds it has been asleep: then it freezes. */
  asleep: number;
  rootY: number;
  rootYaw: number;
  /** Bones need one write (restored from cache onto a fresh model). */
  dirty: boolean;
  groupsOn: boolean;
  /** A knockdown with no cause seen here (a shove the server gave): where they were, to read the shove off the server's slide. */
  shove: { t: number; x: number; z: number } | null;
  /** A bail: steer the body softly along the server's slide so it ends up (and gets up) where the server has it. */
  follow: boolean;
  /** Crushed under rubble: seconds since, for flattening the body (null for any other death). */
  squash: number | null;
}

interface Person {
  key: string;
  /** In the air after a throw through a windscreen (PersonState.launch.eject): cars don't meet the body yet. */
  ejecting?: boolean;
  root: THREE.Object3D;
  rig: Rig | null;
  rigFor: THREE.Object3D | null;
  alive: boolean;
  down: boolean;
  lastX: number;
  lastZ: number;
  vx: number;
  vz: number;
  mode: Mode;
  limp: Limp | null;
  /** Getting up: blending from the lying pose into the clips over `into` seconds; the whole get-up lasts `total`. */
  blend: { t: number; from: Pose[]; offX: number; offZ: number; into: number; total: number } | null;
  /** True when the fallback (no rig) tipped the root over. */
  tipped: boolean;
  /** Already getting (or got) up from this knockdown while the server still says down. */
  risen: boolean;
  /** When (this.clock) a car was seen to hit them here, until the server says they're down: null otherwise. */
  predicted: number | null;
  seenAt: number;
  /** Held by something (a shark): where it pulls the pelvis, from the last frame and to this one. */
  hold: { from: THREE.Vector3; to: THREE.Vector3 } | null;
  /** In something's jaws (an alligator's): its pelvis pinned there (kinematic), turning with it. See `grip`. */
  grip: Grip | null;
  /** Parts torn off (a shark kill, a killing shot), scaled away until they're alive again: each bone with its scale as loaded, and the wound on the stump. */
  torn: Torn[];
}

/**
 * A body held in jaws: the jaws' world matrix last frame and this one (stepped between), where the pelvis sits in the
 * jaws' frame, and the pelvis as it was when they shut (eased from over GRIP_EASE so it's yanked in, not teleported).
 */
interface Grip {
  from: THREE.Matrix4;
  to: THREE.Matrix4;
  rel: THREE.Matrix4 | null;
  start: { p: THREE.Vector3; q: THREE.Quaternion };
  age: number;
  /** The pelvis's last two kinematic positions, for its speed when let go. */
  last: THREE.Vector3;
  velocity: THREE.Vector3;
}

/** Jaws shutting on a body pull its pelvis in over this long (s). */
export const GRIP_EASE = 0.12;
/** The pelvis sits this far (m) to the legs' side of the jaws, so they close round the waist. */
const GRIP_WAIST = 0.1;

const tmp = {
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
  p: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  q2: new THREE.Quaternion(),
  s: new THREE.Vector3(),
  v: new THREE.Vector3(),
  w: new THREE.Vector3(),
  s2: new THREE.Vector3(),
};

/** Raw access to joint limits: rapier.js only exposes setLimits on one-axis joints, but the engine takes limits on any axis. */
type RawJoints = { rawSet: { jointSetLimits(handle: number, axis: number, min: number, max: number): void; jointConfigureMotorVelocity(handle: number, axis: number, targetVel: number, factor: number): void } };

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/**
 * Cosmetic ragdolls for players, pedestrians and officers. The server only says who is dead or
 * knocked down (and slides the knocked down roughly where they'd land); everything here is the
 * client's own, in a separate Rapier world so it never touches prediction. Static colliders are
 * copied in from the simulation's world around each body, and nearby cars become kinematic boxes
 * so they shove bodies. Only `maxActive` bodies simulate at once; older ones freeze where they lie.
 *
 * Per frame: `step(dt)`, then for each person `track()` before their animation (skip the animation
 * when it says 'limp'), then `afterAnimation()` once their clips have run.
 */
export class Ragdolls {
  readonly world: RAPIER.World;
  private people = new Map<string, Person>();
  private cache = new Map<string, { poses: Pose[]; scales: THREE.Vector3[]; rootY: number; rootYaw: number; at: number; torn: string[]; squash?: boolean }>();
  /** Parts cut off bodies that weren't drawn here when it happened (out of view): cut as soon as they are. */
  private marks = new Map<string, { parts: string[]; at: number }>();
  /** Told when a blast kills someone drawn, as they go limp: their key, the blast (where, how close) and the tick. */
  onBlastDeath?: (key: string, blast: { x: number; y: number; z: number; strength: number }, tick: number) => void;
  /** A body coming down into the bay: where, its weight (kg) and how fast it was falling (m/s). One call per body per fall. */
  onSplash?: (x: number, z: number, mass: number, speed: number) => void;
  /** Draws the wound on each stump (gore); unset, a cut part just shrinks away. */
  stumps?: StumpFactory;
  /** Someone's model was made whole again or handed to someone else (respawned, reused, no longer drawn): what was stuck on it goes. */
  onReset?: (key: string) => void;
  private statics = new Map<number, RAPIER.Collider>();
  private cars = new Map<number, { body: RAPIER.RigidBody; from: CarPoseLite; to: CarPoseLite }>();
  private carList: (CarPoseLite & { id: number })[] = [];
  private shots: ShotRecord[] = [];
  private blasts: BlastRecord[] = [];
  /** People the server says falling rubble crushed: id, and the snapshot tick it said so. */
  private crushes = new Map<number, number>();
  /** People the server says a fall killed: id, and the snapshot tick it said so. */
  private splats = new Map<number, number>();
  /** Told when someone drawn is killed by a fall, as they go limp (before they're flattened): their key. */
  onSplatDeath?: (key: string) => void;
  /** Told when someone drawn is crushed under rubble, as they go limp (before they're flattened): their key. */
  onCrushDeath?: (key: string) => void;
  private accumulator = 0;
  private staticClock = 0;
  private clock = 0;
  /** Ragdolls created since start, for tests. */
  spawned = 0;

  constructor(private source: PhysicsWorld, private maxActive: number) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = RAGDOLL_STEP;
    this.warm();
    // Beaches have no collider in the simulation (walkers stand on the shared slope): give bodies one to fall on.
    for (const s of beachSlabs(source.lands)) {
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz).setTranslation(s.x, s.y, s.z).setRotation(s.q).setFriction(0.9).setCollisionGroups((GROUP.world << 16) | 0xfffc));
    }
  }

  /** Runs the engine's body, joint, contact and query paths once at load, so the first death doesn't pay for them mid-fight. */
  private warm(): void {
    const ground = this.world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.5, 2).setTranslation(0, -0.5, 0));
    const a = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.3, 0));
    const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.6, 0));
    for (const body of [a, b]) this.world.createCollider(RAPIER.ColliderDesc.capsule(0.1, 0.1), body);
    const j = this.world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0.15, z: 0 }, { x: 0, y: -0.15, z: 0 }), a, b, true);
    (j as unknown as RawJoints).rawSet.jointSetLimits(j.handle, RAPIER.JointAxis.AngX, -1, 1);
    for (let i = 0; i < 3; i++) this.world.step();
    this.world.removeRigidBody(a);
    this.world.removeRigidBody(b);
    this.world.removeCollider(ground, false);
    this.world.step();
  }

  get active(): number {
    let n = 0;
    for (const p of this.people.values()) if (p.limp?.bodies) n++;
    return n;
  }

  get limp(): number {
    let n = 0;
    for (const p of this.people.values()) if (p.limp) n++;
    return n;
  }

  /** Every limp body's pelvis, for tests and screenshots. */
  bodies(): { key: string; x: number; y: number; z: number; simulating: boolean }[] {
    const out: { key: string; x: number; y: number; z: number; simulating: boolean }[] = [];
    for (const p of this.people.values()) {
      const pose = p.limp?.poses[0];
      if (pose) out.push({ key: p.key, x: pose.p.x, y: pose.p.y, z: pose.p.z, simulating: !!p.limp!.bodies });
    }
    return out;
  }

  /** The body's pelvis, while limp: the camera follows it when it's ours. */
  pelvis(key: string, out: THREE.Vector3): THREE.Vector3 | null {
    const p = this.people.get(key);
    const pose = p?.limp?.poses[0];
    return pose ? out.copy(pose.p) : null;
  }

  mode(key: string): Mode {
    return this.people.get(key)?.mode ?? 'anim';
  }

  /** Told when a car knocks down someone who was standing: the car's id, where they were, and the car's speed (m/s). */
  onCarHit?: (car: number, x: number, z: number, speed: number) => void;
  /** Told as a car's axle rolls over someone lying in the road: the car's id, where they lie, its speed (m/s) and which axle (Axle bits). */
  onRunOver?: (car: number, x: number, z: number, speed: number, axle: number) => void;
  /** The cars as they were drawn last step, for which axles crossed a body since. */
  private carsBefore = new Map<number, CarPoseLite>();

  /** Cars as drawn this frame: they push bodies and tell what ran someone over. */
  setCars(cars: readonly (CarPoseLite & { id: number })[]): void {
    this.carList = cars as (CarPoseLite & { id: number })[];
  }

  shot(s: ShotRecord): void {
    this.shots.push(s);
    // Shooting a body that's already down moves it.
    for (const p of this.people.values()) {
      if (!p.limp || personId(p) !== s.target || !this.thaw(p)) continue;
      const dir = tmp.v.set(s.to[0] - s.from[0], s.to[1] - s.from[1], s.to[2] - s.from[2]).normalize();
      const bodies = p.limp.bodies!;
      loosen(bodies);
      p.limp.still = Math.min(p.limp.still, SETTLE_AFTER - 0.6);
      p.limp.asleep = 0;
      const body = nearestBody(bodies, s.to[0], s.to[1], s.to[2]);
      const lv = body.linvel();
      body.setLinvel({ x: lv.x + dir.x * SHOT_PUSH, y: lv.y + dir.y * SHOT_PUSH, z: lv.z + dir.z * SHOT_PUSH }, true);
    }
  }

  /** Falling rubble crushed `target` (server snapshot `squashed`), said at `tick`. */
  crush(target: number, tick: number): void {
    this.crushes.set(target, tick);
  }

  /** A fall killed `target` (server snapshot `splatted`), said at `tick`. */
  splat(target: number, tick: number): void {
    this.splats.set(target, tick);
  }

  /** Whether `key`'s body is flattened under rubble (for tests and the gore). */
  crushed(key: string): boolean {
    return this.people.get(key)?.limp?.squash != null || !!this.cache.get(key)?.squash;
  }

  blast(b: BlastRecord): void {
    this.blasts.push(b);
    for (const p of this.people.values()) {
      if (!p.limp) continue;
      const lie = p.limp.poses[0]!.p;
      const strength = 1 - Math.hypot(lie.x - b.x, lie.z - b.z) / BLAST_RADIUS;
      if (strength <= 0 || !this.thaw(p)) continue;
      const bodies = p.limp.bodies!;
      loosen(bodies);
      p.limp.still = 0;
      p.limp.asleep = 0;
      applyImpact(bodies, { kind: 'blast', x: b.x, y: b.y, z: b.z, strength }, p.key);
    }
  }

  step(dt: number): void {
    this.clock += dt;
    // The newest of either (a stale blast mustn't keep every shot since).
    const oldest = Math.max(this.blasts.at(-1)?.tick ?? 0, this.shots.at(-1)?.tick ?? 0) - 90;
    while (this.shots.length && this.shots[0]!.tick < oldest) this.shots.shift();
    while (this.blasts.length && this.blasts[0]!.tick < oldest) this.blasts.shift();
    for (const [id, tick] of this.crushes) if (tick < oldest - SHOT_WINDOW) this.crushes.delete(id);
    for (const [id, tick] of this.splats) if (tick < oldest - SHOT_WINDOW) this.splats.delete(id);
    for (const [key, c] of this.cache) if (this.clock - c.at > CACHE_SECONDS) this.cache.delete(key);
    for (const [key, m] of this.marks) if (this.clock - m.at > CACHE_SECONDS) this.marks.delete(key);
    this.underCars();
    const active = [...this.people.values()].filter((p) => p.limp?.bodies);
    if (!active.length) {
      this.accumulator = 0;
      this.clearCars();
      return;
    }
    this.staticClock -= dt;
    if (this.staticClock <= 0) {
      this.staticClock = STATIC_REFRESH;
      this.refreshStatics(active);
    }
    this.syncCars(active);
    this.accumulator += dt;
    const steps = Math.min(MAX_STEPS, Math.floor(this.accumulator / RAGDOLL_STEP));
    this.accumulator -= steps * RAGDOLL_STEP;
    if (this.accumulator > RAGDOLL_STEP) this.accumulator = 0;
    for (let k = 0; k < steps; k++) {
      const a = (k + 1) / steps;
      for (const c of this.cars.values()) {
        const yaw = c.from.yaw + Math.atan2(Math.sin(c.to.yaw - c.from.yaw), Math.cos(c.to.yaw - c.from.yaw)) * a;
        c.body.setNextKinematicTranslation({ x: c.from.x + (c.to.x - c.from.x) * a, y: 0, z: c.from.z + (c.to.z - c.from.z) * a });
        c.body.setNextKinematicRotation(yawQuat(yaw));
      }
      for (const p of active) {
        const fell = water(p.limp!.bodies!, RAGDOLL_STEP);
        // (Spun through the surface in jaws, the limbs' every slap would be a column of water: the roll's own churn stands for them.)
        if (fell && this.onSplash && !p.grip) this.onSplash(fell.x, fell.z, fell.mass, fell.speed);
        if (p.hold) pull(p.limp!.bodies![0]!, p.hold, a, RAGDOLL_STEP);
        if (p.grip) this.pin(p, p.grip, a, (k + 1) * RAGDOLL_STEP);
      }
      this.world.step();
    }
    for (const c of this.cars.values()) c.from = { ...c.to };
    for (const p of active) {
      if (p.hold) p.hold.from.copy(p.hold.to);
      if (p.grip) {
        p.grip.from.copy(p.grip.to);
        p.grip.age += dt;
      }
    }
    for (const p of active) {
      const limp = p.limp!;
      limp.age += dt;
      // A body thrown through a windscreen flies over the cars as the server's does: it meets them once it's landed.
      if (!limp.groupsOn && limp.age >= CAR_GRACE && !p.ejecting) {
        limp.groupsOn = true;
        setCarContact(limp.bodies!, p.rig!, true);
      }
      limp.still += dt;
      // Held, it's being dragged about: no settling, no freezing.
      if (p.hold || p.grip) limp.still = limp.asleep = 0;
      const still = !p.hold && !p.grip && settle(limp.bodies!, limp.still);
      readPoses(limp.bodies!, limp.poses);
      // Still a moment (or flailing far too long): freeze where it lies and give the bodies back.
      if (still || limp.still > FREEZE_AFTER || limp.bodies!.every((b) => b.isSleeping())) limp.asleep += dt;
      else limp.asleep = 0;
      if (limp.asleep > 0.3) this.dropBodies(p);
    }
  }

  /**
   * Call each frame for each drawn person, after placing `root` where the snapshot says and
   * before their animation runs. Starts, holds and ends their ragdoll.
   */
  track(key: string, root: THREE.Object3D, s: PersonState, dt: number, getUp?: GetUp): Mode {
    let p = this.people.get(key);
    const fresh = !p;
    if (!p) {
      // Out through a windscreen, first seen on foot as they leave the seat: they were up (seated) a moment ago.
      p = { key, root, rig: null, rigFor: null, alive: s.alive, down: s.down && !s.launch?.eject, lastX: s.x, lastZ: s.z, vx: 0, vz: 0, mode: 'anim', limp: null, blend: null, tipped: false, risen: false, predicted: null, seenAt: this.clock, hold: null, grip: null, torn: [] };
      this.people.set(key, p);
    }
    // Not drawn on foot for a while (in a car, or out of view): where they were last is stale, so it's no speed.
    if (!fresh && this.clock - p.seenAt > 0.25) {
      p.lastX = s.x;
      p.lastZ = s.z;
      p.vx = p.vz = 0;
    }
    p.seenAt = this.clock;
    if (s.alive) p.hold = null;
    if (p.root !== root) {
      this.onReset?.(key);
      mend(p);
      this.dropBodies(p);
      unpose(p);
      p.root = root;
      p.rig = null;
      p.rigFor = null;
      p.limp = null;
      p.blend = null;
    }
    const rigNew = this.findRig(p);
    // Speed from movement, to carry into the fall (a teleport doesn't count).
    if (dt > 0) {
      const vx = (s.x - p.lastX) / dt;
      const vz = (s.z - p.lastZ) / dt;
      const k = 1 - Math.exp(-dt / 0.1);
      if (Math.hypot(vx, vz) < 15) {
        p.vx += (vx - p.vx) * k;
        p.vz += (vz - p.vz) * k;
      }
    }
    p.lastX = s.x;
    p.lastZ = s.z;
    let falls = !s.alive || s.down;
    // A hit seen here first holds them down until the server's word arrives (or doesn't, in time).
    if (falls) p.predicted = null;
    else if (p.predicted !== null) {
      if (this.clock - p.predicted < CONFIRM_SECONDS) falls = true;
      else p.predicted = null;
    }
    const wasUp = p.alive && !p.down;
    // A fast car touching them as drawn: down now, at its bumper, not when the server's word catches up.
    let predicted: Impact | null = null;
    if (!falls && wasUp && !fresh && p.rig && !rigNew && s.alive && !s.launch) {
      predicted = carContact(this.carList, s.x, s.y, s.z);
      if (predicted) {
        falls = true;
        p.predicted = this.clock;
      }
    }
    const respawned = !p.alive && s.alive;
    // Back from the dead: whole again (the living keep cuts made while alive: the infected crawl legless).
    if (respawned && p.torn.length) mend(p);
    if (respawned) this.onReset?.(key);
    // Seen alive: nothing remembered from an earlier death applies to the next one.
    if (s.alive) {
      this.cache.delete(key);
      this.marks.delete(key);
    }
    p.alive = s.alive;
    p.down = s.down || p.predicted !== null;
    // Someone seen standing goes down under a car: tell the car (a thud, and a jolt if it's ours), rig or not.
    let struck: Impact | null = null;
    const eject = !!s.launch?.eject;
    p.ejecting = eject && s.down;
    if (falls && wasUp && (!fresh || eject) && s.launch) struck = { kind: 'none' };
    else if (falls && wasUp && !fresh) {
      struck = predicted ?? this.cause(s);
      if (struck.kind === 'car' && struck.car !== undefined) this.onCarHit?.(struck.car, s.x, s.z, Math.hypot(struck.vx, struck.vz));
    }

    // Someone first drawn on the way down with a shove to carry (a driver thrown out of a car) is drawn standing until
    // their rig is in and has been animated once, so the body is built from a posed skeleton (not tipped over while it
    // loaded, nor the model's unposed one), and then tumbles out with the shove.
    // Thrown through a windscreen, the skeleton is already posed (seated at the wheel the frame before): limp at once,
    // from the seated pose, before the body has flown on ahead of where it's drawn.
    const launching = falls && !!s.launch && s.alive && (fresh || rigNew || !p.rig) && !(eject && p.rig);
    if (launching) p.down = false;

    if (!p.rig) {
      // No ragdoll rig (a dev capsule, or still loading): tip over about the feet.
      p.mode = 'anim';
      if (falls && !launching) {
        root.rotation.set(-Math.PI / 2, s.yaw, 0, 'YXZ');
        root.position.y = s.y + 0.12;
        p.tipped = true;
        p.mode = 'limp';
      } else if (p.tipped) {
        root.rotation.set(0, s.yaw, 0);
        p.tipped = false;
      }
      return p.mode;
    }

    if (!s.down) p.risen = false;
    if (falls && !p.limp && !(p.risen && s.alive)) {
      if (launching) {
        // Standing this frame (above).
      } else if ((!fresh && !rigNew) || (eject && wasUp)) {
        const launch: Launch | null = wasUp && s.launch ? s.launch : null;
        this.goLimp(p, s, wasUp || p.blend ? (struck ?? this.cause(s)) : { kind: 'none' }, false, launch);
      } else {
        // Already down when first drawn: lie where they fell if we saw it, else on their back.
        const cached = this.cache.get(key);
        if (cached) this.restore(p, cached);
        else this.goLimp(p, s, { kind: 'none' }, true);
        const marks = this.marks.get(key);
        this.marks.delete(key);
        for (const part of marks?.parts ?? []) this.cut(p, part);
      }
    } else if (!falls && p.limp) {
      if (respawned) this.release(p);
      else this.startGetUp(p, s, getUp);
    } else if (p.limp && s.down && p.limp.age > KNOCKDOWN_TICKS * TICK_DT - GETUP_EARLY) {
      // Start getting up a little before the server lets them go, so they're on their feet when it does.
      this.startGetUp(p, s, getUp);
    }
    if (p.limp) {
      p.mode = 'limp';
      const limp = p.limp;
      if (limp.shove && limp.bodies) {
        limp.shove.t += dt;
        if (limp.shove.t >= SHOVE_READ) {
          const k = Math.min(1, SHOVE_MAX / (Math.hypot(s.x - limp.shove.x, s.z - limp.shove.z) / limp.shove.t || 1));
          const vx = ((s.x - limp.shove.x) / limp.shove.t) * k;
          const vz = ((s.z - limp.shove.z) / limp.shove.t) * k;
          for (const b of limp.bodies) {
            const v = b.linvel();
            b.setLinvel({ x: v.x + vx, y: v.y + Math.hypot(vx, vz) * 0.15, z: v.z + vz }, true);
          }
          limp.shove = null;
        }
      }
      if (limp.follow && limp.bodies && s.down && s.alive) this.follow(p, limp.bodies, s, dt);
      const pelvis = limp.poses[0]!.p;
      root.position.set(pelvis.x, limp.rootY, pelvis.z);
      root.rotation.set(0, limp.rootYaw, 0);
      if (limp.squash !== null) limp.squash += dt;
      if (limp.bodies || limp.dirty) {
        // The bones are posed unflattened; the flattening is the root's scale, about the ground under them.
        root.scale.set(1, 1, 1);
        writeBones(p.rig, root, limp.poses, limp.scales, true);
        limp.dirty = false;
      }
      if (limp.squash !== null) {
        const k = crushSquash(limp.squash);
        root.scale.set(1 + (CRUSH_SPREAD - 1) * k, 1 - (1 - CRUSH_FLAT) * k, 1 + (CRUSH_SPREAD - 1) * k);
      }
    } else if (p.blend) {
      p.mode = 'blend';
      p.blend.t += dt;
      // Lying put the pelvis bone near the ground; the clips (which only rotate it) blend from its standing height.
      const pelvis = p.rig.parts[0]!;
      pelvis.bone.position.copy(pelvis.local);
      const a = smooth(p.blend.t / p.blend.into);
      root.position.x += p.blend.offX * (1 - a);
      root.position.z += p.blend.offZ * (1 - a);
      if (p.blend.t >= p.blend.total) {
        p.blend = null;
        p.mode = 'anim';
      }
    } else p.mode = 'anim';
    if (p.mode !== 'limp' && s.alive && !s.down) {
      // On their feet inside a car as drawn (ours is drawn ahead of the server, or it stopped on them): draw them
      // against its side. The server eases them out too.
      const out = standClear(this.carList, root.position.x, s.y, root.position.z);
      if (out) {
        root.position.x += out.x;
        root.position.z += out.z;
      }
    }
    return p.mode;
  }

  /** What brought someone down: rubble the server says crushed them, else the best guess from what was seen here. */
  private cause(s: PersonState): Impact {
    const crushed = this.crushes.get(s.id);
    if (!s.alive && crushed !== undefined && crushed <= s.tick + CAUSE_WINDOW && crushed >= s.tick - SHOT_WINDOW) return { kind: 'crush' };
    const splat = this.splats.get(s.id);
    if (!s.alive && splat !== undefined && splat <= s.tick + CAUSE_WINDOW && splat >= s.tick - SHOT_WINDOW) return { kind: 'splat' };
    return chooseImpact({ id: s.id, x: s.x, z: s.z }, s.tick, this.shots, this.blasts, this.carList);
  }

  /** Call after the person's clips have run this frame: blends a body getting up into the clip's pose. */
  afterAnimation(key: string): void {
    const p = this.people.get(key);
    if (!p?.blend || !p.rig || p.blend.t >= p.blend.into) return;
    const a = smooth(p.blend.t / p.blend.into);
    p.root.updateWorldMatrix(true, false);
    for (const part of p.rig.parts) {
      const bone = part.bone;
      bone.parent!.updateWorldMatrix(true, false);
      bone.updateWorldMatrix(false, false);
      bone.matrixWorld.decompose(tmp.p, tmp.q, tmp.s);
      const from = p.blend.from[part.index]!;
      tmp.p.lerpVectors(from.p, tmp.p, a);
      // (slerpQuaternions copies its first argument in before reading the second, so the target can't be tmp.q itself.)
      tmp.q.slerpQuaternions(from.q, tmp.q2.copy(tmp.q), a);
      setBoneWorld(bone, part.parent < 0 ? tmp.p : null, tmp.q, tmp.s);
    }
  }

  /** Forget someone who is no longer drawn. A dead body's pose is kept a while in case they come back into view. */
  forget(key: string): void {
    const p = this.people.get(key);
    if (!p) return;
    if (p.limp && !p.alive) this.cache.set(key, { poses: p.limp.poses.map(clonePose), scales: p.limp.scales.map((s) => s.clone()), rootY: p.limp.rootY, rootYaw: p.limp.rootYaw, at: this.clock, torn: p.torn.map((t) => t.part), ...(p.limp.squash !== null ? { squash: true } : {}) });
    // The model may be drawn again for someone else: give it its limbs back.
    this.onReset?.(key);
    mend(p);
    this.dropBodies(p);
    // Stand the model back up: the next time it's drawn (that player respawned, or the model reused for someone else)
    // the clips only rotate the bones, so a pelvis left where the body lay would draw them sunk into the ground (or
    // floating over the rubble they lay on), with the held gun out at the true hands.
    unpose(p);
    this.people.delete(key);
  }

  /**
   * A body not drawn here lost `part` (a kill out of view, or past the draw limit): it's cut when the body comes into
   * view. A body that is drawn is cut with `sever` instead.
   */
  remember(key: string, part: string): void {
    if (this.people.get(key)?.rig) return;
    const cached = this.cache.get(key);
    if (cached) {
      if (!cached.torn.includes(part)) cached.torn.push(part);
      return;
    }
    const m = this.marks.get(key) ?? { parts: [], at: this.clock };
    if (!m.parts.includes(part)) m.parts.push(part);
    m.at = this.clock;
    this.marks.set(key, m);
  }

  /** Forgets everyone not tracked since the last call to this (call once a frame after tracking). */
  sweep(): void {
    for (const [key, p] of this.people) if (p.seenAt !== this.clock) this.forget(key);
  }

  dispose(): void {
    for (const key of [...this.people.keys()]) this.forget(key);
    this.cache.clear();
    this.marks.clear();
    this.world.free();
  }

  /** Builds the rig once the model is in; true on the frame it appears. */
  private findRig(p: Person): boolean {
    if (p.rig) return false;
    for (const child of p.root.children) {
      if (child === p.rigFor) return false;
      let skinned = false;
      child.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true; });
      if (!skinned) continue;
      p.rigFor = child;
      if (p.tipped) {
        p.root.rotation.set(0, p.root.rotation.y, 0);
        p.tipped = false;
      }
      p.rig = buildRig(child);
      return !!p.rig;
    }
    return false;
  }

  /**
   * Steers a bailing body along the server's slide: every body gets the same horizontal nudge (so the tumble itself is
   * untouched) toward the server's speed plus a pull onto its position, eased in and capped.
   */
  private follow(p: Person, bodies: RAPIER.RigidBody[], s: PersonState, dt: number): void {
    const pelvis = bodies[0]!;
    const at = pelvis.translation();
    const v = pelvis.linvel();
    let cx = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, (s.x - at.x) * FOLLOW_GAIN));
    let cz = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, (s.z - at.z) * FOLLOW_GAIN));
    cx += p.vx - v.x;
    cz += p.vz - v.z;
    const k = 1 - Math.exp(-dt / FOLLOW_TIME);
    for (const b of bodies) {
      const bv = b.linvel();
      b.setLinvel({ x: bv.x + cx * k, y: bv.y, z: bv.z + cz * k }, true);
    }
  }

  private goLimp(p: Person, s: PersonState, impact: Impact, lying = false, launch: Launch | null = null): void {
    const rig = p.rig!;
    p.blend = null;
    // Hit by a car we can see: start at its bumper (or side), out of its body, and let the body meet it at once.
    let carNow = impact.kind !== 'car';
    if (impact.kind === 'car' && impact.car !== undefined) {
      const car = this.carList.find((c) => c.id === impact.car);
      if (car) {
        const at = contactPoint(car, s.x, s.z);
        s = { ...s, x: at.x, z: at.z };
        carNow = true;
      }
    }
    p.root.position.set(s.x, s.y, s.z);
    p.root.updateWorldMatrix(true, true);
    const poses: Pose[] = [];
    const scales: THREE.Vector3[] = [];
    for (const part of rig.parts) {
      part.bone.matrixWorld.decompose(tmp.p, tmp.q, tmp.s);
      poses.push({ p: tmp.p.clone(), q: tmp.q.clone().multiply(part.restInv) });
      scales.push(tmp.s.clone());
    }
    if (lying) {
      // Tip the standing pose onto its back about the feet (a dog onto its side), a little off the ground, and let it settle.
      const axis = rig.spec.lie === 'side' ? new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw)) : new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      const tip = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2);
      const feet = new THREE.Vector3(s.x, s.y, s.z);
      for (const pose of poses) {
        pose.p.sub(feet).applyQuaternion(tip).add(feet);
        pose.p.y += 0.16;
        pose.q.premultiply(tip);
      }
    }
    const limp: Limp = { bodies: null, scales, poses, age: lying ? 1 : 0, still: 0, asleep: 0, rootY: s.y, rootYaw: s.yaw, dirty: true, groupsOn: false, shove: !lying && !launch && impact.kind === 'none' && s.alive ? { t: 0, x: s.x, z: s.z } : null, follow: !!launch && s.alive, squash: null };
    p.limp = limp;
    this.makeRoom();
    limp.bodies = this.createBodies(rig, poses);
    cutBodies(p);
    this.spawned++;
    this.copyStatics(poses[0]!.p.x, poses[0]!.p.z);
    if (launch) {
      // Out of the door with the server's slide and a little lift: the feet catch the road and the body tumbles.
      p.vx = launch.vx;
      p.vz = launch.vz;
    }
    const inherit = lying ? { x: 0, z: 0 } : { x: p.vx, z: p.vz };
    const lift = launch ? (launch.vy ?? BAIL_LIFT) : 0;
    for (const b of limp.bodies) b.setLinvel({ x: inherit.x, y: lift, z: inherit.z }, true);
    // Out through the windscreen: the head and shoulders lead and the legs trail out of the footwell, so the body goes
    // over head first, tumbling as a real one does.
    if (launch?.eject) {
      // The whole body also turns over forward about the axis across the car (up x travel), head first.
      const speed = Math.hypot(inherit.x, inherit.z) || 1;
      const [ax, az] = [inherit.z / speed * EJECT_SPIN, -inherit.x / speed * EJECT_SPIN];
      const o = limp.bodies[0]!.translation();
      limp.bodies.forEach((b, i) => {
        const k = i >= 2 && i < 6 ? 0.82 : i >= 6 ? 1.12 : 1;
        const r = b.translation();
        const [rx, ry, rz] = [r.x - o.x, r.y - o.y, r.z - o.z];
        // v += w x r with w = (ax, 0, az).
        b.setLinvel({ x: inherit.x * k - az * ry, y: lift * (i >= 2 && i < 6 ? 0.85 : 1.05) + az * rx - ax * rz, z: inherit.z * k + ax * ry }, true);
        b.setAngvel({ x: ax, y: 0, z: az }, true);
      });
    }
    // Thrown (a driver shoved out of their car): the top of the body goes first and the feet drag, so they pitch over
    // onto the road instead of gliding along upright.
    else if (launch?.thrown) limp.bodies.forEach((b, i) => {
      const k = i >= 2 && i < 6 ? 0.45 : i >= 6 ? 1.2 : 1;
      b.setLinvel({ x: inherit.x * k, y: lift * 0.5, z: inherit.z * k }, true);
    });
    applyImpact(limp.bodies, impact, p.key);
    // Started clear of the car that hit them, it meets them now; else it's overlapping them, and starts pushing once they're clear.
    // A body out through a windscreen starts over its own car's bonnet: the car meets it only once it's clear.
    const carMeets = carNow && !launch?.eject;
    setCarContact(limp.bodies, rig, carMeets);
    limp.groupsOn = carMeets;    // Killed by a blast: gore takes limbs off (after the bodies are thrown, so the copies fly with them).
    if (impact.kind === 'blast' && !s.alive) this.onBlastDeath?.(p.key, impact, s.tick);
    // Crushed: gore first (limbs and head off the whole body), then the weight flattens what's left.
    if (impact.kind === 'crush') {
      this.onCrushDeath?.(p.key);
      limp.squash = 0;
    }
    // Killed by a fall: the blood bursts as they hit, and the body is flattened by the landing.
    if (impact.kind === 'splat') {
      this.onSplatDeath?.(p.key);
      limp.squash = 0;
    }
  }

  private restore(p: Person, cached: { poses: Pose[]; scales: THREE.Vector3[]; rootY: number; rootYaw: number; torn: string[]; squash?: boolean }): void {
    p.limp = { bodies: null, scales: cached.scales.map((s) => s.clone()), poses: cached.poses.map(clonePose), age: 1e3, still: 1e3, asleep: 0, rootY: cached.rootY, rootYaw: cached.rootYaw, dirty: true, groupsOn: true, shove: null, follow: false, squash: cached.squash ? 1e3 : null };
    this.cache.delete(p.key);
    // Whatever was cut off stays off when they come back into view.
    for (const part of cached.torn) this.cut(p, part);
  }

  private startGetUp(p: Person, s: PersonState, getUp?: GetUp): void {
    const limp = p.limp;
    if (!limp || !p.rig) return;
    // Bone world poses as they lie, to blend from.
    const from = p.rig.parts.map((part, i) => ({ p: limp.poses[i]!.p.clone(), q: limp.poses[i]!.q.clone().multiply(part.rest) }));
    const pelvis = limp.poses[0]!.p;
    const clip = getUp?.() ?? null;
    p.blend = { t: 0, from, offX: pelvis.x - s.x, offZ: pelvis.z - s.z, into: clip?.blend ?? GETUP_SECONDS, total: clip?.total ?? GETUP_SECONDS };
    // Too far to walk off smoothly (shouldn't happen with the server's slide): snap.
    if (Math.hypot(p.blend.offX, p.blend.offZ) > 4) p.blend.offX = p.blend.offZ = 0;
    this.dropBodies(p);
    p.limp = null;
    p.risen = s.down;
    p.root.rotation.set(0, s.yaw, 0);
  }

  private release(p: Person): void {
    this.dropBodies(p);
    unpose(p);
    p.limp = null;
    p.blend = null;
  }

  private dropBodies(p: Person): void {
    p.grip = null;
    const bodies = p.limp?.bodies;
    if (!bodies) return;
    for (const b of bodies) this.world.removeRigidBody(b);
    p.limp!.bodies = null;
  }

  /**
   * Tears a limb off a dead body (a shark kill): the part named (e.g. 'Lupperarm', 'Rthigh') and everything below it
   * shrink away to a stump. Returns where the limb joined (world), for the gib and the blood, or null if the body has
   * no rig, isn't dead or already lost that limb. The limb comes back when they do.
   */
  tear(key: string, part: string, out: THREE.Vector3): THREE.Vector3 | null {
    const cut = this.sever(key, part);
    return cut ? out.copy(cut.at) : null;
  }

  /**
   * Cuts a part off someone (a killing shot, a sword, a blast, a shark): it and everything below it shrink away into
   * the joint, a wound goes on the stump (`stumps`) and its bodies stop colliding. The dead only, unless `living` (the
   * infected crawl on without their legs). Null if there's no rig, or the part (or one above it) is already gone.
   */
  sever(key: string, part: string, living = false): Severed | null {
    const p = this.people.get(key);
    if (!p || (p.alive && !living)) return null;
    return this.cut(p, part);
  }

  private cut(p: Person, part: string): Severed | null {
    const rig = p.rig;
    const rigPart = rig?.parts.find((q) => q.def.name === part);
    if (!rig || !rigPart || p.torn.some((t) => t.part === part || isBelow(rig, rigPart.index, t.part))) return null;
    const bone = rigPart.bone;
    const parent = bone.parent!;
    parent.updateWorldMatrix(true, false);
    bone.updateWorldMatrix(false, false);
    const at = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
    // Out of the stump: on from the parent bone through this joint.
    const out = bone.position.clone().normalize();
    const axis = out.clone().applyQuaternion(parent.getWorldQuaternion(tmp.q)).normalize();
    let cap: THREE.Object3D | null = null;
    if (this.stumps) {
      // Rig sizes are in model units: the dog's model is scaled down, a person's isn't.
      cap = this.stumps(stumpRadius(part, rigPart.def.radius * rig.model.getWorldScale(tmp.s2).x), part);
      // At the joint; the neck's a little lower down it, so the wound plugs the collar rather than floating above it.
      cap.position.copy(bone.position).multiplyScalar(part === 'head' ? 0.65 : 1);
      cap.quaternion.setFromUnitVectors(tmp.v.set(0, 1, 0), out);
      cap.scale.multiplyScalar(1 / Math.max(1e-6, parent.getWorldScale(tmp.s).x));
      parent.add(cap);
    }
    p.torn.push({ part, bone, scale: bone.scale.clone(), cap });
    bone.scale.setScalar(0.001);
    bone.updateMatrixWorld(true);
    cutBodies(p);
    return { at, axis, cap };
  }

  /** Whether someone drawn is alive (null if they aren't drawn). */
  aliveOf(key: string): boolean | null {
    const p = this.people.get(key);
    return p ? p.alive : null;
  }

  /** Where the wounds on someone's stumps are now (world), one per part cut off. */
  stumpsOf(key: string): { part: string; at: THREE.Vector3 }[] {
    const p = this.people.get(key);
    if (!p) return [];
    return p.torn.filter((t) => t.cap).map((t) => ({ part: t.part, at: t.cap!.getWorldPosition(new THREE.Vector3()) }));
  }

  /** The parts cut off someone, by name. */
  severed(key: string): string[] {
    return this.people.get(key)?.torn.map((t) => t.part) ?? [];
  }

  /** The loaded rig of someone drawn (its model and parts), for gore to copy a limb from. */
  rigOf(key: string): Rig | null {
    return this.people.get(key)?.rig ?? null;
  }

  /** Whether someone drawn is dead and lying limp. */
  isLimpDead(key: string): boolean {
    const p = this.people.get(key);
    return !!p && !p.alive && !!p.limp;
  }

  /**
   * The first part of a dead body a round passed through on its way from `from` to `to` (a shot nobody was the
   * target of: the server only traces the living), or null. Parts already cut off don't count.
   */
  traceDead(from: readonly number[], to: readonly number[]): { key: string; part: string; at: THREE.Vector3 } | null {
    const a = new THREE.Vector3(from[0], from[1], from[2]);
    const b = new THREE.Vector3(to[0], to[1], to[2]);
    let best: { key: string; part: string; t: number } | null = null;
    for (const p of this.people.values()) {
      if (p.alive || !p.limp || !p.rig) continue;
      const pelvis = p.limp.poses[0]!.p;
      if (segmentPointDistance(a, b, pelvis) > 1.6) continue;
      const k = p.rig.model.getWorldScale(tmp.s).x;
      for (const part of p.rig.parts) {
        if (p.torn.some((t) => t.part === part.def.name || isBelow(p.rig!, part.index, t.part))) continue;
        const pose = p.limp.poses[part.index]!;
        const c = part.capsule;
        const centre = c.center.clone().multiplyScalar(k).applyQuaternion(pose.q).add(pose.p);
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(c.rotation).applyQuaternion(pose.q);
        const e0 = centre.clone().addScaledVector(dir, -c.halfHeight * k);
        const e1 = centre.clone().addScaledVector(dir, c.halfHeight * k);
        const hit = segmentSegment(a, b, e0, e1);
        const reach = c.radius * k + 0.04;
        if (hit.distance > reach) continue;
        // Where the round went in, not where it passed closest.
        const entry = hit.s - Math.sqrt(reach * reach - hit.distance * hit.distance) / Math.max(1e-6, a.distanceTo(b));
        if (!best || entry < best.t) best = { key: p.key, part: part.def.name, t: entry };
      }
    }
    return best ? { key: best.key, part: best.part, at: a.clone().lerp(b, Math.max(0, best.t)) } : null;
  }

  /**
   * Something has hold of a limp body and pulls it to `at` (world), each frame until released
   * with null: a shark's jaws dragging a swimmer under. Wakes a frozen body.
   */
  hold(key: string, at: THREE.Vector3 | null): void {
    const p = this.people.get(key);
    if (!p) return;
    if (!at || !p.limp) {
      p.hold = null;
      return;
    }
    if (!p.hold) {
      if (!this.thaw(p)) return;
      loosen(p.limp.bodies!);
      p.hold = { from: at.clone(), to: at.clone() };
    } else p.hold.to.copy(at);
  }

  /**
   * Jaws have hold of a limp body (an alligator's death roll): its pelvis is pinned in them, crosswise, and turns with
   * them, `jaws` being their world matrix this frame (+Z back along the animal, +Y up out of its back); the rest of the
   * body swings round it on its joints. Null lets go: the pelvis is free again, flung on with the speed it had. Wakes a
   * frozen body; does nothing until the body is limp (the server's knockdown arrives with the bite).
   */
  grip(key: string, jaws: THREE.Matrix4 | null): void {
    const p = this.people.get(key);
    if (!p) return;
    if (!jaws) {
      if (p.grip) this.letGo(p);
      return;
    }
    if (p.grip) {
      p.grip.to.copy(jaws);
      return;
    }
    if (!p.limp || !this.thaw(p)) return;
    loosen(p.limp.bodies!);
    const pelvis = p.limp.bodies![0]!;
    const t = pelvis.translation();
    const r = pelvis.rotation();
    p.grip = { from: jaws.clone(), to: jaws.clone(), rel: null, start: { p: new THREE.Vector3(t.x, t.y, t.z), q: new THREE.Quaternion(r.x, r.y, r.z, r.w) }, age: 0, last: new THREE.Vector3(t.x, t.y, t.z), velocity: new THREE.Vector3() };
    pelvis.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  }

  /** Whether `key`'s body is in jaws now. */
  gripped(key: string): boolean {
    return !!this.people.get(key)?.grip;
  }

  private letGo(p: Person): void {
    const g = p.grip!;
    p.grip = null;
    const pelvis = p.limp?.bodies?.[0];
    if (!pelvis) return;
    pelvis.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    pelvis.setLinvel({ x: g.velocity.x, y: g.velocity.y, z: g.velocity.z }, true);
  }

  /**
   * One step of a gripped pelvis: where it sits in the jaws is worked out once (crosswise, the spine out to the side it
   * was nearest, belly up or down as it lay), then it rides the jaws stepped between last frame's and this one's.
   */
  private pin(p: Person, g: Grip, a: number, since: number): void {
    const bodies = p.limp!.bodies!;
    const pelvis = bodies[0]!;
    const jaws = lerpMatrix(g.from, g.to, a, tmp.m);
    g.rel ??= gripFrame(bodies, jaws);
    const at = tmp.inv.multiplyMatrices(jaws, g.rel);
    at.decompose(tmp.p, tmp.q, tmp.s);
    const ease = Math.min(1, (g.age + since) / GRIP_EASE);
    if (ease < 1) {
      tmp.p.lerpVectors(g.start.p, tmp.p, ease * ease);
      tmp.q.slerpQuaternions(g.start.q, tmp.q2.copy(tmp.q), ease * ease);
    }
    g.velocity.subVectors(tmp.p, g.last).divideScalar(RAGDOLL_STEP);
    g.last.copy(tmp.p);
    // Swung in (and for one step after, so nothing is left spinning on at the swing's speed), the trunk goes round with
    // the hips as a spine would. Left to its joints, a pelvis yanked through a quarter turn in GRIP_EASE bends them far
    // past their limits, and joint friction holds the chest standing up out of the water for a second before it lies down.
    if (g.age + since < GRIP_EASE + RAGDOLL_STEP * 2.5) carry(bodies, p.rig!, tmp.p, tmp.q);
    pelvis.setNextKinematicTranslation({ x: tmp.p.x, y: tmp.p.y, z: tmp.p.z });
    pelvis.setNextKinematicRotation({ x: tmp.q.x, y: tmp.q.y, z: tmp.q.z, w: tmp.q.w });
  }

  /** Gives a frozen body its bodies back (it was shot or caught in a blast). False if it can't move. */
  private thaw(p: Person): boolean {
    const limp = p.limp;
    if (!limp || !p.rig) return false;
    if (limp.bodies) return true;
    this.makeRoom();
    limp.bodies = this.createBodies(p.rig, limp.poses);
    cutBodies(p);
    limp.groupsOn = true;
    this.copyStatics(limp.poses[0]!.p.x, limp.poses[0]!.p.z);
    return true;
  }

  /** Freezes the oldest simulating bodies to stay within the budget. */
  private makeRoom(): void {
    const active = [...this.people.values()].filter((p) => p.limp?.bodies).sort((a, b) => b.limp!.age - a.limp!.age);
    while (active.length >= this.maxActive) this.dropBodies(active.shift()!);
  }

  private createBodies(rig: Rig, poses: Pose[]): RAPIER.RigidBody[] {
    // Rig shapes are in model units; the bones' own scale (Rocketbox armatures are in centimetres) doesn't apply.
    const k = rig.model.getWorldScale(tmp.s).x;
    const bodies: RAPIER.RigidBody[] = [];
    for (const part of rig.parts) {
      const pose = poses[part.index]!;
      const torso = part.def.kind === 'torso';
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pose.p.x, pose.p.y, pose.p.z)
          .setRotation(pose.q)
          .setLinearDamping(0.05)
          .setAngularDamping(1.2)
          .setCcdEnabled(torso),
      );
      const c = part.capsule;
      const footMass = part.foot ? part.def.mass * 0.25 : 0;
      this.world.createCollider(
        RAPIER.ColliderDesc.capsule(c.halfHeight * k, c.radius * k)
          .setTranslation(c.center.x * k, c.center.y * k, c.center.z * k)
          .setRotation(c.rotation)
          .setMass(part.def.mass - footMass)
          .setFriction(0.9)
          .setRestitution(0.02)
          .setCollisionGroups(groups(part.def.kind)),
        body,
      );
      if (part.foot) {
        const f = part.foot;
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(f.half.x * k, f.half.y * k, f.half.z * k)
            .setTranslation(f.center.x * k, f.center.y * k, f.center.z * k)
            .setMass(footMass)
            .setFriction(0.9)
            .setCollisionGroups(groups(part.def.kind)),
          body,
        );
      }
      bodies.push(body);
      if (part.parent < 0) continue;
      const parent = bodies[part.parent]!;
      const pp = poses[part.parent]!;
      // The joint sits at this part's bone origin, wherever the pose put it relative to the parent.
      const anchor = pose.p.clone().sub(pp.p).applyQuaternion(pp.q.clone().invert());
      const joint = part.def.joint!;
      const zero = { x: 0, y: 0, z: 0 };
      if (joint.kind === 'hinge') {
        // The hinge's free axis is its frame's X, laid along `axis`; it bends one way only.
        const j = this.world.createImpulseJoint(RAPIER.JointData.revolute(anchor, zero, part.axis!), parent, body, true);
        j.setContactsEnabled(false);
        const raw = (j as unknown as RawJoints).rawSet;
        raw.jointSetLimits(j.handle, RAPIER.JointAxis.AngX, 0, joint.max);
        raw.jointConfigureMotorVelocity(j.handle, RAPIER.JointAxis.AngX, 0, JOINT_FRICTION);
      } else {
        const j = this.world.createImpulseJoint(RAPIER.JointData.spherical(anchor, zero), parent, body, true);
        j.setContactsEnabled(false);
        const raw = (j as unknown as RawJoints).rawSet;
        joint.limits.forEach(([lo, hi], i) => {
          const axis = RAPIER.JointAxis.AngX + i;
          raw.jointSetLimits(j.handle, axis, lo, hi);
          raw.jointConfigureMotorVelocity(j.handle, axis, 0, JOINT_FRICTION);
        });
      }
    }
    return bodies;
  }

  /** Copies the simulation's static colliders around a point into this world (once each). */
  private copyStatics(x: number, z: number): void {
    this.source.forEachStaticNear(x, 6, z, STATIC_HALF, 8, STATIC_HALF, (c) => {
      if (this.statics.has(c.handle)) return;
      const desc = new RAPIER.ColliderDesc(c.shape).setTranslation(c.translation().x, c.translation().y, c.translation().z).setRotation(c.rotation()).setFriction(0.9).setCollisionGroups((GROUP.world << 16) | 0xfffc);
      this.statics.set(c.handle, this.world.createCollider(desc));
    });
  }

  /** Drops copies of colliders the simulation removed (fallen wall chunks) and copies in new ones near the bodies. */
  private refreshStatics(active: Person[]): void {
    for (const [handle, copy] of this.statics) {
      if (this.source.hasCollider(handle)) continue;
      this.world.removeCollider(copy, true);
      this.statics.delete(handle);
    }
    for (const p of active) this.copyStatics(p.limp!.poses[0]!.p.x, p.limp!.poses[0]!.p.z);
  }

  private syncCars(active: Person[]): void {
    const near = new Set<number>();
    for (const c of this.carList) {
      if (!active.some((p) => Math.hypot(p.limp!.poses[0]!.p.x - c.x, p.limp!.poses[0]!.p.z - c.z) < CAR_RANGE)) continue;
      near.add(c.id);
      const known = this.cars.get(c.id);
      if (known) {
        // A jump (respawn, teleport) moves the box without sweeping bodies along.
        if (Math.hypot(known.from.x - c.x, known.from.z - c.z) > 4) {
          known.body.setTranslation({ x: c.x, y: 0, z: c.z }, true);
          known.body.setRotation(yawQuat(c.yaw), true);
          known.from = { ...c };
        }
        known.to = { ...c };
        continue;
      }
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, 0, c.z).setRotation(yawQuat(c.yaw)));
      const g = (GROUP.car << 16) | GROUP.torso | GROUP.arm | GROUP.leg;
      // Body below the beltline, its floor high enough for a body lying in the road to pass under between the wheels,
      // then the low cabin (a supercar is about 1.2 m tall).
      this.world.createCollider(slick(RAPIER.ColliderDesc.cuboid(CHEETAH.halfWidth, CAR_FLOOR_HALF, CHEETAH.halfLength).setTranslation(0, CAR_FLOOR + CAR_FLOOR_HALF, 0).setCollisionGroups(g)), body);
      // The four wheels: these ride up onto a body and shove and roll it as they go (axles along the car, across X).
      for (const along of CHEETAH.axles) {
        for (const side of [-1, 1]) {
          this.world.createCollider(
            RAPIER.ColliderDesc.cylinder(WHEEL_HALF_WIDTH, WHEEL_RADIUS).setTranslation(side * (CHEETAH.track / 2), WHEEL_RADIUS, along).setRotation(AXLE_ACROSS).setCollisionGroups(g).setFriction(0.9),
            body,
          );
        }
      }
      this.world.createCollider(slick(RAPIER.ColliderDesc.cuboid(CHEETAH.halfWidth * 0.75, 0.15, CHEETAH.halfLength * 0.42).setTranslation(0, 1.05, 0.25).setCollisionGroups(g)), body);
      // The windscreen, raked back from the bonnet to the roof: a body carried up the bonnet rides up it and over the
      // roof, rather than stopping against the cabin's front.
      this.world.createCollider(slick(RAPIER.ColliderDesc.cuboid(CHEETAH.halfWidth * 0.75, WINDSCREEN.thick, WINDSCREEN.half).setTranslation(0, WINDSCREEN.y, WINDSCREEN.z).setRotation(WINDSCREEN.q).setCollisionGroups(g)), body);
      this.cars.set(c.id, { body, from: { ...c }, to: { ...c } });
    }
    for (const [id, c] of this.cars) {
      if (near.has(id)) continue;
      this.world.removeRigidBody(c.body);
      this.cars.delete(id);
    }
  }

  /**
   * Wheels over the lying: a body that froze where it fell wakes when a car is on it (so the wheels can shove it), and
   * each axle that rolls over one is reported, front then rear, for the thump.
   */
  private underCars(): void {
    const lying: Person[] = [];
    for (const p of this.people.values()) if (p.limp && p.mode === 'limp') lying.push(p);
    if (lying.length) {
      for (const c of this.carList) {
        const pace = Math.abs(c.speed);
        const was = this.carsBefore.get(c.id);
        if (pace < BODY_BUMP_MIN_SPEED || !was) continue;
        for (const p of lying) {
          const at = p.limp!.poses[0]!.p;
          if (Math.abs(at.x - c.x) > CHEETAH.halfLength + 2 || Math.abs(at.z - c.z) > CHEETAH.halfLength + 2) continue;
          if (carDistance(c, at.x, at.z) < 0.6 && !p.limp!.bodies && this.thaw(p)) {
            loosen(p.limp!.bodies!);
            p.limp!.still = 0;
            p.limp!.asleep = 0;
          }
          const hit = axlesCrossed(was.x, was.z, was.yaw, c.x, c.z, c.yaw, at.x, at.z);
          if (hit.axles & Axle.Front) this.onRunOver?.(c.id, at.x, at.z, pace, Axle.Front);
          if (hit.axles & Axle.Rear) this.onRunOver?.(c.id, at.x, at.z, pace, Axle.Rear);
        }
      }
    }
    this.carsBefore.clear();
    for (const c of this.carList) this.carsBefore.set(c.id, { x: c.x, z: c.z, yaw: c.yaw, speed: c.speed });
  }

  private clearCars(): void {
    for (const c of this.cars.values()) this.world.removeRigidBody(c.body);
    this.cars.clear();
  }
}

function personId(p: Person): number {
  return Number(p.key.slice(1));
}

function clonePose(p: Pose): Pose {
  return { p: p.p.clone(), q: p.q.clone() };
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/**
 * Once down, a body thickens up so the last small wobbles die out. True once it's nearly still:
 * stacked joint limits and ground contacts otherwise creep for ever, so it's frozen then rather
 * than left for Rapier to put to sleep. A shot or a blast thaws it again.
 */
function settle(bodies: RAPIER.RigidBody[], age: number): boolean {
  if (age < SETTLE_AFTER) return false;
  const k = Math.min(1, (age - SETTLE_AFTER) / 1);
  let fastest = 0;
  for (const b of bodies) {
    if (b.isSleeping()) continue;
    b.setLinearDamping(0.05 + 2.5 * k);
    b.setAngularDamping(1.2 + 5 * k);
    const v = b.linvel();
    const w = b.angvel();
    fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z) * 0.15);
  }
  return k >= 1 && fastest < 0.12;
}

/** A body that was woken (by a car or a blast) after settling goes back to loose damping. */
function loosen(bodies: RAPIER.RigidBody[]): void {
  for (const b of bodies) {
    b.setLinearDamping(0.05);
    b.setAngularDamping(1.2);
  }
}

/** Parts of bodies last seen above the surface, to tell when one goes in (a part can only splash once per fall). */
const dry = new WeakSet<RAPIER.RigidBody>();
/** A fall into the water this fast (m/s) or slower is a wade, not a splash. */
const SPLASH_SPEED = 2;

/**
 * Buoyancy and drag on every part under the surface: impulses for one step of `dt`. Returns the body's entry if any
 * part went in this step hard enough to splash (the summed weight of those parts, the fastest fall, where).
 */
function water(bodies: RAPIER.RigidBody[], dt: number): { x: number; z: number; mass: number; speed: number } | null {
  const drag = 1 - Math.exp(-WATER_DRAG * dt);
  const spin = 1 - Math.exp(-WATER_SPIN_DRAG * dt);
  let fell: { x: number; z: number; mass: number; speed: number } | null = null;
  for (const b of bodies) {
    const t = b.translation();
    if (t.y > WATER_LEVEL + 0.1) {
      dry.add(b);
      continue;
    }
    if (dry.delete(b) && b.linvel().y < -SPLASH_SPEED) {
      const v = b.linvel();
      fell = fell ? { x: fell.x, z: fell.z, mass: fell.mass + b.mass(), speed: Math.max(fell.speed, -v.y) } : { x: t.x, z: t.z, mass: b.mass(), speed: -v.y };
    }
    // How far under (0 at the surface, 1 a few centimetres down): a part breaks the surface gradually.
    const f = Math.max(0, Math.min(1, (WATER_LEVEL + 0.08 - t.y) / 0.16));
    if (f === 0) continue;
    const m = b.mass();
    const v = b.linvel();
    b.applyImpulse({ x: -v.x * m * f * drag, y: f * m * 9.81 * BUOYANCY * dt - v.y * m * f * drag, z: -v.z * m * f * drag }, true);
    const w = b.angvel();
    const k = 1 - f * spin;
    b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
  }
  return fell;
}

/** The holder's pull on the pelvis, its target eased from last frame's to this frame's over the frame's steps. */
const gripTmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), up: new THREE.Vector3(), left: new THREE.Vector3(), fwd: new THREE.Vector3(), now: new THREE.Matrix4(), want: new THREE.Matrix4(), jawQ: new THREE.Quaternion() };

/** Matrix `a` to `b` by `t` (positions lerped, rotations slerped), into `out`. */
function lerpMatrix(a: THREE.Matrix4, b: THREE.Matrix4, t: number, out: THREE.Matrix4): THREE.Matrix4 {
  const { a: pa, b: pb, q, s } = gripTmp;
  const qb = gripTmp.jawQ;
  a.decompose(pa, q, s);
  b.decompose(pb, qb, s);
  return out.compose(pa.lerp(pb, t), q.slerp(qb, t), s.set(1, 1, 1));
}

/**
 * Where a pelvis sits in jaws (`jaws` their world matrix): crosswise in them, the spine running out to the side the body
 * lies nearest and the belly facing up or down (whichever it's nearer to now), the waist between the teeth. Bodies are
 * the rig's (rig.ts PARTS: pelvis 0, thighs 2 and 4, chest 6). Returns the pelvis's matrix in the jaws' frame.
 */
export function gripFrame(bodies: readonly RAPIER.RigidBody[], jaws: THREE.Matrix4): THREE.Matrix4 {
  const { a, b, q, s, up, left, fwd, now, want, jawQ } = gripTmp;
  const v = (body: RAPIER.RigidBody, out: THREE.Vector3): THREE.Vector3 => {
    const t = body.translation();
    return out.set(t.x, t.y, t.z);
  };
  const pelvis = bodies[0]!;
  const at = v(pelvis, new THREE.Vector3());
  // The body's own frame now: up the spine, across the hips to its left, and out of the belly.
  up.subVectors(v(bodies[6]!, a), at).normalize();
  left.subVectors(v(bodies[2]!, a), v(bodies[4]!, b));
  left.addScaledVector(up, -left.dot(up)).normalize();
  fwd.crossVectors(left, up);
  now.makeBasis(left, up, fwd);
  // The jaws' frame: right (+X), up (+Y), back along the animal (+Z).
  jaws.decompose(a, jawQ, s);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jawQ);
  const jawUp = new THREE.Vector3(0, 1, 0).applyQuaternion(jawQ);
  const side = up.dot(right) >= 0 ? 1 : -1;
  const belly = fwd.dot(jawUp) >= 0 ? 1 : -1;
  const upT = right.multiplyScalar(side);
  const fwdT = jawUp.multiplyScalar(belly);
  const leftT = new THREE.Vector3().crossVectors(upT, fwdT);
  want.makeBasis(leftT, upT, fwdT);
  // Turned from how it lies now to that: the pelvis's own rotation carried along.
  const r = q.setFromRotationMatrix(want.multiply(now.transpose()));
  const pr = pelvis.rotation();
  const pelvisQ = new THREE.Quaternion(pr.x, pr.y, pr.z, pr.w).premultiply(r);
  const place = a.clone().addScaledVector(upT, -GRIP_WAIST);
  const world = new THREE.Matrix4().compose(place, pelvisQ, s.set(1, 1, 1));
  return new THREE.Matrix4().copy(jaws).invert().multiply(world);
}

/**
 * Sets the trunk's parts (abdomen, chest, head) moving as if welded to the pelvis while it steps to `to`/`toQ`: the
 * pelvis's linear and angular velocity for that step, each part's velocity the rigid motion at its own position.
 */
function carry(bodies: readonly RAPIER.RigidBody[], rig: Rig, to: THREE.Vector3, toQ: THREE.Quaternion): void {
  const pelvis = bodies[0]!;
  const t = pelvis.translation();
  const r = pelvis.rotation();
  const { a: v, b: w, q } = carryTmp;
  v.set(to.x - t.x, to.y - t.y, to.z - t.z).divideScalar(RAGDOLL_STEP);
  // The step's turn as an angular velocity (the short way round).
  q.set(r.x, r.y, r.z, r.w).invert().premultiply(toQ);
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const half = Math.acos(Math.min(1, q.w));
  const sin = Math.sin(half);
  if (sin > 1e-6) w.set(q.x, q.y, q.z).multiplyScalar((2 * half) / sin / RAGDOLL_STEP);
  else w.set(0, 0, 0);
  for (let i = 1; i < bodies.length; i++) {
    if (rig.parts[i]?.def.kind === 'leg') continue;
    const b = bodies[i]!;
    const bt = b.translation();
    const arm = carryTmp.c.set(bt.x - t.x, bt.y - t.y, bt.z - t.z).cross(w).negate();
    b.setLinvel({ x: v.x + arm.x, y: v.y + arm.y, z: v.z + arm.z }, true);
    b.setAngvel({ x: w.x, y: w.y, z: w.z }, true);
  }
}
const carryTmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion() };

function pull(pelvis: RAPIER.RigidBody, hold: { from: THREE.Vector3; to: THREE.Vector3 }, a: number, dt: number): void {
  const t = pelvis.translation();
  const v = pelvis.linvel();
  const tx = hold.from.x + (hold.to.x - hold.from.x) * a;
  const ty = hold.from.y + (hold.to.y - hold.from.y) * a;
  const tz = hold.from.z + (hold.to.z - hold.from.z) * a;
  const max = HOLD_MASS * 60 * dt;
  let ix = (HOLD_STIFFNESS * (tx - t.x) - HOLD_DAMPING * v.x) * HOLD_MASS * dt;
  let iy = (HOLD_STIFFNESS * (ty - t.y) - HOLD_DAMPING * v.y) * HOLD_MASS * dt;
  let iz = (HOLD_STIFFNESS * (tz - t.z) - HOLD_DAMPING * v.z) * HOLD_MASS * dt;
  const n = Math.hypot(ix, iy, iz);
  if (n > max) {
    ix *= max / n;
    iy *= max / n;
    iz *= max / n;
  }
  pelvis.applyImpulse({ x: ix, y: iy, z: iz }, true);
}

function readPoses(bodies: RAPIER.RigidBody[], poses: Pose[]): void {
  bodies.forEach((b, i) => {
    const t = b.translation();
    const r = b.rotation();
    poses[i]!.p.set(t.x, t.y, t.z);
    poses[i]!.q.set(r.x, r.y, r.z, r.w);
  });
}

function nearestBody(bodies: RAPIER.RigidBody[], x: number, y: number, z: number): RAPIER.RigidBody {
  let best = bodies[0]!;
  let d = Infinity;
  for (const b of bodies) {
    const t = b.translation();
    const e = (t.x - x) ** 2 + (t.y - y) ** 2 + (t.z - z) ** 2;
    if (e < d) {
      d = e;
      best = b;
    }
  }
  return best;
}

/** A car part bodies slide on: low friction, and the lower of the two in contact (a body's own grip doesn't hold it there). */
function slick(desc: RAPIER.ColliderDesc): RAPIER.ColliderDesc {
  return desc.setFriction(CAR_FRICTION).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
}

function setCarContact(bodies: RAPIER.RigidBody[], rig: Rig, on: boolean): void {
  bodies.forEach((b, i) => {
    const kind = rig.parts[i]!.def.kind;
    const g = groups(kind);
    for (let c = 0; c < b.numColliders(); c++) b.collider(c).setCollisionGroups(on ? g : g & ~GROUP.car);
  });
}

/** Velocity changes for a body going down. Parts are in rig order: pelvis, abdomen, legs, chest, head, arms. */
export function applyImpact(bodies: RAPIER.RigidBody[], impact: Impact, key: string): void {
  if (impact.kind === 'none') return;
  const r = hash(key);
  const push = (b: RAPIER.RigidBody, x: number, y: number, z: number): void => {
    const v = b.linvel();
    b.setLinvel({ x: v.x + x, y: v.y + y, z: v.z + z }, true);
  };
  if (impact.kind === 'blast') {
    const pelvis = bodies[0]!.translation();
    let dx = pelvis.x - impact.x;
    let dz = pelvis.z - impact.z;
    const n = Math.hypot(dx, dz) || 1;
    dx /= n;
    dz /= n;
    const speed = 2.5 + 9.5 * impact.strength * impact.strength;
    const up = 0.75 + 0.3 * r;
    const len = Math.hypot(1, up);
    bodies.forEach((b, i) => {
      // The top of the body takes a bit more, so they go over backwards rather than sliding.
      const k = i >= 6 ? 1.12 : 1;
      push(b, (dx / len) * speed * k, (up / len) * speed * k, (dz / len) * speed * k);
    });
    // Tumble about the axis across the blast direction.
    const spin = 3 * impact.strength * (0.7 + 0.6 * r);
    for (const b of bodies) {
      const w = b.angvel();
      b.setAngvel({ x: w.x - dz * spin, y: w.y + (r - 0.5) * 2, z: w.z + dx * spin }, true);
    }
    return;
  }
  if (impact.kind === 'crush' || impact.kind === 'splat') {
    // Driven straight down by the weight: the legs fold under, the top of the body is slammed to the ground, arms flung out.
    bodies.forEach((b, i) => {
      const a = (hash(key + i) - 0.5) * Math.PI * 2;
      const out = i >= 6 ? 1.6 : 0.6;
      push(b, Math.cos(a) * out, i >= 6 ? -9 : -5, Math.sin(a) * out);
      const w = b.angvel();
      b.setAngvel({ x: w.x + (hash(key + 'x' + i) - 0.5) * 8, y: w.y, z: w.z + (hash(key + 'z' + i) - 0.5) * 8 }, true);
    });
    return;
  }
  if (impact.kind === 'car') {
    const speed = Math.hypot(impact.vx, impact.vz);
    bodies.forEach((b, i) => {
      // Legs take the bumper's speed; the upper body lags and lifts, so it folds onto the bonnet.
      const leg = i >= 2 && i < 6;
      const k = leg ? 1 : i < 2 ? 0.85 : 0.55;
      const up = leg ? 0.1 : i < 2 ? 0.25 : 0.32;
      push(b, impact.vx * k, speed * up, impact.vz * k);
    });
    return;
  }
  // Shot: the whole body goes the way the round (or the shell's pellets) went, the top more than the feet so it goes
  // over backwards, and the part hit (the head, on a head shot) snaps back on its own.
  const force = shotPush(impact.pellets ?? 1, impact.range ?? 10, impact.head);
  const hit = impact.head ? bodies[7]! : nearestBody(bodies, impact.x, impact.y, impact.z);
  const h = Math.hypot(impact.dx, impact.dz) || 1;
  const fx = impact.dx / h;
  const fz = impact.dz / h;
  bodies.forEach((b, i) => {
    const leg = i >= 2 && i < 6;
    const k = force.whole * (leg ? 0.75 : i >= 6 ? 1.15 : 1);
    // A head shot snaps the head back and the chest with it (the head may be blown off the moment they go down).
    const extra = b === hit ? force.local : impact.head && i === 6 ? force.local * 0.5 : 0;
    push(b, fx * (k + extra), force.up + impact.dy * extra * 0.5, fz * (k + extra));
    const w = b.angvel();
    b.setAngvel({ x: w.x + fz * force.spin, y: w.y + (r - 0.5) * 0.6, z: w.z - fx * force.spin }, true);
  });
}

/** Undoes what lying down did to the model: the flattening, the tip-over and the pelvis bone moved to where the body lay. */
function unpose(p: Person): void {
  p.root.scale.set(1, 1, 1);
  p.root.rotation.set(0, p.root.rotation.y, 0);
  if (p.rig) p.rig.parts[0]!.bone.position.copy(p.rig.parts[0]!.local);
}

/** Puts back any torn-off limbs. */
function mend(p: Person): void {
  for (const t of p.torn) {
    t.bone.scale.copy(t.scale);
    t.cap?.removeFromParent();
  }
  p.torn.length = 0;
}

/** Whether part `index` hangs below the part named `above` (or is it). */
function isBelow(rig: Rig, index: number, above: string): boolean {
  for (let i = index; i >= 0; i = rig.parts[i]!.parent) if (rig.parts[i]!.def.name === above) return true;
  return false;
}

/** Cut-off parts' bodies stop taking part: nothing drawn is there to collide. */
function cutBodies(p: Person): void {
  const bodies = p.limp?.bodies;
  if (!bodies || !p.rig || !p.torn.length) return;
  for (const part of p.rig.parts) {
    if (p.torn.some((t) => isBelow(p.rig!, part.index, t.part)) && bodies[part.index]!.isEnabled()) bodies[part.index]!.setEnabled(false);
  }
}

function segmentPointDistance(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3): number {
  const ab = tmp.w.subVectors(b, a);
  const t = Math.max(0, Math.min(1, tmp.v.subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return tmp.v.copy(a).addScaledVector(ab, t).distanceTo(p);
}

/** Closest approach of segments a0-a1 and b0-b1: the distance, and how far along the first (0..1). */
export function segmentSegment(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3): { distance: number; s: number } {
  const d1 = a1.clone().sub(a0);
  const d2 = b1.clone().sub(b0);
  const r = a0.clone().sub(b0);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s: number;
  let t: number;
  if (a < 1e-9 && e < 1e-9) return { distance: r.length(), s: 0 };
  if (a < 1e-9) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1.dot(r);
    if (e < 1e-9) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom > 1e-9 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  const pa = a0.clone().addScaledVector(d1, s);
  const pb = b0.clone().addScaledVector(d2, t);
  return { distance: pa.distanceTo(pb), s };
}

/** Writes body poses into the bones (parents first), with the root already placed. */
function writeBones(rig: Rig, root: THREE.Object3D, poses: Pose[], scales: THREE.Vector3[], placeRoot: boolean): void {
  if (placeRoot) root.updateWorldMatrix(true, false);
  for (const part of rig.parts) {
    const pose = poses[part.index]!;
    tmp.q.copy(pose.q).multiply(part.rest);
    setBoneWorld(part.bone, part.parent < 0 ? pose.p : null, tmp.q, scales[part.index]!);
  }
}

/**
 * Sets a bone's world rotation, and its position too for the root of the chain (the pelvis). The
 * other bones keep their local offsets and scale, so the skeleton never stretches with joint drift
 * and the clips (which only rotate them) find it as they left it.
 */
function setBoneWorld(bone: THREE.Bone, p: THREE.Vector3 | null, q: THREE.Quaternion, s: THREE.Vector3): void {
  const parent = bone.parent!;
  parent.updateWorldMatrix(true, false);
  tmp.m.compose(p ?? tmp.w.setFromMatrixPosition(bone.matrixWorld), q, s);
  tmp.inv.copy(parent.matrixWorld).invert();
  tmp.m.premultiply(tmp.inv);
  tmp.m.decompose(tmp.v, bone.quaternion, tmp.s2);
  if (p) bone.position.copy(tmp.v);
  bone.updateWorldMatrix(false, false);
}
