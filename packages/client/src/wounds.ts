import * as THREE from 'three/webgpu';
import { createRng } from '@game/shared';
import type { QualityTier } from './quality';
import type { Rig } from './ragdoll/rig';

/**
 * Bullet wounds on bodies. Every round the server says hit someone (ShotEvent target and `to`) leaves a hole where it
 * went in, stuck to the bone under it so it moves with the body, alive or limp; every client sees the same holes
 * because they come from the server's hit point. A wound trickles blood while its owner lives, pours for a while
 * after they die, and once the body lies still each of the worst few starts a pool of its own on the ground.
 *
 * A shotgun shell that puts several pellets into someone's chest at close range leaves one torn, bloody mess there
 * instead of a neat pattern of holes, and throws much more blood.
 *
 * All of it is client-only and capped per tier; the holes go when the body is reset (respawned, or its model reused).
 */

export interface WoundProfile {
  /** Wounds drawn at once across everyone (oldest go first). */
  max: number;
  /** Drips a second from a fresh wound on someone alive (scaled by how fresh it is). */
  drips: number;
  /** Wounds per dead body that start a pool of their own. */
  pools: number;
}

export const WOUNDS: Record<QualityTier, WoundProfile> = {
  low: { max: 24, drips: 1.5, pools: 1 },
  medium: { max: 64, drips: 2.5, pools: 2 },
  high: { max: 128, drips: 3.5, pools: 3 },
};

/** How long (s) a wound bleeds on someone alive, and how long it keeps pouring after they die. */
export const BLEED_SECONDS = 10;
export const POUR_SECONDS = 6;
/** Hole sizes (m): a round, and a shotgun's torn chest. */
export const HOLE_SIZE = 0.085;
export const MESS_SIZE = 0.34;
/** Pellets in one person's torso from one shell, within MESS_RANGE (m), that make a mess. */
export const MESS_PELLETS = 4;
export const MESS_RANGE = 8;

/** Where blood goes: drips and pours from a wound, a big burst from a torn chest. */
export interface WoundSinks {
  drip(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount: number): void;
}

/** What wounds need from the ragdolls: the drawn rig of a body, and which parts are already off it. */
export interface WoundBodies {
  rigOf(key: string): Rig | null;
  severed(key: string): string[];
}

interface Wound {
  key: string;
  mesh: THREE.Mesh;
  /** A torn chest's other pieces (wrapped round the body) and its pellet holes. */
  extra: THREE.Mesh[];
  part: string;
  /** Seconds since the hit; seconds since its owner was seen dead (-1 while alive). */
  age: number;
  dead: number;
  big: boolean;
  next: number;
}

