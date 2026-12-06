import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, texture } from 'three/tsl';
import { WATER_LEVEL } from '@game/shared';
import { sprayColour } from './water-spray';
import { ringTexture, scorchTexture, streakTexture } from './fx-textures';

/**
 * The parts of an explosion that aren't fire and smoke puffs (fx.ts has those): sparks that streak along their flight
 * and bounce, chunks of debris that tumble, land and lie a while, the shock front racing out over the ground, and the
 * scorch mark left behind. Each is one instanced draw, hidden while it has nothing to show. Client only, never synced.
 */

/**
 * The colour of a fireball puff at `t` (0 at birth, 1 at death), in linear light: yellow-hot, through orange
 * and dull red, to the black smoke it burns out into. Kept saturated: AgX tone mapping washes bright, pale fire out to beige. Pure, for tests.
 */
export function fireRamp(t: number, out = new THREE.Color()): THREE.Color {
  const k = Math.min(1, Math.max(0, t));
  for (let i = 1; i < RAMP.length; i++) {
    const [t1, r1, g1, b1] = RAMP[i]!;
    if (k <= t1) {
      const [t0, r0, g0, b0] = RAMP[i - 1]!;
      const f = (k - t0) / (t1 - t0);
      return out.setRGB(r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f);
    }
  }
  const last = RAMP[RAMP.length - 1]!;
  return out.setRGB(last[1], last[2], last[3]);
}

const RAMP: readonly (readonly [number, number, number, number])[] = [
  [0, 1.2, 0.5, 0.06],
  [0.12, 1, 0.28, 0.015],
  [0.3, 0.7, 0.13, 0.006],
  [0.5, 0.25, 0.045, 0.008],
  [0.7, 0.05, 0.028, 0.02],
  [1, 0.035, 0.03, 0.028],
];

/** The colour of a spark at `t` of its life: white-yellow, cooling to orange and red. Linear, HDR. */
function sparkColour(t: number, out: THREE.Color): THREE.Color {
  return out.setRGB(4 - 1.5 * t, 2.4 - 2 * t, 0.9 - 0.85 * t);
}

/**
 * A bullet spark off steel: small, pale yellow-white, dimming to grey and gone in a blink. Not the explosion ramp
 * above: a round striking metal throws bits of hot steel, not embers, and orange read as fire (#782).
 */
export function steelSparkColour(t: number, out: THREE.Color): THREE.Color {
  const k = 1 - t;
  return out.setRGB(1.5 * k + 0.1, 1.35 * k + 0.1, 1.0 * k + 0.1);
}

const GRAVITY = 9.8;
const UP = new THREE.Vector3(0, 1, 0);


interface Spark {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  floor: number;
  bounced: boolean;
  /** A bullet spark off steel: pale, thin and short. */
  steel: boolean;
}

/** Shared bookkeeping for the layers below: an instanced mesh with a per-instance fade, warmed up at load. */
abstract class Layer<T extends { age: number; life: number }> {
  readonly mesh: THREE.InstancedMesh;
  protected items: T[] = [];
  protected fade: Float32Array;
  protected fadeAttr: THREE.InstancedBufferAttribute;
  protected m = new THREE.Matrix4();
  protected c = new THREE.Color();
  /** The first renders draw one invisible instance so the material compiles at load, not on the first explosion. */
  private warm = 3;

  constructor(geometry: THREE.BufferGeometry, protected material: THREE.Material, readonly capacity: number) {
    this.fade = new Float32Array(capacity);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fade, 1);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  get active(): number {
    return this.items.length;
  }

  /** The oldest is dropped when the layer is full. */
  protected add(item: T): void {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push(item);
  }

