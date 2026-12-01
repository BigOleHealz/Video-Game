import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createRng, HitZone, WATER_LEVEL } from '@game/shared';
import type { QualityTier } from './quality';
import type { Rig } from './ragdoll/rig';
import { releaseClone } from './release';

/**
 * Dismemberment, drawn. The server says which part a killing round (or sword cut) took off (ShotEvent.zone/sever),
 * so every client loses the same limb; everything from there is client-only and seeded, like building debris:
 *
 * - the limb itself flies off: a copy of the body's own skinned mesh showing only that limb, tumbling under gravity,
 *   bouncing and coming to rest on the ground, bleeding from the cut;
 * - a head bursts into skull shards, brain and scalp that spatter the street and the wall behind;
 * - every stump gets a wound (meat, fat, a bone end) and pumps blood in weakening spurts.
 *
 * All of it lives in per-tier pools, recycled oldest first, and goes with the world session's dispose().
 */

export interface DismemberProfile {
  /** Limbs lying about at once (each is a skinned draw). */
  limbs: number;
  /** Bone and brain chunks alive at once, and how many one head throws. */
  chunks: number;
  perHead: number;
  /** Stumps still pumping at once. */
  bleeders: number;
  /** Seconds a limb or chunk lies before it's gone. */
  life: number;
}

export const DISMEMBER: Record<QualityTier, DismemberProfile> = {
  low: { limbs: 3, chunks: 48, perHead: 16, bleeders: 3, life: 25 },
  medium: { limbs: 8, chunks: 140, perHead: 30, bleeders: 8, life: 60 },
  high: { limbs: 14, chunks: 240, perHead: 42, bleeders: 14, life: 90 },
};

/** The ragdoll part (ragdoll/rig.ts) each hit zone takes off. */
export function zonePart(zone: HitZone): string | null {
  switch (zone) {
    case HitZone.Head: return 'head';
    case HitZone.LUpperArm: return 'Lupperarm';
    case HitZone.LForearm: return 'Lforearm';
    case HitZone.RUpperArm: return 'Rupperarm';
    case HitZone.RForearm: return 'Rforearm';
    case HitZone.LThigh: return 'Lthigh';
    case HitZone.LCalf: return 'Lcalf';
    case HitZone.RThigh: return 'Rthigh';
    case HitZone.RCalf: return 'Rcalf';
    default: return null;
  }
}

/** Parts a blast can take, as ragdoll part names. */
export const BLAST_PARTS = ['Lupperarm', 'Rupperarm', 'Lforearm', 'Rforearm', 'Lthigh', 'Rthigh', 'Lcalf', 'Rcalf', 'head'] as const;

/** Which parts a blast of `strength` (0..1 by distance) takes off a body: more the closer it was, the same on every client for one body and tick. */
export function blastParts(key: string, tick: number, strength: number): string[] {
  if (strength < 0.45) return [];
  let h = tick * 2654435761;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const rng = createRng(h >>> 0);
  const count = strength > 0.85 ? 3 : strength > 0.65 ? 2 : 1;
  const pool = [...BLAST_PARTS];
  const out: string[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  return out;
}

/**
 * A stump's wound, `size` square, seen end on: a bone end (cortex round dark marrow) in torn, fibrous meat, a broken
 * ring of yellow fat and a ragged skin edge. Dark, because the street is lit bright and wet meat's albedo is low.
 */
export function woundPixels(seed: number, size = 128): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(seed);
  const cells = 12;
  const lattice = Array.from({ length: (cells + 1) * (cells + 1) }, () => rng.next());
  const noise = (u: number, v: number): number => {
    const x = ((u % 1) + 1) % 1 * cells;
    const y = ((v % 1) + 1) % 1 * cells;
    const i = Math.min(cells - 1, Math.floor(x));
    const j = Math.min(cells - 1, Math.floor(y));
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number): number => lattice[b * (cells + 1) + a]!;
    return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy;
  };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      const a = Math.atan2(v, u) / (Math.PI * 2) + 0.5;
      const n = noise(u + 0.5, v + 0.5);
      // Two finer octaves: fibres running round the limb (stretched along the angle), and small irregular clots.
      const fibre = noise(a * 7, r * 2.5) * 0.6 + noise(a * 17, r * 5) * 0.4;
      const fine = noise(u * 4 + 0.5, v * 4 + 0.5) * 0.55 + noise(u * 9 + 0.5, v * 9 + 0.5) * 0.45;
      const edge = 0.88 + (noise(a * 3, 0.3) - 0.5) * 0.1;
      let c: [number, number, number];
      if (r < 0.1) c = [52 + 20 * n, 8, 8];
      else if (r < 0.17) c = [182 + 20 * n, 166 + 18 * n, 136 + 16 * n];
      else if (r < edge) {
        const clot = fine < 0.3 ? 0.45 : fine < 0.36 ? 0.7 : 1;
        const k = 0.55 + 0.6 * fibre;
        c = [(62 + 44 * k) * clot, (3 + 5 * k) * clot, (5 + 5 * k) * clot];
      } else if (r < edge + 0.05) c = fine > 0.42 ? [146 + 24 * n, 112 + 18 * n, 66 + 14 * n] : [96, 10, 10];
      else c = [74 + 16 * n, 26 + 8 * n, 22 + 6 * n];
      const k = (j * size + i) * 4;
      data[k] = Math.round(Math.min(255, c[0]));
      data[k + 1] = Math.round(Math.min(255, c[1]));
      data[k + 2] = Math.round(Math.min(255, c[2]));
      data[k + 3] = 255;
    }
  }
  return data;
}

