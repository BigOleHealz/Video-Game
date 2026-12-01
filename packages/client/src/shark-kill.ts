import * as THREE from 'three/webgpu';
import { MarinePhase, Species, WATER_LEVEL, type MarineSnapshot } from '@game/shared';

/**
 * A shark kill, drawn. The server says when a shark has killed someone and holds the body (MarinePhase.Feed, with
 * the victim as its target), so every client plays the same kill: the shark shakes the body (sea-life does that),
 * blood pours out in pulses, limbs tear away with gibs tumbling down through the water, each trailing blood, and
 * the victim screams, muffled and gurgling. All client-only. Gore 'reduced' keeps the blood and drops the tearing;
 * 'off' draws none of it.
 */

export type KillGore = 'full' | 'reduced' | null;

/** Seconds between blood pulses while the shark shakes its kill. */
export const PULSE_EVERY = 0.35;
/** When limbs tear off, seconds into the kill (full gore). */
export const TEARS = [0.55, 1.5] as const;
/** The limbs a shark can take, as ragdoll part names. */
export const LIMBS = ['Lupperarm', 'Rupperarm', 'Lthigh', 'Rthigh'] as const;

export type KillEvent =
  | { kind: 'start'; shark: number; victim: number }
  | { kind: 'pulse'; shark: number; victim: number; amount: number }
  | { kind: 'tear'; shark: number; victim: number; limb: (typeof LIMBS)[number] };

/** Decides what happens when, per kill. Pure, so it can be tested without a renderer. */
export class KillDirector {
  private readonly kills = new Map<number, { victim: number; t: number; pulse: number; tears: number }>();

  constructor(private readonly gore: KillGore) {}

  get active(): number {
    return this.kills.size;
  }

  step(dt: number, animals: readonly Pick<MarineSnapshot, 'id' | 'species' | 'phase' | 'target'>[]): KillEvent[] {
    const events: KillEvent[] = [];
    const feeding = new Set<number>();
    for (const a of animals) {
      if (a.species !== Species.Shark || a.phase !== MarinePhase.Feed || !a.target) continue;
      feeding.add(a.id);
      let k = this.kills.get(a.id);
      if (!k) {
        k = { victim: a.target, t: 0, pulse: 0, tears: 0 };
        this.kills.set(a.id, k);
        events.push({ kind: 'start', shark: a.id, victim: a.target });
        continue;
      }
      k.t += dt;
      if (this.gore === null) continue;
      k.pulse -= dt;
      if (k.pulse <= 0) {
        k.pulse += PULSE_EVERY;
        events.push({ kind: 'pulse', shark: a.id, victim: k.victim, amount: this.gore === 'full' ? 1 : 0.5 });
      }
      while (this.gore === 'full' && k.tears < TEARS.length && k.t >= TEARS[k.tears]!) {
        // Which limbs: picked from the shark and the victim, so every client tears the same ones.
        const limb = LIMBS[(a.id * 7 + k.victim * 3 + k.tears * 5) % LIMBS.length]!;
        k.tears++;
        events.push({ kind: 'tear', shark: a.id, victim: k.victim, limb });
      }
    }
    for (const id of [...this.kills.keys()]) if (!feeding.has(id)) this.kills.delete(id);
    return events;
  }
}