  /** Steps each item; `place` writes its matrix, colour and fade at index n and returns false once it is done. */
  protected run(dt: number, place: (item: T, n: number) => boolean): void {
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]!;
      it.age += dt;
      if (it.age >= it.life || !place(it, n)) {
        this.items.splice(i--, 1);
        continue;
      }
      n++;
    }
    if (n === 0 && this.warm > 0) {
      this.warm--;
      this.fade[0] = 0;
      this.mesh.setMatrixAt(0, this.m.makeScale(0.001, 0.001, 0.001));
      n = 1;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** Sparks: streaks stretched along their velocity, falling, skipping once off the ground and dying out. */
export class SparkLayer extends Layer<Spark> {
  private map: THREE.Texture;
  private dir = new THREE.Vector3();
  private toCam = new THREE.Vector3();
  private right = new THREE.Vector3();
  private normal = new THREE.Vector3();

  constructor(capacity: number) {
    const map = streakTexture();
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, side: THREE.DoubleSide });
    super(new THREE.PlaneGeometry(1, 1), material, capacity);
    this.map = map;
    material.colorNode = texture(map).rgb;
    material.opacityNode = texture(map).a.mul(instancedDynamicBufferAttribute(this.fadeAttr));
    this.mesh.renderOrder = 4;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, floor: number, steel = false): void {
    this.add({ x, y, z, vx, vy, vz, age: 0, life, floor, bounced: false, steel });
  }

  update(dt: number, camera: THREE.Camera): void {
    const drag = Math.exp(-0.7 * dt);
    this.run(dt, (s, n) => {
      s.vx *= drag;
      s.vz *= drag;
      s.vy = s.vy * drag - GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y < s.floor) {
        if (s.bounced) return false;
        // One skip off the street, losing most of its speed.
        s.bounced = true;
        s.y = s.floor;
        s.vy = -s.vy * 0.3;
        s.vx *= 0.5;
        s.vz *= 0.5;
      }
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      const t = s.age / s.life;
      this.dir.set(s.vx, s.vy, s.vz).divideScalar(speed || 1);
      this.toCam.copy(camera.position).sub(this.normal.set(s.x, s.y, s.z)).normalize();
      this.right.crossVectors(this.dir, this.toCam);
      if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0);
      this.right.normalize();
      this.normal.crossVectors(this.right, this.dir);
      const length = s.steel ? Math.min(0.3, Math.max(0.06, speed * 0.02)) : Math.min(1.1, Math.max(0.12, speed * 0.045));
      const width = (s.steel ? 0.025 : 0.06) * (1 - t * 0.5);
      this.m.makeBasis(this.right.multiplyScalar(width), this.dir.multiplyScalar(length), this.normal);
      // The streak trails behind the spark's head.
      this.m.setPosition(s.x - this.dir.x * 0.5, s.y - this.dir.y * 0.5, s.z - this.dir.z * 0.5);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, s.steel ? steelSparkColour(t, this.c) : sparkColour(t, this.c));
      this.fade[n] = Math.min(1, (1 - t) * 3);
      return true;
    });
  }

  override dispose(): void {
    super.dispose();
    this.map.dispose();
  }
}

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  q: THREE.Quaternion;
  /** Tumble axis and rate (rad/s). */
  ax: THREE.Vector3;
  spin: number;
  sx: number; sy: number; sz: number;
  age: number; life: number;
  floor: number;
  resting: boolean;
  /** Smoke trailed so far (puffs), for the caller's trail. */
  trail: number;
  /** Flotsam (a boat's fibreglass and timber): it floats where it comes down on the water instead of going under. */
  floats: boolean;
  /** Afloat now, bobbing and drifting to a stop. */
  afloat: boolean;
}

/** Chunks of charred debris: thrown out, tumbling, bouncing to rest, then shrinking away after a few seconds. */
export class DebrisLayer extends Layer<Chunk> {
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private dq = new THREE.Quaternion();
  /** Set by the owner: is (x, y, z) over open bay with nothing below it? A chunk that falls there splashes in and is gone. */
  overWater: ((x: number, y: number, z: number) => boolean) | null = null;
  onSplash: ((x: number, z: number, size: number) => void) | null = null;

