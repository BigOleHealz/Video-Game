import * as THREE from 'three/webgpu';
import { RegionSlots } from './region-slots';
import { litPoolMaterial } from './lit-pool';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, instancedBufferAttribute, uniform } from 'three/tsl';
import type { Pose, PropPose } from '@game/shared';

const POLE_HEIGHT = 7;
const ARM = 1.6;
/** Candela at full night. Tuned by eye against the AgX exposure in world.ts. */
const LAMP_CANDELA = 450;
/** The light pool painted on the ground under each lamp (no real light): its radius (m), brightness and height. */
const POOL_RADIUS = 7.5;
const POOL_GLOW = 0.4;
/** Just over the kerb (0.11 m), so a pool that straddles it shows on the sidewalk too. */
const POOL_Y = 0.125;
/** A lamp in the real-light pool keeps this share of its painted pool (the spot light does the rest). */
const POOL_UNDER_SPOT = 0.3;

/**
 * Street lamps: instanced posts and heads, plus a small fixed pool of real spot lights that
 * follows the camera at night. The pool never changes size, so shaders don't recompile when
 * lights move between lamps. Every lamp also paints a soft warm pool of light on the ground under
 * it (one additive instanced draw), so lamps outside the real-light pool, and every lamp on a tier
 * with no real lights (Low), still light the street.
 */
export class StreetLights {
  readonly group = new THREE.Group();
  private posts: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private headMaterial: THREE.MeshStandardNodeMaterial;
  private pool: THREE.SpotLight[] = [];
  /** World position of each lamp's bulb. */
  private bulbs: THREE.Vector3[];
  /** Each lamp's standing matrix, and the ones a car knocked over (their light is out of the pool). */
  private rest: THREE.Matrix4[] = [];
  private down = new Set<number>();
  private readonly lamps: Pose[];
  private night = 0;
  private pools: THREE.InstancedMesh;
  private poolMaterial: THREE.MeshBasicNodeMaterial;
  private poolNight = uniform(0);
  /** Per lamp: how much of its painted pool shows (0 down, POOL_UNDER_SPOT while a spot light covers it, else 1). */
  private poolStrength: THREE.InstancedBufferAttribute;
  /** Which lamps the real-light pool covered last frame. */
  private spotted = new Set<number>();

  /**
   * `extra` are lights that have no lamp post of their own but share the pool: the Beach Club's party lighting over its
   * dance floor and pool, so the crowd isn't a row of silhouettes at night.
   */
  /**
   * Each lamp's instance slot, by region (region-slots.ts): the lamps of a far place (the Strip, 4.7 km out; Cayo
   * Pilar) are drawn only while `limit` shows their region.
   */
  private readonly slots: RegionSlots;
  /** Each lamp's matrix now: standing (`rest`) or where a car laid it. */
  private readonly current: THREE.Matrix4[] = [];

