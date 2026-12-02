import * as THREE from 'three/webgpu';
import { createRng, WATER_LEVEL, rubbleBox, rubbleHull, RUBBLE_HEIGHT, type Chunk, type Destruction, type RubbleBox } from '@game/shared';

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

/** Kit geometry drawn over the chunks (kit/kit-view.ts ChunkSkin, one per streaming cell). */
export interface Skin {
  refresh(): void;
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
  /** The heaps fallen chunks leave, the same shapes the simulation collides with. */
  private rubble: THREE.Mesh;
  private heaps: (RubbleBox & { building: string })[] = [];
  private heapKeys = new Set<string>();
  private heapsDirty = false;
  private cursor = 0;
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private skins = new Set<Skin>();

  /** Set by the owner: told, once per batch, where chunks just fell (never the rubble already there when the view first updates). */
  /** Set by the owner: is (x, y, z) over open bay with nothing under it? Debris thrown there splashes in instead of hovering at street level. */
  overWater: ((x: number, y: number, z: number) => boolean) | null = null;
  onSplash: ((x: number, z: number) => void) | null = null;
  onFall: ((at: { x: number; y: number; z: number }, chunks: number) => void) | null = null;
  private seenFirst = false;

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
    this.rubble = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.rubble.receiveShadow = true;
    this.rubble.visible = false;
    this.group.add(this.intact, this.debris, this.rubble);
  }

  /** Draws the chunks with kit geometry instead of plain boxes (the skins come and go with their cells); debris and rubble take kit materials. */
  useKit(debris: THREE.Material, rubble: THREE.Material): void {
    this.intact.visible = false;
    this.debris.material = debris;
    this.rubble.material = rubble;
  }

  addSkin(skin: Skin): void {
    this.skins.add(skin);
    skin.refresh();
  }

  removeSkin(skin: Skin): void {
    this.skins.delete(skin);
  }

  /**
   * A building stood up again (its rebuild): its chunks are back in the destruction state already. `remap` moves the
   * read cursor to the same place in the shortened destruction log. Its rubble goes; debris already flying is left to settle.
   */
  restore(building: string, ids: readonly number[], remap: (cursor: number) => number): void {
    this.cursor = remap(this.cursor);
    const before = this.heaps.length;
    this.heaps = this.heaps.filter((h) => {
      if (h.building !== building) return true;
      this.heapKeys.delete(`${h.x},${h.z},${h.hx},${h.hz}`);
      return false;
    });
    if (this.heaps.length !== before) this.heapsDirty = true;
    for (const id of ids) {
      const c = this.destruction.chunks[id]!;
      this.place(this.intact, c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(c.hx * 2, c.hy * 2, c.hz * 2));
    }
    this.intact.instanceMatrix.needsUpdate = true;
    for (const skin of this.skins) skin.refresh();
  }

  get debrisCount(): number {
    return this.pieces.length;
  }

  /** Picks up chunks that fell since the last frame (predicted or from the server) and moves the debris. */
  update(dt: number, movers: readonly Mover[]): void {
    this.clock += dt;
    const first = !this.seenFirst;
    this.seenFirst = true;
    const order = this.destruction.order;
    if (this.cursor < order.length) {
      const fresh: { x: number; y: number; z: number; chunks: number }[] = [];
      for (; this.cursor < order.length; this.cursor++) {
        const c = this.destruction.chunks[order[this.cursor]!]!;
        this.shatter(c, movers);
        const near = fresh.find((f) => Math.hypot(f.x - c.x, f.z - c.z) < 8);
        if (near) near.chunks++;
        else fresh.push({ x: c.x, y: c.y, z: c.z, chunks: 1 });
      }
      if (!first) for (const f of fresh) this.onFall?.(f, f.chunks);
      this.intact.instanceMatrix.needsUpdate = true;
      for (const skin of this.skins) skin.refresh();
    }
    if (this.heapsDirty) this.rebuildRubble();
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
    const heap = rubbleBox(c);
    const key = `${heap.x},${heap.z},${heap.hx},${heap.hz}`;
    if (!this.heapKeys.has(key)) {
      this.heapKeys.add(key);
      this.heaps.push({ ...heap, building: c.building });
      this.heapsDirty = true;
    }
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
    // Split along the two longest axes into pieces about a metre across (two to three each way), each a little
    // different in size, so a wall panel breaks up into rubble rather than a few flat slabs.
    const axes = (['x', 'y', 'z'] as const).map((a) => ({ a, h: a === 'x' ? c.hx : a === 'y' ? c.hy : c.hz })).sort((p, q) => q.h - p.h);
    const [u, v] = [axes[0]!, axes[1]!];
    const nu = Math.min(3, Math.max(2, Math.round(u.h * 2 / 1.1)));
    const nv = Math.min(3, Math.max(2, Math.round(v.h * 2 / 1.1)));
    for (let i = 0; i < nu; i++) {
      for (let k = 0; k < nv; k++) {
        const half = new THREE.Vector3(c.hx, c.hy, c.hz);
        half[u.a] = (u.h / nu) * (0.75 + rng.next() * 0.3);
        half[v.a] = (v.h / nv) * (0.75 + rng.next() * 0.3);
        // Thin panels thicken a little as they crumble, so pieces read as chunks of wall, not cards.
        const thin = axes[2]!.a;
        half[thin] = Math.max(half[thin], 0.12 + rng.next() * 0.1);
        const pos = new THREE.Vector3(c.x, c.y, c.z);
        pos[u.a] += -u.h + (u.h * 2 * (i + 0.5)) / nu;
        pos[v.a] += -v.h + (v.h * 2 * (k + 0.5)) / nv;
        const jitter = new THREE.Vector3(rng.next() - 0.5, rng.next() * 0.6, rng.next() - 0.5).multiplyScalar(2.2);
        this.add({
          pos,
          vel: push.clone().add(jitter),
          quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.next() * 0.4, rng.next() * 6.28, rng.next() * 0.4)),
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
    const floor = reach + this.rubbleHeight(p.pos.x, p.pos.z);
    if (p.pos.y < floor && p.vel.y < 0 && this.overWater?.(p.pos.x, p.pos.y, p.pos.z)) {
      // Into the bay: it keeps falling, and goes under with a splash.
      if (p.pos.y < WATER_LEVEL) {
        this.onSplash?.(p.pos.x, p.pos.z);
        p.half.set(0, 0, 0);
        p.asleep = true;
      }
      return;
    }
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

  /** Height of the rubble surface at a point: the heaps' sloped sides, flat on top. */
  private rubbleHeight(x: number, z: number): number {
    let top = 0;
    for (const r of this.heaps) {
      const inset = Math.min(r.hx - Math.abs(x - r.x), r.hz - Math.abs(z - r.z));
      if (inset > 0) top = Math.max(top, Math.min(RUBBLE_HEIGHT, (RUBBLE_HEIGHT * inset) / (r.hx - rubbleHull(r)[18]!)));
    }
    return top;
  }

  /** One mesh for all heaps, rebuilt when a heap is added (a few times per collapse at most). */
  private rebuildRubble(): void {
    this.heapsDirty = false;
    // Faces of the eight-corner heap: four sloped sides and the top (the base is never seen).
    const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
    const positions: number[] = [];
    for (const r of this.heaps) {
      const v = rubbleHull(r);
      const at = (i: number): number[] => [v[i * 3]! + r.x, v[i * 3 + 1]!, v[i * 3 + 2]! + r.z];
      for (const [a, b, c, d] of faces) positions.push(...at(a!), ...at(c!), ...at(b!), ...at(a!), ...at(d!), ...at(c!));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    // Planar UVs in metres, for the kit's tiled concrete.
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.filter((_, i) => i % 3 !== 1).map((v, i) => (i % 2 ? -v : v)), 2));
    geometry.computeVertexNormals();
    this.rubble.geometry.dispose();
    this.rubble.geometry = geometry;
    this.rubble.visible = this.heaps.length > 0;
  }

  private place(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3, quat: THREE.Quaternion, size: THREE.Vector3): void {
    mesh.setMatrixAt(i, this.m.compose(pos, quat, size));
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.intact.dispose();
    this.debris.dispose();
    this.rubble.geometry.dispose();
  }
}