  constructor(capacity: number) {
    const material = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.1 });
    // A squashed, bevel-free box reads as a chunk at this size; its instance colour makes it soot, metal or concrete.
    super(new THREE.BoxGeometry(1, 1, 1), material, capacity);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, floor: number, seed: number, floats = false): void {
    const a = seed * 12.9898;
    const ax = new THREE.Vector3(Math.sin(a), Math.cos(a * 1.7), Math.sin(a * 2.3)).normalize();
    this.add({
      x, y, z, vx, vy, vz,
      q: new THREE.Quaternion().setFromAxisAngle(ax, seed * 6.28),
      ax, spin: 6 + (seed % 1) * 10,
      // Flotsam is splintered fibreglass and planking: thin.
      sx: size, sy: size * (floats ? 0.12 + (seed * 3.1 % 1) * 0.1 : 0.35 + (seed * 3.1 % 1) * 0.4), sz: size * (0.55 + (seed * 7.7 % 1) * 0.5),
      age: 0, life, floor, resting: false, trail: 0, floats, afloat: false,
    });
  }

  /** Chunks still in the air, for the smoke they trail. */
  flying(): readonly { x: number; y: number; z: number; age: number }[] {
    return this.items.filter((c) => !c.resting && !c.afloat && c.age < 1.6);
  }

  update(dt: number): void {
    this.run(dt, (c, n) => {
      if (c.afloat) {
        // Lying in the water: drifting to a stop, turning slowly, bobbing on the swell.
        const drag = Math.exp(-0.9 * dt);
        c.vx *= drag;
        c.vz *= drag;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.spin *= Math.exp(-1.5 * dt);
        this.dq.setFromAxisAngle(UP, c.spin * 0.2 * dt);
        c.q.premultiply(this.dq);
        c.y = WATER_LEVEL + 0.02 + Math.sin(c.age * 1.7 + c.sx * 40) * 0.03;
      } else if (!c.resting) {
        c.vy -= GRAVITY * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        this.dq.setFromAxisAngle(c.ax, c.spin * dt);
        c.q.premultiply(this.dq);
        const bottom = c.floor + c.sy * 0.5;
        // Thrown off a dock or a shore, it comes down over the bay: nothing to lie on, so it falls on to the water.
        const wet = c.vy < 0 && c.y < bottom && !!this.overWater?.(c.x, c.y, c.z);
        if (wet && c.y < WATER_LEVEL + 0.2) {
          this.onSplash?.(c.x, c.z, Math.min(0.6, 0.15 + c.sx));
          if (!c.floats) return false;
          // Flotsam lies flat on the water (its thin side down) and floats.
          c.afloat = true;
          c.vy = 0;
          c.vx *= 0.3;
          c.vz *= 0.3;
          c.q.setFromAxisAngle(UP, c.spin);
        }
        if (c.y < bottom && !wet) {
          c.y = bottom;
          if (Math.abs(c.vy) < 1.5) {
            c.resting = true;
          } else {
            c.vy = -c.vy * 0.28;
            c.vx *= 0.55;
            c.vz *= 0.55;
            c.spin *= 0.5;
          }
        }
      }
      // Shrinks away over its last half second.
      const k = Math.min(1, (c.life - c.age) * 2);
      this.m.compose(this.p.set(c.x, c.y, c.z), c.q, this.s.set(c.sx * k, c.sy * k, c.sz * k));
      this.mesh.setMatrixAt(n, this.m);
      // Soot black to scorched grey, glowing a moment while it's fresh. Flotsam is charred fibreglass: a little paler.
      const glow = Math.max(0, 1 - c.age * 1.5);
      const pale = c.floats ? 0.025 : 0;
      this.mesh.setColorAt(n, this.c.setRGB(0.05 + pale + glow * 1.2, 0.045 + pale + glow * 0.4, 0.04 + pale * 0.9 + glow * 0.05));
      this.fade[n] = 1;
      return true;
    });
  }
}

