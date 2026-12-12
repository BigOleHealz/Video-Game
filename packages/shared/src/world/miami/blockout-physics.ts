import { blockoutTiles, MASSING_FOOT, prismCap, prismRings, type MiamiBlockout } from './blockout';
import { tileCentre } from './grid';
import { miamiBaseY, MIAMI_GROUND_FIELD, type MiamiGroundField } from './ground';
import { boxDistance2, TileResidency, type TileBox } from './residency';

/**
 * Real Miami's buildings as colliders (docs/MIAMI-ISLAND.md, MI3: every building solid): one static triangle mesh per
 * MIAMI_TILE tile holding its buildings' walls, roofs and (for a part that starts above the ground) undersides, relative
 * to the tile's centre (a tile's buildings in a few meshes, BlockoutColliders). The room's Miami zone adds them a few
 * a tick once it wakes (Physics.addZoneMesh) and freeZone frees them; the client's prediction world a few a frame,
 * nearest first, once its lazy data is in.
 */

export interface ZoneMesh {
  /** Its key: a tile's (grid.ts tileKey), or one part of a tile's (BlockoutColliders). */
  key: number;
  /** Where the vertices are measured from (the tile's centre, at y 0). */
  x: number;
  z: number;
  vertices: Float32Array;
  indices: Uint32Array;
}

/** Buffers a caller keeps between meshes (BlockoutColliders): grown as needed, never shrunk. */
export interface MeshScratch {
  pos: Float32Array;
  idx: Uint32Array;
}

/**
 * The collider mesh of one tile's buildings (every prism, heroes too: they're drawn by their own views, but solid). With
 * `scratch`, the mesh's arrays are views into its buffers, good until the next call (Rapier copies them as the collider
 * is made): the server's zone makes ~1,260 of these over all of Miami, and fresh arrays for each were most of the garbage.
 */
export function blockoutTileMesh(d: MiamiBlockout, key: number, buildings: readonly number[], scratch?: MeshScratch, field: MiamiGroundField | null = MIAMI_GROUND_FIELD): ZoneMesh {
  const prisms: number[] = [];
  for (const b of buildings) for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) prisms.push(p);
  return prismsMesh(d, key, key, prisms, scratch, field);
}

/** The building whose prisms hold prism `p` (buildingPrism is ascending). */
function buildingOfPrism(d: MiamiBlockout, p: number): number {
  let lo = 0;
  let hi = d.buildingPrism.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.buildingPrism[mid]! <= p) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The collider mesh of some of a tile's prisms (BlockoutColliders' parts), measured from the tile's centre. */
