import * as THREE from 'three/webgpu';
import { MoveMode, SPEAR_DEPTH, SPEAR_RELOAD_TICKS, SWIM_REST_Y, TICK_HZ } from '@game/shared';
import { speargunGeometry } from './weapon-models';

/** Seconds from a shot until the speargun is loaded again (the server's reload). */
export const SPEAR_RELOAD_SECONDS = SPEAR_RELOAD_TICKS / TICK_HZ;
/** How fast a shaft leaves a band gun underwater (m/s); real 90 cm guns throw one at about 20. */
export const SPEAR_SPEED = 20;
/** How long a shaft stays where it stopped before it is gone (s). */
const STUCK = 1.5;
const MAX = 24;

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
export function spearTravel(length: number, age: number): number | null {
  const flight = length / SPEAR_SPEED;
  if (age < flight) return age * SPEAR_SPEED;
  return age < flight + STUCK ? length : null;
}

export interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  shooter: number;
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
    if (this.flights.length >= MAX) this.flights.shift();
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

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.flights.length; i++) {
      const f = this.flights[i]!;
      f.age += dt;
      const length = f.from.distanceTo(f.to);
      const s = spearTravel(length, f.age);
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
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
