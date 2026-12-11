import { blockoutTiles, MASSING_FOOT, MIAMI_TILE, prismCap, prismRings, ringArea2, tileKey, tileOf, type MiamiBlockout } from './blockout';
import { HERO_FOOT, heroColliders, placeFacade, placeFootprint, ringCentroid, type FacadeShape, type HeroFootprint, type HeroSolid } from './deco-facade';
import { MIAMI_HERO_IDS, MIAMI_HEROES } from './heroes';

/**
 * Real Miami's buildings as colliders (docs/MIAMI-ISLAND.md, MI3: every building solid): one static triangle mesh per
 * MIAMI_TILE tile holding its buildings' walls, roofs and (for a part that starts above the ground) undersides, relative
 * to the tile's centre (a tile's buildings in a few meshes, BlockoutColliders). The room's Miami zone adds them a few
 * a tick once it wakes (Physics.addZoneMesh) and freeZone frees them; the client's prediction world a few a frame,
 * nearest first, once its lazy data is in.
 */

export interface ZoneMesh {
  /** Its key: a tile's (blockout.ts tileKey), or one part of a tile's (BlockoutColliders). */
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
 * The collider mesh of one tile's buildings (the prisms of those given: partsOf leaves the heroes out). With
 * `scratch`, the mesh's arrays are views into its buffers, good until the next call (Rapier copies them as the collider
 * is made): the server's zone makes ~700 of these as it fills, and fresh arrays for each were most of the garbage.
 */
