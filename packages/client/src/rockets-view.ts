import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RocketSound } from './audio/rockets';
import { BOOST_TICKS, isAirMissile, isLandMissile, isTorpedo, WATER_LEVEL, aimHeight, aimRay, ballisticVelocity, isBallistic, isHimarsRocket, isMortar, isNavalShell, mk45Muzzle, ROCKET_START, RocketKind, rocketAt, rocketDirection, rocketSpeed, tankMuzzle, TICK_DT, type Rocket, type VehicleState } from '@game/shared';
import type { Effects } from './fx';
import { missileIncoming } from './lock-hud';
import { TorpedoWakes, type TorpedoRun } from './torpedo-wake';
import { STINGER_LENGTH, STINGER_MISSILE_TAIL } from './weapons';

/** How long our own predicted rocket waits for the server's (s) before it's taken as never fired. */
const PREDICT_WAIT = 0.6;
/** Where the tube's back end is behind the muzzle (m), for the backblast. */
const TUBE_LENGTH = 0.95;
/** The Stinger's backblast leaves its rear end, over the shoulder, the whole 1.52 m tube behind the muzzle (its front end). */
const tubeBehind = (kind: number | undefined): number => (kind === RocketKind.Stinger ? STINGER_LENGTH : TUBE_LENGTH);
/** The warhead's middle along the launcher model's bore (z), and its length (m); the motor behind it. */
const WARHEAD_Z = -0.45;
const WARHEAD_LENGTH = 0.42;
const MOTOR_LENGTH = 0.4;

interface Flying {
  rocket: Rocket;
  mesh: THREE.Object3D;
  /** Where it was drawn last frame, for the smoke between, and at which tick. */
  last: { x: number; y: number; z: number } | null;
  lastTick?: number;
  /** A homing missile's launch moves up each tick it turns: set when a new one arrives, so the draw blends across. */
  rebased?: boolean;
  /** What's left of the jump between where it was drawn and where the new launch puts it (m), fading out. */
  offset?: { x: number; y: number; z: number };
  /** The tick it was first seen at (a steered missile's launch moves up, so its own tick doesn't say how long it has flown). */
  born?: number;
}

/** Where the Stinger missile's tail sits behind the rocket's point (m), by the motor flame (fx.rocketTrail). */
const MISSILE_TAIL = 0.3;

/** How quickly a homing missile's drawn position settles onto a new launch (s). */
const REBASE_BLEND = 0.08;

/** A torpedo's splash going in: a 276 kg Mk 54 dropped 7.6 m from its tube, a column of white water a few metres high. */
const TORPEDO_SPLASH = 0.9;

/** How long a HIMARS rocket's motor burns (s): its bright flame and thick trail; after that it coasts on its arc. */
const HIMARS_BURN = 2.2;

/**
 * Rockets in the air (shared rockets.ts), drawn where their launch puts them at the server's present tick, each a
 * warhead off the launcher model with a motor flame and a smoke trail. Ours shows the moment we fire (a predicted
 * rocket along the same aim the server uses), and the server's takes over its mesh and trail when it arrives.
 * A tank's shell (kind Shell) is a dark slug with a tracer and no smoke; it leaves the muzzle with the cannon's blast.
 */
