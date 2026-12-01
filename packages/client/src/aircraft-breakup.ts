import * as THREE from 'three/webgpu';
import { createRng, WATER_LEVEL } from '@game/shared';

/**
 * An aircraft breaking up as it goes up: its broken-off pieces (a helicopter's rotor and tail boom, the jet's wings
 * and tail) thrown clear of the blast, tumbling, bouncing and coming to rest lying flat, or going under in the bay.
 * Client only and cosmetic: the server owns the wreck itself (where the hull is and what it hits). Every client seeds
 * each piece's throw from the aircraft's id, so everyone sees the same pieces fly the same way.
 */

const GRAVITY = 9.8;
/** Air drag on a tumbling piece (1/s): a rotor or a wing is a lot of surface for its weight. */
const DRAG = 0.12;
/** Hitting the ground slower than this (m/s down), a piece stops bouncing and settles. */
const SETTLE_SPEED = 3.2;
/** Seconds a piece takes to tip over onto its flat side once it's down. */
const SETTLE_TIME = 0.45;
/** Pieces that go into the bay sink this fast (m/s) and are gone after SINK_TIME s. */
const SINK_SPEED = 1.1;
const SINK_TIME = 5;

export interface PieceFlight {
  /** World position of the piece's pivot, and its velocity. */
  p: THREE.Vector3;
  v: THREE.Vector3;
  /** Angular velocity, world axes (rad/s). */
  w: THREE.Vector3;
  q: THREE.Quaternion;
  state: 'flying' | 'settling' | 'resting' | 'floating' | 'sinking';
  /** Seconds in the current state. */
  age: number;
  /** The flat-lying attitude it settles to (set when it lands). */
  rest: THREE.Quaternion | null;
  settleFrom: THREE.Quaternion | null;
  bounces: number;
}

/**
 * The throw a piece gets: out from the blast (the airframe's centre `c`) through where the piece is (`at`), and up,
 * on top of the aircraft's own velocity, with a tumble. A rotor flies off higher, spinning about its own shaft
 * (`shaft`, world). `seed` is the aircraft's id and `index` the piece's, so every client throws it the same way. Pure
 * apart from the vectors it fills.
 */