interface Mark {
  x: number; y: number; z: number;
  age: number; life: number;
  s0: number; s1: number;
  yaw: number;
  alpha: number;
  /** Lies on the ground (else turns to face the camera). */
  flat: boolean;
  /** A splash's ring, coloured from the water. */
  water: boolean;
}

export type MarkKind = 'shock' | 'scorch' | 'slick';

/**
 * Flat marks: the shock front (a ring racing out over the ground, or facing the camera in the air) or scorch marks
 * (soot left on the street that fades after a while), or a slick of fuel spreading on the water round a boat wreck
 * (darker and denser than soot, so it reads over the glitter of the bay). One layer per kind.
 */
export class MarkLayer extends Layer<Mark> {
  private map: THREE.Texture;
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(readonly kind: MarkKind, capacity: number) {
    const map = kind === 'shock' ? ringTexture() : scorchTexture();
    // No mips: lying flat, a glancing view picks the smallest ones, whose averaged alpha shows the whole square.
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      // Soot lies on the street without fighting it for depth.
      polygonOffset: kind !== 'shock', polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    super(new THREE.PlaneGeometry(1, 1), material, capacity);
    this.map = map;
    material.colorNode = texture(map).rgb;
    const alpha = texture(map).a.mul(instancedDynamicBufferAttribute(this.fadeAttr));
    material.opacityNode = kind === 'slick' ? alpha.mul(1.7).clamp(0, 0.93) : alpha;
    // Soot and slicks draw under the smoke and fire; the shock front over the smoke.
    this.mesh.renderOrder = kind === 'shock' ? 3 : 1;
  }

  /** `water` colours a shock ring from the water it spreads on (a splash's ring), not the warm flash of a blast. */
  spawn(x: number, y: number, z: number, s0: number, s1: number, life: number, alpha: number, flat: boolean, yaw: number, water = false): void {
    this.add({ x, y, z, s0, s1, life, alpha, flat, yaw, age: 0, water });
  }

  update(dt: number, camera: THREE.Camera, tint: number): void {
    this.run(dt, (m, n) => {
      const t = m.age / m.life;
      let size: number;
      let fade: number;
      if (this.kind === 'shock') {
        // Out fast, then slowing as it spreads; fading as it goes.
        size = m.s0 + (m.s1 - m.s0) * (1 - (1 - t) ** 3);
        fade = m.alpha * (1 - t) ** 1.5;
        if (m.water) sprayColour(m.x, m.z, 0.45, 1.3 * tint ** 1.5, this.c);
        else this.c.setRGB(1.3 * tint, 1.18 * tint, 1.0 * tint);
      } else if (this.kind === 'slick') {
        // Spreading out over its first seconds, then creeping on; fading out over its last ten.
        const k = Math.min(1, m.age / 5);
        size = m.s0 + (m.s1 - m.s0) * (0.75 * k * k * (3 - 2 * k) + 0.25 * Math.min(1, m.age / 25));
        fade = m.alpha * Math.min(1, m.age * 2) * Math.min(1, (m.life - m.age) / 10);
        this.c.setRGB(0.012, 0.011, 0.01);
      } else {
        size = m.s1;
        // Soot darkens in fast and fades over its last fifteen seconds.
        fade = m.alpha * Math.min(1, m.age * 6) * Math.min(1, (m.life - m.age) / 15);
        this.c.setRGB(0.018, 0.016, 0.014);
      }
      if (m.flat) this.q.setFromEuler(this.e.set(-Math.PI / 2, 0, m.yaw));
      else this.q.copy(camera.quaternion);
      this.m.compose(this.p.set(m.x, m.y, m.z), this.q, this.s.set(size, size, size));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.c);
      this.fade[n] = fade;
      return true;
    });
  }

  override dispose(): void {
    super.dispose();
    this.map.dispose();
  }
}