export class RocketsView {
  readonly group = new THREE.Group();
  private flying = new Map<number, Flying>();
  private predicted: (Flying & { age: number }) | null = null;
  private seen = new Set<number>();
  /** Where HIMARS rockets went out of the server's list in the last sync (they burst there: the blast is in the same snapshot). */
  readonly landed: { x: number; y: number; z: number }[] = [];
  /** Torpedoes that went off since the last sync (where each was last drawn), for the tall column of water over the burst. */
  readonly torpedoes: { x: number; y: number; z: number }[] = [];
  /** The tracks running torpedoes leave on the sea (torpedo-wake.ts). */
  readonly wakes = new TorpedoWakes();
  private runs: TorpedoRun[] = [];
  /** This frame's running torpedoes (tests and screenshots). */
  get torpedoRuns(): readonly TorpedoRun[] {
    return this.runs;
  }
  /** Server rockets seen so far (tests). */
  served = 0;
  /**
   * Slows our predicted rocket for screenshots (debug only): below 1 it flies at that share of its speed and doesn't
   * hand over to (or wait for) the server's.
   */
  timeScale = 1;
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private forward = new THREE.Vector3(0, 0, -1);
  /** The sustainer motor's body behind the warhead, and its folded fins' sleeve. */
  private motorGeometry = new THREE.CylinderGeometry(0.02, 0.022, MOTOR_LENGTH, 10).rotateX(Math.PI / 2).translate(0, 0, (WARHEAD_LENGTH + MOTOR_LENGTH) / 2);
  private motorMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x3b3f36, roughness: 0.55, metalness: 0.4 });
  /** A 120 mm shell: 0.12 m across, 0.7 m long, its tracer glowing at the base. */
  private shellGeometry = new THREE.CylinderGeometry(0.045, 0.06, 0.7, 10).rotateX(Math.PI / 2);
  private shellMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x2b2a26, roughness: 0.45, metalness: 0.7, emissive: 0x3a1a00 });
  /** A 60 mm mortar bomb along -Z: the teardrop body (nose forward), the tail boom and its fins. Olive with a yellow band. */
  private bombGeometry = mortarBombGeometry();
  private bombMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x4d5238, roughness: 0.55, metalness: 0.3 });
  /** A fort gun's cannonball: a black iron ball (about a 24-pounder's, 14 cm across). */
  private ballGeometry = new THREE.SphereGeometry(0.07, 12, 8);
  private ballMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x1d1d1f, roughness: 0.5, metalness: 0.6 });
  /** A GMLRS rocket along -Z: about 4 m of 227 mm body, an ogive nose, canards up front and fins at the tail. */
  private gmlrsGeometry = gmlrsGeometry();
  private gmlrsMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xc9c6b8, roughness: 0.5, metalness: 0.25 });
  private v = { x: 0, y: 0, z: 0 };

  /** The Stinger's missile (its launcher's model, weapons.ts), once loaded; till then its missile draws as an RPG rocket. */
  missileModel: () => THREE.Group | null = () => null;

  constructor(private readonly fx: Effects, private readonly model: () => THREE.Group | null, private readonly onLaunch: (r: Rocket) => void) {
    this.group.name = 'rockets';
    this.group.add(this.wakes.group);
  }

  /** Rockets in the air now. */
  get count(): number {
    return this.flying.size + (this.predicted ? 1 : 0);
  }

  /** The warhead (in the launcher model's frame, its middle WARHEAD_Z down the bore) centred on the rocket, and its motor behind. */
  private mesh(kind: number = RocketKind.Rpg): THREE.Object3D {
    // The destroyer's missiles are drawn with the HIMARS rocket's body (a long finned round); a torpedo runs unseen under water.
    if (isHimarsRocket(kind) || isLandMissile(kind) || isAirMissile(kind) || isTorpedo(kind)) {
      const rocket = new THREE.Mesh(this.gmlrsGeometry, this.gmlrsMaterial);
      rocket.castShadow = true;
      this.group.add(rocket);
      return rocket;
    }
    if (isMortar(kind)) {
      const bomb = new THREE.Mesh(this.bombGeometry, this.bombMaterial);
      bomb.castShadow = true;
      this.group.add(bomb);
      return bomb;
    }
    if (kind === RocketKind.Cannonball) {
      const ball = new THREE.Mesh(this.ballGeometry, this.ballMaterial);
      ball.castShadow = true;
      this.group.add(ball);
      return ball;
    }
    if (kind === RocketKind.Shell || isNavalShell(kind)) {
      const shell = new THREE.Mesh(this.shellGeometry, this.shellMaterial);
      this.group.add(shell);
      return shell;
    }
    const m = new THREE.Group();
    const missile = kind === RocketKind.Stinger ? this.missileModel()?.clone() : undefined;
    if (missile) {
      // The whole missile ahead of the point, its tail where the motor's flame is drawn.
      missile.position.z = MISSILE_TAIL - STINGER_MISSILE_TAIL;
      m.add(missile);
      this.group.add(m);
      return m;
    }
    const head = this.model()?.clone();
    if (head) {
      head.position.z = -WARHEAD_Z;
      m.add(head);
    }
    const motor = new THREE.Mesh(this.motorGeometry, this.motorMaterial);
    m.add(motor);
    this.group.add(m);
    return m;
  }

  /** We fired: our rocket leaves the tube now, along the aim from where we stand (as the server will fire it). */
  predict(shooter: number, x: number, y: number, z: number, yaw: number, pitch: number, tick: number, stance: Parameters<typeof aimHeight>[0], kind: number = RocketKind.Rpg): void {
    const ray = aimRay(x, y, z, yaw, pitch, aimHeight(stance));
    const rocket: Rocket = { id: -1, shooter, x: ray.ox + ray.dx * ROCKET_START, y: ray.oy + ray.dy * ROCKET_START, z: ray.oz + ray.dz * ROCKET_START, dx: ray.dx, dy: ray.dy, dz: ray.dz, tick, ...(kind ? { kind } : {}) };
    if (this.predicted) this.drop(this.predicted);
    this.predicted = { rocket, mesh: this.mesh(kind), last: null, age: 0 };
    // Our own launch is heard through the local shot.
    this.fx.launch(rocket.x, rocket.y, rocket.z, rocket.dx, rocket.dy, rocket.dz, tubeBehind(kind));
  }

  /** We fired the mortar: its bomb leaves the tube now on the launch the server will work out from the same aim (mortar.ts mortarAim). */
  predictMortar(shooter: number, tube: { x: number; y: number; z: number }, yaw: number, pitch: number, kind: number, tick: number): void {
    const rocket: Rocket = { id: -1, shooter, x: tube.x, y: tube.y, z: tube.z, ...rocketDirection(yaw, pitch), tick, kind };
    if (this.predicted) this.drop(this.predicted);
    this.predicted = { rocket, mesh: this.mesh(kind), last: null, age: 0 };
  }

  /** Mortar bombs in the air (ours predicted included), each with where it was drawn this frame. */
  mortars(): { id: number; rocket: Rocket; at: THREE.Vector3 }[] {
    const out: { id: number; rocket: Rocket; at: THREE.Vector3 }[] = [];
    for (const [id, f] of this.flying) if (isMortar(f.rocket.kind) && f.last) out.push({ id, rocket: f.rocket, at: f.mesh.position });
    return out;
  }

  /** We fired the tank's gun: the shell leaves the muzzle now, along the barrel as the server will fire it. */
  predictShell(shooter: number, tank: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>, tick: number): void {
    const m = tankMuzzle(tank);
    const rocket: Rocket = { id: -1, shooter, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.Shell };
    if (this.predicted) this.drop(this.predicted);
    this.predicted = { rocket, mesh: this.mesh(RocketKind.Shell), last: null, age: 0 };
    this.fx.cannon(m.x, m.y, m.z, m.dx, m.dy, m.dz);
  }

  /** We fired the destroyer's 5-inch: the shell leaves the muzzle now, along the barrel as the server will fire it (warship-guns.ts). */
  predictNavalShell(shooter: number, ship: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>, tick: number, muzzle?: ReturnType<typeof mk45Muzzle>): void {
    const m = muzzle ?? mk45Muzzle(ship);
    const rocket: Rocket = { id: -1, shooter, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.NavalShell };
    if (this.predicted) this.drop(this.predicted);
    this.predicted = { rocket, mesh: this.mesh(RocketKind.NavalShell), last: null, age: 0 };
    this.fx.cannon(m.x, m.y, m.z, m.dx, m.dy, m.dz);
  }

  /** The snapshot's rockets. `self` is our id: our rocket takes over the predicted one. */
  sync(rockets: readonly Rocket[], self: number): void {
    this.seen.clear();
    for (const r of rockets) {
      this.seen.add(r.id);
      const f = this.flying.get(r.id);
      if (f) {
        if (f.rocket.tick !== r.tick) f.rebased = true;
        f.rocket = r;
        continue;
      }
      this.served++;
      if (r.shooter === self && this.predicted && this.timeScale < 1) continue;
      if (r.shooter === self && this.predicted) {
        // Ours: keep the predicted rocket's mesh and trail.
        this.flying.set(r.id, { rocket: r, mesh: this.predicted.mesh, last: this.predicted.last });
        this.predicted = null;
        continue;
      }
      this.flying.set(r.id, { rocket: r, mesh: this.mesh(r.kind), last: null, born: r.tick });
      // An aircraft's (and a HIMARS's, the destroyer's missiles and a fort gun's) rockets aren't predicted, so our own launch flashes here too.
      const shipLaunch = isLandMissile(r.kind) || isAirMissile(r.kind) || isTorpedo(r.kind);
      if (r.shooter !== self || r.kind === RocketKind.Hydra || r.kind === RocketKind.Missile || isHimarsRocket(r.kind) || shipLaunch || r.kind === RocketKind.Cannonball) {
        if (r.kind === RocketKind.Shell || isNavalShell(r.kind) || r.kind === RocketKind.Cannonball) this.fx.cannon(r.x, r.y, r.z, r.dx, r.dy, r.dz);
        else if (!isBallistic(r.kind) && !shipLaunch) this.fx.launch(r.x, r.y, r.z, r.dx, r.dy, r.dz, tubeBehind(r.kind));
        this.onLaunch(r);
      }
    }
    // Gone from the server's list: it burst (the blast comes in the same snapshot).
    this.landed.length = 0;
    this.torpedoes.length = 0;
    for (const [id, f] of this.flying) {
      if (this.seen.has(id)) continue;
      if ((isHimarsRocket(f.rocket.kind) || isLandMissile(f.rocket.kind)) && f.last) this.landed.push({ x: f.last.x, y: f.last.y, z: f.last.z });
      if (isTorpedo(f.rocket.kind) && f.last) this.torpedoes.push({ x: f.last.x, y: f.last.y, z: f.last.z });
      this.drop(f);
      this.flying.delete(id);
    }
  }

  /** Every rocket drawn, where it was drawn this frame, for the motor's sound (ours is id -1 until the server's takes over). */
  sounds(): RocketSound[] {
    const out: RocketSound[] = [];
    const add = (id: number, f: Flying) => {
      // A tank shell has no motor to roar.
      if (f.rocket.kind === RocketKind.Shell || isNavalShell(f.rocket.kind) || f.rocket.kind === RocketKind.Cannonball || isMortar(f.rocket.kind)) return;
      const p = f.mesh.position;
      out.push({ id, x: p.x, y: p.y, z: p.z, dx: f.rocket.dx, dy: f.rocket.dy, dz: f.rocket.dz });
    };
    for (const [id, f] of this.flying) add(id, f);
    if (this.predicted) add(-1, this.predicted);
    return out;
  }

  /** Whether a missile someone else fired is coming at `me` (lock-hud.ts missileIncoming), as drawn this frame. */
  incoming(me: { x: number; y: number; z: number }, self: number): boolean {
    for (const f of this.flying.values()) if (f.rocket.shooter !== self && missileIncoming(f.rocket, f.mesh.position, me)) return true;
    return false;
  }

  /** Where rocket `id` was drawn this frame (null if it isn't in the air or hasn't been drawn yet). */
  position(id: number): THREE.Vector3 | null {
    const f = this.flying.get(id);
    return f?.last ? f.mesh.position : null;
  }

  /** Places every rocket at server tick `now` (fractional) and lays its smoke. */
  update(now: number, dt: number): void {
    this.runs.length = 0;
    for (const [id, f] of this.flying) {
      this.place(f, now, dt);
      if (isTorpedo(f.rocket.kind) && f.last && f.last.y < WATER_LEVEL) this.runs.push({ id, x: f.last.x, z: f.last.z, dx: f.rocket.dx, dz: f.rocket.dz });
    }
    // The wakes age with the effects' clock, so a held frame (fxSpeed 0) holds them too.
    this.wakes.update(this.runs, dt * this.timeScale);
    const mine = this.predicted;
    if (mine) {
      mine.age += dt * this.timeScale;
      if (mine.age > PREDICT_WAIT && this.timeScale === 1) {
        this.drop(mine);
        this.predicted = null;
      } else this.place(mine, mine.rocket.tick + mine.age / TICK_DT);
    }
  }

  private place(f: Flying, tick: number, dt = 0): void {
    const r = f.rocket;
    if (f.rebased && f.last && f.lastTick !== undefined) {
      // A homing missile turned: carry on from where it was drawn and close the gap over a few frames.
      const was = rocketAt(r, Math.max(r.tick, f.lastTick));
      f.offset = { x: f.last.x - was.x, y: f.last.y - was.y, z: f.last.z - was.z };
    }
    f.rebased = false;
    const at = rocketAt(r, Math.max(r.tick, tick));
    if (f.offset) {
      const k = Math.exp(-dt / REBASE_BLEND);
      f.offset.x *= k;
      f.offset.y *= k;
      f.offset.z *= k;
      at.x += f.offset.x;
      at.y += f.offset.y;
      at.z += f.offset.z;
      if (Math.hypot(f.offset.x, f.offset.y, f.offset.z) < 0.01) delete f.offset;
    }
    f.lastTick = tick;
    // Crossing the surface: a splash going in, and the rocket is out of sight (no trail) while it runs under water.
    const under = at.y < WATER_LEVEL;
    // A slow frame can miss the moment it went in (a torpedo drops 7.6 m from its tube in under half a second), so a
    // rocket first drawn already under, but launched from above, splashes too, where its line from the launch meets the sea.
    if (under && f.last && f.last.y >= WATER_LEVEL) this.fx.splash(at.x, at.z, isTorpedo(r.kind) ? TORPEDO_SPLASH : 0.8);
    else if (under && !f.last && r.y >= WATER_LEVEL && r.dy < 0) {
      const k = (r.y - WATER_LEVEL) / -r.dy;
      const ex = r.x + r.dx * k;
      const ez = r.z + r.dz * k;
      if (Math.hypot(at.x - ex, at.z - ez) < 60) this.fx.splash(ex, ez, isTorpedo(r.kind) ? TORPEDO_SPLASH : 0.8);
    }
    f.mesh.visible = !under;
    f.mesh.position.set(at.x, at.y, at.z);
    // A mortar bomb or a HIMARS rocket noses over along its arc; everything else flies straight.
    if (isBallistic(r.kind)) {
      const v = ballisticVelocity(r.dx, r.dy, r.dz, rocketSpeed(r), (Math.max(r.tick, tick) - r.tick) * TICK_DT, this.v);
      f.mesh.quaternion.copy(this.q.setFromUnitVectors(this.forward, this.p.set(v.x, v.y, v.z).normalize()));
    } else f.mesh.quaternion.copy(this.q.setFromUnitVectors(this.forward, this.p.set(r.dx, r.dy, r.dz)));
    const from = f.last ?? { x: r.x, y: r.y, z: r.z };
    if (under) {
      f.last = at;
      return;
    }
    // A torpedo has no motor running in the air: it just drops from its tube into the sea.
    if (isTorpedo(r.kind)) {
      f.last = at;
      return;
    }
    if (r.kind === RocketKind.Shell || isNavalShell(r.kind)) this.fx.shellTrail(from.x, from.y, from.z, at.x, at.y, at.z);
    else if (isMortar(r.kind) || r.kind === RocketKind.Cannonball) this.fx.mortarTrail(from.x, from.y, from.z, at.x, at.y, at.z);
    else if (isHimarsRocket(r.kind) || isAirMissile(r.kind) || (isLandMissile(r.kind) && tick - (f.born ?? r.tick) < BOOST_TICKS + 6)) {
      // A HIMARS rocket's motor, an anti-air missile's, and a land attack missile's booster out of its cell: the thick
      // white exhaust. The land attack missile's cruise engine after that only leaves a thin trail (below).
      const d = this.p.set(at.x - from.x, at.y - from.y, at.z - from.z);
      const len = d.length();
      if (len > 1e-4) d.divideScalar(len);
      const burning = isHimarsRocket(r.kind) ? (Math.max(r.tick, tick) - r.tick) * TICK_DT < HIMARS_BURN : true;
      this.fx.himarsTrail(from.x, from.y, from.z, at.x, at.y, at.z, d.x, d.y, d.z, burning);
    }
    else this.fx.rocketTrail(from.x, from.y, from.z, at.x, at.y, at.z, r.dx, r.dy, r.dz);
    f.last = at;
  }

  private drop(f: Flying): void {
    f.mesh.removeFromParent();
  }

  dispose(): void {
    for (const f of this.flying.values()) this.drop(f);
    if (this.predicted) this.drop(this.predicted);
    this.flying.clear();
    this.predicted = null;
    this.wakes.dispose();
    this.motorGeometry.dispose();
    this.motorMaterial.dispose();
    this.shellGeometry.dispose();
    this.shellMaterial.dispose();
    this.bombGeometry.dispose();
    this.bombMaterial.dispose();
    this.ballGeometry.dispose();
    this.ballMaterial.dispose();
    this.gmlrsGeometry.dispose();
    this.gmlrsMaterial.dispose();
    this.group.removeFromParent();
  }
}

