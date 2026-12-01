import * as THREE from 'three/webgpu';
import { createRng, TICK_HZ, type WallBreak, type WallField, type WallPanel, type WallRun } from '@game/shared';
import { MergeBuilder, metreBox } from './interior-kit';

const GRAVITY = 9.81;
/** Blocks moving slower than this for SETTLE seconds come to rest for good. */
const REST_SPEED = 0.3;
const SETTLE = 0.5;
/** A break older than this when it first arrives (a late joiner's) is drawn already at rest (s). */
const LATE = 4;
/** Blocks a panel falls into, along the run and up it, and how big each is against its share of the panel. A hedge tears into smaller clumps. */
const MASONRY = { along: 4, up: 3, across: 1, size: 0.85, stub: 0.3 } as const;
const HEDGE = { along: 4, up: 2, across: 1, size: 0.45, stub: 0.6 } as const;
/** A pier falls as a stack of squarish blocks, two by two in plan, and leaves a taller stump. */
const PIER = { along: 2, up: 5, across: 2, size: 0.85, stub: 0.45 } as const;
const breakup = (run: WallRun) => (run.pier ? PIER : run.surface === 'hedge' ? HEDGE : MASONRY);

interface Block {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  half: THREE.Vector3;
  still: number;
  asleep: boolean;
  panel: number;
}

/** What the owning view lends: its materials by surface name, and any runs it draws itself (a boxwood hedge). */
export interface WallLook {
  material(surface: string): THREE.Material | undefined;
  /** This run is drawn by the owner, which is told when each of its panels (by its place along the run) falls or stands. */
  draws?(run: WallRun): boolean;
  setStanding?(run: WallRun, index: number, standing: boolean): void;
}

/**
 * Draws one owner's breakable walls (shared/breakable-walls.ts: an estate's street walls and hedges): the standing
 * panels merged per material (two or three draws, rebuilt only when a panel falls or stands again), and each panel that
 * breaks as a dozen client-only blocks thrown along the vehicle's path, seeded by the panel and the tick it was
 * hit so every client sees the same collapse. The blocks lie where they land until the panel stands again.
 *
 * The materials belong to the owning view (it frees them); this frees only its own geometry.
 */
export class BreakableWallsView {
  readonly group = new THREE.Group();
  private readonly panels: WallPanel[];
  /** Each panel's place along its run, for the owner's own drawing. */
  private readonly indexInRun = new Map<number, number>();
  private standing: THREE.Mesh[] = [];
  private revision = -1;
  /** Broken panels already turned into blocks. */
  private readonly thrown = new Set<number>();
  private blocks: Block[] = [];
  /** One instanced draw of blocks per material. */
  private readonly pools = new Map<THREE.Material, THREE.InstancedMesh>();
  private readonly unit = metreBox(1, 1, 1);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();

  constructor(
    private readonly field: WallField,
    owner: string,
    private readonly look: WallLook,
    private readonly opts: { shadows: boolean; maxBlocks: number; /** Told once per sync of masonry panels that just broke, grouped by place; never for a late joiner's rubble or a hedge. */ onBreak?: (spot: { x: number; y: number; z: number }, panels: number, force: number) => void },
  ) {
    this.group.name = `breakable-walls:${owner}`;
    this.panels = field.panels.filter((p) => field.runs[p.run]!.owner === owner);
    const firsts = new Map<number, number>();
    for (const p of this.panels) {
      if (!firsts.has(p.run)) firsts.set(p.run, p.id);
      this.indexInRun.set(p.id, p.id - firsts.get(p.run)!);
    }
    for (const p of this.panels) {
      const mat = this.materialOf(field.runs[p.run]!);
      if (mat && !this.pools.has(mat) && opts.maxBlocks > 0) {
        const pool = new THREE.InstancedMesh(this.unit, mat, opts.maxBlocks);
        pool.count = 0;
        pool.frustumCulled = false;
        pool.castShadow = opts.shadows;
        pool.receiveShadow = true;
        pool.name = `breakable-walls:${owner}:blocks`;
        this.pools.set(mat, pool);
        this.group.add(pool);
      }
    }
    this.sync(Infinity);
  }

  private materialOf(run: WallRun): THREE.Material | undefined {
    return this.look.material(run.surface);
  }

  private ownerDraws(run: WallRun): boolean {
    return this.look.draws?.(run) ?? false;
  }