/**
 * The wound mesh in its own unit frame: +Y out of the stump, radius 1. The cut face (a slight dome with a ragged,
 * barely raised rim), a short tube of meat running back into the body (so it reads as a solid cut limb from the side,
 * and fills the gap where the body's own mesh folds into the joint) and a splintered bone end sticking out.
 */
export function woundGeometry(seed: number, head = false): THREE.BufferGeometry {
  const rng = createRng(seed);
  const sides = 18;
  const disc = new THREE.CircleGeometry(1, sides).rotateX(-Math.PI / 2);
  const pos = disc.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-6) {
      pos.setY(i, 0.07);
      continue;
    }
    const k = 0.92 + rng.next() * 0.14;
    pos.setXYZ(i, x * k, rng.next() * (head ? 0.16 : 0.1), z * k);
  }
  disc.computeVertexNormals();
  const tube = new THREE.CylinderGeometry(1, 0.9, 0.8, sides, 1, true).translate(0, -0.4, 0);
  const tp = tube.getAttribute('position') as THREE.BufferAttribute;
  const tuv = tube.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const a = Math.atan2(tp.getZ(i), tp.getX(i));
    const k = tp.getY(i) > -0.01 ? 0.94 + rng.next() * 0.1 : 1;
    tp.setXYZ(i, tp.getX(i) * k, tp.getY(i), tp.getZ(i) * k);
    // The meat ring of the texture, round the tube.
    const ring = 0.3 + (tp.getY(i) + 0.8) * 0.12;
    tuv.setXY(i, 0.5 + Math.cos(a) * ring, 0.5 + Math.sin(a) * ring);
  }
  tube.computeVertexNormals();
  // The bone end: a splintered stub a little off centre (the spine at the neck).
  const bone = new THREE.CylinderGeometry(head ? 0.2 : 0.16, head ? 0.24 : 0.19, head ? 0.5 : 0.5, 6, 1).translate(head ? -0.12 : 0.05, head ? 0.22 : 0.22, 0.03);
  const top = bone.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < top.count; i++) if (top.getY(i) > 0.3) top.setY(i, top.getY(i) + (rng.next() - 0.5) * 0.2);
  bone.computeVertexNormals();
  // All of the bone samples the texture's bone ring.
  const uv = bone.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + 0.068, 0.5);
  const merged = mergeGeometries([disc.toNonIndexed(), tube.toNonIndexed(), bone.toNonIndexed()]);
  disc.dispose();
  tube.dispose();
  bone.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/** The wounds: two shared meshes' worth of geometry (limb, neck) and one material. */
class Stumps {
  private map: THREE.DataTexture;
  readonly material: THREE.MeshStandardNodeMaterial;
  private limb = woundGeometry(5);
  private neck = woundGeometry(9, true);

  constructor() {
    const size = 128;
    this.map = new THREE.DataTexture(woundPixels(31, size), size, size);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.magFilter = THREE.LinearFilter;
    this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.generateMipmaps = true;
    this.map.needsUpdate = true;
    // Wet: low roughness so it catches the light.
    this.material = new THREE.MeshStandardNodeMaterial({ map: this.map, roughness: 0.3, metalness: 0, side: THREE.DoubleSide });
  }

  /** A wound of `radius` (m): a group (the frame whoever places it orients and scales) holding the mesh, turned by `spin` about the stump. */
  make(radius: number, part: string, spin: number): THREE.Group {
    const mesh = new THREE.Mesh(part === 'head' ? this.neck : this.limb, this.material);
    mesh.scale.setScalar(radius);
    mesh.rotation.y = spin;
    mesh.userData.gore = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    const cap = new THREE.Group();
    cap.add(mesh);
    cap.userData.gore = true;
    cap.name = 'stump';
    return cap;
  }