  constructor(lamps: Pose[], poolSize: number, castShadows: boolean, extra: readonly { x: number; y: number; z: number }[] = [], region: (lamp: Pose) => number = () => 0) {
    this.lamps = lamps;
    this.slots = new RegionSlots(lamps.map(region));
    const pole = new THREE.CylinderGeometry(0.07, 0.1, POLE_HEIGHT, 8).translate(0, POLE_HEIGHT / 2, 0);
    const arm = new THREE.BoxGeometry(0.08, 0.08, ARM).translate(0, POLE_HEIGHT - 0.1, -ARM / 2);
    const postGeometry = mergeGeometries([pole, arm])!;
    pole.dispose();
    arm.dispose();
    const headGeometry = new THREE.BoxGeometry(0.35, 0.12, 0.6).translate(0, POLE_HEIGHT - 0.2, -ARM + 0.1);
    const postMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x4a4d50, roughness: 0.5, metalness: 0.8 });
    this.headMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x222222, roughness: 0.4, emissive: 0xffc48a, emissiveIntensity: 0 });
    this.posts = new THREE.InstancedMesh(postGeometry, postMaterial, lamps.length);
    this.heads = new THREE.InstancedMesh(headGeometry, this.headMaterial, lamps.length);
    this.posts.castShadow = castShadows;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    this.bulbs = lamps.map((lamp, i) => {
      q.setFromAxisAngle(up, lamp.yaw);
      m.compose(new THREE.Vector3(lamp.x, 0, lamp.z), q, one);
      this.posts.setMatrixAt(this.slots.slot[i]!, m);
      this.heads.setMatrixAt(this.slots.slot[i]!, m);
      this.rest.push(m.clone());
      this.current.push(this.rest[i]!);
      return new THREE.Vector3(0, POLE_HEIGHT - 0.3, -ARM + 0.1).applyQuaternion(q).add(new THREE.Vector3(lamp.x, 0, lamp.z));
    });
    for (const e of extra) this.bulbs.push(new THREE.Vector3(e.x, e.y, e.z));
    this.group.add(this.posts, this.heads);

    // Painted light pools: a disc under each bulb, brightest under it and fading out, warm like the lamps.
    const poolGeometry = new THREE.PlaneGeometry(POOL_RADIUS * 2, POOL_RADIUS * 2).rotateX(-Math.PI / 2);
    this.poolStrength = new THREE.InstancedBufferAttribute(new Float32Array(lamps.length).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
    const strength = instancedBufferAttribute(this.poolStrength, 'float' as const) as unknown as ReturnType<typeof float>;
    this.poolMaterial = litPoolMaterial({ name: 'lamp-pools', warmth: new THREE.Color(1.0, 0.72, 0.46), strength: strength.mul(this.poolNight.mul(POOL_GLOW)) });
    this.pools = new THREE.InstancedMesh(poolGeometry, this.poolMaterial, lamps.length);
    this.pools.name = 'lamp-pools';
    this.pools.renderOrder = 1;
    // A pool under each lamp post's bulb only (the extra lights hang over the club's deck, not a street).
    for (let i = 0; i < lamps.length; i++) this.pools.setMatrixAt(this.slots.slot[i]!, m.makeTranslation(this.bulbs[i]!.x, POOL_Y, this.bulbs[i]!.z));
    this.pools.visible = false;
    this.group.add(this.pools);
    this.setCount();

    for (let i = 0; i < Math.min(poolSize, this.bulbs.length); i++) {
      const light = new THREE.SpotLight(0xffc48a, 0, 30, 1.1, 1, 2);
      light.castShadow = false;
      light.visible = false;
      this.group.add(light, light.target);
      this.pool.push(light);
    }
  }

  /**
   * Lamp `i` knocked over by a car: drawn at `pose` (its foot and rotation, shared/props.ts), or standing again
   * with null. A lamp that's down drops out of the light pool.
   */
  place(i: number, pose: PropPose | null): void {
    const lamp = this.lamps[i];
    if (!lamp) return;
    let m = this.rest[i]!;
    if (pose) {
      m = this.scratch.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), this.one);
      this.down.add(i);
    } else this.down.delete(i);
    this.current[i] = pose ? m.clone() : m;
    this.poolStrength.setX(this.slots.slot[i]!, pose ? 0 : 1);
    this.poolStrength.needsUpdate = true;
    this.posts.setMatrixAt(this.slots.slot[i]!, m);
    this.heads.setMatrixAt(this.slots.slot[i]!, m);
    this.posts.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    // A fallen pole can lie outside the instances' old bounds.
    this.posts.boundingSphere = null;
    this.heads.boundingSphere = null;
  }

  /**
   * Draws the regions `mask` sets (bit r for region r; region 0 always) and leaves the rest out: an instanced mesh
   * draws every instance wherever it stands, so a far place's lamps are dropped while the camera is far from it.
   */
  limit(mask: number): void {
    if (!this.slots.show(mask)) return;
    const pool = new THREE.Matrix4();
    for (let i = 0; i < this.lamps.length; i++) {
      const k = this.slots.slot[i]!;
      this.posts.setMatrixAt(k, this.current[i]!);
      this.heads.setMatrixAt(k, this.current[i]!);
      this.pools.setMatrixAt(k, pool.makeTranslation(this.bulbs[i]!.x, POOL_Y, this.bulbs[i]!.z));
      this.poolStrength.setX(k, this.down.has(i) ? 0 : this.spotted.has(i) ? POOL_UNDER_SPOT : 1);
    }
    for (const mesh of [this.posts, this.heads, this.pools]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
    this.poolStrength.needsUpdate = true;
    this.setCount();
  }

  private setCount(): void {
    this.posts.count = this.slots.count;
    this.heads.count = this.slots.count;
    this.pools.count = this.slots.count;
  }

  /** Whether a lamp post is drawn standing upright within `r` of (x, z), read from the instances (for tests). */
  uprightNear(x: number, z: number, r = 0.5): boolean {
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let i = 0; i < this.posts.count; i++) {
      this.posts.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      if (Math.hypot(at.x - x, at.z - z) > r) continue;
      up.set(0, 1, 0).transformDirection(m);
      if (up.y > 0.9) return true;
    }
    return false;
  }

  private readonly scratch = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** night: 0 by day, 1 at full dark. Lamps fade in at dusk. */
  setNight(night: number): void {
    this.night = night;
    this.headMaterial.emissiveIntensity = 6 * night;
    this.poolNight.value = night;
    this.pools.visible = night > 0.01;
  }

  /** Moves the light pool onto the lamps nearest the camera. Cheap; call every frame. */
  update(focus: THREE.Vector3): void {
    const intensity = LAMP_CANDELA * this.night;
    // By day the pool is switched off entirely, so shaders don't pay for it. That costs one
    // shader rebuild at dusk and dawn, which is cheaper than four idle lights all day.
    const on = intensity > 0;
    for (const light of this.pool) light.visible = on;
    if (!on) {
      this.markSpotted([]);
      return;
    }
    const order = this.bulbs
      .map((b, i) => ({ i, d: this.down.has(i) ? Infinity : (b.x - focus.x) ** 2 + (b.z - focus.z) ** 2 }))
      .sort((a, b) => a.d - b.d);
    // The first lamp outside the pool sets the edge; pool lights fade out as they near it, so handoffs don't pop.
    const edge = Math.sqrt(order[this.pool.length]?.d ?? Infinity);
    this.pool.forEach((light, k) => {
      const { i, d } = order[k]!;
      const bulb = this.bulbs[i]!;
      light.position.copy(bulb);
      light.target.position.set(bulb.x, 0, bulb.z);
      light.intensity = Number.isFinite(d) ? intensity * Math.min(1, Math.max(0, (edge - Math.sqrt(d)) / 8)) : 0;
    });
    this.markSpotted(order.slice(0, this.pool.length).filter((o) => Number.isFinite(o.d)).map((o) => o.i));
  }

  /** Dims the painted pools of the lamps a real spot light now covers, and restores the rest. */
  private markSpotted(lit: number[]): void {
    // Only lamp posts have painted pools (the club's extra bulbs come after them).
    const now = new Set(lit.filter((i) => i < this.lamps.length));
    let changed = false;
    for (const i of this.spotted) {
      if (now.has(i)) continue;
      this.poolStrength.setX(this.slots.slot[i]!, this.down.has(i) ? 0 : 1);
      changed = true;
    }
    for (const i of now) {
      if (this.spotted.has(i)) continue;
      this.poolStrength.setX(this.slots.slot[i]!, POOL_UNDER_SPOT);
      changed = true;
    }
    this.spotted = now;
    if (changed) this.poolStrength.needsUpdate = true;
  }

  dispose(): void {
    this.posts.geometry.dispose();
    (this.posts.material as THREE.Material).dispose();
    this.heads.geometry.dispose();
    this.headMaterial.dispose();
    this.posts.dispose();
    this.heads.dispose();
    this.pools.geometry.dispose();
    this.poolMaterial.dispose();
    this.pools.dispose();
    for (const light of this.pool) light.dispose();
  }
}