export function launchPiece(seed: number, index: number, c: THREE.Vector3, at: THREE.Vector3, vel: THREE.Vector3, shaft: THREE.Vector3 | null, out: PieceFlight): PieceFlight {
  const rng = createRng(seed * 7919 + index * 104729 + 13);
  const dir = new THREE.Vector3().subVectors(at, c);
  dir.y = 0;
  if (dir.lengthSq() < 0.01) dir.set(rng.next() - 0.5, 0, rng.next() - 0.5);
  dir.normalize();
  // A little spread either side, so mirrored pieces don't fly as mirror images.
  dir.applyAxisAngle(UP, (rng.next() - 0.5) * 0.9);
  const out_ = shaft ? 5 + rng.next() * 5 : 7 + rng.next() * 7;
  const up = shaft ? 10 + rng.next() * 6 : 6 + rng.next() * 6;
  out.v.copy(dir).multiplyScalar(out_).add(vel).setY(vel.y * 0.8 + up);
  if (shaft) {
    // Still turning (fast at first) about its shaft, tipping over as it goes.
    out.w.copy(shaft).multiplyScalar(14 + rng.next() * 8).add(new THREE.Vector3(rng.next() - 0.5, 0, rng.next() - 0.5).multiplyScalar(3));
  } else {
    out.w.set(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize().multiplyScalar(2.5 + rng.next() * 4);
  }
  out.state = 'flying';
  out.age = 0;
  out.rest = null;
  out.settleFrom = null;
  out.bounces = 0;
  return out;
}

/** A new flight for a piece at `p` with attitude `q`. */
export function newFlight(p: THREE.Vector3, q: THREE.Quaternion): PieceFlight {
  return { p: p.clone(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: q.clone(), state: 'flying', age: 0, rest: null, settleFrom: null, bounces: 0 };
}

export type StepEvent = 'none' | 'bounce' | 'land' | 'splash';

/**
 * Steps a piece `dt` seconds. `bottom` is how far its lowest point is below its pivot right now (m, positive) and
 * `ground` the height of whatever is under it (the bay's surface over the water, which `water` says). A piece that
 * comes down on the water floats there for `float` seconds before it goes down (0: straight down). Returns what
 * happened, for the dust, the clang and the splash. Pure apart from `f`.
 */
export function stepPiece(f: PieceFlight, dt: number, bottom: number, ground: number, water: boolean, float = 0): StepEvent {
  f.age += dt;
  if (f.state === 'resting') return 'none';
  if (f.state === 'floating') {
    // Lying low in the water, drifting to a stop and turning flat, bobbing on the swell until it waterlogs.
    f.v.multiplyScalar(Math.exp(-1.1 * dt));
    f.p.x += f.v.x * dt;
    f.p.z += f.v.z * dt;
    f.p.y = WATER_LEVEL + bottom * 0.3 + Math.sin(f.age * 1.6 + f.bounces) * 0.035;
    f.q.slerp(f.rest!, 1 - Math.exp(-1.8 * dt));
    if (f.age >= float) {
      f.state = 'sinking';
      f.age = 0;
    }
    return 'none';
  }
  if (f.state === 'sinking') {
    f.p.y -= SINK_SPEED * dt;
    f.v.multiplyScalar(Math.exp(-3 * dt));
    f.p.x += f.v.x * dt;
    f.p.z += f.v.z * dt;
    spin(f.q, f.w.multiplyScalar(Math.exp(-2 * dt)), dt);
    return 'none';
  }
  if (f.state === 'settling') {
    // Tips onto its flat side, kept on the ground as it turns.
    const k = Math.min(1, f.age / SETTLE_TIME);
    f.q.slerpQuaternions(f.settleFrom!, f.rest!, k * k * (3 - 2 * k));
    f.p.y = ground + bottom;
    if (k >= 1) {
      f.state = 'resting';
      f.age = 0;
    }
    return 'none';
  }
  const drag = Math.exp(-DRAG * dt);
  f.v.x *= drag;
  f.v.z *= drag;
  f.v.y = f.v.y * drag - GRAVITY * dt;
  f.p.addScaledVector(f.v, dt);
  spin(f.q, f.w, dt);
  const low = f.p.y - bottom;
  if (low > ground) return 'none';
  // Still on its way up (thrown off an airframe sitting on the ground, its lowest point already touching): kept out of
  // the ground, not landed.
  if (f.v.y > 0) {
    f.p.y = ground + bottom;
    return 'none';
  }
  if (water) {
    // Light wreckage (`float` > 0 s of it) floats a while where it lands; the rest goes straight down.
    f.state = float > 0 ? 'floating' : 'sinking';
    f.age = 0;
    f.p.y = Math.min(f.p.y, WATER_LEVEL + bottom);
    if (float > 0) {
      f.v.y = 0;
      f.v.x *= 0.35;
      f.v.z *= 0.35;
      f.w.set(0, 0, 0);
      f.rest = flatAttitude(f.q, new THREE.Quaternion());
    }
    return 'splash';
  }
  f.p.y = ground + bottom;
  if (-f.v.y > SETTLE_SPEED && f.bounces < 3) {
    f.bounces++;
    f.v.y = -f.v.y * 0.3;
    f.v.x *= 0.5;
    f.v.z *= 0.5;
    f.w.multiplyScalar(0.5);
    return 'bounce';
  }
  f.state = 'settling';
  f.age = 0;
  f.settleFrom = f.q.clone();
  f.rest = flatAttitude(f.q, new THREE.Quaternion());
  f.v.set(0, 0, 0);
  f.w.set(0, 0, 0);
  return 'land';
}

/** Whether a piece has gone under for good and can be hidden. */
export function sunk(f: PieceFlight): boolean {
  return f.state === 'sinking' && f.age > SINK_TIME;
}

/**
 * The attitude a piece lies at once down: its heading kept, laid flat right way up or upside down, whichever is
 * nearer. Pure.
 */
export function flatAttitude(q: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const yaw = Math.atan2(-fwd.x, -fwd.z);
  out.setFromAxisAngle(UP, yaw);
  if (up.y < 0) out.multiply(FLIP);
  return out;
}

/** Turns `q` by the world angular velocity `w` over `dt`. */
function spin(q: THREE.Quaternion, w: THREE.Vector3, dt: number): void {
  const rate = w.length();
  if (rate < 1e-6) return;
  TURN.setFromAxisAngle(AXIS.copy(w).divideScalar(rate), rate * dt);
  q.premultiply(TURN).normalize();
}

const UP = new THREE.Vector3(0, 1, 0);
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
const TURN = new THREE.Quaternion();
const AXIS = new THREE.Vector3();
