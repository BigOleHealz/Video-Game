import * as THREE from 'three/webgpu';
import type { Screamer } from './audio/screams';

/**
 * Fire on people, beyond the flames on the living (Effects.burnBody): screams from everyone burning on their feet,
 * and the bodies of the burnt. Someone who dies burning (or a body caught in a flamethrower's stream) keeps burning
 * where it lies, flames all over it, charring black; then it smoulders, embers and a thread of smoke, and stays a
 * blackened corpse until the body is cleared.
 *
 * All of it is client-side, worked out the same way by every client from what the snapshot says: who is burning, and
 * who is dead. The charring is the body's own materials darkened (per-body copies of the same material type, so no
 * new shaders compile and nothing blinks while one does), with a hot orange glow through the emissive while it burns.
 * No lights: the glow is emissive and the flames are the shared fire puffs.
 */

/** A body for the fire: its drawn root (a ragdoll moves the bones within it), whether it's dead, and its voice. */
export interface BurnBody {
  root: THREE.Object3D;
  dead: boolean;
  female: boolean;
}

/** What draws the fire (Effects). Points are bone positions over the body, in world space. */
export interface CorpseFire {
  burnCorpse(key: number, points: readonly THREE.Vector3[], flame: number, smoulder: number, dt: number): void;
  keepCorpses(keys: ReadonlySet<number>): void;
}

/** A body burns this long (s) where it lies: full flames, then dying down over the last CORPSE_FADE. */
export const CORPSE_FLAME = 14;
const CORPSE_FADE = 4;
/** Then smoulders (embers and smoke) until this long after it caught (s). */
export const CORPSE_SMOULDER = 45;
/** Charred through this long after it caught (s). */
export const CHAR_SECONDS = 7;
/** A charred body's albedo: this share of what it was (almost black). */
const CHAR_DARK = 0.012;
/**
 * The glow of the burning body through its emissive (linear): a dull red heat under the flames, not a lamp (a strong
 * glow over the whole body read as an orange statue, and any left once the flames die tints the black wine-red).
 * Only while it flames; the embers after are particles.
 */
const GLOW = new THREE.Color(0.12, 0.018, 0.001);
/** Someone seen burning within this long (s) before they're seen dead died burning. */
const DIED_BURNING = 1.5;
/** Bodies burning at once, at most (the oldest go out first). */
const MAX_CORPSES = 12;
/** Bones the flames come off, by Rocketbox name. */
const FIRE_BONES = ['Bip01_Pelvis', 'Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Head', 'Bip01_L_Thigh', 'Bip01_R_Thigh', 'Bip01_L_Calf', 'Bip01_R_Calf', 'Bip01_L_UpperArm', 'Bip01_R_UpperArm', 'Bip01_L_Forearm', 'Bip01_R_Forearm'];

/** How much flame a body that caught `t` s ago has (0..1). Pure, for tests. */
export function corpseFlame(t: number): number {
  if (t < 0 || t >= CORPSE_FLAME) return 0;
  return Math.min(1, (CORPSE_FLAME - t) / CORPSE_FADE);
}

/** How much a body smoulders `t` s after it caught (0..1): rising as the flames die, fading out by CORPSE_SMOULDER. */
export function corpseSmoulder(t: number): number {
  if (t < CORPSE_FLAME - CORPSE_FADE || t >= CORPSE_SMOULDER) return 0;
  const rise = Math.min(1, (t - (CORPSE_FLAME - CORPSE_FADE)) / CORPSE_FADE);
  return rise * Math.min(1, (CORPSE_SMOULDER - t) / 15);
}

/** How charred a body is `t` s after it caught (0..1): eased in, and it stays charred. Pure, for tests. */
export function charAmount(t: number): number {
  const k = Math.max(0, Math.min(1, t / CHAR_SECONDS));
  return k * k * (3 - 2 * k);
}

/** The glow through a burning body (0..1): only while it flames. */
export function corpseGlow(t: number): number {
  if (t < 0) return 0;
  return corpseFlame(t) * Math.min(1, t / 1.5);
}

interface Swap {
  mesh: THREE.Mesh;
  original: THREE.Material;
  copy: THREE.MeshStandardMaterial;
  color: THREE.Color;
  roughness: number;
  emissive: THREE.Color;
}

interface Corpse {
  root: THREE.Object3D;
  /** Seconds since it caught. */
  t: number;
  /** The bones the flames come off, and their world positions this frame. */
  bones: THREE.Object3D[];
  points: THREE.Vector3[];
  swaps: Swap[];
  /** The last char and glow written to the materials, so settled bodies cost nothing. */
  wrote: number;
}

export class Burns {
  private corpses = new Map<number, Corpse>();
  /** Seconds since each person was last seen burning. */
  private recent = new Map<number, number>();
  private time = 0;
  private head = new THREE.Vector3();
  /** Bodies caught (for tests and the debug readout). */
  caught = 0;

  constructor(private fx: CorpseFire, private body: (id: number) => BurnBody | null) {}

  /** Bodies burning or charred, by id, and how long since each caught (s). */
  get bodies(): { id: number; t: number; char: number; bones: number; at: number[] }[] {
    return [...this.corpses].map(([id, c]) => ({ id, t: c.t, char: charAmount(c.t), bones: c.bones.length, at: c.points[0] ? [c.points[0].x, c.points[0].y, c.points[0].z] : [] }));
  }