function prismsMesh(d: MiamiBlockout, key: number, tile: number, prisms: readonly number[], scratch?: MeshScratch, field: MiamiGroundField | null = MIAMI_GROUND_FIELD): ZoneMesh {
  const { x: ox, z: oz } = tileCentre(tile);
  const buf = scratch ?? { pos: new Float32Array(3072), idx: new Uint32Array(3072) };
  let nv = 0;
  let ni = 0;
  const room = (verts: number, indices: number) => {
    if ((nv + verts) * 3 > buf.pos.length) {
      const grown = new Float32Array(Math.max(buf.pos.length * 2, (nv + verts) * 3));
      grown.set(buf.pos.subarray(0, nv * 3));
      buf.pos = grown;
    }
    if (ni + indices > buf.idx.length) {
      const grown = new Uint32Array(Math.max(buf.idx.length * 2, ni + indices));
      grown.set(buf.idx.subarray(0, ni));
      buf.idx = grown;
    }
  };
  const vertex = (x: number, y: number, z: number) => {
    const k = nv++ * 3;
    buf.pos[k] = x - ox;
    buf.pos[k + 1] = y;
    buf.pos[k + 2] = z - oz;
  };
  {
    let b = -1;
    let base = Number.NaN;
    for (const p of prisms) {
      // Heights from the building's base on Miami's ground (ground.ts miamiBaseY: the datum without height data).
      if (b < 0 || p < d.buildingPrism[b]! || p >= d.buildingPrism[b + 1]!) {
        b = buildingOfPrism(d, p);
        base = miamiBaseY(d, b, field);
      }
      const bottom = base + (d.prismBottom[p]! > 0 ? d.prismBottom[p]! : MASSING_FOOT);
      const top = base + d.prismTop[p]!;
      // Walls: each ring's vertices at the bottom and the top, two triangles an edge (straight from the packed rings).
      for (let r = d.prismRing[p]!; r < d.prismRing[p + 1]!; r++) {
        const r0 = d.ringStart[r]!;
        const r1 = d.ringStart[r + 1]!;
        const n = r1 - r0;
        room(n * 2, n * 6);
        const v0 = nv;
        for (let v = r0; v < r1; v++) {
          vertex(d.xz[v * 2]!, bottom, d.xz[v * 2 + 1]!);
          vertex(d.xz[v * 2]!, top, d.xz[v * 2 + 1]!);
        }
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          // (Written out, not destructured: this runs too rarely to be optimised, and unoptimised that allocates.)
          const x = buf.idx;
          x[ni] = v0 + i * 2;
          x[ni + 1] = v0 + j * 2;
          x[ni + 2] = v0 + i * 2 + 1;
          x[ni + 3] = v0 + i * 2 + 1;
          x[ni + 4] = v0 + j * 2;
          x[ni + 5] = v0 + j * 2 + 1;
          ni += 6;
        }
      }
      // The roof (and an underside where the prism floats above the ground: a bridge between towers, an overhang).
      const cap = capOf(d, p);
      const levels = d.prismBottom[p]! > 0 ? 2 : 1;
      const r0 = d.ringStart[d.prismRing[p]!]!;
      const corners = cap.ring ? cap.ring.length : d.ringStart[d.prismRing[p]! + 1]! - r0;
      room(corners * levels, cap.tris.length * levels);
      for (let l = 0; l < levels; l++) {
        const y = l === 0 ? top : bottom;
        const v0 = nv;
        if (cap.ring) for (let k = 0; k < corners; k++) vertex(cap.ring[k]![0], y, cap.ring[k]![1]);
        else for (let k = 0; k < corners; k++) vertex(d.xz[(r0 + k) * 2]!, y, d.xz[(r0 + k) * 2 + 1]!);
        for (let t = 0; t < cap.tris.length; t++) buf.idx[ni++] = v0 + cap.tris[t]!;
      }
    }
  }
  if (scratch) {
    scratch.pos = buf.pos;
    scratch.idx = buf.idx;
    return { key, x: ox, z: oz, vertices: buf.pos.subarray(0, nv * 3), indices: buf.idx.subarray(0, ni) };
  }
  return { key, x: ox, z: oz, vertices: buf.pos.slice(0, nv * 3), indices: buf.idx.slice(0, ni) };
}

/** A prism's roof: its triangles, over its one ring in the packed data (ring null) or its rings bridged into one. */
interface Cap {
  ring: readonly (readonly [number, number])[] | null;
  tris: readonly number[];
}

const CAPS = new WeakMap<MiamiBlockout, (Cap | undefined)[]>();

/**
 * A prism's roof, triangulated the first time it's asked for and kept for the decode (a derived table of constant data,
 * like the decode itself): clipping the roofs was most of a mesh's making, and every wake after the first, in any room,
 * makes the same ones again. About a megabyte once all of Miami has been built.
 */
function capOf(d: MiamiBlockout, p: number): Cap {
  let caps = CAPS.get(d);
  if (!caps) CAPS.set(d, (caps = []));
  let cap = caps[p];
  if (!cap) {
    const rings = prismRings(d, p);
    const c = prismCap(rings);
    caps[p] = cap = { ring: rings.length > 1 ? c.ring : null, tris: c.tris };
  }
  return cap;
}

/** Every tile's collider mesh (tests). */
export function blockoutMeshes(d: MiamiBlockout, field: MiamiGroundField | null = MIAMI_GROUND_FIELD): ZoneMesh[] {
  return [...blockoutTiles(d)].map(([key, buildings]) => blockoutTileMesh(d, key, buildings, undefined, field));
}

/** What adds a zone's meshes: the physics world (Physics.addZoneMesh and its counts). */
export interface ZoneMeshHost {
  zoneOpen(zone: 'miami'): boolean;
  zoneEpoch(zone: 'miami'): number;
  addZoneMesh(zone: 'miami', mesh: ZoneMesh): boolean;
  removeZoneMesh(zone: 'miami', key: number): boolean;
  hasZoneMesh(zone: 'miami', key: number): boolean;
  zoneMeshCount(zone: 'miami'): number;
}

/**
 * A mesh's worth of one tile's buildings (BlockoutColliders): at most about PART_TRIANGLES triangles, so making it (the
 * mesh, then Rapier's tree) stays a fraction of a millisecond. Parts are cut between prisms (a building's blocks), so a
 * big building is split over several; a single prism over it is a part of its own (the biggest, ~320).
 */
const PART_TRIANGLES = 200;
/** Parts a tile may have (a part's key is its tile's times this, plus its number). */
export const BLOCKOUT_PARTS_A_TILE = 128;
const PARTS_A_TILE = BLOCKOUT_PARTS_A_TILE;

