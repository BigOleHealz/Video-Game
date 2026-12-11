import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { birdKey, birdPose, FLOCKS, isWader, liveScare, TICK_HZ, type BirdPose, type BirdStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';
import { GullCaller } from './audio/gulls';

/**
 * The gulls (shared/birds.ts), posed from the tick like the reef fish: three instanced draws for every bird in
 * range (bodies, left wings, right wings), and one more for the feathers of birds that were shot.
 *
 * On Medium and High the gull is a real model (`GULL_MODEL`, tools/assets/src/make-gull.ts): a body of about 900
 * triangles coloured from its textures, and each wing a flat card carrying the model's wing and feathers drawn from
 * above and below. Until it loads, and on Low, the gull is authored here at a herring gull's real size (60 cm long,
 * 1.4 m across the wings): a white body and head, a yellow bill, grey upper wings with black tips. Either way the
 * wings beat about a shoulder hinge when the pose says so, glide with a slight dihedral, and fold back along the body
 * when it rests.
 */

/** The gull model (assets/models/birds/gull.glb): meshes `gull-body` and `gull-wing` (the right wing, hinged at its origin). */
export const GULL_MODEL = 'birds/gull';
/** Where the model's right wing hinges on its body (m, bird frame), as make-gull.ts reports it. */
const MODEL_SHOULDER: readonly [number, number, number] = [0.05, 0.041, 0.035];
/**
 * The whole bird's scale. The model was baked at a herring gull's 1.4 m span, which read as huge next to a player; the
 * flock is drawn as a common or ring-billed gull instead (about 45 cm long, 1.2 m across the wings).
 */
const BIRD_SCALE = 0.85;
/** The model's body, filled out against its wings (the bake left a small body on a herring gull's span). */
const MODEL_BODY_SCALE = 1.2;
/** The model's wing card is a third wider front to back than a gull's wing; this narrows it. */
const MODEL_CHORD = 0.7;
/** Where the authored gull's right wing hinges. */
const AUTHORED_SHOULDER: readonly [number, number, number] = [0.06, 0.04, -0.04];

// Sawgrass Island's egrets and herons are drawn by WadersView (waders-view.ts); everything here is gulls.
const MAX_BIRDS = FLOCKS.reduce((n, f) => n + (isWader(f.kind) ? 0 : f.count), 0);
const MAX_FEATHERS = 160;

/** A copy of `g` with float attributes (position, normal, uv, color) and a 32-bit index, safe to transform. */
function plainGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const a = g.getAttribute(name);
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      arr[i * a.itemSize] = a.getX(i);
      if (a.itemSize > 1) arr[i * a.itemSize + 1] = a.getY(i);
      if (a.itemSize > 2) arr[i * a.itemSize + 2] = a.getZ(i);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const idx = g.index!;
  out.setIndex(new THREE.BufferAttribute(new Uint32Array(Array.from({ length: idx.count }, (_, i) => idx.getX(i))), 1));
  return out;
}

function colored(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
  const c = new THREE.Color(hex);
  const count = n.attributes.position!.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return n;
}

/** Body frame: +Z is the tail, -Z the bill, +Y up; the bird's origin is its centre of mass. */
function bodyGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(0.1, 12, 8).scale(0.95, 0.85, 2.3);
  const head = new THREE.SphereGeometry(0.058, 10, 8).translate(0, 0.07, -0.25);
  const bill = new THREE.ConeGeometry(0.014, 0.07, 6).rotateX(-Math.PI / 2).translate(0, 0.06, -0.335);
  const tail = new THREE.BoxGeometry(0.11, 0.015, 0.12).translate(0, 0.01, 0.27);
  const tips = new THREE.BoxGeometry(0.1, 0.012, 0.05).translate(0, 0.012, 0.34);
  const legs = new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4).translate(0.03, -0.12, 0.02);
  const legs2 = new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4).translate(-0.03, -0.12, 0.02);
  const out = mergeGeometries([colored(body, 0xf2f2ee), colored(head, 0xf7f7f3), colored(bill, 0xe8c23a), colored(tail, 0xeeeeea), colored(tips, 0x202224), colored(legs, 0xd9a48a), colored(legs2, 0xd9a48a)])!;
  return out;
}

/** One wing, hinged at the origin (the shoulder) and reaching out along +X: grey, tapering, its tip black. */
function wingGeometry(): THREE.BufferGeometry {
  const inner = new THREE.BoxGeometry(0.34, 0.012, 0.17).translate(0.17, 0, 0.01);
  const outer = new THREE.BoxGeometry(0.24, 0.01, 0.12).translate(0.46, 0, 0.03);
  const tip = new THREE.BoxGeometry(0.14, 0.008, 0.08).translate(0.64, 0, 0.05);
  const edge = new THREE.BoxGeometry(0.58, 0.013, 0.02).translate(0.29, 0.001, 0.1);
  return mergeGeometries([colored(inner, 0x9aa3a9), colored(outer, 0x9aa3a9), colored(tip, 0x1c1d1f), colored(edge, 0xf0f0ec)])!;
}