  dispose(): void {
    this.limb.dispose();
    this.neck.dispose();
    this.map.dispose();
    this.material.dispose();
  }
}

/** Ground and wall queries: a ray against the static world, distance to the hit or null. */
export type CastRay = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => number | null;

/** What the gore around dismemberment draws with (fx.ts sprays, gore.ts splats). */
export interface GoreSinks {
  gush(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount: number, floor: number): void;
  burst(x: number, y: number, z: number, dx: number, dz: number, amount: number, floor: number): void;
  splat(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number): void;
  /** A piece hitting open water: white water at (x, z), `size` its scale. */
  splash?(x: number, z: number, size: number): void;
}

/** True where (x, z) is open bay with nothing to land on: gore that falls there splashes and sinks instead of resting on air. */
export type IsWater = (x: number, z: number) => boolean;

/** How fast a limb in the bay sinks (m/s) once the water has slowed it, and how deep it goes before it is dropped. */
export const LIMB_SINK_SPEED = 0.45;
export const LIMB_SINK_DEPTH = 2.2;

interface Limb {
  holder: THREE.Group;
  clone: THREE.Object3D;
  bone: THREE.Bone;
  /** Top bones of the rest of the body, collapsed into the cut: each with its parent's inverse world matrix. */
  rest: { bone: THREE.Bone; parentInv: THREE.Matrix4 }[];
  scale: THREE.Vector3;
  /** Centre of mass (world) and velocity; the bone's world rotation and spin (rad/s, world). */
  com: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  /** The joint (bone origin) and the far end, from the centre of mass in the limb's own frame. */
  joint: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
  age: number;
  rest_t: number;
  settled: boolean;
  landed: boolean;
  /** Gone into the bay: sinking, with no ground to land on. */
  sunk: boolean;
  bleed: number;
}

const GRAVITY = 9.81;

/** Severed limbs: the body's own mesh, minus the body, thrown and tumbling until it lies still. */
class Limbs {
  private list: Limb[] = [];
  private rng = createRng(77);
  private tq = new THREE.Quaternion();
  private tv = new THREE.Vector3();
  private tw = new THREE.Vector3();
  private tm = new THREE.Matrix4();

  constructor(private scene: THREE.Object3D, private stumps: Stumps, private profile: DismemberProfile, private cast: CastRay, private sinks: GoreSinks, private isWater: IsWater) {}

  get active(): number {
    return this.list.length;
  }