interface Part {
  key: number;
  tile: number;
  /** The buildings with a prism in it. */
  buildings: number[];
  prisms: number[];
  /** Triangles it makes (walls, roofs, undersides). */
  triangles: number;
  /** Its prisms' plan box. */
  box: TileBox;
}

/** A prism's triangles in blockoutTileMesh: two a wall edge, and its cap (and underside) about a triangle a vertex. */
export function prismTriangles(d: MiamiBlockout, p: number): number {
  let edges = 0;
  for (let k = d.prismRing[p]!; k < d.prismRing[p + 1]!; k++) edges += d.ringStart[k + 1]! - d.ringStart[k]!;
  return edges * 2 + edges * (d.prismBottom[p]! > 0 ? 2 : 1);
}

interface Parts {
  parts: readonly Part[];
  tiles: ReadonlyMap<number, readonly Part[]>;
  boxes: ReadonlyMap<number, TileBox>;
  /** Each building's parts (they follow one another in `parts`): the first's index and how many, two numbers a building. */
  span: Int32Array;
}

const PARTS = new WeakMap<MiamiBlockout, Parts>();

/** The blockout's parts, by tile, and each tile's box (worked out once a decode: the server's rooms and wakes share it). */
function partsOf(d: MiamiBlockout): Parts {
  const known = PARTS.get(d);
  if (known) return known;
  const parts: Part[] = [];
  const tiles = new Map<number, Part[]>();
  const boxes = new Map<number, TileBox>();
  const span = new Int32Array(d.ids.length * 2);
  for (const [tile, buildings] of blockoutTiles(d)) {
    const list: Part[] = [];
    tiles.set(tile, list);
    let part: Part | null = null;
    for (const b of buildings) {
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const t = prismTriangles(d, p);
        if (!part || (part.triangles > 0 && part.triangles + t > PART_TRIANGLES)) {
          if (list.length >= PARTS_A_TILE) throw new Error(`Miami tile ${tile}: more than ${PARTS_A_TILE} collider parts`);
          part = { key: tile * PARTS_A_TILE + list.length, tile, buildings: [], prisms: [], triangles: 0, box: { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity } };
          list.push(part);
          parts.push(part);
        }
        if (part.buildings.at(-1) !== b) {
          part.buildings.push(b);
          if (!span[b * 2 + 1]) span[b * 2] = parts.length - 1;
          span[b * 2 + 1]!++;
        }
        part.prisms.push(p);
        part.triangles += t;
        for (let v = d.ringStart[d.prismRing[p]!]!; v < d.ringStart[d.prismRing[p + 1]!]!; v++) {
          const [x, z] = [d.xz[v * 2]!, d.xz[v * 2 + 1]!];
          part.box.west = Math.min(part.box.west, x);
          part.box.east = Math.max(part.box.east, x);
          part.box.north = Math.min(part.box.north, z);
          part.box.south = Math.max(part.box.south, z);
        }
      }
    }
    const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (const p of list) {
      box.west = Math.min(box.west, p.box.west);
      box.east = Math.max(box.east, p.box.east);
      box.north = Math.min(box.north, p.box.north);
      box.south = Math.max(box.south, p.box.south);
    }
    boxes.set(tile, box);
  }
  const out = { parts, tiles, boxes, span };
  PARTS.set(d, out);
  return out;
}

/** The collider parts (tests: each building's part is in its shipped tile, as its massing is). */
export const blockoutColliderParts = (d: MiamiBlockout): readonly { readonly key: number; readonly tile: number; readonly buildings: readonly number[]; readonly prisms: readonly number[]; readonly triangles: number }[] => partsOf(d).parts;

/** Each tile's buildings' plan box (residency.ts: what a tile's distance is measured to). */
export const blockoutTileBoxes = (d: MiamiBlockout): ReadonlyMap<number, TileBox> => partsOf(d).boxes;

