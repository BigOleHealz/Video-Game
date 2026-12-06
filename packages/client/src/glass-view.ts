import * as THREE from 'three/webgpu';
import { createRng, entryLevel, entryPane, PANE_GONE, PANE_WEBBED, type Chunk, type GlassMap, type PaneRect, type ShotEvent } from '@game/shared';
import { crackTexture } from './car-glass-view';
import type { QualityTier } from './quality';
import { ShopRooms } from './shop-rooms';

/**
 * Windows, drawn damaged. The server sends each pane's level (shared glass.ts): a holed pane gets a bullet hole with a
 * star of cracks where the round went in, a webbed one a spider web over it, and a pane that's gone collapses out of
 * its merged mesh (the kit's city cells, the destructible buildings, the bank's shell) leaving a jagged rim of glass in
 * the frame, a few matte shards falling into the street and, where the kit building is hollow behind it, a plain room
 * in place of the sky you'd otherwise see through the far wall. A mended pane (level 0) puts it all back.
 *
 * Where the holes sit comes from the rounds this client saw land (snapshot shots); a pane already holed when we joined
 * gets holes seeded from its id. Shards and rims are seeded from the pane id too.
 */

export interface GlassFx {
  /** Shards a pane throws. */
  shards: number;
  /** Shards alive at once (oldest go first). */
  maxShards: number;
  /** Seconds a shard lies in the street before it's gone. */
  life: number;
  /** Bullet holes and webs on the glass at once (oldest go first). */
  marks: number;
}

export const GLASS_FX: Record<QualityTier, GlassFx> = {
  low: { shards: 3, maxShards: 48, life: 5, marks: 48 },
  medium: { shards: 6, maxShards: 160, life: 9, marks: 128 },
  high: { shards: 9, maxShards: 320, life: 14, marks: 224 },
};

const GRAVITY = 9.8;
/** Breaks within this far of each other are one sound. */
const SPOT_MERGE = 6;
/** A bullet hole's star and a web's largest span, m. */
const HOLE_SIZE = 0.6;
const WEB_SIZE = 1.5;
/** Marks sit this far out from the glass's face so they don't fight it for depth. */
const LIFT = 0.012;
/** Where a shard comes to rest: over the asphalt and paving (laid a few mm proud of the ground). */
const SHARD_FLOOR = 0.03;
/**
 * Dark green-grey and glossy: glass lying in the street shows the ground through it and catches the light in glints. A
 * pale matte colour lit flat by the sun read as white paper confetti (#928).
 */
const SHARD_COLOR = 0x33403f;
const RIM_COLOR = 0xb4cac8;

/** A pane's glass in its own frame: along the facade from the rect's start corner, up from the ground, and out from the facade line. */
export interface PaneBounds {
  a0: number;
  a1: number;
  y0: number;
  y1: number;
  /** The glass's outer face, out from the facade line (negative is in). */
  out: number;
}

/** A merged mesh's glass, by pane: the vertex indices each pane's triangles use, and their positions before any collapse. */
interface Target {
  array: Float32Array;
  stride: number;
  offset: number;
  panes: Map<number, Uint32Array>;
  saved: Map<number, Float32Array>;
  touch(): void;
}

