import { blockoutTiles, MASSING_FOOT, prismCap, prismRings, type MiamiBlockout } from './blockout';
import { MIAMI_TILE, tileCentre } from './grid';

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
 * is made): the server's zone makes ~700 of these as it fills, and fresh arrays for each were most of the garbage.
 */
export function blockoutTileMesh(d: MiamiBlockout, key: number, buildings: readonly number[], scratch?: MeshScratch): ZoneMesh {
  const { x: ox, z: oz } = tileCentre(key);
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
  for (const b of buildings) {
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
      const bottom = d.prismBottom[p]! > 0 ? d.prismBottom[p]! : MASSING_FOOT;
      const top = d.prismTop[p]!;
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
export function blockoutMeshes(d: MiamiBlockout): ZoneMesh[] {
  return [...blockoutTiles(d)].map(([key, buildings]) => blockoutTileMesh(d, key, buildings));
}

/** What adds a zone's meshes: the physics world (Physics.addZoneMesh and its counts). */
export interface ZoneMeshHost {
  zoneOpen(zone: 'miami'): boolean;
  addZoneMesh(zone: 'miami', mesh: ZoneMesh): boolean;
  removeZoneMesh(zone: 'miami', key: number): boolean;
  hasZoneMesh(zone: 'miami', key: number): boolean;
  zoneMeshCount(zone: 'miami'): number;
}

/**
 * A mesh's worth of one tile's buildings (BlockoutColliders): at most about PART_TRIANGLES triangles, so making it (the
 * mesh, then Rapier's tree) stays a fraction of a millisecond. A tile's biggest single building is a part of its own.
 */
const PART_TRIANGLES = 200;
/** Parts a tile may have (a part's key is its tile's times this, plus its number). */
const PARTS_A_TILE = 64;

interface Part {
  key: number;
  tile: number;
  buildings: number[];
  /** Its tile's centre. */
  x: number;
  z: number;
  /** Triangles it makes (walls, roofs, undersides). */
  triangles: number;
}

/** A prism's triangles in blockoutTileMesh: two a wall edge, and its cap (and underside) about a triangle a vertex. */
export function prismTriangles(d: MiamiBlockout, p: number): number {
  let edges = 0;
  for (let k = d.prismRing[p]!; k < d.prismRing[p + 1]!; k++) edges += d.ringStart[k + 1]! - d.ringStart[k]!;
  return edges * 2 + edges * (d.prismBottom[p]! > 0 ? 2 : 1);
}

const PARTS = new WeakMap<MiamiBlockout, readonly Part[]>();
const PART_OF = new WeakMap<MiamiBlockout, Int32Array>();

/** Each building's part (an index into partsOf), worked out once a decode. */
function partOf(d: MiamiBlockout): Int32Array {
  let of = PART_OF.get(d);
  if (of) return of;
  of = new Int32Array(d.ids.length).fill(-1);
  const parts = partsOf(d);
  for (let k = 0; k < parts.length; k++) for (const b of parts[k]!.buildings) of[b] = k;
  PART_OF.set(d, of);
  return of;
}

/** The blockout's parts (worked out once a decode: the server's rooms and wakes share it). */
function partsOf(d: MiamiBlockout): readonly Part[] {
  let parts = PARTS.get(d);
  if (parts) return parts;
  const out: Part[] = [];
  for (const [tile, buildings] of blockoutTiles(d)) {
    const { x, z } = tileCentre(tile);
    let part: Part | null = null;
    let n = 0;
    for (const b of buildings) {
      let t = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) t += prismTriangles(d, p);
      if (!part || (part.triangles > 0 && part.triangles + t > PART_TRIANGLES)) {
        if (n >= PARTS_A_TILE) throw new Error(`Miami tile ${tile}: more than ${PARTS_A_TILE} collider parts`);
        out.push((part = { key: tile * PARTS_A_TILE + n++, tile, buildings: [], x, z, triangles: 0 }));
      }
      part.buildings.push(b);
      part.triangles += t;
    }
  }
  PARTS.set(d, (parts = out));
  return parts;
}

/** The collider parts (tests: each building's part is in its shipped tile, as its massing is). */
export const blockoutColliderParts = (d: MiamiBlockout): readonly { readonly key: number; readonly tile: number; readonly buildings: readonly number[] }[] => partsOf(d);

/**
 * Adds Miami's buildings to an open zone a few meshes at a time, nearest to the given points first: all of them at once
 * cost about 170 ms (making the meshes and Rapier's trees), a stall no tick or frame can take. Each mesh is a part of a
 * MIAMI_TILE tile (at most about PART_TRIANGLES triangles). Parts within `now` metres of a point are added at once
 * whatever the budget (a place link's start). Holds no colliders: the physics world does, and its freeZone frees them;
 * after that this starts over. Owned by the room's zone (server) or the world session (client prediction).
 *
 * **Excluded buildings** (F6, docs/miami/ARCHITECTURE.md §9): a polygon building cut into destructible chunks has
 * chunk colliders of its own and must not also be solid in its tile's shared part. `exclude` takes it out (its part,
 * if it is in, is made again without it), `include` puts it back; `build` makes every part without the excluded ones.
 * The set belongs to whoever excludes: the simulation (Sim.setMiamiPoly) excludes at a building's first hit and
 * includes at its rebuild or free, and includes every one when the polygon source is taken away. `freeZone` knows
 * nothing of it and clears nothing: a building still cut when the zone is freed and opened again stays out of its part,
 * which is right, because its chunk colliders are still in the world.
 */
export class BlockoutColliders {
  private readonly parts: readonly Part[];
  /** build's distances and mesh buffers, kept between calls. */
  private buffers: MeshScratch | null = null;
  private scratch: Float64Array | null = null;
  /** Buildings left out of their parts (exclude), and how many of each part's (by part index) are. */
  private readonly out = new Set<number>();
  private readonly outIn = new Map<number, number>();
  /** Parts every building of which is excluded: they make no mesh. */
  private empty = 0;

  constructor(private readonly d: MiamiBlockout) {
    this.parts = partsOf(d);
  }

  /** How many meshes it makes in all (with nothing excluded). */
  get meshCount(): number {
    return this.parts.length;
  }

  /** Whether every mesh is in (a part whose buildings are all excluded has none). */
  done(physics: ZoneMeshHost): boolean {
    return physics.zoneMeshCount('miami') >= this.parts.length - this.empty;
  }

  /** Whether a building is left out of its part. */
  excluded(b: number): boolean {
    return this.out.has(b);
  }

  /** How many buildings are left out (tests and the debug readout). */
  get excludedCount(): number {
    return this.out.size;
  }

  /** The buildings a part's mesh holds now: all of them, less the excluded. */
  private standing(k: number): readonly number[] {
    const part = this.parts[k]!;
    return this.outIn.get(k) ? part.buildings.filter((b) => !this.out.has(b)) : part.buildings;
  }

  /** A part's mesh (its key set), or null when every building of it is excluded. */
  private mesh(k: number): ZoneMesh | null {
    const part = this.parts[k]!;
    const buildings = this.standing(k);
    if (!buildings.length) return null;
    const mesh = blockoutTileMesh(this.d, part.tile, buildings, (this.buffers ??= { pos: new Float32Array(4096), idx: new Uint32Array(4096) }));
    mesh.key = part.key;
    return mesh;
  }

  /** Makes a part's mesh again if it is in (a building of it was excluded or included). */
  private remake(physics: ZoneMeshHost, k: number, add: boolean): void {
    const key = this.parts[k]!.key;
    if (!physics.zoneOpen('miami')) return;
    const had = physics.removeZoneMesh('miami', key);
    if (!had && !add) return;
    const mesh = this.mesh(k);
    if (mesh) physics.addZoneMesh('miami', mesh);
  }

  /**
   * Leaves building `b` out of its part: the part's mesh, if it is in, is made again without it (not at all if no
   * building of it is left); if it isn't in yet, `build` makes it without `b` when its turn comes. False if `b` was
   * already out (or is no building).
   */
  exclude(physics: ZoneMeshHost, b: number): boolean {
    const k = partOf(this.d)[b] ?? -1;
    if (k < 0 || this.out.has(b)) return false;
    this.out.add(b);
    const n = (this.outIn.get(k) ?? 0) + 1;
    this.outIn.set(k, n);
    if (n === this.parts[k]!.buildings.length) this.empty++;
    this.remake(physics, k, false);
    return true;
  }

  /**
   * Puts building `b` back in its part. While the zone is open the part's mesh is made now with it, whether or not the
   * part was in (a building standing up again must be solid at once, not when `build` next comes round); a freed zone
   * gets nothing. False if `b` wasn't out.
   */
  include(physics: ZoneMeshHost, b: number): boolean {
    const k = partOf(this.d)[b] ?? -1;
    if (k < 0 || !this.out.delete(b)) return false;
    const n = this.outIn.get(k)!;
    if (n === this.parts[k]!.buildings.length) this.empty--;
    if (n > 1) this.outIn.set(k, n - 1);
    else this.outIn.delete(k);
    this.remake(physics, k, true);
    return true;
  }

  /**
   * Adds missing parts, nearest to `points` first, until `budget` triangles are spent (a fixed count, never the clock:
   * what exists follows from the positions alone), and every missing part within `now` m of one. Returns the triangles.
   */
  build(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, budget: number, now = 0): number {
    if (!physics.zoneOpen('miami') || this.done(physics)) return 0;
    const at = [...points];
    // Each missing part's squared distance from the nearest point to its tile's square (0 inside it), in a buffer kept
    // between calls: a tick picks a few parts out of ~700, so it scans for the nearest rather than sorting them all.
    const h = MIAMI_TILE / 2;
    const parts = this.parts;
    const d = (this.scratch ??= new Float64Array(parts.length));
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (physics.hasZoneMesh('miami', part.key) || this.outIn.get(i) === part.buildings.length) {
        d[i] = Infinity;
        continue;
      }
      let best = Infinity;
      for (let k = 0; k < at.length; k++) {
        const dx = Math.max(0, Math.abs(at[k]!.x - part.x) - h);
        const dz = Math.max(0, Math.abs(at[k]!.z - part.z) - h);
        best = Math.min(best, dx * dx + dz * dz);
      }
      d[i] = at.length ? best : 0;
    }
    const now2 = now * now;
    let spent = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < parts.length; i++) if (d[i]! < Infinity && (k < 0 || d[i]! < d[k]!)) k = i;
      if (k < 0 || (d[k]! >= now2 && spent >= budget)) break;
      d[k] = Infinity;
      const part = parts[k]!;
      const mesh = this.mesh(k);
      if (mesh && physics.addZoneMesh('miami', mesh)) spent += part.triangles;
    }
    return spent;
  }
}