/** A round's entry hole: near-black in the middle, torn red flesh round it, and a smear of blood run down. */
export function holePixels(seed: number, size = 64, mess = false): Uint8Array {
  const rng = createRng(seed);
  const data = new Uint8Array(size * size * 4);
  // A few lumps of noise for the torn edge and the clots.
  const lumps = Array.from({ length: mess ? 9 : 5 }, () => ({ a: rng.next() * Math.PI * 2, r: 0.5 + rng.next() * 0.5, k: 2 + Math.floor(rng.next() * 5) }));
  const holes = mess ? Array.from({ length: 7 }, () => ({ x: (rng.next() - 0.5) * 0.9, y: (rng.next() - 0.5) * 0.9, r: 0.06 + rng.next() * 0.07 })) : [{ x: 0, y: 0, r: 0.16 }];
  const noise = (x: number, y: number): number => {
    const a = Math.atan2(y, x);
    let n = 0;
    for (const l of lumps) n += Math.sin(a * l.k + l.a) * 0.06 * l.r;
    return n;
  };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size * 2 - 1;
      const y = (j + 0.5) / size * 2 - 1;
      const r = Math.hypot(x, y);
      const o = (j * size + i) * 4;
      // The run of blood below the hole: row 0 is the quad's bottom (-y), which `hit` turns to face down the world.
      const run = !mess && y < 0 && Math.abs(x + Math.sin(y * 9 + seed) * 0.05) < 0.11 * (1 + y * 0.6) ? 1 + y : 0;
      const edge = (mess ? 0.92 : 0.5) + noise(x, y) * (mess ? 2 : 1);
      let hole = 0;
      for (const h of holes) hole = Math.max(hole, 1 - Math.hypot(x - h.x, y - h.y) / h.r);
      const grain = rng.next();
      if (hole > 0) {
        // The hole: dark, wet, deep red at its lip.
        const t = Math.min(1, hole * 2.5);
        data[o] = 70 - 45 * t;
        data[o + 1] = 6 - 4 * t;
        data[o + 2] = 6 - 4 * t;
        data[o + 3] = 255;
      } else if (r < edge) {
        // Torn flesh and blood, darker towards the rim; a mess shows paler meat and fat in places.
        const meat = mess && grain > 0.82 ? 1 : 0;
        const d = r / edge;
        data[o] = Math.min(255, 105 + meat * 70 - d * 35 + grain * 25);
        data[o + 1] = 10 + meat * 40 + grain * 8;
        data[o + 2] = 10 + meat * 30 + grain * 6;
        data[o + 3] = d > 0.85 ? Math.round(255 * (1 - (d - 0.85) / 0.15)) : 255;
      } else if (run > 0) {
        data[o] = 90 + grain * 20;
        data[o + 1] = 6;
        data[o + 2] = 6;
        data[o + 3] = Math.round(220 * Math.min(1, run * 2));
      } else {
        data[o + 3] = 0;
      }
    }
  }
  return data;
}