  /** Copies `part` (and what hangs below it) off `rig` as it is posed now and throws it with velocity `v`. Call before the body's part is cut. */
  spawn(rig: Rig, part: string, v: THREE.Vector3): void {
    const rigPart = rig.parts.find((p) => p.def.name === part);
    if (!rigPart) return;
    while (this.list.length >= this.profile.limbs) this.remove(this.list.shift()!);
    const model = rig.model;
    model.updateWorldMatrix(true, true);
    const clone = cloneSkinned(model);
    model.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
    const holder = new THREE.Group();
    holder.name = 'severed-limb';
    holder.add(clone);
    holder.updateMatrixWorld(true);
    let bone: THREE.Bone | null = null;
    clone.traverse((o) => {
      if (!bone && (o as THREE.Bone).isBone && o.name === rigPart.def.bone) bone = o as THREE.Bone;
    });
    if (!bone) return;
    const limbBone: THREE.Bone = bone;
    // Where the rest of the body is, seen from the limb: the stump end of the copy faces back that way.
    const toParent = limbBone.position.clone().negate().applyQuaternion(limbBone.quaternion.clone().invert()).normalize();
    holder.attach(limbBone);
    // Anything else hung on the body (a gun in the other hand, the body's own wounds) stays with the body.
    const drop: THREE.Object3D[] = [];
    clone.traverse((o) => {
      if (o.userData.gore || ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh)) drop.push(o);
    });
    limbBone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh && !o.userData.gore) drop.push(o);
    });
    for (const o of drop) o.removeFromParent();
    holder.traverse((o) => {
      o.frustumCulled = false;
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    // The rest of the body folds into the cut, so the copy shows only the limb with a ragged end.
    const rest: Limb['rest'] = [];
    clone.traverse((o) => {
      if ((o as THREE.Bone).isBone && !(o.parent as THREE.Bone | null)?.isBone) rest.push({ bone: o as THREE.Bone, parentInv: o.parent!.matrixWorld.clone().invert() });
    });
    const scale = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const joint = new THREE.Vector3();
    limbBone.matrixWorld.decompose(joint, q, scale);
    // The limb's centre of mass: along its capsule, further out for a whole arm or leg.
    const k = model.getWorldScale(this.tv).x;
    const bodyQ = q.clone().multiply(rigPart.restInv);
    const whole = part.endsWith('upperarm') || part.endsWith('thigh');
    const c = rigPart.capsule;
    const reach = whole ? 1.75 : part === 'head' ? 1 : 1.25;
    const com = c.center.clone().multiplyScalar(k * reach).applyQuaternion(bodyQ).add(joint);
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(c.rotation).applyQuaternion(bodyQ);
    const halfLength = (c.halfHeight * k + c.radius * k) * reach;
    const toLocal = q.clone().invert();
    const jointLocal = joint.clone().sub(com).applyQuaternion(toLocal);
    const endLocal = com.clone().addScaledVector(along, halfLength).sub(com).applyQuaternion(toLocal);
    if (endLocal.dot(jointLocal) > 0) endLocal.negate();
    // The copy's end tapers into the joint where the body folds away: a wider wound covers it with a full cut face.
    const cap = this.stumps.make(c.radius * k * 1.3, part, this.rng.next() * Math.PI * 2);
    cap.quaternion.setFromUnitVectors(this.tv.set(0, 1, 0), toParent);
    cap.scale.multiplyScalar(1 / Math.max(1e-6, scale.x));
    limbBone.add(cap);
    const spin = new THREE.Vector3(this.rng.next() - 0.5, this.rng.next() - 0.5, this.rng.next() - 0.5).multiplyScalar(14);
    this.scene.add(holder);
    const limb: Limb = { holder, clone, bone: limbBone, rest, scale, com, v: v.clone(), q, w: spin, joint: jointLocal, end: endLocal, radius: c.radius * k, age: 0, rest_t: 0, settled: false, landed: false, sunk: false, bleed: 0 };
    this.list.push(limb);
    this.pose(limb);
  }

  update(dt: number): void {
    for (let i = 0; i < this.list.length; i++) {
      const l = this.list[i]!;
      l.age += dt;
      if (l.age > this.profile.life) {
        this.remove(l);
        this.list.splice(i--, 1);
        continue;
      }
      if (!l.settled) this.step(l, Math.min(dt, 1 / 30));
      if (l.sunk && l.com.y < WATER_LEVEL - LIMB_SINK_DEPTH) {
        this.remove(l);
        this.list.splice(i--, 1);
        continue;
      }
      // Sinks out of sight at the very end.
      if (l.age > this.profile.life - 1.5) l.com.y -= dt * 0.12;
      this.pose(l);
    }
  }

  private step(l: Limb, dt: number): void {
    const from = this.tw.copy(l.com);
    l.v.y -= GRAVITY * dt;
    const drag = Math.exp(-0.15 * dt);
    l.v.multiplyScalar(drag);
    // Walls: a ray along this step's travel.
    const travel = l.v.length() * dt;
    if (travel > 1e-4) {
      const d = this.tv.copy(l.v).normalize();
      const t = this.cast(from.x, from.y, from.z, d.x, d.y, d.z, travel + l.radius);
      if (t !== null && d.y > -0.7) {
        // Off the wall, a dull thud: most of the speed goes.
        l.v.x *= -0.25;
        l.v.z *= -0.25;
        l.w.multiplyScalar(0.5);
        if (!l.landed) this.sinks.splat(from.x + d.x * t, from.y + d.y * t, from.z + d.z * t, -d.x, 0, -d.z, 0.5 + this.rng.next() * 0.3);
      } else l.com.addScaledVector(l.v, dt);
    }
    // Spin.
    const angle = l.w.length() * dt;
    if (angle > 1e-6) l.q.premultiply(this.tq.setFromAxisAngle(this.tv.copy(l.w).normalize(), angle)).normalize();
    // The ground under it, and its lowest end. Open bay has none: the water takes it.
    const open = l.sunk || this.cast(l.com.x, l.com.y + 0.5, l.com.z, 0, -1, 0, 60) === null;
    const water = open && this.isWater(l.com.x, l.com.z);
    const ground = water ? WATER_LEVEL : this.groundY(l.com);
    const jy = this.tv.copy(l.joint).applyQuaternion(l.q).y;
    const ey = this.tv.copy(l.end).applyQuaternion(l.q).y;
    const low = l.com.y + Math.min(jy, ey, 0) - l.radius;
    if (water) {
      if (low < WATER_LEVEL && !l.sunk) {
        l.sunk = true;
        l.landed = true;
        this.sinks.splash?.(l.com.x, l.com.z, 0.3 + Math.min(0.5, Math.max(0, -l.v.y) * 0.04));
      }
      if (l.sunk) {
        // Water drags it to a slow, turning sink.
        const slow = Math.exp(-3 * dt);
        l.v.x *= slow;
        l.v.z *= slow;
        l.v.y += (-LIMB_SINK_SPEED - l.v.y) * Math.min(1, dt * 4);
        l.w.multiplyScalar(Math.exp(-2 * dt));
        l.com.y += l.v.y * dt;
      }
    } else if (low < ground) {
      l.com.y += ground - low;
      const impact = -l.v.y;
      if (!l.landed && impact > 1.2) {
        l.landed = true;
        this.sinks.splat(l.com.x, ground, l.com.z, 0, 1, 0, 0.7 + this.rng.next() * 0.4);
      }
      l.v.y = impact > 1.5 ? impact * 0.22 : 0;
      const grip = Math.exp(-6 * dt);
      l.v.x *= grip;
      l.v.z *= grip;
      l.w.multiplyScalar(Math.exp(-5 * dt));
      // Topples to lie along the ground: turn the limb's long axis toward level.
      const axis = this.tv.copy(l.end).sub(l.joint).applyQuaternion(l.q).normalize();
      const level = new THREE.Vector3(axis.x, 0, axis.z);
      if (level.lengthSq() > 1e-6) {
        level.normalize();
        const turn = this.tq.setFromUnitVectors(axis, level);
        const ease = new THREE.Quaternion().slerp(turn, Math.min(1, dt * 5));
        l.q.premultiply(ease).normalize();
      }
      if (l.v.lengthSq() < 0.04 && l.w.lengthSq() < 0.2) {
        l.rest_t += dt;
        if (l.rest_t > 0.6) l.settled = true;
      } else l.rest_t = 0;
    }
    // A thread of blood from the cut while it flies, and a little as it lands.
    l.bleed -= dt;
    if (l.bleed <= 0 && l.age < 2.5) {
      l.bleed = l.landed ? 0.3 : 0.07;
      const at = this.tv.copy(l.joint).applyQuaternion(l.q).add(l.com);
      const out = this.tw.copy(l.joint).applyQuaternion(l.q).normalize();
      if (!l.sunk) this.sinks.gush(at.x, at.y, at.z, out.x, out.y, out.z, l.landed ? 0.35 : 0.25, ground);
    }
  }

  private groundY(p: THREE.Vector3): number {
    const t = this.cast(p.x, p.y + 0.5, p.z, 0, -1, 0, 6);
    return t === null ? 0 : p.y + 0.5 - t;
  }

  private pose(l: Limb): void {
    const joint = this.tv.copy(l.joint).applyQuaternion(l.q).add(l.com);
    l.bone.position.copy(joint);
    l.bone.quaternion.copy(l.q);
    l.bone.scale.copy(l.scale);
    // Everything else collapses to a point in the cut.
    this.tm.compose(joint, l.q, this.tw.copy(l.scale).multiplyScalar(0.001));
    for (const r of l.rest) {
      const local = r.parentInv.clone().multiply(this.tm);
      local.decompose(r.bone.position, r.bone.quaternion, r.bone.scale);
    }
  }

  private remove(l: Limb): void {
    l.holder.removeFromParent();
    releaseClone(l.holder);
  }

  dispose(): void {
    for (const l of this.list) this.remove(l);
    this.list.length = 0;
  }
}

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  sx: number; sy: number; sz: number;
  ground: number;
  /** Distance to a wall along its throw, and how far it has gone. */
  wall: number;
  went: number;
  age: number;
  resting: boolean;
}