  /** Brings the drawing up to the field (a break, predicted or from the server, or a rebuild). `now` is the server tick. */
  sync(now: number): void {
    if (this.field.revision === this.revision) return;
    this.revision = this.field.revision;
    this.rebuild();
    const fresh: { x: number; y: number; z: number; panels: number; force: number }[] = [];
    for (const p of this.panels) {
      const hit = this.field.broken.get(p.id);
      const run = this.field.runs[p.run]!;
      if (hit && !this.thrown.has(p.id)) {
        this.thrown.add(p.id);
        this.throwBlocks(p, hit, now);
        const recent = Number.isFinite(now) && (now - hit.at) / TICK_HZ <= LATE;
        if (recent && run.surface !== 'hedge') {
          // One sound per cluster: panels broken together (a car takes a few at once) sound as one collapse.
          const near = fresh.find((f) => Math.hypot(f.x - p.x, f.z - p.z) < 8);
          const force = Math.min(1, Math.hypot(hit.vx, hit.vz) / 20);
          if (near) {
            near.panels++;
            near.force = Math.max(near.force, force);
          } else fresh.push({ x: p.x, y: p.y, z: p.z, panels: 1, force });
        }
        if (this.ownerDraws(run)) this.look.setStanding?.(run, this.indexInRun.get(p.id)!, false);
      } else if (!hit && this.thrown.has(p.id)) {
        this.thrown.delete(p.id);
        this.blocks = this.blocks.filter((b) => b.panel !== p.id);
        if (this.ownerDraws(run)) this.look.setStanding?.(run, this.indexInRun.get(p.id)!, true);
      }
    }
    this.draw();
    for (const f of fresh) this.opts.onBreak?.(f, f.panels, f.force);
  }

  /** The standing panels, merged per material, with world-space texture coordinates so the stone runs on across panels. */
  private rebuild(): void {
    for (const mesh of this.standing) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.standing = [];
    const merge = new MergeBuilder();
    for (const p of this.panels) {
      const run = this.field.runs[p.run]!;
      if (this.ownerDraws(run)) continue;
      if (!this.field.isStanding(p.id)) {
        this.stub(merge, p, run);
        continue;
      }
      const mat = this.materialOf(run);
      if (mat) merge.add(mat, worldBox(p.x, p.y, p.z, p.hx, p.hy, p.hz));
      if (run.cap) {
        const capMat = this.look.material(run.cap.surface);
        // The coping overhangs the run's ends a little, as one laid stone would.
        const over = run.cap.overhang ?? 0.05;
        const from = p.from - (p.from === run.from ? over : 0);
        const to = p.to + (p.to === run.to ? over : 0);
        const half = (to - from) / 2;
        const mid = (from + to) / 2;
        const [x, z, hx, hz] = run.alongX ? [mid, run.line, half, run.cap.thick / 2] : [run.line, mid, run.cap.thick / 2, half];
        if (capMat) merge.add(capMat, worldBox(x, run.height + run.cap.height / 2, z, hx, run.cap.height / 2, hz));
      }
      if (run.finial) {
        const f = run.finial;
        const finialMat = this.look.material(f.surface);
        const base = run.height + (run.cap?.height ?? 0);
        if (finialMat) merge.add(finialMat, new THREE.CylinderGeometry(f.r2, f.r, f.height, 16).translate(p.x, base + f.height / 2, p.z));
      }
    }
    const holder = new THREE.Group();
    merge.build(holder);
    for (const mesh of [...holder.children] as THREE.Mesh[]) {
      mesh.castShadow = this.opts.shadows;
      mesh.receiveShadow = true;
      mesh.name = `${this.group.name}:standing`;
      this.standing.push(mesh);
      this.group.add(mesh);
    }
  }

  /**
   * What a broken panel leaves standing: a ragged stub along its foot (a hand's height to a shin's of masonry, crushed
   * stems of a hedge), so the breach reads as torn rather than a neat cut. No collision: low enough that a car rolling
   * over it looks right.
   */
  private stub(merge: MergeBuilder, p: WallPanel, run: WallRun): void {
    const mat = this.materialOf(run);
    if (!mat) return;
    const rng = createRng((p.id + 1) * 0x85ebca6b);
    const n = 4;
    const length = p.to - p.from;
    const top = breakup(run).stub;
    for (let i = 0; i < n; i++) {
      const h = top * (0.35 + rng.next() * 0.65);
      const along = p.from + (length * (i + 0.5)) / n;
      const half = length / n / 2;
      const thick = (run.thick / 2) * (0.8 + rng.next() * 0.2);
      const [x, z, hx, hz] = run.alongX ? [along, run.line, half, thick] : [run.line, along, thick, half];
      merge.add(mat, worldBox(x, h / 2, z, hx, h / 2, hz));
    }
  }