function holeTexture(seed: number, mess: boolean): THREE.DataTexture {
  const size = mess ? 128 : 64;
  const tex = new THREE.DataTexture(holePixels(seed, size, mess), size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const tmp = { p: new THREE.Vector3(), q: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), e0: new THREE.Vector3(), e1: new THREE.Vector3(), n: new THREE.Vector3() };
const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Where a round from `from` along to `to` meets a body: the part, the point on its skin and the skin's outward
 * normal there, all in world space. The ray is run on past `to` a little (the server's hit point is on its own,
 * fatter capsule); if it misses every part, the part nearest `to` takes it on the side facing the shooter.
 */
export interface HitPlace {
  part: string;
  bone: THREE.Bone;
  at: THREE.Vector3;
  normal: THREE.Vector3;
  /** The part's capsule now (world): its axis ends and radius, to wrap a big wound round it. */
  e0: THREE.Vector3;
  e1: THREE.Vector3;
  radius: number;
}

export function placeHit(rig: Rig, skip: readonly string[], from: readonly number[], to: readonly number[]): HitPlace | null {
  const a = new THREE.Vector3(from[0], from[1], from[2]);
  const target = new THREE.Vector3(to[0], to[1], to[2]);
  const dir = target.clone().sub(a);
  const len = dir.length();
  if (len < 1e-4) return null;
  dir.divideScalar(len);
  const b = target.clone().addScaledVector(dir, 0.6);
  const k = rig.model.getWorldScale(tmp.p).x;
  let best: (HitPlace & { t: number }) | null = null;
  let nearest: { i: number; d: number } | null = null;
  for (let i = 0; i < rig.parts.length; i++) {
    const part = rig.parts[i]!;
    if (skip.includes(part.def.name)) continue;
    const c = part.capsule;
    part.bone.getWorldPosition(tmp.p);
    part.bone.getWorldQuaternion(tmp.q).multiply(part.restInv);
    const centre = tmp.c.copy(c.center).multiplyScalar(k).applyQuaternion(tmp.q).add(tmp.p);
    const axis = tmp.d.set(0, 1, 0).applyQuaternion(c.rotation).applyQuaternion(tmp.q);
    tmp.e0.copy(centre).addScaledVector(axis, -c.halfHeight * k);
    tmp.e1.copy(centre).addScaledVector(axis, c.halfHeight * k);
    const radius = c.radius * k;
    // Closest approach of the ray to the part's axis, by sampling the ray finely near the body (cheap and exact enough).
    let bestT = -1;
    let bestD = Infinity;
    const span = a.distanceTo(b);
    for (let s = Math.max(0, len - 1.2); s <= span; s += 0.01) {
      tmp.a.copy(a).addScaledVector(dir, s);
      const d = pointSegment(tmp.a, tmp.e0, tmp.e1, tmp.b);
      if (d < radius && bestT < 0) {
        bestT = s;
        bestD = d;
        break;
      }
      if (d < bestD) bestD = d;
    }
    if (!nearest || bestD < nearest.d) nearest = { i, d: bestD };
    if (bestT < 0) continue;
    if (best && bestT >= best.t) continue;
    const at = a.clone().addScaledVector(dir, bestT);
    pointSegment(at, tmp.e0, tmp.e1, tmp.b);
    const normal = at.clone().sub(tmp.b);
    if (normal.lengthSq() < 1e-8) normal.copy(dir).negate();
    normal.normalize();
    // On the skin, a little inside the collision capsule (bodies are slimmer than their capsules).
    at.copy(tmp.b).addScaledVector(normal, radius * 0.85);
    best = { part: part.def.name, bone: part.bone, at, normal, t: bestT, e0: tmp.e0.clone(), e1: tmp.e1.clone(), radius };
  }
  if (best) return best;
  if (!nearest) return null;
  // Nothing on the line: the nearest part, on its side facing the shooter.
  const part = rig.parts[nearest.i]!;
  const c = part.capsule;
  part.bone.getWorldPosition(tmp.p);
  part.bone.getWorldQuaternion(tmp.q).multiply(part.restInv);
  const centre = tmp.c.copy(c.center).multiplyScalar(k).applyQuaternion(tmp.q).add(tmp.p);
  const axis = tmp.d.set(0, 1, 0).applyQuaternion(c.rotation).applyQuaternion(tmp.q);
  tmp.e0.copy(centre).addScaledVector(axis, -c.halfHeight * k);
  tmp.e1.copy(centre).addScaledVector(axis, c.halfHeight * k);
  pointSegment(target, tmp.e0, tmp.e1, tmp.b);
  const normal = dir.clone().negate();
  normal.addScaledVector(axis, -normal.dot(axis)).normalize();
  return { part: part.def.name, bone: part.bone, at: tmp.b.clone().addScaledVector(normal, c.radius * k * 0.85), normal, e0: tmp.e0.clone(), e1: tmp.e1.clone(), radius: c.radius * k };
}

/** Distance from `p` to the segment e0..e1, with the closest point written to `out`. */
function pointSegment(p: THREE.Vector3, e0: THREE.Vector3, e1: THREE.Vector3, out: THREE.Vector3): number {
  const ex = e1.x - e0.x;
  const ey = e1.y - e0.y;
  const ez = e1.z - e0.z;
  const l2 = ex * ex + ey * ey + ez * ez;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - e0.x) * ex + (p.y - e0.y) * ey + (p.z - e0.z) * ez) / l2)) : 0;
  out.set(e0.x + ex * t, e0.y + ey * t, e0.z + ez * t);
  return p.distanceTo(out);
}

export class Wounds {
  readonly group = new THREE.Group();
  private geometry = new THREE.PlaneGeometry(1, 1);
  private holeMaps = [holeTexture(101, false), holeTexture(202, false), holeTexture(303, false)];
  private messMap = holeTexture(404, true);
  private holeMaterials: THREE.MeshStandardNodeMaterial[];
  private messMaterial: THREE.MeshStandardNodeMaterial;
  private wounds: Wound[] = [];
  private rng = createRng(77);

  constructor(readonly profile: WoundProfile, private sinks: WoundSinks) {
    const material = (map: THREE.Texture): THREE.MeshStandardNodeMaterial => {
      // Cut out, not blended: wet, so it catches the light; drawn over the skin it sits on.
      const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.35, roughness: 0.3, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
      return m;
    };
    this.holeMaterials = this.holeMaps.map(material);
    this.messMaterial = material(this.messMap);
    this.group.name = 'wounds';
  }