/** Bits of a head: skull shards, brain and scalp, thrown, bouncing once and lying where they land. One instanced draw. */
class Chunks {
  readonly mesh: THREE.InstancedMesh;
  private geometry: THREE.BufferGeometry;
  // Faceted: torn meat and broken bone, not polished pebbles.
  private material = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0, flatShading: true });
  private list: Chunk[] = [];
  private colors: THREE.Color[] = [];
  private rng = createRng(913);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private profile: DismemberProfile, private cast: CastRay, private sinks: GoreSinks, private isWater: IsWater) {
    // A lumpy, irregular blob rather than a clean polyhedron.
    const base = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv'));
    const pos = base.getAttribute('position') as THREE.BufferAttribute;
    const lump = createRng(3);
    for (let i = 0; i < pos.count; i++) {
      const k = 0.55 + lump.next() * 0.75;
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    }
    base.computeVertexNormals();
    this.geometry = base;
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, profile.chunks);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(profile.chunks * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.name = 'head-chunks';
  }

  get active(): number {
    return this.list.length;
  }

  private r(): number {
    return this.rng.next();
  }

  /** A head blown apart at (x, y, z) by a round travelling along (dx, dz) (unit), over ground at `ground`. */
  burst(x: number, y: number, z: number, dx: number, dz: number, ground: number): void {
    const n = this.profile.perHead;
    for (let i = 0; i < n; i++) {
      if (this.list.length >= this.profile.chunks) {
        this.list.shift();
        this.colors.shift();
      }
      const kind = i % 7 < 3 ? 'brain' : i % 7 < 5 ? 'skull' : 'scalp';
      const a = this.r() * Math.PI * 2;
      const spread = 0.8 + this.r() * 2.6;
      const on = 1 + this.r() * 5;
      const vx = dx * on + Math.cos(a) * spread;
      const vz = dz * on + Math.sin(a) * spread;
      const vy = 0.8 + this.r() * 3.6;
      const size = kind === 'brain' ? 0.022 + this.r() * 0.035 : kind === 'skull' ? 0.03 + this.r() * 0.035 : 0.02 + this.r() * 0.03;
      const flat = kind === 'skull' ? 0.28 : kind === 'scalp' ? 0.45 : 0.75 + this.r() * 0.2;
      // Where it would hit a wall along its throw (once, at the start).
      const h = Math.hypot(vx, vz) || 1;
      const wall = this.cast(x, y, z, vx / h, 0, vz / h, 6) ?? Infinity;
      this.list.push({
        x, y, z, vx, vy, vz,
        spin: new THREE.Vector3(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).multiplyScalar(22),
        rot: new THREE.Euler(this.r() * 6, this.r() * 6, this.r() * 6),
        sx: size, sy: size * flat, sz: size * (0.7 + this.r() * 0.5),
        ground, wall, went: 0, age: 0, resting: false,
      });
      // Brain is pink-grey under a coat of blood; bone is pale where it isn't bloodied; scalp is dark meat and hair.
      const color = kind === 'brain' ? (this.r() < 0.4 ? 0x84504e : this.r() < 0.6 ? 0x6a2c2c : 0x4e1a1a) : kind === 'skull' ? (this.r() < 0.45 ? 0xa89a80 : 0x5e2a22) : this.r() < 0.5 ? 0x320404 : 0x1e1410;
      this.colors.push(new THREE.Color(color));
    }
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const g = this.list[i]!;
      g.age += dt;
      if (g.age >= this.profile.life) {
        this.list.splice(i, 1);
        this.colors.splice(i, 1);
        i--;
        continue;
      }
      if (!g.resting) {
        g.vy -= GRAVITY * dt;
        const step = Math.hypot(g.vx, g.vz) * dt;
        if (g.went + step >= g.wall) {
          // It hits the wall and slides down it, leaving a smear.
          const h = Math.hypot(g.vx, g.vz) || 1;
          const t = g.wall - g.went;
          this.sinks.splat(g.x + (g.vx / h) * t, g.y, g.z + (g.vz / h) * t, -g.vx / h, 0, -g.vz / h, 0.12 + g.sx * 4);
          g.x += (g.vx / h) * (t - 0.03);
          g.z += (g.vz / h) * (t - 0.03);
          g.vx = g.vz = 0;
          g.vy = Math.min(g.vy, 0) * 0.3;
          g.wall = Infinity;
        } else {
          g.x += g.vx * dt;
          g.z += g.vz * dt;
          g.went += step;
        }
        g.y += g.vy * dt;
        g.rot.x += g.spin.x * dt;
        g.rot.y += g.spin.y * dt;
        g.rot.z += g.spin.z * dt;
        const floor = g.ground + g.sy * 0.5;
        if (g.y <= floor) {
          // Thrown off a dock or a shore: over open bay there is nothing to lie on. It splashes in and is gone.
          if (this.isWater(g.x, g.z) && this.cast(g.x, g.y + 0.3, g.z, 0, -1, 0, 60) === null) {
            this.sinks.splash?.(g.x, g.z, 0.15);
            g.age = this.profile.life;
            g.y = WATER_LEVEL - 1;
            continue;
          }
          g.y = floor;
          const impact = -g.vy;
          if (impact > 2.2 && g.sy < g.sx * 0.5) {
            // Bone skitters once.
            g.vy = impact * 0.25;
            g.vx *= 0.45;
            g.vz *= 0.45;
          } else {
            g.resting = true;
            // Lies flat where it landed, leaving a little mark.
            g.rot.x = (this.r() - 0.5) * 0.4;
            g.rot.z = (this.r() - 0.5) * 0.4;
            if (this.r() < 0.6) this.sinks.splat(g.x, g.ground, g.z, 0, 1, 0, 0.1 + g.sx * 5);
          }
        }
      }
      const shrink = Math.min(1, (this.profile.life - g.age) / 1.5);
      this.m.compose(this.p.set(g.x, g.y, g.z), this.q.setFromEuler(g.rot), this.s.set(g.sx * shrink, g.sy * shrink, g.sz * shrink));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.c.copy(this.colors[i]!));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