  /** A panel falls into blocks (MASONRY or HEDGE), thrown along the vehicle's path with some scatter. */
  private throwBlocks(p: WallPanel, hit: WallBreak, now: number): void {
    if (this.opts.maxBlocks === 0) return;
    const run = this.field.runs[p.run]!;
    const { along, up, across, size } = breakup(run);
    const rng = createRng(((p.id + 1) * 0x9e3779b1) ^ hit.at);
    const fresh: Block[] = [];
    for (let i = 0; i < along; i++) {
      for (let k = 0; k < up; k++) for (let j = 0; j < across; j++) {
        const u = (i + 0.5) / along - 0.5;
        const w = (j + 0.5) / across - 0.5;
        const y = p.y - p.hy + ((k + 0.5) / up) * p.hy * 2;
        const pos = new THREE.Vector3(p.x + (run.alongX ? u * p.hx * 2 : w * p.hx * 2), y, p.z + (run.alongX ? w * p.hz * 2 : u * p.hz * 2));
        const half = run.alongX ? new THREE.Vector3(p.hx / along, p.hy / up, p.hz / across) : new THREE.Vector3(p.hx / across, p.hy / up, p.hz / along);
        // Shrunk and varied per axis, so the blocks read as broken stone (or torn clumps) rather than a sliced loaf.
        half.set(half.x * (size + rng.next() * 0.2), half.y * (size + rng.next() * 0.2), half.z * (size + rng.next() * 0.2));
        // The top row flies further than the foot, which mostly slumps over.
        const share = (k === up - 1 ? 0.75 : 0.4) + rng.next() * 0.35;
        const vel = new THREE.Vector3(hit.vx * share + (rng.next() - 0.5) * 2.4, 1 + rng.next() * 2.5 + Math.hypot(hit.vx, hit.vz) * 0.08, hit.vz * share + (rng.next() - 0.5) * 2.4);
        const spin = new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).multiplyScalar(7);
        fresh.push({ pos, vel, quat: new THREE.Quaternion(), spin, half, still: 0, asleep: false, panel: p.id });
      }
    }
    // A late joiner sees the rubble where it came to rest, not a collapse replayed.
    const age = Number.isFinite(now) ? (now - hit.at) / TICK_HZ : LATE + 1;
    if (age > LATE) for (const b of fresh) for (let t = 0; t < 240 && !b.asleep; t++) this.integrate(b, 1 / 60);
    for (const b of fresh) this.add(b);
  }

  private add(b: Block): void {
    if (this.blocks.length < this.opts.maxBlocks) {
      this.blocks.push(b);
      return;
    }
    // Full: the oldest rubble goes.
    this.blocks.shift();
    this.blocks.push(b);
  }

  private integrate(b: Block, h: number): void {
    b.vel.y -= GRAVITY * h;
    b.pos.addScaledVector(b.vel, h);
    const angle = b.spin.length() * h;
    if (angle > 1e-6) b.quat.premultiply(this.q.setFromAxisAngle(this.axis.copy(b.spin).normalize(), angle)).normalize();
    // The rotated box's lowest point.
    const e = this.m.makeRotationFromQuaternion(b.quat).elements;
    const reach = Math.abs(e[1]!) * b.half.x + Math.abs(e[5]!) * b.half.y + Math.abs(e[9]!) * b.half.z;
    if (b.pos.y < reach) {
      b.pos.y = reach;
      if (b.vel.y < 0) b.vel.y *= -0.18;
      b.vel.x *= 0.5;
      b.vel.z *= 0.5;
      b.spin.multiplyScalar(0.55);
    }
    const moving = b.vel.length() + b.spin.length() * 0.3;
    b.still = moving < REST_SPEED ? b.still + h : 0;
    if (b.still > SETTLE && b.pos.y <= reach + 0.01) {
      b.asleep = true;
      b.vel.set(0, 0, 0);
      b.spin.set(0, 0, 0);
    }
  }

  /** Moves the falling blocks; `now` is the server tick (for the field's changes). */
  frame(dt: number, now: number): void {
    this.sync(now);
    if (!this.group.visible || this.blocks.every((b) => b.asleep)) return;
    // Two substeps, so fast blocks don't sink at low frame rates.
    const h = Math.min(dt, 0.1) / 2;
    for (let s = 0; s < 2; s++) for (const b of this.blocks) if (!b.asleep) this.integrate(b, h);
    this.draw();
  }

  private draw(): void {
    const counts = new Map<THREE.InstancedMesh, number>();
    for (const pool of this.pools.values()) counts.set(pool, 0);
    for (const b of this.blocks) {
      const run = this.field.runs[this.field.panels[b.panel]!.run]!;
      const mat = this.materialOf(run);
      const pool = mat && this.pools.get(mat);
      if (!pool) continue;
      const i = counts.get(pool)!;
      pool.setMatrixAt(i, this.m.compose(b.pos, b.quat, this.s.copy(b.half).multiplyScalar(2)));
      counts.set(pool, i + 1);
    }
    for (const [pool, n] of counts) {
      pool.count = n;
      pool.instanceMatrix.needsUpdate = true;
    }
  }

  /** How many panels are down here and how many blocks are drawn (tests and ?stats). */
  get counts(): { down: number; blocks: number; moving: number } {
    return { down: this.thrown.size, blocks: this.blocks.length, moving: this.blocks.filter((b) => !b.asleep).length };
  }

  dispose(): void {
    for (const mesh of this.standing) mesh.geometry.dispose();
    for (const pool of this.pools.values()) pool.dispose();
    this.unit.dispose();
    this.group.removeFromParent();
    this.group.clear();
    this.standing = [];
    this.blocks = [];
  }
}

/** A box at (x, y, z) with texture coordinates in world metres, so neighbouring boxes' textures line up. */
function worldBox(x: number, y: number, z: number, hx: number, hy: number, hz: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(x, y, z);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [px, py, pz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const [ax, ay] = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i))];
    if (ax > 0.5) uv.setXY(i, pz, py);
    else if (ay > 0.5) uv.setXY(i, px, pz);
    else uv.setXY(i, px, py);
  }
  return g;
}