interface Gib {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  size: number;
  age: number;
  life: number;
  bleed: number;
  /** Rises to the surface and floats there (guts and blubber), instead of sinking. */
  float: boolean;
  /** Stretch on each axis (a strip of skin or a loop of gut is long and thin). */
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

/** What a chunk thrown by `burst` looks like and does. */
export interface GibLook {
  /** Rises and floats at the surface rather than sinking. */
  float?: boolean;
  color?: number;
  /** Stretch along the chunk's own axes. */
  stretch?: readonly [number, number, number];
  /** Seconds it lasts. */
  life?: number;
  /** Outward speed (m/s) at the start. */
  speed?: number;
}

/** Raw flesh: what a chunk is unless it says otherwise. */
export const FLESH = 0x6e1414;

/**
 * Chunks of flesh in the water, tumbling and trailing blood: a person's drift down, an animal blown apart sends its guts
 * and blubber up to float at the surface. One instanced draw (none while empty), recycled oldest first.
 */
export class Gibs {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry = new THREE.IcosahedronGeometry(1, 0);
  // White: each chunk's colour is its instance colour.
  private readonly material = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
  private readonly c = new THREE.Color();
  private readonly list: Gib[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private seed = 7;

  constructor(private readonly capacity: number, private readonly bleed: (x: number, y: number, z: number, amount: number) => void) {
    // Lumpy rather than round: squash the base shape a little.
    this.geometry.scale(1, 0.7, 0.85);
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'gibs';
  }

  get active(): number {
    return this.list.length;
  }

  /** `count` chunks thrown out from (x, y, z); `size` scales them (a limb is bigger than scraps). */
  burst(x: number, y: number, z: number, count: number, size = 1, look: GibLook = {}): void {
    const [sx, sy, sz] = look.stretch ?? [1, 1, 1];
    for (let i = 0; i < count; i++) {
      if (this.list.length >= this.capacity) this.list.shift();
      const a = this.r() * Math.PI * 2;
      const speed = (0.6 + this.r() * 1.6) * (look.speed ?? 1);
      this.list.push({
        x, y, z,
        vx: Math.cos(a) * speed, vy: look.float ? 0.4 + this.r() * 1.4 : (this.r() - 0.2) * 1.2, vz: Math.sin(a) * speed,
        spin: new THREE.Vector3(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).multiplyScalar(6),
        rot: new THREE.Euler(this.r() * 6, this.r() * 6, this.r() * 6),
        size: (i === 0 ? 0.14 : 0.04 + this.r() * 0.06) * size,
        age: 0, life: (look.life ?? 6) * (1 + this.r() * 0.5), bleed: this.r() * 0.4,
        float: look.float ?? false, sx, sy, sz, color: look.color ?? FLESH,
      });
    }
  }

  /** Takes the chunks within `r` of (x, y, z) (a shark's mouth going through them). Returns how many. */
  eat(x: number, y: number, z: number, r: number): number {
    let n = 0;
    for (const g of this.list) {
      if (g.age < g.life - 0.3 && Math.hypot(g.x - x, g.y - y, g.z - z) < r) {
        // Gone in a moment (shrinks away), so nothing pops.
        g.life = g.age + 0.3;
        n++;
      }
    }
    return n;
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const g = this.list[i]!;
      g.age += dt;
      if (g.age >= g.life) {
        this.list.splice(i--, 1);
        continue;
      }
      // Water drag, and a slow sink (or a rise to the surface, where it floats and bobs, drifting on the current).
      const drag = Math.exp(-2.2 * dt);
      g.vx *= drag;
      g.vz *= drag;
      g.vy = g.vy * drag + (g.float ? 1.6 : -0.5) * dt;
      g.x += g.vx * dt;
      g.z += g.vz * dt;
      if (g.float) {
        const top = WATER_LEVEL - 0.02 - g.size * g.sy * 0.3 + 0.03 * Math.sin(g.age * 1.7 + g.spin.x * 3);
        g.y = Math.min(top, g.y + g.vy * dt);
        if (g.y >= top - 0.05) {
          g.vy = 0;
          // Lying on the surface: the tumble dies away.
          g.spin.multiplyScalar(Math.exp(-1.2 * dt));
          g.x += 0.18 * dt;
          g.z += 0.08 * dt;
        }
      } else g.y = Math.min(WATER_LEVEL - 0.15, g.y + g.vy * dt);
      g.rot.x += g.spin.x * dt * drag;
      g.rot.y += g.spin.y * dt * drag;
      g.rot.z += g.spin.z * dt * drag;
      // Each trails a thread of blood, thinning as it goes.
      g.bleed -= dt;
      if (g.bleed <= 0 && g.age < (g.float ? 12 : g.life * 0.6)) {
        g.bleed = g.float ? 0.9 + g.age * 0.1 : 0.45;
        this.bleed(g.x, g.y, g.z, 0.12 + g.size);
      }
      const shrink = Math.min(1, (g.life - g.age) / 1);
      this.m.compose(this.p.set(g.x, g.y, g.z), this.q.setFromEuler(g.rot), this.s.set(g.sx, g.sy, g.sz).multiplyScalar(g.size * shrink));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n++, this.c.setHex(g.color));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }

  private r(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }
}
