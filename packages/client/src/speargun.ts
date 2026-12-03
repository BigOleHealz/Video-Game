import * as THREE from 'three/webgpu';
import { MoveMode, SPEAR_DEPTH, SPEAR_RELOAD_TICKS, SWIM_REST_Y, TICK_HZ, type SpearStuck } from '@game/shared';
import { speargunGeometry } from './weapon-models';

/** Seconds from a shot until the speargun is loaded again (the server's reload). */
export const SPEAR_RELOAD_SECONDS = SPEAR_RELOAD_TICKS / TICK_HZ;
/** How fast a shaft leaves a band gun underwater (m/s); real 90 cm guns throw one at about 20. */
export const SPEAR_SPEED = 20;
/** How long a shaft stays where it stopped before it is gone (s). */
const STUCK = 1.5;
/** Shafts in flight at once, and every shaft drawn (in flight, stuck in an animal, or through a fish carcass). */
const FLIGHTS = 24;
const MAX = 64;
const STUCK_STOUT = new THREE.Vector3(2.5, 2.5, 1);

/**
 * Whether a person holds the speargun: swimming, their head under, with air, not surfacing and not
 * in a boat. The same test as the server's `canSpearfish`, on what a snapshot carries, so remote divers
 * draw the gun when the server would let them fire.
 */
export function holdsSpeargun(p: { y: number; mode?: number; air?: number; surfacing?: boolean; vehicle?: number }): boolean {
  return p.mode === MoveMode.Swim && SWIM_REST_Y - p.y > SPEAR_DEPTH && (p.air ?? 1) > 0 && !p.surfacing && !p.vehicle;
}

/** The speargun's state `age` seconds after its last shot. Pure, so it is unit-tested. */
export interface SpeargunPose {
  /** The shaft is on the gun, and how far back along the track it has slid in (0 just in, 1 seated). */
  shaft: number | null;
  /** How far the band is stretched back toward the notch: about 0.1 slack, 1 loaded. */
  band: number;
  /** The left hand on the band, pulling it (its place along the band, 0 at the muzzle to 1 at the notch), or null when free. */
  pull: number | null;
  /** The gun's kick: extra pitch (radians) and how far it comes back (m). */
  kick: number;
  /** How far the gun comes in to the chest for loading, 0 to 1. */
  tuck: number;
}

const SLACK = 0.1;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * After a shot the gun kicks up, the band snaps forward slack and the shaft is gone. The diver draws
 * the gun in, a fresh shaft slides into the track, and the left hand takes the band at the muzzle and
 * pulls it back to the notch, ready again as the reload ends. Infinity (never fired) is loaded.
 */
export function speargunPose(age: number): SpeargunPose {
  if (!(age < SPEAR_RELOAD_SECONDS)) return { shaft: 1, band: 1, pull: null, kick: 0, tuck: 0 };
  const p = age / SPEAR_RELOAD_SECONDS;
  const kick = age < 0.2 ? (1 - age / 0.2) ** 2 : 0;
  const tuck = smooth(clamp01((p - 0.1) / 0.2)) * (1 - smooth(clamp01((p - 0.85) / 0.15)));
  const shaft = p < 0.2 ? null : smooth(clamp01((p - 0.2) / 0.25));
  const draw = smooth(clamp01((p - 0.5) / 0.4));
  const pull = p >= 0.42 && p < 0.95 ? draw : null;
  return { shaft, band: SLACK + (1 - SLACK) * draw, pull, kick, tuck };
}

/** Where a shaft is `age` seconds into its flight from `from` to `to`, as a distance along the line; null once it is gone. */
export function spearTravel(length: number, age: number, stays = STUCK): number | null {
  const flight = length / SPEAR_SPEED;
  if (age < flight) return age * SPEAR_SPEED;
  return age < flight + stays ? length : null;
}

/** Something a shaft can stick in and ride with: its world matrix (no scale), and whether it is drawn now. */
export interface Mount {
  readonly matrix: THREE.Matrix4;
  live: boolean;
}

export const newMount = (): Mount => ({ matrix: new THREE.Matrix4(), live: false });

export interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  shooter: number;
  /** It ends in an animal or fish: the shaft is gone the moment it lands, because a stuck one takes over there. */
  lodged?: boolean;
}

/** A spear stuck in an animal: where its tip is in the animal's frame, and when it first shows (its flight takes a moment). */
interface Lodged {
  animal: number;
  local: THREE.Matrix4;
  appearAt: number;
}

/**
 * Shafts in flight: each leaves the muzzle at SPEAR_SPEED, runs to where the server said the shot stopped
 * (a fish, an animal, the seabed or the end of its reach), stays there a moment and is gone. One instanced draw.
 */