/**
 * Adds Miami's buildings to an open zone a few meshes at a time, nearest to the given points first, in the tiles within
 * a reach of them (residency.ts), and frees the tiles that fall out of a wider reach (trim): all of Miami at once cost
 * about 170 ms (making the meshes and Rapier's trees), a stall no tick or frame can take, and most of it is never near
 * anyone. Each mesh is a part of a 256 m tile (at most about PART_TRIANGLES triangles). Parts within `now` metres of a
 * point are added at once whatever the budget (a place link's start). Holds no colliders: the physics world does, and
 * its freeZone frees them; when the zone is opened again this starts over (zoneEpoch). Owned by the room's zone
 * (server) or the world session (client prediction).
 *
 * **Excluded buildings** (F6, docs/miami/ARCHITECTURE.md §9): a polygon building cut into destructible chunks has
 * chunk colliders of its own and must not also be solid in its tile's shared parts. `exclude` takes it out (each of its
 * parts that is in is made again without it), `include` puts it back; `build` makes every part without the excluded
 * ones. The set belongs to whoever excludes: the simulation (Sim.setMiamiPoly) excludes at the end of a building's
 * hand-over and includes at its rebuild or free, and includes every one when the polygon source is taken away. It is
 * apart from residency, which alone decides whether a part is in: excluding or including a building whose tile isn't
 * loaded makes nothing (the tile's parts are made without it, or with it, when the tile next loads), and a tile's
 * freeing (trim, freeZone) clears nothing of the set: a building still cut then stays out, since its chunk colliders
 * are still in (they are the simulation's, not a tile's).
 */
export class BlockoutColliders {
  private readonly parts: readonly Part[];
  private readonly tiles: ReadonlyMap<number, readonly Part[]>;
  private readonly residency: TileResidency;
  /** The zone opening the residency describes (Physics.zoneEpoch). */
  private epoch = 0;
  /** Parts of loaded tiles not added yet. */
  private readonly waiting: Part[] = [];
  /** build's distances and mesh buffers, kept between calls. */
  private buffers: MeshScratch | null = null;
  private scratch = new Float64Array(0);
  /** Each building's parts: the first's index in `parts` and how many (two numbers a building). */
  private readonly span: Int32Array;
  /** Buildings left out of their parts (exclude), and how many of each part's are. */
  private readonly out = new Set<number>();
  private readonly outIn = new Map<Part, number>();

  /** `field`: Miami's ground heights (ground.ts; groundFieldOf the layout's lands), which the buildings stand on. */
  constructor(
    private readonly d: MiamiBlockout,
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
  ) {
    const p = partsOf(d);
    this.parts = p.parts;
    this.tiles = p.tiles;
    this.residency = new TileResidency(p.boxes);
    this.span = p.span;
  }

  /** How many meshes it makes in all (with nothing excluded). */
  get meshCount(): number {
    return this.parts.length;
  }

  /** Tiles whose buildings are loaded (or loading), and how many have any. */
  get tileCounts(): { loaded: number; total: number } {
    return { loaded: this.residency.count, total: this.residency.size };
  }

  /** The tiles loaded (or loading) and their boxes (tests: none past the free reach). */
  loadedTiles(): { key: number; box: TileBox }[] {
    return this.residency.keys.filter((k) => this.residency.has(k)).map((key) => ({ key, box: this.residency.box(key)! }));
  }

  /** Whether a tile's buildings are loaded (or loading). */
  tileLoaded(key: number): boolean {
    return this.residency.has(key);
  }