export function blockoutTileMesh(d: MiamiBlockout, key: number, buildings: readonly number[], scratch?: MeshScratch): ZoneMesh {
  const { tx, tz } = tileOf(key);
  const [ox, oz] = [(tx + 0.5) * MIAMI_TILE, (tz + 0.5) * MIAMI_TILE];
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

/** Every tile's collider mesh, every building's prism (tests). */
export function blockoutMeshes(d: MiamiBlockout): ZoneMesh[] {
  return [...blockoutTiles(d)].map(([key, buildings]) => blockoutTileMesh(d, key, buildings));
}

/** What adds a zone's meshes: the physics world (Physics.addZoneMesh and its counts). */
export interface ZoneMeshHost {
  zoneOpen(zone: 'miami'): boolean;
  addZoneMesh(zone: 'miami', mesh: ZoneMesh): boolean;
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

export interface BlockoutPart {
  key: number;
  tile: number;
  buildings: number[];
  /** A hero's own collider (its facade record's solids) instead of buildings' prisms. */
  hero?: ZoneMesh;
  /** Its tile's centre. */
  x: number;
  z: number;
  /** Triangles it makes (walls, roofs, undersides). */
  triangles: number;
}

/** A prism's triangles in blockoutTileMesh: two a wall edge, and its cap (and underside) about a triangle a vertex. */
function prismTriangles(d: MiamiBlockout, p: number): number {
  let edges = 0;
  for (let k = d.prismRing[p]!; k < d.prismRing[p + 1]!; k++) edges += d.ringStart[k + 1]! - d.ringStart[k]!;
  return edges * 2 + edges * (d.prismBottom[p]! > 0 ? 2 : 1);
}

const PARTS = new WeakMap<MiamiBlockout, readonly BlockoutPart[]>();

/**
 * The blockout's parts (worked out once a decode: the server's rooms and wakes share it). The heroes (MIAMI_HERO_IDS)
 * are left out: their colliders are their own parts, from their facade records (heroPartsOf).
 */
export function partsOf(d: MiamiBlockout): readonly BlockoutPart[] {
  let parts = PARTS.get(d);
  if (parts) return parts;
  const out: BlockoutPart[] = [];
  for (const [tile, buildings] of blockoutTiles(d)) {
    const { tx, tz } = tileOf(tile);
    const [x, z] = [(tx + 0.5) * MIAMI_TILE, (tz + 0.5) * MIAMI_TILE];
    let part: BlockoutPart | null = null;
    let n = 0;
    for (const b of buildings) {
      if (MIAMI_HERO_IDS.has(d.ids[b]!)) continue;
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

/** The heroes' records and footprints (`@game/shared/miami-heroes`, hero-data.ts), for their colliders. */
/** The hero records and footprints as shipped (hero-data.ts: packet-local metres; heroPartsOf places them). */
export interface MiamiHeroData {
  records: readonly FacadeShape[];
  footprints: readonly HeroFootprint[];
}

/**
 * A hero's collider part key: below every tile part's (those are tile * PARTS_A_TILE + n, all positive), one per
 * MIAMI_HEROES entry, so a later phase can take one hero's out and put another in (#1574, MI14).
 */
export function heroPartKey(buildingId: string): number {
  const i = MIAMI_HEROES.findIndex((h) => h.buildingId === buildingId);
  if (i < 0) throw new Error(`${buildingId} is not a Miami hero`);
  return -(1 + i);
}

/**
 * One triangle mesh of a hero's solids (deco-facade.ts heroColliders), its vertices from (ox, oz): each prism's walls,
 * its top (holes bridged in), and its underside where it doesn't stand on the ground (a canopy, a parapet on a roof).
 */
export function heroColliderMesh(solids: readonly HeroSolid[], key: number, ox: number, oz: number): ZoneMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const vertex = (x: number, y: number, z: number) => {
    pos.push(x - ox, y, z - oz);
    return pos.length / 3 - 1;
  };
  for (const s of solids) {
    // Outline counter-clockwise (x right, z up), holes the other way: the walls all wind outward.
    const rings = s.rings.map((r, k) => ((ringArea2(r) > 0) === (k === 0) ? r : [...r].reverse()));
    for (const ring of rings) {
      const n = ring.length;
      const v0 = pos.length / 3;
      for (const [x, z] of ring) {
        vertex(x, s.y0, z);
        vertex(x, s.y1, z);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        idx.push(v0 + i * 2, v0 + j * 2, v0 + i * 2 + 1, v0 + i * 2 + 1, v0 + j * 2, v0 + j * 2 + 1);
      }
    }
    const cap = prismCap(rings);
    const levels = s.y0 > HERO_FOOT + 0.01 ? [s.y1, s.y0] : [s.y1];
    levels.forEach((y, l) => {
      const v0 = pos.length / 3;
      for (const [x, z] of cap.ring) vertex(x, y, z);
      for (let t = 0; t < cap.tris.length; t += 3) {
        const [a, b, c] = [v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!];
        // The underside faces down.
        if (l === 0) idx.push(a, b, c);
        else idx.push(a, c, b);
      }
    });
  }
  return { key, x: ox, z: oz, vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

const HERO_PARTS = new WeakMap<MiamiHeroData, readonly BlockoutPart[]>();

/**
 * The heroes' parts (each MIAMI_HEROES id's collider, made once a process from the hero data and shared by every room
 * and wake: Rapier copies the arrays). Throws if a hero has no record or footprint in the data (facades.test.ts keeps
 * the shipped data whole): a hero left out would have no collider at all, partsOf having dropped its prism.
 */
export function heroPartsOf(heroes: MiamiHeroData): readonly BlockoutPart[] {
  let parts = HERO_PARTS.get(heroes);
  if (parts) return parts;
  parts = MIAMI_HEROES.map((h) => {
    const shipped = heroes.records.find((r) => r.buildingId === h.buildingId);
    const local = heroes.footprints.find((f) => f.id === h.buildingId);
    if (!shipped || !local) throw new Error(`Miami hero ${h.key}: no facade record or footprint in the hero data (run pnpm --filter @game/miami hero-footprints)`);
    const [record, fp] = [placeFacade(shipped), placeFootprint(local)];
    const [cx, cz] = ringCentroid(fp.outline);
    const tile = tileKey(Math.floor(cx / MIAMI_TILE), Math.floor(cz / MIAMI_TILE));
    const { tx, tz } = tileOf(tile);
    const [x, z] = [(tx + 0.5) * MIAMI_TILE, (tz + 0.5) * MIAMI_TILE];
    const key = heroPartKey(h.buildingId);
    const mesh = heroColliderMesh(heroColliders(record, fp), key, x, z);
    return { key, tile, buildings: [], hero: mesh, x, z, triangles: mesh.indices.length / 3 };
  });
  HERO_PARTS.set(heroes, parts);
  return parts;
}

/**
 * Adds Miami's buildings to an open zone a few meshes at a time, nearest to the given points first: all of them at once
 * cost about 170 ms (making the meshes and Rapier's trees), a stall no tick or frame can take. Each mesh is a part of a
 * MIAMI_TILE tile (at most about PART_TRIANGLES triangles). Parts within `now` metres of a point are added at once
 * whatever the budget (a place link's start). Holds no colliders: the physics world does, and its freeZone frees them;
 * after that this starts over. Owned by the room's zone (server) or the world session (client prediction).
 */
export class BlockoutColliders {
  private readonly parts: readonly BlockoutPart[];
  /** build's distances and mesh buffers, kept between calls. */
  private buffers: MeshScratch | null = null;
  private scratch: Float64Array | null = null;

  constructor(
    private readonly d: MiamiBlockout,
    heroes: MiamiHeroData,
  ) {
    this.parts = [...partsOf(d), ...heroPartsOf(heroes)];
  }

  /** How many meshes it makes in all. */
  get meshCount(): number {
    return this.parts.length;
  }

  /** Whether every mesh is in. */
  done(physics: ZoneMeshHost): boolean {
    return physics.zoneMeshCount('miami') >= this.parts.length;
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
      if (physics.hasZoneMesh('miami', part.key)) {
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
      const mesh = part.hero ?? blockoutTileMesh(this.d, part.tile, part.buildings, (this.buffers ??= { pos: new Float32Array(4096), idx: new Uint32Array(4096) }));
      mesh.key = part.key;
      if (physics.addZoneMesh('miami', mesh)) spent += part.triangles;
    }
    return spent;
  }
}