export class Spears {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material = new THREE.MeshStandardNodeMaterial({ color: 0x9a9ea3, roughness: 0.3, metalness: 0.9 });
  private readonly flights: Flight[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly back = new THREE.Vector3(0, 0, 1);
  private readonly lodged = new Map<number, Lodged>();
  /** Shafts through a dead fish, riding it as it sinks. */
  private readonly carried: { mount: Mount; local: THREE.Matrix4; appearAt: number; until: number }[] = [];
  private clock = 0;
  /** The mount of the animal with this id (the sea life's drawn body), or null if it isn't drawn. */
  mountOf: (animal: number) => Mount | null = () => null;

  constructor() {
    const parts = speargunGeometry();
    this.geometry = parts.shaft;
    for (const g of [parts.wood, parts.fittings, parts.band]) g.dispose();
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'spears';
  }

  /** A shaft from `from` to `to` for `shooter`. Returns the flight, which `retarget` can move. */
  launch(shooter: number, from: readonly number[], to: readonly number[]): Flight {
    if (this.flights.length >= FLIGHTS) this.flights.shift();
    const f: Flight = { from: new THREE.Vector3(from[0], from[1], from[2]), to: new THREE.Vector3(to[0], to[1], to[2]), age: 0, shooter };
    this.flights.push(f);
    return f;
  }

  /** The newest shaft `shooter` launched within `seconds`, still flying: the server's word on a shot this client already drew. */
  pending(shooter: number, seconds: number): Flight | null {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]!;
      if (f.shooter === shooter && f.age < seconds) return f;
    }
    return null;
  }

  /** Where a shaft drawn ahead of the server really stops. */
  retarget(f: Flight, to: readonly number[]): void {
    f.to.set(to[0]!, to[1]!, to[2]!);
    // Claimed: the next matching server shot is a new one.
    f.shooter = -1;
  }

  get flying(): number {
    return this.flights.length;
  }

  /** How many shafts are stuck in animals (or fish) now, shown or not yet. */
  get stuck(): number {
    return this.lodged.size + this.carried.length;
  }

  /** A shaft's frame for tip `at` and the direction it points, both in a mount's own frame. */
  private shaft(at: readonly number[], dir: readonly number[]): THREE.Matrix4 {
    this.d.set(dir[0]!, dir[1]!, dir[2]!);
    if (this.d.lengthSq() < 1e-6) this.d.set(0, 0, -1);
    this.d.normalize();
    // As in flight: the geometry's +Z runs back from the tip, against the direction of travel.
    this.q.setFromUnitVectors(this.back, this.p.copy(this.d).negate());
    // A stuck shaft is drawn a little stouter than the 6.5 mm one in flight, or it can't be seen from across the water.
    return new THREE.Matrix4().compose(this.p.set(at[0]!, at[1]!, at[2]!), this.q, STUCK_STOUT);
  }

  /**
   * The server's list of spears stuck in animals: new ones appear after `delay(animal)` seconds (the shaft is still flying
   * there), ones no longer listed go (the body is gone), and the rest stay put in the animal's frame.
   */
  syncLodged(list: readonly SpearStuck[], delay: (animal: number) => number): void {
    const live = new Set<number>();
    for (const k of list) {
      live.add(k.serial);
      if (this.lodged.has(k.serial)) continue;
      this.lodged.set(k.serial, { animal: k.animal, local: this.shaft(k.at, k.dir), appearAt: this.clock + delay(k.animal) });
    }
    for (const serial of [...this.lodged.keys()]) if (!live.has(serial)) this.lodged.delete(serial);
  }

  /** A shaft through a carcass: tip `at` and direction `dir` in the mount's frame, shown from `delay` seconds until `life` seconds after that. */
  carry(mount: Mount, at: readonly number[], dir: readonly number[], delay: number, life: number): void {
    this.carried.push({ mount, local: this.shaft(at, dir), appearAt: this.clock + delay, until: this.clock + delay + life });
  }

  update(dt: number): void {
    let n = 0;
    this.clock += dt;
    for (let i = 0; i < this.flights.length; i++) {
      const f = this.flights[i]!;
      f.age += dt;
      const length = f.from.distanceTo(f.to);
      const s = spearTravel(length, f.age, f.lodged ? 0 : STUCK);
      if (s === null) {
        this.flights.splice(i--, 1);
        continue;
      }
      this.d.subVectors(f.to, f.from);
      if (length > 1e-4) this.d.divideScalar(length);
      else this.d.set(0, 0, -1);
      // The shaft's geometry runs tip-first along +Z from its tip: turn +Z to point back down the flight.
      this.q.setFromUnitVectors(this.back, this.p.copy(this.d).negate());
      this.p.copy(f.from).addScaledVector(this.d, s);
      this.m.compose(this.p, this.q, this.one);
      this.mesh.setMatrixAt(n++, this.m);
    }
    // Stuck in an animal or a carcass: the mount's matrix carries it along.
    for (const l of this.lodged.values()) {
      if (n >= MAX) break;
      const mount = this.mountOf(l.animal);
      if (this.clock < l.appearAt || !mount?.live) continue;
      this.mesh.setMatrixAt(n++, this.m.multiplyMatrices(mount.matrix, l.local));
    }
    for (let i = 0; i < this.carried.length; i++) {
      const c = this.carried[i]!;
      if (this.clock >= c.until) {
        this.carried.splice(i--, 1);
        continue;
      }
      if (n >= MAX) break;
      if (this.clock < c.appearAt || !c.mount.live) continue;
      this.mesh.setMatrixAt(n++, this.m.multiplyMatrices(c.mount.matrix, c.local));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.lodged.clear();
    this.carried.length = 0;
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