  /**
   * Once a frame: `burning` is who the snapshot says is on fire. Returns who is burning on their feet, at their heads,
   * for the screams.
   */
  update(burning: ReadonlySet<number>, dt: number): Screamer[] {
    this.time += dt;
    const screamers: Screamer[] = [];
    for (const id of burning) {
      this.recent.set(id, 0);
      const b = this.body(id);
      if (!b) continue;
      if (b.dead) this.light(id, b);
      else {
        const head = b.root.getObjectByName('Bip01_Head') ?? b.root.getObjectByName('Bip01 Head');
        if (head) head.getWorldPosition(this.head);
        else this.head.copy(b.root.position).setY(b.root.position.y + 1.6);
        screamers.push({ id, x: this.head.x, y: this.head.y, z: this.head.z, female: b.female });
      }
    }
    for (const [id, age] of this.recent) {
      if (burning.has(id)) continue;
      const t = age + dt;
      if (t > DIED_BURNING) {
        this.recent.delete(id);
        continue;
      }
      this.recent.set(id, t);
      const b = this.body(id);
      if (b?.dead) {
        this.light(id, b);
        this.recent.delete(id);
      }
    }
    const keys = new Set<number>();
    for (const [id, c] of this.corpses) {
      const b = this.body(id);
      // Gone (cleared, out of range), back on their feet (a respawn), or drawn afresh: put its own materials back.
      if (!b || !b.dead || b.root !== c.root) {
        this.drop(id);
        continue;
      }
      c.t += dt;
      this.char(c);
      const flame = corpseFlame(c.t);
      const smoulder = corpseSmoulder(c.t);
      if (flame <= 0 && smoulder <= 0) continue;
      for (let i = 0; i < c.bones.length; i++) c.bones[i]!.getWorldPosition(c.points[i]!);
      this.fx.burnCorpse(id, c.points, flame, smoulder, dt);
      keys.add(id);
    }
    this.fx.keepCorpses(keys);
    return screamers;
  }

  /** Sets how long ago a body caught (s): for screenshots and tests, to see it at any point of its fire. */
  age(id: number, t: number): void {
    const c = this.corpses.get(id);
    if (c) c.t = t;
  }

  /** Whether a body is burning, smouldering or charred (it doesn't bleed). */
  has(id: number): boolean {
    return this.corpses.has(id);
  }

  /** Whether a body is burning now (flames, not only smouldering). */
  burning(id: number): boolean {
    const c = this.corpses.get(id);
    return !!c && c.t < CORPSE_FLAME;
  }

  /**
   * A dead body in a flamethrower's stream (or one that died burning) catches: it burns again from the start of its
   * fire, but a body already charred stays charred.
   */
  ignite(id: number): void {
    const b = this.body(id);
    if (b?.dead) this.light(id, b, true);
  }

  private light(id: number, b: BurnBody, again = false): void {
    const c = this.corpses.get(id);
    if (c && c.root === b.root) {
      // Already burning: a fresh lick of fire only brings back the flames once they're dying down.
      if (again && c.t > CORPSE_FLAME - CORPSE_FADE) c.t = Math.max(CHAR_SECONDS, 1.5);
      return;
    }
    if (c) this.drop(id);
    if (this.corpses.size >= MAX_CORPSES) {
      // The oldest is let go (its own materials back): a dozen bodies on fire at once is plenty.
      let oldest = -1;
      let most = -1;
      for (const [k, o] of this.corpses) if (o.t > most) [oldest, most] = [k, o.t];
      if (oldest >= 0) this.drop(oldest);
    }
    const bones: THREE.Object3D[] = [];
    for (const name of FIRE_BONES) {
      const bone = b.root.getObjectByName(name) ?? b.root.getObjectByName(name.replace(/_/g, ' '));
      if (bone) bones.push(bone);
    }
    if (!bones.length) bones.push(b.root);
    this.corpses.set(id, { root: b.root, t: 0, bones, points: bones.map(() => new THREE.Vector3()), swaps: [], wrote: -1 });
    this.caught++;
  }

  /** Darkens the body's own materials as it chars and glows them while it burns (per-body copies, made once). */
  private char(c: Corpse): void {
    const char = charAmount(c.t);
    const glow = corpseGlow(c.t);
    // A flicker in the glow while the fire is up; settled (charred, cold) bodies are written once and left.
    const flicker = glow > 0 ? 0.75 + 0.25 * Math.sin(this.time * 17 + c.t * 3) * Math.sin(this.time * 7.3) : 0;
    if (glow <= 0 && char === c.wrote) return;
    c.wrote = glow > 0 ? -1 : char;
    if (!c.swaps.length) {
      c.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const original = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (!mesh.isMesh || Array.isArray(original) || !original) return;
        const standard = original.isMeshStandardMaterial || (original as unknown as { isMeshStandardNodeMaterial?: boolean }).isMeshStandardNodeMaterial;
        if (!standard || !original.color || !original.emissive) return;
        const copy = original.clone();
        mesh.material = copy;
        c.swaps.push({ mesh, original, copy, color: original.color.clone(), roughness: original.roughness, emissive: original.emissive.clone() });
      });
    }
    for (const s of c.swaps) {
      s.copy.color.copy(s.color).multiplyScalar(1 - (1 - CHAR_DARK) * char);
      // A little warmth left in the black: charred, not painted.
      s.copy.color.r += 0.003 * char;
      s.copy.roughness = s.roughness + (1 - s.roughness) * char;
      s.copy.emissive.copy(s.emissive).lerp(GLOW, Math.min(1, glow * flicker));
    }
  }

  private drop(id: number): void {
    const c = this.corpses.get(id);
    if (!c) return;
    for (const s of c.swaps) {
      if (s.mesh.material === s.copy) s.mesh.material = s.original;
      s.copy.dispose();
    }
    this.corpses.delete(id);
  }

  dispose(): void {
    for (const id of [...this.corpses.keys()]) this.drop(id);
    this.recent.clear();
    this.fx.keepCorpses(new Set());
  }
}
