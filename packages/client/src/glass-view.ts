import * as THREE from 'three/webgpu';
import { createRng, type BlockLayout, type GlassMap, type PaneRect } from '@game/shared';
import type { QualityTier } from './quality';

/**
 * Broken windows, drawn: a broken pane's glass collapses out of the merged kit meshes (city cells and the destructible
 * buildings alike), a dark void goes in behind its frame (the kit's buildings are hollow, so the hole would otherwise
 * show sky through the far wall), and shards fall into the street. The server says which panes are broken; shards
 * are this client's alone, seeded from the pane id.
 */

export interface GlassFx {
  /** Shards a pane throws. */
  shards: number;
  /** Shards alive at once (oldest go first). */
  maxShards: number;
  /** Seconds a shard lies in the street before it's gone. */
  life: number;
}

export const GLASS_FX: Record<QualityTier, GlassFx> = {
  low: { shards: 4, maxShards: 64, life: 5 },
  medium: { shards: 9, maxShards: 256, life: 10 },
  high: { shards: 14, maxShards: 512, life: 15 },
};

/** How far behind the facade line the dark void sits, m: behind the glass (0.1 in) and the wall's inner face. */
const VOID_DEPTH = 0.35;
const GRAVITY = 9.8;
/** Breaks within this far of each other are one sound. */
const SPOT_MERGE = 6;

/** A merged kit mesh's glass, by pane: the vertex indices each pane's triangles use. */
interface Target {
  array: Float32Array;
  stride: number;
  offset: number;
  panes: Map<number, Uint32Array>;
  touch(): void;
}

/**
 * Which vertices of a glass mesh belong to which pane, from each triangle's centroid. `index` null means a triangle
 * soup (three vertices a triangle, in order), as the destructible buildings' chunked meshes are.
 */
export function paneVertices(map: GlassMap, array: ArrayLike<number>, stride: number, offset: number, index: ArrayLike<number> | null): Map<number, Uint32Array> {
  const triangles = (index ? index.length : array.length / stride) / 3;
  const sets = new Map<number, Set<number>>();
  for (let t = 0; t < triangles; t++) {
    const v = [0, 1, 2].map((k) => (index ? index[t * 3 + k]! : t * 3 + k));
    let x = 0;
    let y = 0;
    let z = 0;
    for (const i of v) {
      x += array[i * stride + offset]!;
      y += array[i * stride + offset + 1]!;
      z += array[i * stride + offset + 2]!;
    }
    const pane = map.paneAt(x / 3, y / 3, z / 3);
    if (pane === null) continue;
    let set = sets.get(pane);
    if (!set) sets.set(pane, (set = new Set()));
    for (const i of v) set.add(i);
  }
  return new Map([...sets].map(([pane, set]) => [pane, Uint32Array.from(set)]));
}

/** Pulls every vertex of a pane onto its first one, so its triangles have no area and draw nothing. */
export function collapse(array: Float32Array, stride: number, offset: number, vertices: Uint32Array): void {
  const first = vertices[0]! * stride + offset;
  for (const i of vertices) {
    array[i * stride + offset] = array[first]!;
    array[i * stride + offset + 1] = array[first + 1]!;
    array[i * stride + offset + 2] = array[first + 2]!;
  }
}

/** A pane's middle, at the facade line. */
export function paneMiddle(p: PaneRect): { x: number; y: number; z: number } {
  return { x: p.x + (p.dx * p.width) / 2, y: p.y + p.height / 2, z: p.z + (p.dz * p.width) / 2 };
}

/** Panes broken together, grouped into the spots a sound plays at. */
export function glassSpots(map: GlassMap, ids: readonly number[]): { x: number; y: number; z: number; panes: number }[] {
  const spots: { x: number; y: number; z: number; panes: number }[] = [];
  for (const id of ids) {
    const r = map.rect(id);
    if (!r) continue;
    const m = paneMiddle(r);
    const near = spots.find((s) => Math.hypot(s.x - m.x, s.y - m.y, s.z - m.z) < SPOT_MERGE);
    if (near) near.panes++;
    else spots.push({ ...m, panes: 1 });
  }
  return spots;
}