/** A stump pumping blood: weaker each beat until it stops. */
interface Bleeder {
  cap: THREE.Object3D;
  age: number;
  life: number;
  beat: number;
  strength: number;
}

/** Seconds between spurts (a racing heart), and how long a stump pumps. */
export const BEAT = 0.42;
export const PUMP_SECONDS = 6;

/** How hard a stump spurts `age` seconds after the cut: strong at first, fading to nothing over `life`. */
export function spurtStrength(age: number, life = PUMP_SECONDS): number {
  if (age >= life) return 0;
  return Math.pow(1 - age / life, 1.5);
}

/** What dismemberment needs of the ragdolls. */
export interface Bodies {
  rigOf(key: string): Rig | null;
  isLimpDead(key: string): boolean;
  sever(key: string, part: string, living?: boolean): { cap: THREE.Object3D | null } | null;
  severed(key: string): string[];
  remember(key: string, part: string): void;
}

/** A cut the server called, waiting for the body to go limp here (deaths draw about 100 ms behind). */
interface Pending {
  key: string;
  part: string;
  dir: [number, number, number];
  force: number;
  wait: number;
}

/** Seconds a called cut waits for its body before it's dropped (out of view, or never drawn). */
export const PENDING_SECONDS = 1.5;

export class Dismember {
  readonly group = new THREE.Group();
  private stumps = new Stumps();
  private limbs: Limbs;
  private chunks: Chunks;
  private bleeders: Bleeder[] = [];
  private rng = createRng(4711);
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private pending: Pending[] = [];
  /** Heads burst and limbs cut, for tests. */
  heads = 0;
  cuts = 0;
  /** Told when a body loses a part, by key (its pool spreads wider). */
  onCut?: (key: string) => void;