  /** Starts over if the zone was closed and opened since (its meshes all went with it). */
  private sync(physics: ZoneMeshHost): boolean {
    const epoch = physics.zoneEpoch('miami');
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      this.residency.clear();
      this.waiting.length = 0;
    }
    return epoch !== 0;
  }

  /** Whether every mesh of the loaded tiles is in (all of Miami's, after a build with no reach). */
  done(physics: ZoneMeshHost): boolean {
    this.sync(physics);
    return this.waiting.length === 0;
  }

  /** Parts of loaded tiles still to add. */
  pending(physics: ZoneMeshHost): number {
    this.sync(physics);
    return this.waiting.length;
  }

  /** Whether a building is left out of its parts. */
  excluded(b: number): boolean {
    return this.out.has(b);
  }

  /** How many buildings are left out (tests and the debug readout). */
  get excludedCount(): number {
    return this.out.size;
  }

  /** A part's mesh as it stands now (its excluded buildings' prisms left out), or null when no building of it is left. */
  private mesh(part: Part): ZoneMesh | null {
    const prisms = this.outIn.has(part) ? part.prisms.filter((p) => !this.out.has(buildingOfPrism(this.d, p))) : part.prisms;
    if (!prisms.length) return null;
    return prismsMesh(this.d, part.key, part.tile, prisms, (this.buffers ??= { pos: new Float32Array(4096), idx: new Uint32Array(4096) }), this.field);
  }

  /**
   * Leaves building `b` out of its parts. Each part of it that is in is made again without it (not at all if no
   * building of it is left). A part that isn't in (its tile not loaded, or still waiting its turn) is left alone:
   * residency decides when it is made, and `build` then makes it without `b`. False if `b` was already out (or is no
   * building).
   */
  exclude(physics: ZoneMeshHost, b: number): boolean {
    const n = this.span[b * 2 + 1] ?? 0;
    if (n <= 0 || this.out.has(b)) return false;
    this.out.add(b);
    const open = this.sync(physics);
    for (let k = this.span[b * 2]!, end = k + n; k < end; k++) {
      const part = this.parts[k]!;
      this.outIn.set(part, (this.outIn.get(part) ?? 0) + 1);
      if (!open || !physics.removeZoneMesh('miami', part.key)) continue;
      const mesh = this.mesh(part);
      if (mesh) physics.addZoneMesh('miami', mesh);
    }
    return true;
  }

  /**
   * Puts building `b` back in its parts. Each part of it whose tile is loaded and whose turn has come is made again
   * now with it (a building standing up again is solid at once); a part still waiting gets it from `build`, and one
   * whose tile isn't loaded (or a freed zone) gets nothing until residency loads it. False if `b` wasn't out.
   */
  include(physics: ZoneMeshHost, b: number): boolean {
    if (!this.out.delete(b)) return false;
    const open = this.sync(physics);
    for (let k = this.span[b * 2]!, end = k + this.span[b * 2 + 1]!; k < end; k++) {
      const part = this.parts[k]!;
      const n = this.outIn.get(part)!;
      if (n > 1) this.outIn.set(part, n - 1);
      else this.outIn.delete(part);
      if (!open || !this.residency.has(part.tile) || this.waiting.includes(part)) continue;
      physics.removeZoneMesh('miami', part.key);
      const mesh = this.mesh(part);
      if (mesh) physics.addZoneMesh('miami', mesh);
    }
    return true;
  }

  /**
   * Takes the tiles within `reach` m of a point (nearest first), then adds their missing parts, nearest to `points`
   * first, until `budget` triangles are spent (a fixed count, never the clock: what exists follows from the positions
   * alone; a part that would overrun it waits for the next call, unless it's the call's first), and every missing part
   * within `now` m of a point, up to `cap` triangles in all. Returns the triangles.
   */
  build(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, budget: number, now = 0, reach = Infinity, cap = Infinity): number {
    if (!this.sync(physics) || !physics.zoneOpen('miami')) return 0;
    const at = [...points];
    for (const tile of this.residency.want(at, Math.max(reach, now))) {
      this.residency.add(tile);
      for (const p of this.tiles.get(tile)!) this.waiting.push(p);
    }
    const waiting = this.waiting;
    const n = waiting.length;
    if (!n) return 0;
    // Each waiting part's squared distance from the nearest point to its box (0 inside it), in a buffer kept between
    // calls: a tick picks a few parts, so it scans for the nearest rather than sorting them all.
    const d = this.scratch.length >= n ? this.scratch : (this.scratch = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (let k = 0; k < at.length; k++) best = Math.min(best, boxDistance2(waiting[i]!.box, at[k]!.x, at[k]!.z));
      d[i] = at.length ? best : 0;
    }
    const now2 = now * now;
    let spent = 0;
    let taken = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity && (k < 0 || d[i]! < d[k]!)) k = i;
      if (k < 0) break;
      const part = waiting[k]!;
      if (d[k]! >= now2 ? spent + part.triangles > budget && (spent > 0 || budget <= 0) : spent >= cap) break;
      d[k] = Infinity;
      taken++;
      // (A part whose buildings are all excluded makes no mesh: it is taken all the same.)
      const mesh = this.mesh(part);
      if (mesh && physics.addZoneMesh('miami', mesh)) spent += part.triangles;
    }
    if (taken) {
      let kept = 0;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity) waiting[kept++] = waiting[i]!;
      waiting.length = kept;
    }
    return spent;
  }

  /**
   * Frees the loaded tiles whose box is farther than `reach` m from every point, farthest first, at most `tiles` of
   * them. Returns how many it freed.
   */
  trim(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, reach: number, tiles = Infinity): number {
    if (!this.sync(physics) || !this.residency.count) return 0;
    let freed = 0;
    for (const tile of this.residency.drop(points, reach)) {
      if (freed >= tiles) break;
      this.residency.remove(tile);
      const parts = this.tiles.get(tile)!;
      for (const p of parts) physics.removeZoneMesh('miami', p.key);
      if (this.waiting.length) {
        let kept = 0;
        for (const p of this.waiting) if (p.tile !== tile) this.waiting[kept++] = p;
        this.waiting.length = kept;
      }
      freed++;
    }
    return freed;
  }
}