export class GlassView {
  readonly group = new THREE.Group();
  private broken = new Set<number>();
  private targets = new Map<THREE.Object3D, Target[]>();
  private fx: GlassFx;
  private voids: THREE.InstancedMesh;
  private voidCount = 0;
  private shardMesh: THREE.InstancedMesh;
  /** Per shard: position, velocity, spin axis and rate, angle, scale, age; -1 age is free. */
  private shards: { x: number; y: number; z: number; vx: number; vy: number; vz: number; ax: number; ay: number; az: number; spin: number; angle: number; s: number; age: number; resting: boolean }[] = [];
  private next = 0;
  private dummy = new THREE.Object3D();
  private axis = new THREE.Vector3();
  private destructible: Set<string>;

  constructor(private map: GlassMap, layout: BlockLayout, tier: QualityTier) {
    this.group.name = 'glass';
    this.fx = GLASS_FX[tier];
    this.destructible = new Set(layout.buildings.filter((b) => b.destructible).map((b) => b.id));
    // The void: a dark, matte room seen from the street. Lit (faintly) like everything else, so haze and dusk reach it.
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.translate(0, 0.5, 0);
    const voidMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x1b1d1f, roughness: 1, metalness: 0 });
    voidMaterial.name = 'glass-void';
    this.voids = new THREE.InstancedMesh(plane, voidMaterial, Math.max(1, map.count));
    this.voids.count = 0;
    this.voids.frustumCulled = false;
    this.voids.name = 'glass:voids';
    this.group.add(this.voids);
    // A shard: a thin sliver of a triangle, both sides lit.
    const shard = new THREE.BufferGeometry();
    shard.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.1, 1, 0], 3));
    shard.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    const shardMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xa9c4cc, roughness: 0.08, metalness: 0.5, side: THREE.DoubleSide });
    shardMaterial.name = 'glass-shard';
    this.shardMesh = new THREE.InstancedMesh(shard, shardMaterial, this.fx.maxShards);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardMesh.count = 0;
    this.shardMesh.frustumCulled = false;
    this.shardMesh.castShadow = false;
    this.shardMesh.name = 'glass:shards';
    this.group.add(this.shardMesh);
  }

  get brokenCount(): number {
    return this.broken.size;
  }

  isBroken(id: number): boolean {
    return this.broken.has(id);
  }

  get liveShards(): number {
    return this.shards.filter((s) => s.age >= 0).length;
  }

  /**
   * Starts tracking a group's kit glass meshes (a streamed city cell, or the destructible buildings) and takes out
   * any pane already broken. Call `detach` before the group's geometry is disposed.
   */
  attach(group: THREE.Object3D): void {
    const targets: Target[] = [];
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !/:(shop)?glass$/.test(mesh.name)) return;
      const g = mesh.geometry;
      const pos = g.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
      const interleaved = (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
      const array = (interleaved ? (pos as THREE.InterleavedBufferAttribute).data.array : pos.array) as Float32Array;
      const stride = interleaved ? (pos as THREE.InterleavedBufferAttribute).data.stride : 3;
      const offset = interleaved ? (pos as THREE.InterleavedBufferAttribute).offset : 0;
      const soup = !!g.userData.soup;
      const panes = paneVertices(this.map, array, stride, offset, soup || !g.index ? null : g.index.array);
      if (!panes.size) return;
      const touch = () => {
        if (interleaved) (pos as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
        else (pos as THREE.BufferAttribute).needsUpdate = true;
      };
      const t: Target = { array, stride, offset, panes, touch };
      let any = false;
      for (const id of this.broken) {
        const v = panes.get(id);
        if (v) {
          collapse(array, stride, offset, v);
          any = true;
        }
      }
      if (any) touch();
      targets.push(t);
    });
    if (targets.length) this.targets.set(group, targets);
  }

  detach(group: THREE.Object3D): void {
    this.targets.delete(group);
  }

  /**
   * Panes the server says broke. `fresh` is false for the log a joiner catches up on: those were broken before they
   * came, so they get no shards or sound. Returns where the fresh breaks were, for the sound.
   */
  apply(ids: readonly number[], fresh = true): { x: number; y: number; z: number; panes: number }[] {
    const now: number[] = [];
    const touched = new Set<Target>();
    for (const id of ids) {
      if (this.broken.has(id) || !this.map.has(id)) continue;
      this.broken.add(id);
      now.push(id);
      for (const list of this.targets.values()) {
        for (const t of list) {
          const v = t.panes.get(id);
          if (!v) continue;
          collapse(t.array, t.stride, t.offset, v);
          touched.add(t);
        }
      }
      const rect = this.map.rect(id)!;
      const building = this.map.buildingOf(id);
      if (building && !this.destructible.has(building)) this.addVoid(rect);
      if (fresh) this.spawnShards(id, rect);
    }
    for (const t of touched) t.touch();
    return fresh ? glassSpots(this.map, now) : [];
  }

  private addVoid(r: PaneRect): void {
    if (this.voidCount >= this.voids.instanceMatrix.count) return;
    const d = this.dummy;
    d.position.set(r.x + (r.dx * r.width) / 2 - r.nx * VOID_DEPTH, r.y, r.z + (r.dz * r.width) / 2 - r.nz * VOID_DEPTH);
    // The plane faces +Z: turn it to face out along the normal.
    d.rotation.set(0, Math.atan2(r.nx, r.nz), 0);
    d.scale.set(r.width - 0.05, r.height - 0.05, 1);
    d.updateMatrix();
    this.voids.setMatrixAt(this.voidCount++, d.matrix);
    this.voids.count = this.voidCount;
    this.voids.instanceMatrix.needsUpdate = true;
  }

  private spawnShards(id: number, r: PaneRect): void {
    const random = createRng(id + 1);
    const rng = () => random.next();
    for (let i = 0; i < this.fx.shards; i++) {
      const along = (0.15 + rng() * 0.7) * r.width;
      // Glass sits in the lower two-thirds of a cell (sill to head), out from the facade line a little.
      const up = r.y + (0.2 + rng() * 0.55) * r.height;
      // Mostly out into the street, some back into the room.
      const out = rng() < 0.75 ? 0.6 + rng() * 2.2 : -(0.3 + rng());
      const ax = rng() - 0.5;
      const ay = rng() - 0.5;
      const az = rng() - 0.5;
      const n = Math.hypot(ax, ay, az) || 1;
      const s = {
        x: r.x + r.dx * along + r.nx * 0.05,
        y: up,
        z: r.z + r.dz * along + r.nz * 0.05,
        vx: r.nx * out + r.dx * (rng() - 0.5) * 1.5,
        vy: rng() * 1.5,
        vz: r.nz * out + r.dz * (rng() - 0.5) * 1.5,
        ax: ax / n,
        ay: ay / n,
        az: az / n,
        spin: (rng() - 0.5) * 24,
        angle: rng() * Math.PI * 2,
        s: 0.06 + rng() * rng() * 0.22,
        age: 0,
        resting: false,
      };
      if (this.shards.length < this.fx.maxShards) this.shards.push(s);
      else this.shards[this.next] = s;
      this.next = (this.next + 1) % this.fx.maxShards;
    }
  }

  update(dt: number): void {
    if (!this.shards.length) return;
    const d = this.dummy;
    let n = 0;
    for (const s of this.shards) {
      if (s.age < 0) continue;
      s.age += dt;
      if (s.age > this.fx.life) {
        s.age = -1;
        continue;
      }
      if (!s.resting) {
        s.vy -= GRAVITY * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.angle += s.spin * dt;
        if (s.y <= 0.01) {
          // A shard landing skitters a little, then lies flat.
          s.y = 0.01;
          if (Math.abs(s.vy) > 2) {
            s.vy *= -0.2;
            s.vx *= 0.4;
            s.vz *= 0.4;
            s.spin *= 0.4;
          } else {
            s.resting = true;
            s.ax = 1;
            s.ay = 0;
            s.az = 0;
            s.angle = -Math.PI / 2;
          }
        }
      }
      d.position.set(s.x, s.y, s.z);
      d.quaternion.setFromAxisAngle(this.axis.set(s.ax, s.ay, s.az), s.angle);
      // The last second, it shrinks away.
      d.scale.setScalar(s.s * Math.min(1, this.fx.life - s.age));
      d.updateMatrix();
      this.shardMesh.setMatrixAt(n++, d.matrix);
    }
    this.shardMesh.count = n;
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (n === 0) {
      this.shards.length = 0;
      this.next = 0;
    }
  }

  dispose(): void {
    this.targets.clear();
    for (const m of [this.voids, this.shardMesh]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}
