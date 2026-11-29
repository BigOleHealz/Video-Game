import * as THREE from 'three/webgpu';
import { createRng, type Chunk, type Destruction } from '@game/shared';

const GRAVITY = 9.81;
/** Debris that has moved less than this for SETTLE seconds stops simulating. */
const REST_SPEED = 0.25;
const SETTLE = 0.6;

interface Piece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  half: THREE.Vector3;
  still: number;
  asleep: boolean;
  born: number;
}

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * Draws destructible buildings chunk by chunk, and turns each chunk that falls into a few
 * pieces of client-only debris. Debris is seeded by chunk id, so every client sees the same
 * tumble, but it is never synced and nothing in the simulation collides with it.
 */
export class DestructionView {
  readonly group = new THREE.Group();
  private intact: THREE.InstancedMesh;
  private debris: THREE.InstancedMesh;
  private geometry = new THREE.BoxGeometry(1, 1, 1);
  private material = new THREE.MeshStandardNodeMaterial({ color: 0xb9b2a6, roughness: 0.85 });
  private pieces: Piece[] = [];
  private cursor = 0;
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(private destruction: Destruction, private capacity: number) {
    const chunks = destruction.chunks;
    this.intact = new THREE.InstancedMesh(this.geometry, this.material, Math.max(1, chunks.length));
    this.intact.count = chunks.length;
    this.intact.castShadow = this.intact.receiveShadow = true;
    for (const c of chunks) this.place(this.intact, c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(c.hx * 2, c.hy * 2, c.hz * 2));
    this.debris = new THREE.InstancedMesh(this.geometry, this.material, Math.max(1, capacity));
    this.debris.count = 0;
    this.debris.castShadow = this.debris.receiveShadow = true;
    this.debris.frustumCulled = false;
    this.group.add(this.intact, this.debris);
  }

  get debrisCount(): number {
    return this.pieces.length;
  }

  /** Picks up chunks that fell since the last frame (predicted or from the server) and moves the debris. */
  update(dt: number, movers: readonly Mover[]): void {
    this.clock += dt;
    const order = this.destruction.order;
    if (this.cursor < order.length) {
      for (; this.cursor < order.length; this.cursor++) this.shatter(this.destruction.chunks[order[this.cursor]!]!, movers);
      this.intact.instanceMatrix.needsUpdate = true;
    }
    if (this.pieces.length === 0) return;
    // Two substeps keep fast pieces from sinking through the ground at low frame rates.
    const h = Math.min(dt, 0.1) / 2;
    for (let s = 0; s < 2; s++) for (const p of this.pieces) if (!p.asleep) this.integrate(p, h);
    this.debris.count = this.pieces.length;
    this.pieces.forEach((p, i) => this.place(this.debris, i, p.pos, p.quat, p.half.clone().multiplyScalar(2)));
    this.debris.instanceMatrix.needsUpdate = true;
  }

  private shatter(c: Chunk, movers: readonly Mover[]): void {
    this.place(this.intact, c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(0, 0, 0));
    if (this.capacity === 0) return;
    const rng = createRng(0x9e3779b1 ^ (c.id * 2654435761));
    // A car that just hit it throws the pieces along its path; otherwise they slump outward.
    let push = new THREE.Vector3();
    let best = 64;
    for (const m of movers) {
      const d = (m.x - c.x) ** 2 + (m.z - c.z) ** 2;
      if (d < best && Math.hypot(m.vx, m.vz) > 2) {
        best = d;
        push = new THREE.Vector3(m.vx, 0, m.vz).multiplyScalar(0.55);
      }
    }
    // Split along the two longest axes into four pieces.
    const axes = (['x', 'y', 'z'] as const).map((a) => ({ a, h: a === 'x' ? c.hx : a === 'y' ? c.hy : c.hz })).sort((p, q) => q.h - p.h);
    const [u, v] = [axes[0]!.a, axes[1]!.a];
    for (const su of [-0.5, 0.5]) {
      for (const sv of [-0.5, 0.5]) {
        const half = new THREE.Vector3(c.hx, c.hy, c.hz);
        half[u] /= 2;
        half[v] /= 2;
        const pos = new THREE.Vector3(c.x, c.y, c.z);
        pos[u] += su * (u === 'x' ? c.hx : u === 'y' ? c.hy : c.hz);
        pos[v] += sv * (v === 'x' ? c.hx : v === 'y' ? c.hy : c.hz);
        const jitter = new THREE.Vector3(rng.next() - 0.5, rng.next() * 0.6, rng.next() - 0.5).multiplyScalar(2.2);
        this.add({
          pos,
          vel: push.clone().add(jitter),
          quat: new THREE.Quaternion(),
          spin: new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).multiplyScalar(6),
          half,
          still: 0,
          asleep: false,
          born: this.clock,
        });
      }
    }
  }

  private add(piece: Piece): void {
    if (this.pieces.length < this.capacity) {
      this.pieces.push(piece);
      return;
    }
    // Pool full: recycle the oldest piece.
    let oldest = 0;
    for (let i = 1; i < this.pieces.length; i++) if (this.pieces[i]!.born < this.pieces[oldest]!.born) oldest = i;
    this.pieces[oldest] = piece;
  }

  private integrate(p: Piece, h: number): void {
    p.vel.y -= GRAVITY * h;
    p.pos.addScaledVector(p.vel, h);
    const angle = p.spin.length() * h;
    if (angle > 1e-6) p.quat.premultiply(this.q.setFromAxisAngle(p.spin.clone().normalize(), angle)).normalize();
    // Lowest point of the rotated box.
    const e = new THREE.Matrix4().makeRotationFromQuaternion(p.quat).elements;
    const reach = Math.abs(e[1]!) * p.half.x + Math.abs(e[5]!) * p.half.y + Math.abs(e[9]!) * p.half.z;
    const floor = reach;
    if (p.pos.y < floor) {
      p.pos.y = floor;
      if (p.vel.y < 0) p.vel.y *= -0.2;
      p.vel.x *= 0.55;
      p.vel.z *= 0.55;
      p.spin.multiplyScalar(0.6);
    }
    const moving = p.vel.length() + p.spin.length() * 0.3;
    p.still = moving < REST_SPEED ? p.still + h : 0;
    if (p.still > SETTLE && p.pos.y <= floor + 0.01) p.asleep = true;
  }

  private place(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3, quat: THREE.Quaternion, size: THREE.Vector3): void {
    mesh.setMatrixAt(i, this.m.compose(pos, quat, size));
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.intact.dispose();
    this.debris.dispose();
  }
}