interface Feather {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  spin: number; phase: number; age: number; life: number; floor: number;
}

/** The feathers of a bird that was shot: thrown out in a puff, then see-sawing down to the water and fading. */
class Feathers {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry = new THREE.PlaneGeometry(0.11, 0.03);
  private readonly material = new THREE.MeshStandardNodeMaterial({ color: 0xf4f4f0, roughness: 0.9, side: THREE.DoubleSide });
  private readonly list: Feather[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private seed = 1;

  constructor() {
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_FEATHERS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'feathers';
  }

  private r(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  burst(x: number, y: number, z: number, floor: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.list.length >= MAX_FEATHERS) this.list.shift();
      const a = this.r() * Math.PI * 2;
      const up = this.r() * 2 - 0.4;
      const speed = 1.5 + this.r() * 3.5;
      this.list.push({ x, y, z, vx: Math.cos(a) * speed, vy: up * speed * 0.6, vz: Math.sin(a) * speed, spin: (this.r() - 0.5) * 8, phase: this.r() * 6, age: 0, life: 5 + this.r() * 4, floor });
    }
  }

  get active(): number {
    return this.list.length;
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const f = this.list[i]!;
      f.age += dt;
      if (f.age > f.life) {
        this.list.splice(i--, 1);
        continue;
      }
      // Air drag stops the throw quickly; then a slow, swaying fall (a feather's terminal speed is well under 1 m/s).
      const drag = Math.exp(-dt * 4);
      f.vx *= drag;
      f.vz *= drag;
      f.vy = f.vy * drag - 0.7 * (1 - drag);
      const sway = Math.sin(f.age * 3 + f.phase);
      f.x += (f.vx + sway * 0.25) * dt;
      f.z += (f.vz + Math.cos(f.age * 2.3 + f.phase) * 0.2) * dt;
      f.y = Math.max(f.floor, f.y + f.vy * dt);
      const shrink = Math.min(1, (f.life - f.age) / 1.2);
      this.e.set(sway * 0.9, f.phase + f.age * f.spin * 0.2, sway * 0.5 + f.age * f.spin * 0.05);
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(f.x, f.y, f.z), this.q, this.s.setScalar(shrink));
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class BirdsView {
  readonly group = new THREE.Group();
  private readonly bodyGeometry = bodyGeometry();
  private readonly wingGeometry = wingGeometry();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  private readonly bodies: THREE.InstancedMesh;
  private readonly left: THREE.InstancedMesh;
  private readonly right: THREE.InstancedMesh;
  /** The model's materials once it is in use (its geometry belongs to the asset library). */
  private readonly modelMaterials: THREE.Material[] = [];
  private shoulder: readonly [number, number, number] = AUTHORED_SHOULDER;
  /** How far a folded wing reaches, as a share of its span: the model's flat card folds shorter, as a real wing does. */
  private folded = 1;
  /** How far a folded wing rolls about its own length (rad), the trailing edge down the bird's flank. */
  private foldRoll = 0;
  /** The model's left wing is its own mirrored geometry (single-sided, so the card's top and underside never fight); the authored wing is mirrored by a negative scale. */
  private mirrored = false;
  /** Geometry this view made from the model's (the asset library owns the originals). */
  private readonly ownGeometry: THREE.BufferGeometry[] = [];
  private disposed = false;
  private readonly feathers = new Feathers();
  private readonly pose: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };
  /** Downed birds already burst, by key and the tick they were hit. */
  private readonly burst = new Map<number, number>();
  private state: BirdStateMessage | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly w = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(BIRD_SCALE, BIRD_SCALE, BIRD_SCALE);
  /** Birds drawn last frame, for tests and the debug hook. */
  drawn = 0;
  /** Hears each gull call (client-only chatter), where the calling bird is. */
  onCall?: (x: number, y: number, z: number, alarm: boolean) => void;
  private readonly caller = new GullCaller(FLOCKS.length);

  /**
   * `range` is how far out birds are drawn (m); `shadows` casts them on Medium and up.
   * `onBurst` hears each bird that bursts, where, for the sound and the blood.
   */
  constructor(private readonly range: number, shadows: boolean, private readonly onBurst?: (x: number, y: number, z: number) => void) {
    const mesh = (g: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(g, this.material, MAX_BIRDS);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadows;
      return m;
    };
    this.bodies = mesh(this.bodyGeometry);
    this.left = mesh(this.wingGeometry);
    this.right = mesh(this.wingGeometry);
    this.group.name = 'birds';
    this.group.add(this.bodies, this.left, this.right, this.feathers.mesh);
  }