  get count(): number {
    return this.wounds.length;
  }

  /** The wounds on one body (part names), for tests and debugging. */
  on(key: string): { part: string; big: boolean }[] {
    return this.wounds.filter((w) => w.key === key).map((w) => ({ part: w.part, big: w.big }));
  }

  /**
   * A round from `from` that the server says hit the body drawn as `key` at `to`. `big`: a shotgun's torn chest.
   * False if the body isn't drawn (or has no rig).
   */
  hit(bodies: WoundBodies, key: string, from: readonly number[], to: readonly number[], big = false): boolean {
    const rig = bodies.rigOf(key);
    if (!rig) return false;
    const place = placeHit(rig, bodies.severed(key), from, to);
    if (!place) return false;
    while (this.wounds.length >= this.profile.max) this.remove(0);
    // Never wider than the part it's on (a flat quad wider than an arm sticks out past it).
    const fit = 2.2 * place.radius;
    if (!big) {
      const mesh = this.stick(place, place.at, place.normal, this.holeMaterials[Math.floor(this.rng.next() * this.holeMaterials.length)]!, Math.min(fit, HOLE_SIZE * (0.85 + this.rng.next() * 0.3)));
      this.wounds.push({ key, mesh, extra: [], part: place.part, age: 0, dead: -1, big, next: this.rng.next() * 0.3 });
      return true;
    }
    // A torn chest: pieces of the mess wrapped round the body about the hit, and the pellets' holes scattered past them.
    const piece = Math.min(fit, MESS_SIZE * 0.5);
    const mesh = this.stick(place, place.at, place.normal, this.messMaterial, piece * (0.9 + this.rng.next() * 0.2));
    const extra: THREE.Mesh[] = [];
    const axis = tmp.a.subVectors(place.e1, place.e0).normalize();
    const side = tmp.b.crossVectors(axis, place.normal).normalize();
    const spots: [number, number, THREE.Material, number][] = [];
    for (let i = 0; i < 5; i++) spots.push([(this.rng.next() - 0.5) * MESS_SIZE * 0.6, (this.rng.next() - 0.5) * MESS_SIZE * 0.6, this.messMaterial, piece * (0.7 + this.rng.next() * 0.4)]);
    for (let i = 0; i < 6; i++) spots.push([(this.rng.next() - 0.5) * MESS_SIZE, (this.rng.next() - 0.5) * MESS_SIZE, this.holeMaterials[i % this.holeMaterials.length]!, Math.min(fit, HOLE_SIZE * (0.7 + this.rng.next() * 0.3))]);
    for (const [u, v, material, size] of spots) {
      // On round the capsule: the nearest point on its axis to the spot, then out to the skin.
      const p = tmp.c.copy(place.at).addScaledVector(side, u).addScaledVector(axis, v);
      const c = tmp.d;
      pointSegment(p, place.e0, place.e1, c);
      const n = new THREE.Vector3().subVectors(p, c);
      if (n.lengthSq() < 1e-8) continue;
      n.normalize();
      // Only round the side that was hit.
      if (n.dot(place.normal) < 0.2) continue;
      const at = c.clone().addScaledVector(n, place.radius * 0.85);
      extra.push(this.stick(place, at, n, material as THREE.MeshStandardNodeMaterial, size));
    }
    this.wounds.push({ key, mesh, extra, part: place.part, age: 0, dead: -1, big, next: this.rng.next() * 0.3 });
    // The shell's worth of blood at once.
    for (let i = 0; i < 3; i++) this.sinks.drip(place.at.x, place.at.y, place.at.z, place.normal.x, place.normal.y + 0.3, place.normal.z, 2.2);
    return true;
  }