interface Mark {
  pane: number;
  web: boolean;
  matrix: THREE.Matrix4;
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

/** A pane's vertex positions, to put back when it's mended. */
export function savePositions(array: Float32Array, stride: number, offset: number, vertices: Uint32Array): Float32Array {
  const out = new Float32Array(vertices.length * 3);
  vertices.forEach((i, k) => out.set(array.subarray(i * stride + offset, i * stride + offset + 3), k * 3));
  return out;
}

export function restorePositions(array: Float32Array, stride: number, offset: number, vertices: Uint32Array, saved: Float32Array): void {
  vertices.forEach((i, k) => array.set(saved.subarray(k * 3, k * 3 + 3), i * stride + offset));
}

/** The extent of a pane's glass from its vertices, in the pane's frame. */
export function measurePane(r: PaneRect, array: ArrayLike<number>, stride: number, offset: number, vertices: Uint32Array): PaneBounds {
  const b: PaneBounds = { a0: Infinity, a1: -Infinity, y0: Infinity, y1: -Infinity, out: -Infinity };
  for (const i of vertices) {
    const x = array[i * stride + offset]! - r.x;
    const y = array[i * stride + offset + 1]!;
    const z = array[i * stride + offset + 2]! - r.z;
    const a = x * r.dx + z * r.dz;
    b.a0 = Math.min(b.a0, a);
    b.a1 = Math.max(b.a1, a);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
    b.out = Math.max(b.out, x * r.nx + z * r.nz);
  }
  return b;
}

/** Where a pane's glass is when no mesh of it has been measured: the kit sets its glass in the middle of a cell, sill to head. */
export function guessBounds(r: PaneRect, exact: boolean): PaneBounds {
  return exact
    ? { a0: 0, a1: r.width, y0: r.y, y1: r.y + r.height, out: 0.03 }
    : { a0: r.width * 0.12, a1: r.width * 0.88, y0: r.y + r.height * 0.2, y1: r.y + r.height * 0.75, out: -0.1 };
}

/** A pane's middle, at the facade line. */
export function paneMiddle(p: PaneRect): { x: number; y: number; z: number } {
  return { x: p.x + (p.dx * p.width) / 2, y: p.y + p.height / 2, z: p.z + (p.dz * p.width) / 2 };
}

/**
 * The chunks each pane of a destructible building goes with: the wall chunks it sits in (its middle and four inset
 * corners, just inside the facade line), or, for glass in an opening no chunk covers (a mansion's glazed doors), the
 * chunks framing that opening: the floor under it, its jambs and lintel. When any of them falls, the pane's glass has
 * gone with it: no rim, holes or web hang in the air.
 */
export function paneWallChunks(map: GlassMap, chunks: readonly Chunk[]): Map<number, number[]> {
  const walls = new Map<string, Chunk[]>();
  const frames = new Map<string, Chunk[]>();
  for (const c of chunks) {
    if (c.kind === 'partition') continue;
    const into = c.kind === 'wall' ? [walls, frames] : [frames];
    for (const m of into) {
      const list = m.get(c.building);
      if (list) list.push(c);
      else m.set(c.building, [c]);
    }
  }
  const out = new Map<number, number[]>();
  for (const id of map.ids()) {
    const building = map.buildingOf(id);
    const list = building ? walls.get(building) : undefined;
    const r = map.rect(id);
    if (!list || !r) continue;
    const found = new Set<number>();
    for (const [a, h] of [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]] as const) {
      const x = r.x + r.dx * r.width * a - r.nx * 0.05;
      const y = r.y + r.height * h;
      const z = r.z + r.dz * r.width * a - r.nz * 0.05;
      let best: Chunk | null = null;
      let bestD = 0.2 ** 2;
      for (const c of list) {
        const dx = Math.max(0, Math.abs(x - c.x) - c.hx);
        const dy = Math.max(0, Math.abs(y - c.y) - c.hy);
        const dz = Math.max(0, Math.abs(z - c.z) - c.hz);
        const d = dx * dx + dy * dy + dz * dz;
        if (d <= bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best) found.add(best.id);
    }
    if (!found.size && map.exact(id)) for (const c of frames.get(building!) ?? []) if (openingGap(r, c) <= FRAME_REACH) found.add(c.id);
    if (found.size) out.set(id, [...found].sort((p, q) => p - q));
  }
  return out;
}

/** How near (m) a chunk must come to a pane in an opening to frame it: the slab under a door, its jambs and lintel. */
const FRAME_REACH = 0.35;

/** The gap (m) between a chunk's box and a pane's glass (taken 0.1 m either side of its plane). */
function openingGap(r: PaneRect, c: Chunk): number {
  const [ax, bx] = [r.x, r.x + r.dx * r.width];
  const [az, bz] = [r.z, r.z + r.dz * r.width];
  const x0 = Math.min(ax, bx) - Math.abs(r.nx) * 0.1;
  const x1 = Math.max(ax, bx) + Math.abs(r.nx) * 0.1;
  const z0 = Math.min(az, bz) - Math.abs(r.nz) * 0.1;
  const z1 = Math.max(az, bz) + Math.abs(r.nz) * 0.1;
  const gx = Math.max(0, x0 - (c.x + c.hx), c.x - c.hx - x1);
  const gy = Math.max(0, r.y - (c.y + c.hy), c.y - c.hy - (r.y + r.height));
  const gz = Math.max(0, z0 - (c.z + c.hz), c.z - c.hz - z1);
  return Math.hypot(gx, gy, gz);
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

/**
 * The jagged rim a pane leaves in its frame when it goes: long teeth of glass in from each edge and the corners, the
 * middle open. Drawn once; each pane flips it its own way.
 */
function rimTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  const rng = createRng(9091);
  const r = () => rng.next();
  // Corners first (a big shard tends to hang on in a corner), then a jagged strip along each edge.
  const corners: [number, number, number, number][] = [[0, 0, 1, 1], [size, 0, -1, 1], [size, size, -1, -1], [0, size, 1, -1]];
  const shapes: [number, number][][] = [];
  for (const [cx, cy, sx, sy] of corners) {
    const a = 30 + r() * 60;
    const b = 30 + r() * 60;
    shapes.push([[cx, cy], [cx + sx * a, cy], [cx + sx * a * (0.2 + r() * 0.3), cy + sy * b * (0.3 + r() * 0.4)], [cx, cy + sy * b]]);
  }
  for (let edge = 0; edge < 4; edge++) {
    const pts: [number, number][] = [];
    const teeth = 7 + Math.floor(r() * 5);
    for (let i = 0; i <= teeth; i++) {
      const t = i / teeth;
      const depth = i % 2 ? 6 + r() * r() * 44 : 2 + r() * 8;
      const along = t * size + (i > 0 && i < teeth ? (r() - 0.5) * (size / teeth) * 0.6 : 0);
      pts.push(edge === 0 ? [along, depth] : edge === 1 ? [size - depth, along] : edge === 2 ? [size - along, size - depth] : [depth, size - along]);
    }
    const start: [number, number] = edge === 0 ? [size, 0] : edge === 1 ? [size, size] : edge === 2 ? [0, size] : [0, 0];
    const end: [number, number] = edge === 0 ? [0, 0] : edge === 1 ? [size, 0] : edge === 2 ? [size, size] : [0, size];
    shapes.push([end, ...pts, start]);
  }
  for (const s of shapes) {
    g.fillStyle = 'rgba(205,224,222,0.5)';
    g.beginPath();
    g.moveTo(s[0]![0], s[0]![1]);
    for (const [x, y] of s.slice(1)) g.lineTo(x, y);
    g.closePath();
    g.fill();
    // The broken edges catch the light: a brighter line along each one.
    g.strokeStyle = 'rgba(240,248,248,0.9)';
    g.lineWidth = 1.6;
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class GlassView {
  readonly group = new THREE.Group();
  /** Each damaged pane's level (missing is whole). */
  private levels = new Map<number, number>();
  private targets = new Map<THREE.Object3D, Target[]>();
  /** Measured glass extents, kept once a pane's mesh has been seen. */
  private bounds = new Map<number, PaneBounds>();
  private fx: GlassFx;
  /** The rooms behind hollow buildings' storefronts and broken windows (shop-rooms.ts). */
  private rooms: ShopRooms;
  private rims: THREE.InstancedMesh;
  private holes: THREE.InstancedMesh;
  private webs: THREE.InstancedMesh;
  private shardMesh: THREE.InstancedMesh;
  private marks: Mark[] = [];
  /** Instances need rewriting (rooms and rims, marks). */
  private goneDirty = false;
  private marksDirty = false;
  /** Per shard: position, velocity, spin axis and rate, angle, scale, age; -1 age is free. */
  private shards: { x: number; y: number; z: number; vx: number; vy: number; vz: number; ax: number; ay: number; az: number; spin: number; angle: number; s: number; age: number; resting: boolean }[] = [];
  private next = 0;
  private dummy = new THREE.Object3D();
  private axis = new THREE.Vector3();
  private colour = new THREE.Color();
  private owned: { dispose(): void }[] = [];
  private warmed = false;
  /** Whether the wall a pane sits in still stands (set by the owner for destructible buildings). Missing: always. */
  private standing: ((id: number) => boolean) | null = null;

  constructor(private map: GlassMap, tier: QualityTier) {
    this.group.name = 'glass';
    this.fx = GLASS_FX[tier];
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.name = name;
      this.group.add(mesh);
      this.owned.push(material);
      return mesh;
    };
    // The rooms seen through hollow buildings' shop glass, and through their broken windows.
    this.rooms = new ShopRooms(map);
    this.group.add(this.rooms.mesh);
    const plane = new THREE.PlaneGeometry(1, 1);
    this.owned.push(plane);
    const decal = (map: THREE.Texture | null, name: string, colour: number, roughness: number, count: number): THREE.InstancedMesh => {
      const material = new THREE.MeshStandardNodeMaterial({ map, color: colour, roughness, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
      material.name = name;
      if (map) this.owned.push(map);
      const mesh = instanced(plane, material, count, name);
      // After the kit's shop glass (renderOrder 1), so the glass never washes over its own cracks.
      mesh.renderOrder = 2;
      return mesh;
    };
    this.rims = decal(rimTexture(), 'glass:rims', RIM_COLOR, 0.35, map.count);
    this.holes = decal(crackTexture(31, false, 3.4), 'glass:holes', 0xffffff, 0.3, this.fx.marks);
    this.webs = decal(crackTexture(47, true, 1.7), 'glass:webs', 0xffffff, 0.3, Math.max(8, Math.round(this.fx.marks / 3)));
    // A shard: a thin sliver of a triangle, both sides lit, matte enough not to flash.
    const shard = new THREE.BufferGeometry();
    shard.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.1, 1, 0], 3));
    shard.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    this.owned.push(shard);
    const shardMaterial = new THREE.MeshStandardNodeMaterial({ color: SHARD_COLOR, roughness: 0.15, metalness: 0, side: THREE.DoubleSide });
    shardMaterial.name = 'glass-shard';
    this.shardMesh = instanced(shard, shardMaterial, this.fx.maxShards, 'glass:shards');
  }

  get brokenCount(): number {
    let n = 0;
    for (const l of this.levels.values()) if (l === PANE_GONE) n++;
    return n;
  }

  isBroken(id: number): boolean {
    return this.levels.get(id) === PANE_GONE;
  }

  level(id: number): number {
    return this.levels.get(id) ?? 0;
  }

  get liveShards(): number {
    return this.shards.filter((s) => s.age >= 0).length;
  }

  /** For tests and screenshots: what's drawn. */
  get drawn(): { holes: number; webs: number; rims: number; rooms: number } {
    const marks = this.marks.filter((m) => this.stands(m.pane));
    let rims = 0;
    for (const [id, l] of this.levels) if (l === PANE_GONE && this.stands(id)) rims++;
    return { holes: marks.filter((m) => !m.web).length, webs: marks.filter((m) => m.web).length, rims, rooms: this.rooms.count };
  }

  /**
   * Starts tracking a group's glass meshes (a streamed city cell, the destructible buildings, the bank's shell) and
   * takes out any pane already gone. Call `detach` before the group's geometry is disposed.
   */
  attach(group: THREE.Object3D): void {
    const targets: Target[] = [];
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !/:(shop|upper)?glass$/i.test(mesh.name)) return;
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
      const t: Target = { array, stride, offset, panes, saved: new Map(), touch };
      let any = false;
      for (const [id, v] of panes) {
        if (!this.bounds.has(id)) this.bounds.set(id, measurePane(this.map.rect(id)!, array, stride, offset, v));
        if (this.isBroken(id)) {
          this.hide(t, id, v);
          any = true;
        }
      }
      if (any) touch();
      targets.push(t);
    });
    if (targets.length) {
      this.targets.set(group, targets);
      this.showRooms();
      // Rims and marks placed before this mesh was measured move onto its real glass.
      this.goneDirty = true;
    }
  }

  detach(group: THREE.Object3D): void {
    if (this.targets.delete(group)) this.showRooms();
  }

  /** Walk-in buildings whose real rooms are drawn now (by layout id): their painted rooms hide. */
  private near = new Set<string>();

  /** Which walk-in buildings draw their real rooms now (ChunkSkin.nearIds). Cheap when nothing changed. */
  setNear(ids: ReadonlySet<string>): void {
    if (ids.size === this.near.size && [...ids].every((id) => this.near.has(id))) return;
    this.near = new Set(ids);
    this.showRooms();
  }

  /** Rooms show behind the panes whose glass is drawn now. */
  private showRooms(): void {
    const shown = new Set<number>();
    const map = this.map;
    // Not where the group draws real rooms behind its glass (a ChunkSkin's walk-ins), except a walk-in's storefronts
    // while its rooms are too far away to draw; and never where a walk-in's real rooms are drawn now.
    for (const [group, list] of this.targets) {
      for (const t of list) {
        for (const id of t.panes.keys()) {
          const far = map.farRoom(id);
          if (group.userData.realRooms && !far) continue;
          if (far && this.near.has(map.buildingOf(id)!)) continue;
          // A pane whose wall fell has nothing behind it to paint: the building's real inside (or the sky) shows.
          if (!this.stands(id)) continue;
          shown.add(id);
        }
      }
    }
    this.rooms.setShown(shown);
  }

  /** 0 by day, 1 at night: some shops shut and go dark, the rest glow. */
  setNight(night: number): void {
    this.rooms.setNight(night);
  }

  private hide(t: Target, id: number, v: Uint32Array): void {
    if (!t.saved.has(id)) t.saved.set(id, savePositions(t.array, t.stride, t.offset, v));
    collapse(t.array, t.stride, t.offset, v);
  }

  /**
   * Ties panes to the walls they sit in: a pane whose wall is down draws no rim, holes or web (its glass fell with the
   * wall). Call `wallsChanged` whenever chunks fall or a building stands up again.
   */
  setStanding(standing: (id: number) => boolean): void {
    this.standing = standing;
    this.wallsChanged();
  }

  wallsChanged(): void {
    this.goneDirty = this.marksDirty = true;
    this.showRooms();
  }

  private stands(id: number): boolean {
    return !this.standing || this.standing(id);
  }

  /** A pane's glass, measured from its mesh when one has been seen. */
  glassOf(id: number): PaneBounds | null {
    const r = this.map.rect(id);
    if (!r) return null;
    return this.bounds.get(id) ?? guessBounds(r, this.map.exact(id));
  }

  /**
   * Rounds that landed this snapshot: one that stopped on a pane still standing leaves a bullet hole where it hit.
   * Call before `apply` with the same snapshot's levels.
   */
  shots(shots: readonly Pick<ShotEvent, 'to' | 'target' | 'car'>[]): number {
    let n = 0;
    for (const s of shots) {
      if (s.target || s.car !== undefined) continue;
      const id = this.map.paneAt(s.to[0], s.to[1], s.to[2]);
      if (id === null || this.isBroken(id)) continue;
      const r = this.map.rect(id)!;
      const along = (s.to[0] - r.x) * r.dx + (s.to[2] - r.z) * r.dz;
      this.addMark(id, false, along, s.to[1], hashSpin(s.to[0] * 7.1 + s.to[1] * 3.3 + s.to[2]));
      n++;
    }
    return n;
  }

  /**
   * Pane levels the server sent (glassEntry: id and level). `fresh` is false for what a joiner catches up on: those
   * were broken before they came, so no shards or sound. Returns where to play glass breaking and glass being holed.
   */
  /** Called on every change of a pane's level (prediction recuts the wall round a gone pane, as the server does). */
  onLevel?: (id: number, level: number) => void;

  apply(entries: readonly number[], fresh = true): { breaks: { x: number; y: number; z: number; panes: number }[]; cracks: { x: number; y: number; z: number }[] } {
    const gone: number[] = [];
    const cracks: { x: number; y: number; z: number }[] = [];
    const touched = new Set<Target>();
    for (const e of entries) {
      const id = entryPane(e);
      const level = entryLevel(e);
      if (!this.map.has(id)) continue;
      const was = this.level(id);
      if (level === was) continue;
      if (level === 0) this.levels.delete(id);
      else this.levels.set(id, level);
      this.onLevel?.(id, level);
      if (level === PANE_GONE) {
        gone.push(id);
        this.dropMarks(id);
        for (const list of this.targets.values()) {
          for (const t of list) {
            const v = t.panes.get(id);
            if (!v) continue;
            this.hide(t, id, v);
            touched.add(t);
          }
        }
        if (fresh) this.spawnShards(id);
        this.goneDirty = true;
        continue;
      }
      if (was === PANE_GONE || level < was) {
        // Mended: the glass goes back as it was.
        for (const list of this.targets.values()) {
          for (const t of list) {
            const v = t.panes.get(id);
            const saved = t.saved.get(id);
            if (!v || !saved) continue;
            restorePositions(t.array, t.stride, t.offset, v, saved);
            t.saved.delete(id);
            touched.add(t);
          }
        }
        this.dropMarks(id);
        this.goneDirty = true;
      }
      if (level > 0) {
        const at = this.ensureMarks(id, level);
        if (fresh && level > was && at) cracks.push(at);
      }
    }
    for (const t of touched) t.touch();
    return { breaks: fresh ? glassSpots(this.map, gone) : [], cracks };
  }

  /** At least `level` holes on a pane (seeded where no round was seen), and a web once it's webbed. Returns the newest hole. */
  private ensureMarks(id: number, level: number): { x: number; y: number; z: number } | null {
    const mine = this.marks.filter((m) => m.pane === id);
    const holes = mine.filter((m) => !m.web).length;
    const b = this.glassOf(id);
    if (!b) return null;
    const rng = createRng(id * 7 + holes + 3);
    for (let i = holes; i < Math.min(level, 2); i++) {
      this.addMark(id, false, b.a0 + (0.25 + rng.next() * 0.5) * (b.a1 - b.a0), b.y0 + (0.3 + rng.next() * 0.45) * (b.y1 - b.y0), rng.next() * Math.PI * 2);
    }
    const last = [...this.marks].reverse().find((m) => m.pane === id && !m.web);
    if (level >= PANE_WEBBED && !mine.some((m) => m.web) && last) {
      // The web spreads from the newest hole.
      const r = this.map.rect(id)!;
      const p = new THREE.Vector3().setFromMatrixPosition(last.matrix);
      const along = (p.x - r.x) * r.dx + (p.z - r.z) * r.dz;
      this.addMark(id, true, along, p.y, hashSpin(id));
    }
    return last ? new THREE.Vector3().setFromMatrixPosition(last.matrix) : null;
  }

  private addMark(id: number, web: boolean, along: number, y: number, spin: number): void {
    const r = this.map.rect(id)!;
    const b = this.glassOf(id)!;
    const width = b.a1 - b.a0;
    const height = b.y1 - b.y0;
    const size = web ? Math.min(WEB_SIZE, width * 1.1, height * 1.1) : Math.min(HOLE_SIZE, width * 0.5, height * 0.5);
    const inset = web ? size * 0.25 : size * 0.3;
    const a = Math.min(b.a1 - inset, Math.max(b.a0 + inset, along));
    const h = Math.min(b.y1 - inset, Math.max(b.y0 + inset, y));
    const d = this.dummy;
    d.position.set(r.x + r.dx * a + r.nx * (b.out + LIFT), h, r.z + r.dz * a + r.nz * (b.out + LIFT));
    d.rotation.set(0, Math.atan2(r.nx, r.nz), spin, 'YXZ');
    d.scale.set(size, size, 1);
    d.updateMatrix();
    const mark = { pane: id, web, matrix: d.matrix.clone() };
    const ofKind = this.marks.filter((m) => m.web === web);
    const cap = web ? this.webs.instanceMatrix.count : this.holes.instanceMatrix.count;
    if (ofKind.length >= cap) this.marks.splice(this.marks.indexOf(ofKind[0]!), 1);
    this.marks.push(mark);
    this.marksDirty = true;
  }

  private dropMarks(id: number): void {
    const before = this.marks.length;
    this.marks = this.marks.filter((m) => m.pane !== id);
    if (this.marks.length !== before) this.marksDirty = true;
  }

  /** Rewrites the rooms and rims behind every gone pane. */
  private writeGone(): void {
    this.goneDirty = false;
    const d = this.dummy;
    const goneRooms: number[] = [];
    let rims = 0;
    for (const [id, level] of this.levels) {
      if (level !== PANE_GONE || !this.stands(id)) continue;
      const r = this.map.rect(id)!;
      const b = this.glassOf(id)!;
      const face = Math.atan2(r.nx, r.nz);
      const rng = createRng(id + 17);
      // The rim: the glass's own size, flipped the pane's way so neighbours don't match.
      const a = (b.a0 + b.a1) / 2;
      d.position.set(r.x + r.dx * a + r.nx * (b.out - 0.005), (b.y0 + b.y1) / 2, r.z + r.dz * a + r.nz * (b.out - 0.005));
      d.rotation.set(0, face, 0);
      d.scale.set((b.a1 - b.a0) * (rng.next() < 0.5 ? -1 : 1), (b.y1 - b.y0) * (rng.next() < 0.5 ? -1 : 1), 1);
      d.updateMatrix();
      this.rims.setMatrixAt(rims++, d.matrix);
      goneRooms.push(id);
    }
    this.rims.count = rims;
    this.rims.instanceMatrix.needsUpdate = true;
    this.rooms.setGone(goneRooms);
  }

  private writeMarks(): void {
    this.marksDirty = false;
    let holes = 0;
    let webs = 0;
    for (const m of this.marks) {
      if (!this.stands(m.pane)) continue;
      if (m.web) this.webs.setMatrixAt(webs++, m.matrix);
      else this.holes.setMatrixAt(holes++, m.matrix);
    }
    this.holes.count = holes;
    this.webs.count = webs;
    this.holes.instanceMatrix.needsUpdate = true;
    this.webs.instanceMatrix.needsUpdate = true;
  }

  private spawnShards(id: number): void {
    const r = this.map.rect(id)!;
    const b = this.glassOf(id)!;
    const random = createRng(id + 1);
    const rng = () => random.next();
    for (let i = 0; i < this.fx.shards; i++) {
      const along = b.a0 + (0.1 + rng() * 0.8) * (b.a1 - b.a0);
      const up = b.y0 + (0.1 + rng() * 0.8) * (b.y1 - b.y0);
      // Mostly out into the street, some back into the room.
      const out = rng() < 0.75 ? 0.6 + rng() * 2.2 : -(0.3 + rng());
      const ax = rng() - 0.5;
      const ay = rng() - 0.5;
      const az = rng() - 0.5;
      const n = Math.hypot(ax, ay, az) || 1;
      const s = {
        x: r.x + r.dx * along + r.nx * (b.out + 0.05),
        y: up,
        z: r.z + r.dz * along + r.nz * (b.out + 0.05),
        vx: r.nx * out + r.dx * (rng() - 0.5) * 1.5,
        vy: rng() * 1.5,
        vz: r.nz * out + r.dz * (rng() - 0.5) * 1.5,
        ax: ax / n,
        ay: ay / n,
        az: az / n,
        spin: (rng() - 0.5) * 24,
        angle: rng() * Math.PI * 2,
        s: 0.04 + rng() * rng() * 0.12,
        age: 0,
        resting: false,
      };
      if (this.shards.length < this.fx.maxShards) this.shards.push(s);
      else this.shards[this.next] = s;
      this.next = (this.next + 1) % this.fx.maxShards;
    }
  }

  /**
   * Steps the shards and rewrites what changed. While `warming` (the loading screen is up) every mesh draws one empty
   * instance, so its shader compiles before the first window is shot instead of a few frames after.
   */
  update(dt: number, warming = false): void {
    if (this.goneDirty) this.writeGone();
    if (this.marksDirty) this.writeMarks();
    this.stepShards(dt);
    this.rooms.update(warming);
    const meshes = [this.rims, this.holes, this.webs, this.shardMesh];
    if (warming) {
      this.warmed = true;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const m of meshes) {
        if (m.count > 0) continue;
        m.setMatrixAt(0, zero);
        m.count = 1;
        m.instanceMatrix.needsUpdate = true;
        m.userData.warm = true;
      }
    } else if (this.warmed) {
      this.warmed = false;
      for (const m of meshes) {
        if (!m.userData.warm) continue;
        m.userData.warm = false;
        m.count = 0;
      }
      this.goneDirty = this.marksDirty = true;
    }
    for (const m of meshes) m.visible = m.count > 0;
  }

  private stepShards(dt: number): void {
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
        if (s.y <= SHARD_FLOOR) {
          // A shard landing skitters a little, then lies flat.
          s.y = SHARD_FLOOR;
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
    for (const m of [this.rims, this.holes, this.webs, this.shardMesh]) m.dispose();
    this.rooms.dispose();
    for (const o of this.owned) o.dispose();
  }
}

/** A turn about the glass's normal from a number, so every client turns the same hole the same way. */
function hashSpin(v: number): number {
  const s = Math.sin(v * 12.9898) * 43758.5453;
  return (s - Math.floor(s)) * Math.PI * 2;
}
