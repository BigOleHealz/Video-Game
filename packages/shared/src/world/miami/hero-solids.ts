import type { ZoneFloor } from '../../physics';
import { prismCap, ringArea2 } from './blockout';
import type { BlockoutPart, ZoneMesh } from './blockout-physics';
import { HERO_FOOT, heroColliders, placeFacade, placeFootprint, ringCentroid, type FacadeShape, type HeroFootprint, type HeroSolid } from './deco-facade';
import { tileAt, tileCentre, tileKey } from './grid';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { MIAMI_HEROES } from './hero-list';

/**
 * The hero hotels' colliders and everything they're made from: the facade code (deco-facade.ts), the shipped records
 * and footprints (hero-data.ts) and their collider parts (issue #1573). Subpath export `@game/shared/miami-heroes`,
 * imported lazily by the server's MiamiZone, the client's prediction world and the Miami view, so none of it is in the
 * first download (F10, entry-chunk.test.ts): the shared barrel exports only the hero ids (heroes.ts);
 * the table is hero-list.ts.
 */
export * from './deco-facade';
export * from './hero-data';
export * from './hero-list';

/** The hero records and footprints as shipped (hero-data.ts: packet-local metres; heroPartsOf places them). */
export interface MiamiHeroData {
  records: readonly FacadeShape[];
  footprints: readonly HeroFootprint[];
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

/** Most collider parts a hero may have (its keys' stride). */
export const HERO_PARTS_MAX = 64;
/**
 * The triangles a hero's part holds at most (a solid over it is a part of its own, the biggest a parapet ring of ~260):
 * like the blockout's parts (blockout-physics.ts PART_TRIANGLES), so adding one stays a fraction of a millisecond.
 */
const HERO_PART_TRIANGLES = 200;

/**
 * Part `n` of a hero's collider: its key, below every tile part's (those are tile * PARTS_A_TILE + n, all positive),
 * HERO_PARTS_MAX of them per MIAMI_HEROES entry, so a later phase can take one hero's out and put another in (#1574,
 * MI14).
 */
export function heroPartKey(buildingId: string, n = 0): number {
  const i = MIAMI_HEROES.findIndex((h) => h.buildingId === buildingId);
  if (i < 0) throw new Error(`${buildingId} is not a Miami hero`);
  if (n < 0 || n >= HERO_PARTS_MAX) throw new Error(`hero part ${n} is out of range`);
  return -(1 + i * HERO_PARTS_MAX + n);
}

/**
 * Solids no taller than this (m) that stand on the ground are raised floors too: a jump comes down at its take-off
 * height whatever is under it (jump.ts), so one that ends over a pool deck or a low wall would leave the player inside
 * its hollow shell (and through it into the hotel); physics.ts floorAt stands them on the top instead. A jump peaks
 * about a metre up, so nothing taller can be landed in.
 */
export const HERO_FLOOR_MAX = 1.5;

/** The raised floors of a hero's solids (HERO_FLOOR_MAX): each low solid on the ground, its rings and top. */
export function heroFloors(solids: readonly HeroSolid[]): ZoneFloor[] {
  const out: ZoneFloor[] = [];
  for (const s of solids) {
    if (s.y0 > HERO_FOOT + 0.01 || s.y1 > HERO_FLOOR_MAX || s.y1 <= 0) continue;
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of s.rings[0]!) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
    out.push({ rings: s.rings, top: s.y1, west, east, north, south });
  }
  return out;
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
  parts = MIAMI_HEROES.flatMap((h) => {
    const shipped = heroes.records.find((r) => r.buildingId === h.buildingId);
    const local = heroes.footprints.find((f) => f.id === h.buildingId);
    if (!shipped || !local) throw new Error(`Miami hero ${h.key}: no facade record or footprint in the hero data (run pnpm --filter @game/miami hero-footprints)`);
    const [record, fp] = [placeFacade(shipped), placeFootprint(local)];
    const [cx, cz] = ringCentroid(fp.outline);
    const { tx, tz } = tileAt(cx, cz);
    const tile = tileKey(tx, tz);
    const { x, z } = tileCentre(tile);
    // Its solids in parts of about HERO_PART_TRIANGLES (in the record's order: the building, then its site), each with
    // the raised floors of its own solids.
    const groups: { solids: HeroSolid[]; triangles: number }[] = [];
    for (const s of heroColliders(record, fp)) {
      const t = heroColliderMesh([s], 0, 0, 0).indices.length / 3;
      const last = groups.at(-1);
      if (last && last.triangles + t <= HERO_PART_TRIANGLES) {
        last.solids.push(s);
        last.triangles += t;
      } else groups.push({ solids: [s], triangles: t });
    }
    return groups.map((g, n): BlockoutPart => {
      const key = heroPartKey(h.buildingId, n);
      const mesh = { ...heroColliderMesh(g.solids, key, x, z), floors: heroFloors(g.solids) };
      // Its plan box (the residency's distance), from the mesh: the deck and site reach past the footprint.
      const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
      for (let v = 0; v < mesh.vertices.length; v += 3) {
        const [vx, vz] = [mesh.vertices[v]! + x, mesh.vertices[v + 2]! + z];
        [box.west, box.east, box.north, box.south] = [Math.min(box.west, vx), Math.max(box.east, vx), Math.min(box.north, vz), Math.max(box.south, vz)];
      }
      return { key, tile, buildings: [], prisms: [], hero: mesh, heroId: h.buildingId, triangles: g.triangles, box };
    });
  });
  HERO_PARTS.set(heroes, parts);
  return parts;
}


const SHIPPED: MiamiHeroData = { records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS };

/** The shipped heroes' collider parts (worked out once a process), for BlockoutColliders. */
export const shippedHeroParts = (): readonly BlockoutPart[] => heroPartsOf(SHIPPED);