/** A 60 mm mortar bomb, about 35 cm long, nose along -Z, its middle at the origin: a teardrop body and a finned tail boom. */
function mortarBombGeometry(): THREE.BufferGeometry {
  // The body's profile, nose (y 0.17) to the tail's root (y -0.03), turned about Y and then laid along -Z.
  const profile = [
    [0, 0.17],
    [0.012, 0.165],
    [0.022, 0.15],
    [0.028, 0.12],
    [0.03, 0.08],
    [0.03, 0.04],
    [0.026, 0.0],
    [0.016, -0.03],
    [0, -0.03],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 14);
  const boom = new THREE.CylinderGeometry(0.008, 0.008, 0.13, 8).translate(0, -0.095, 0);
  const fins = [0, 1, 2, 3].map((i) => new THREE.BoxGeometry(0.05, 0.05, 0.002).translate(0, -0.14, 0).rotateY((i * Math.PI) / 4));
  const parts = [body, boom, ...fins].map((g) => g.toNonIndexed());
  const merged = mergeGeometries(parts)!;
  for (const g of [body, boom, ...fins, ...parts]) g.dispose();
  return merged.rotateX(-Math.PI / 2);
}

/** A GMLRS rocket, 3.94 m long and 0.227 m across, nose along -Z, its point at the origin (where the server has it). */
function gmlrsGeometry(): THREE.BufferGeometry {
  const R = 0.1135;
  const L = 3.94;
  // Nose (y 0) back to the tail (y -L), turned about Y and then laid along -Z.
  const profile = [[0, 0], [0.03, -0.08], [0.06, -0.2], [0.09, -0.36], [R, -0.55], [R, -L + 0.05], [R - 0.02, -L], [0, -L]].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 14);
  const canards = [0, 1, 2, 3].map((i) => new THREE.BoxGeometry(0.2, 0.12, 0.006).translate(R + 0.08, -0.85, 0).rotateY((i * Math.PI) / 2 + Math.PI / 4));
  const fins = [0, 1, 2, 3].map((i) => new THREE.BoxGeometry(0.22, 0.34, 0.006).translate(R + 0.09, -L + 0.22, 0).rotateY((i * Math.PI) / 2 + Math.PI / 4));
  const parts = [body, ...canards, ...fins].map((g) => g.toNonIndexed());
  const merged = mergeGeometries(parts)!;
  for (const g of [body, ...canards, ...fins, ...parts]) g.dispose();
  // Laid along -Z with the nose forward: +Y (nose) becomes -Z.
  return merged.rotateX(-Math.PI / 2);
}