  constructor(readonly profile: DismemberProfile, private cast: CastRay, private sinks: GoreSinks, private isWater: IsWater = () => false) {
    this.group.name = 'dismember';
    this.limbs = new Limbs(this.group, this.stumps, profile, cast, sinks, isWater);
    this.chunks = new Chunks(profile, cast, sinks, isWater);
    this.group.add(this.chunks.mesh);
  }

  get counts(): { limbs: number; chunks: number; bleeders: number; heads: number; cuts: number } {
    return { limbs: this.limbs.active, chunks: this.chunks.active, bleeders: this.bleeders.length, heads: this.heads, cuts: this.cuts };
  }

  /** The wound for a stump, for the ragdolls (ragdolls.stumps). */
  stump(radius: number, part: string): THREE.Object3D {
    return this.stumps.make(radius, part, this.rng.next() * Math.PI * 2);
  }

  /**
   * A part is about to come off `rig` (still whole), hit along (dx, dy, dz) (unit) by something of `force` (1 a
   * rifle round, more for a blast). Throws the limb, or bursts the head. Call ragdolls.sever after, then `bleed`.
   */
  before(rig: Rig, part: string, dx: number, dy: number, dz: number, force = 1): void {
    const rigPart = rig.parts.find((p) => p.def.name === part);
    if (!rigPart) return;
    const at = rigPart.bone.getWorldPosition(this.v);
    const flat = Math.hypot(dx, dz) || 1;
    const ground = this.groundUnder(at);
    if (part === 'head') {
      this.heads++;
      // The middle of the skull: the head body's centre, above the head bone (the top of the neck).
      const k = rig.model.getWorldScale(this.w).x;
      const bodyQ = rigPart.bone.getWorldQuaternion(this.q).multiply(rigPart.restInv);
      const head = rigPart.capsule.center.clone().multiplyScalar(k).applyQuaternion(bodyQ).add(at);
      this.chunks.burst(head.x, head.y, head.z, dx / flat, dz / flat, ground);
      this.sinks.burst(head.x, head.y, head.z, dx / flat, dz / flat, force, ground);
      // The wall behind gets the worst of it; the ground beyond takes a wide spray.
      const wall = this.cast(head.x, head.y, head.z, dx / flat, 0, dz / flat, 3.5);
      if (wall !== null) this.sinks.splat(head.x + (dx / flat) * wall, head.y, head.z + (dz / flat) * wall, -dx / flat, 0, -dz / flat, 1.3 + this.rng.next() * 0.5);
      for (let i = 0; i < 3; i++) {
        const d = 0.8 + this.rng.next() * 2;
        const side = (this.rng.next() - 0.5) * 1.4;
        this.sinks.splat(head.x + (dx / flat) * d - (dz / flat) * side, ground, head.z + (dz / flat) * d + (dx / flat) * side, 0, 1, 0, 0.7 + this.rng.next() * 0.6);
      }
      return;
    }
    this.cuts++;
    // Knocked a metre or two clear, tumbling: a round has little push of its own; a blast throws it far.
    const speed = (1.4 + this.rng.next() * 1.8) * force;
    const v = new THREE.Vector3((dx / flat) * speed, 0.8 + this.rng.next() * 1.4 * force + Math.max(0, dy) * speed, (dz / flat) * speed);
    this.limbs.spawn(rig, part, v);
    this.sinks.burst(at.x, at.y, at.z, dx / flat, dz / flat, 0.35 * force, ground);
  }