  /** A wound quad on the skin at `at` facing `normal`, its blood run turned down the world, stuck to the part's bone. */
  private stick(place: HitPlace, at: THREE.Vector3, normal: THREE.Vector3, material: THREE.MeshStandardNodeMaterial, size: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.name = 'wound';
    mesh.userData.gore = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.position.copy(at).addScaledVector(normal, 0.004);
    mesh.quaternion.setFromUnitVectors(Z, normal);
    const upInPlane = tmp.n.copy(UP).applyQuaternion(mesh.quaternion);
    const want = UP.clone().addScaledVector(normal, -UP.dot(normal));
    if (want.lengthSq() > 1e-4) {
      want.normalize();
      const angle = Math.atan2(upInPlane.clone().cross(want).dot(normal), upInPlane.dot(want));
      mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(normal, angle));
    }
    mesh.scale.setScalar(Math.min(size, 2.2 * place.radius));
    mesh.updateMatrixWorld();
    place.bone.attach(mesh);
    return mesh;
  }

  /**
   * Per frame. `state(key)`: true alive, false dead, null not drawn. Fresh wounds drip on the living; on the dead they
   * pour for a few seconds.
   */
  update(dt: number, state: (key: string) => boolean | null): void {
    for (let i = 0; i < this.wounds.length; i++) {
      const w = this.wounds[i]!;
      const alive = state(w.key);
      if (alive === null) continue;
      w.age += dt;
      if (!alive && w.dead < 0) w.dead = 0;
      else if (!alive) w.dead += dt;
      const strength = alive ? Math.max(0, 1 - w.age / BLEED_SECONDS) : Math.max(0, 1 - w.dead / POUR_SECONDS);
      if (strength <= 0) continue;
      w.next -= dt;
      if (w.next > 0) continue;
      const rate = this.profile.drips * (alive ? 1 : 2) * (w.big ? 2.5 : 1);
      w.next = (0.6 + this.rng.next() * 0.8) / rate;
      w.mesh.getWorldPosition(tmp.p);
      w.mesh.getWorldDirection(tmp.n);
      // Out of the hole a little, then down.
      this.sinks.drip(tmp.p.x, tmp.p.y, tmp.p.z, tmp.n.x * 0.25, -0.2, tmp.n.z * 0.25, (w.big ? 0.8 : 0.3) * (0.4 + strength * 0.6));
    }
  }

  /**
   * Where pools start under dead bodies lying still, beside the one under the pelvis: the biggest wounds of each
   * (`key~n`), placed under the wound. Pass them on to Gore.update with the bodies.
   */
  pools(still: (key: string) => boolean): { key: string; x: number; y: number; z: number }[] {
    const out: { key: string; x: number; y: number; z: number }[] = [];
    const per = new Map<string, number>();
    // Big ones first, then the oldest.
    const order = [...this.wounds].sort((a, b) => Number(b.big) - Number(a.big) || b.age - a.age);
    for (const w of order) {
      if (w.dead < 0 || !still(w.key)) continue;
      const n = per.get(w.key) ?? 0;
      if (n >= this.profile.pools) continue;
      per.set(w.key, n + 1);
      w.mesh.getWorldPosition(tmp.p);
      out.push({ key: `${w.key}~${n}`, x: tmp.p.x, y: tmp.p.y, z: tmp.p.z });
    }
    return out;
  }

  /** The body was reset (respawned whole, or its model goes back for someone else): its wounds go. */
  forget(key: string): void {
    for (let i = this.wounds.length - 1; i >= 0; i--) if (this.wounds[i]!.key === key) this.remove(i);
  }

  private remove(i: number): void {
    const w = this.wounds[i]!;
    w.mesh.removeFromParent();
    for (const m of w.extra) m.removeFromParent();
    this.wounds.splice(i, 1);
  }

  dispose(): void {
    for (let i = this.wounds.length - 1; i >= 0; i--) this.remove(i);
    this.geometry.dispose();
    for (const m of this.holeMaterials) m.dispose();
    this.messMaterial.dispose();
    for (const t of this.holeMaps) t.dispose();
    this.messMap.dispose();
    this.group.removeFromParent();
  }
}