  /** Swaps in the gull model (Medium and High) once it has loaded; the authored gull flies until then. */
  async useModel(assets: AssetLibrary): Promise<void> {
    if (!assets.has(GULL_MODEL)) return;
    const gltf = await assets.gltf(GULL_MODEL).catch(() => null);
    if (!gltf || this.disposed) return;
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const body = meshes.find((m) => /body/.test(m.name));
    const wing = meshes.find((m) => /wing/.test(m.name));
    if (!body || !wing) return;
    const map = (wing.material as THREE.MeshStandardMaterial).map;
    const bodyMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    // One face each: the card's top and underside are separate quads 2 mm apart, which a double-sided material
    // z-fights at any distance (a ghost second set of wings). The left wing is its own mirrored geometry.
    // (The model's attributes are meshopt-quantized: copy them out as plain floats before scaling, or the scale clamps.)
    const bodyGeo = plainGeometry(body.geometry).scale(MODEL_BODY_SCALE, MODEL_BODY_SCALE, MODEL_BODY_SCALE);
    const rightGeo = plainGeometry(wing.geometry).scale(1, 1, MODEL_CHORD);
    const leftGeo = rightGeo.clone().scale(-1, 1, 1);
    const flip = leftGeo.index!;
    for (let i = 0; i < flip.count; i += 3) {
      const b = flip.getX(i + 1);
      flip.setX(i + 1, flip.getX(i + 2));
      flip.setX(i + 2, b);
    }
    for (const g of [bodyGeo, rightGeo, leftGeo]) this.ownGeometry.push(g);
    const wingMat = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, roughness: 0.85, metalness: 0 });
    bodyMat.name = 'gull-body';
    wingMat.name = 'gull-wing';
    this.modelMaterials.push(bodyMat, wingMat);
    this.bodies.geometry = bodyGeo;
    this.bodies.material = bodyMat;
    this.left.geometry = leftGeo;
    this.right.geometry = rightGeo;
    this.mirrored = true;
    for (const mesh of [this.left, this.right]) {
      mesh.material = wingMat;
      // An alpha-tested card's shadow would be its whole rectangle (WebGL draws the shadow pass uncut).
      mesh.castShadow = false;
    }
    this.shoulder = [MODEL_SHOULDER[0] * MODEL_BODY_SCALE, MODEL_SHOULDER[1] * MODEL_BODY_SCALE, MODEL_SHOULDER[2] * MODEL_BODY_SCALE];
    this.folded = 0.5;
    this.foldRoll = -0.9;
  }

  get latest(): BirdStateMessage | null {
    return this.state;
  }

  get feathersFlying(): number {
    return this.feathers.active;
  }

  /** The server's birds: each newly downed one bursts where it was when it was hit. */
  update(message: BirdStateMessage): void {
    const first = this.state === null;
    this.state = message;
    for (const d of message.down) {
      if (this.burst.get(d.key) === d.at) continue;
      this.burst.set(d.key, d.at);
      // A bird shot before this client joined is just gone.
      if (first) continue;
      const [f, i] = flockOf(d.key);
      const scare = liveScare(message.scares[f], d.at, FLOCKS[f]);
      birdPose(FLOCKS[f]!, i, d.at / TICK_HZ, scare, this.pose);
      // A wader standing is hit at its body, well above its feet.
      if (isWader(FLOCKS[f]!.kind) && this.pose.perched) this.pose.y += 0.65;
      this.feathers.burst(this.pose.x, this.pose.y + 0.05, this.pose.z, -0.85, 22);
      this.onBurst?.(this.pose.x, this.pose.y, this.pose.z);
    }
    for (const key of [...this.burst.keys()]) if (!message.down.some((d) => d.key === key)) this.burst.delete(key);
  }

  /** Each frame: the birds as they are at `tick` (the interpolated world's), near `eye`. */
  frame(tick: number, eye: THREE.Vector3, dt: number): void {
    const seconds = tick / TICK_HZ;
    const state = this.state;
    let n = 0;
    for (let f = 0; f < FLOCKS.length; f++) {
      const flock = FLOCKS[f]!;
      if (isWader(flock.kind) || Math.hypot(flock.x - eye.x, flock.z - eye.z) > this.range + 40) continue;
      const scare = liveScare(state?.scares[f], tick, flock);
      for (let i = 0; i < flock.count; i++) {
        const key = birdKey(f, i);
        const down = state?.down.find((d) => d.key === key);
        if (down && tick >= down.at && tick < down.until) continue;
        const b = birdPose(flock, i, seconds, scare, this.pose);
        if (Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) > this.range) continue;
        // Nose a little down in a glide, level at rest; bank into turns.
        this.e.set(b.perched ? 0 : -0.08, b.yaw, b.bank, 'YXZ');
        this.q.setFromEuler(this.e);
        this.m.compose(this.p.set(b.x, b.y + (b.perched ? 0.14 : 0), b.z), this.q, this.one);
        this.bodies.setMatrixAt(n, this.m);
        this.wing(this.left, n, b, seconds, i, -1);
        this.wing(this.right, n, b, seconds, i, 1);
        n++;
      }
    }
    this.drawn = n;
    for (const mesh of [this.bodies, this.left, this.right]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.feathers.update(dt);
    if (this.onCall) this.call(tick, eye, dt);
  }

  /** Whichever gulls cry out this frame, from where they are now. */
  private call(tick: number, eye: THREE.Vector3, dt: number): void {
    const state = this.state;
    const calls = this.caller.step(
      dt,
      // Egrets and herons don't cry like gulls.
      (f) => (isWader(FLOCKS[f]!.kind) ? Infinity : Math.hypot(FLOCKS[f]!.x - eye.x, FLOCKS[f]!.z - eye.z)),
      (f) => liveScare(state?.scares[f], tick, FLOCKS[f])?.tick ?? 0,
      (f) => FLOCKS[f]!.count,
    );
    for (const c of calls) {
      const down = state?.down.find((d) => d.key === birdKey(c.flock, c.bird));
      if (down && tick >= down.at && tick < down.until) continue;
      const b = birdPose(FLOCKS[c.flock]!, c.bird, tick / TICK_HZ, liveScare(state?.scares[c.flock], tick, FLOCKS[c.flock]), this.pose);
      this.onCall!(b.x, b.y + 0.1, b.z, c.alarm);
    }
  }

  /** The nearest live bird to (x, y, z) at `tick`, for the debug hook and tests. */
  nearest(tick: number, x: number, y: number, z: number, flying = true): BirdPose | null {
    let best: BirdPose | null = null;
    let bestD = Infinity;
    const out: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };
    for (let f = 0; f < FLOCKS.length; f++) {
      const scare = liveScare(this.state?.scares[f], tick, FLOCKS[f]);
      for (let i = 0; i < FLOCKS[f]!.count; i++) {
        const key = birdKey(f, i);
        const down = this.state?.down.find((d) => d.key === key);
        if (down && tick >= down.at && tick < down.until) continue;
        birdPose(FLOCKS[f]!, i, tick / TICK_HZ, scare, out);
        if (flying && out.perched) continue;
        const d = Math.hypot(out.x - x, out.y - y, out.z - z);
        if (d < bestD) {
          bestD = d;
          best = { ...out };
        }
      }
    }
    return best;
  }

  /** A wing on bird `n`: hinged at its shoulder, beating with the pose's flap, folded back at rest. */
  private wing(mesh: THREE.InstancedMesh, n: number, b: BirdPose, seconds: number, index: number, side: -1 | 1): void {
    if (b.perched) {
      // Folded along the back, tips crossed over the tail; the model's card also rolls onto its edge against the flank.
      this.e.set(this.foldRoll, -side * 1.45, side * -0.15, 'YXZ');
    } else {
      // About 3 beats a second when working hard, a slight dihedral when gliding.
      const beat = Math.sin(seconds * Math.PI * 2 * 3.1 + index * 1.7);
      const lift = 0.12 + b.flap * 0.75 * beat;
      this.e.set(0, side * 0.05, side * lift, 'YXZ');
    }
    this.q.setFromEuler(this.e);
    // Mirror the left wing across the body; a folded wing is shorter.
    const [sx, sy, sz] = this.shoulder;
    const reach = b.perched ? this.folded : 1;
    this.w.compose(this.p.set(side * sx, sy, sz), this.q, this.p2.set((this.mirrored ? 1 : side) * reach, 1, 1));
    mesh.setMatrixAt(n, this.m2.multiplyMatrices(this.m, this.w));
  }

  private readonly p2 = new THREE.Vector3();
  private readonly m2 = new THREE.Matrix4();

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const mesh of [this.bodies, this.left, this.right]) mesh.dispose();
    for (const m of this.modelMaterials) m.dispose();
    this.bodyGeometry.dispose();
    for (const g of this.ownGeometry) g.dispose();
    this.wingGeometry.dispose();
    this.material.dispose();
    this.feathers.dispose();
  }
}

/** A bird's flock and index from its key. */
function flockOf(key: number): [number, number] {
  let start = 0;
  for (let f = 0; f < FLOCKS.length; f++) {
    if (key < start + FLOCKS[f]!.count) return [f, key - start];
    start += FLOCKS[f]!.count;
  }
  return [0, 0];
}