  /** The server says `part` came off `key`, hit along `dir`: done as soon as the body lies dead here. */
  call(key: string, part: string, dir: readonly [number, number, number], force = 1): void {
    this.pending.push({ key, part, dir: [dir[0], dir[1], dir[2]], force, wait: PENDING_SECONDS });
  }

  /** Cuts `part` off a dead body now: the limb flies (or the head bursts), the stump bleeds. False if it couldn't. */
  cut(bodies: Bodies, key: string, part: string, dir: readonly [number, number, number], force = 1): boolean {
    const rig = bodies.rigOf(key);
    if (!rig || !bodies.isLimpDead(key) || bodies.severed(key).includes(part)) return false;
    this.before(rig, part, dir[0], dir[1], dir[2], force);
    const cut = bodies.sever(key, part);
    if (!cut) return false;
    this.bleed(cut.cap, part === 'head' ? 1.3 : 1);
    this.onCut?.(key);
    return true;
  }

  /** Called cuts whose bodies have gone limp: do them; drop the ones that waited too long. */
  settle(bodies: Bodies, dt: number): void {
    for (let i = 0; i < this.pending.length; i++) {
      const c = this.pending[i]!;
      c.wait -= dt;
      if (bodies.isLimpDead(c.key)) this.cut(bodies, c.key, c.part, c.dir, c.force);
      else if (c.wait > 0) continue;
      // Never drawn here (out of view, past the draw limit): it's missing the part when it is.
      else if (!bodies.rigOf(c.key)) bodies.remember(c.key, c.part);
      this.pending.splice(i--, 1);
    }
  }

  /** The stump left by a cut (its wound): it pumps blood for a few seconds. `strength` 1 is a fresh arterial bleed. */
  bleed(cap: THREE.Object3D | null, strength = 1): void {
    if (!cap) return;
    while (this.bleeders.length >= this.profile.bleeders) this.bleeders.shift();
    this.bleeders.push({ cap, age: 0, life: PUMP_SECONDS * (0.8 + this.rng.next() * 0.4), beat: 0, strength });
  }

  private groundUnder(p: THREE.Vector3): number {
    const t = this.cast(p.x, p.y + 0.3, p.z, 0, -1, 0, 4);
    return t === null ? (this.isWater(p.x, p.z) ? WATER_LEVEL : p.y - 1.6) : p.y + 0.3 - t;
  }

  update(dt: number): void {
    this.limbs.update(dt);
    this.chunks.update(dt);
    for (let i = 0; i < this.bleeders.length; i++) {
      const b = this.bleeders[i]!;
      b.age += dt;
      // Gone with the body (forgotten, respawned) or bled out.
      if (b.age >= b.life || !inScene(b.cap)) {
        this.bleeders.splice(i--, 1);
        continue;
      }
      b.beat -= dt;
      if (b.beat > 0) continue;
      b.beat += BEAT * (0.9 + this.rng.next() * 0.2);
      b.cap.updateWorldMatrix(true, false);
      const at = this.v.setFromMatrixPosition(b.cap.matrixWorld);
      const out = this.w.set(0, 1, 0).applyQuaternion(b.cap.getWorldQuaternion(this.q)).normalize();
      const k = spurtStrength(b.age, b.life) * b.strength;
      if (k > 0.02) this.sinks.gush(at.x, at.y, at.z, out.x, out.y, out.z, k, this.groundUnder(at));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.limbs.dispose();
    this.chunks.dispose();
    this.stumps.dispose();
    this.bleeders.length = 0;
    this.pending.length = 0;
  }
}

function inScene(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p.parent) p = p.parent;
  return (p as THREE.Scene).isScene === true;
}
