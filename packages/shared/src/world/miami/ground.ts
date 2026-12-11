import type { MiamiBlockout } from './blockout';
import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileAt, tileKey, tileOf } from './grid';

/**
 * Miami's one ground height (docs/miami/ARCHITECTURE.md section 3, F3 #1571). Everything that stands on Miami's ground
 * asks here: cars and aircraft (water.ts carGround), walkers (Physics.floorAt and the zone's ground mesh), the zone's
 * ground colliders (physics.ts zonePieces), the crossings' land ends, every building's base (miamiBaseY) and the drawn
 * ground, streets and massing (client/src/miami/). A literal ground height anywhere else in Miami code is a bug (a test
 * greps for one).
 *
 * The datum: Miami's ground is game y 0 (MIAMI_GROUND_DATUM) wherever no height data covers it, and today none does
 * (MIAMI_GROUND_FIELD is null), so every output is what it was before this module. Real terrain (#1217 grade breaks and
 * seawall crests, #1338 the 4 m DEMs) arrives as a field: game y per sample, converted from NAVD88 with
 * frame.ts navd88ToGameY (mean sea level at the game's water surface). Pure: no state.
 */

/** Game y of Miami ground with no height data under it: street level, as the rest of the world. */
export const MIAMI_GROUND_DATUM = 0;

/**
 * Ground heights, a square grid of samples per Miami tile (grid.ts, 256 m), so a tile's heights can load and free with
 * the tile. A tile with no entry is at the datum. Where two tiles meet, both hold the shared edge's samples, and they
 * must agree (the data's contract): the surface is continuous across tiles.
 */
export interface MiamiGroundField {
  /** Metres between samples; divides MIAMI_TILE. */
  readonly step: number;
  /**
   * By tileKey: (n + 1)² game-y heights, n = MIAMI_TILE / step, row by row from the tile's north-west corner (index
   * j * (n + 1) + i is x = tile west + i * step, z = tile north + j * step).
   */
  readonly tiles: ReadonlyMap<number, Float32Array>;
}

/** The shipped field: none until terrain data comes (#1217, #1338). */
export const MIAMI_GROUND_FIELD: MiamiGroundField | null = null;

/**
 * A test field (the client's `?groundtest`, F3's screenshot): a hill `rise` m high on the tile holding Ocean Drive at 8th
 * Street, at the datum round all four of its edges, sampled every 4 m. Never shipped: the drawn ground, streets and
 * buildings stand on it; the server's ground doesn't.
 */
export function miamiTestHill(rise = 2): MiamiGroundField {
  const at = miamiToWorld(80, -335);
  const { tx, tz } = tileAt(at.x, at.z);
  const step = 4;
  const n = MIAMI_TILE / step;
  const h = new Float32Array((n + 1) * (n + 1));
  const tent = (k: number) => 1 - Math.abs((2 * k) / n - 1);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) h[j * (n + 1) + i] = rise * tent(i) * tent(j);
  return { step, tiles: new Map([[tileKey(tx, tz), h]]) };
}

/** Samples a tile a side in a field. */
function samplesOf(field: MiamiGroundField): number {
  const n = MIAMI_TILE / field.step;
  if (!Number.isInteger(n) || n < 1) throw new Error(`Miami ground: a ${field.step} m step doesn't divide the tile`);
  return n;
}

/**
 * Miami's ground at (x, z): the field's height there, bilinear between its four nearest samples, or the datum where no
 * tile of it covers the point. One map lookup and four reads with a field; nothing without one.
 */
export function miamiGroundY(x: number, z: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  const { tx, tz } = tileAt(x, z);
  const h = field.tiles.get(tileKey(tx, tz));
  if (!h) return MIAMI_GROUND_DATUM;
  return sampleTile(h, samplesOf(field), (x - tx * MIAMI_TILE) / field.step, (z - tz * MIAMI_TILE) / field.step);
}

/** A tile's heights (n samples a side) at (u, v) in samples from its north-west corner, bilinear, held to the tile. */
function sampleTile(h: Float32Array, n: number, u: number, v: number): number {
  const i = Math.min(n - 1, Math.max(0, Math.floor(u)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(v)));
  const fu = Math.min(1, Math.max(0, u - i));
  const fv = Math.min(1, Math.max(0, v - j));
  const row = n + 1;
  const a = h[j * row + i]!;
  const b = h[j * row + i + 1]!;
  const c = h[(j + 1) * row + i]!;
  const d = h[(j + 1) * row + i + 1]!;
  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}

/** Whether the field holds heights for any tile touching the box (x and z ranges, metres). */
export function groundFieldTouches(field: MiamiGroundField | null | undefined, west: number, east: number, north: number, south: number): boolean {
  if (!field || !field.tiles.size) return false;
  const a = tileAt(west, north);
  const b = tileAt(east, south);
  if ((b.tx - a.tx + 1) * (b.tz - a.tz + 1) > field.tiles.size) {
    for (const key of field.tiles.keys()) {
      const { tx, tz } = tileOf(key);
      if (tx >= a.tx && tx <= b.tx && tz >= a.tz && tz <= b.tz) return true;
    }
    return false;
  }
  for (let tx = a.tx; tx <= b.tx; tx++) for (let tz = a.tz; tz <= b.tz; tz++) if (field.tiles.has(tileKey(tx, tz))) return true;
  return false;
}

/** The field Miami's lands carry (Land.groundField on the first of them), or the shipped one. */
export function groundFieldOf(lands: readonly { zone?: 'miami'; groundField?: MiamiGroundField | null }[]): MiamiGroundField | null {
  for (const l of lands) if (l.zone === 'miami' && l.groundField !== undefined) return l.groundField;
  return MIAMI_GROUND_FIELD;
}

type Pt = readonly [number, number];

/** A convex polygon (x, z) clipped to a box (Sutherland-Hodgman); fewer than three points when nothing is left. */
export function clipToBox(poly: readonly Pt[], x0: number, x1: number, z0: number, z1: number): [number, number][] {
  let out: [number, number][] = poly.map(([x, z]) => [x, z]);
  for (let side = 0; side < 4; side++) {
    const dist = (p: Pt) => (side === 0 ? p[0] - x0 : side === 1 ? x1 - p[0] : side === 2 ? p[1] - z0 : z1 - p[1]);
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const [da, db] = [dist(a), dist(b)];
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

/**
 * A flat convex piece of ground (x, z, wound either way) as it lies on the field: `emit` gets each piece of it with
 * every point's height. Where no field tile is under it, the piece whole at the datum; over a tile with heights, cut
 * along that tile's sample lines, so each piece lies within one sample cell (exact for a surface that is linear across
 * a cell, within a few centimetres of the bilinear one for real terrain at a few metres a sample). The pieces keep the
 * polygon's winding.
 */
export function groundPieces(field: MiamiGroundField | null | undefined, poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void): void {
  if (poly.length < 3) return;
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of poly) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  if (!field || !groundFieldTouches(field, west, east, north, south)) {
    emit(poly, poly.map(() => MIAMI_GROUND_DATUM));
    return;
  }
  const a = tileAt(west, north);
  const b = tileAt(east, south);
  const n = samplesOf(field);
  const s = field.step;
  for (let tx = a.tx; tx <= b.tx; tx++) {
    for (let tz = a.tz; tz <= b.tz; tz++) {
      const [x0, z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
      const inTile = clipToBox(poly, x0, x0 + MIAMI_TILE, z0, z0 + MIAMI_TILE);
      if (inTile.length < 3 || Math.abs(area2(inTile)) < 1e-6) continue;
      const h = field.tiles.get(tileKey(tx, tz));
      if (!h) {
        emit(inTile, inTile.map(() => MIAMI_GROUND_DATUM));
        continue;
      }
      let [w, e, no, so] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of inTile) [w, e, no, so] = [Math.min(w, x), Math.max(e, x), Math.min(no, z), Math.max(so, z)];
      const [i0, i1] = [Math.max(0, Math.floor((w - x0) / s)), Math.min(n - 1, Math.floor((e - x0) / s))];
      const [j0, j1] = [Math.max(0, Math.floor((no - z0) / s)), Math.min(n - 1, Math.floor((so - z0) / s))];
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const piece = clipToBox(inTile, x0 + i * s, x0 + (i + 1) * s, z0 + j * s, z0 + (j + 1) * s);
          // (A sliver along a sample line has no area: nothing to stand on, and a degenerate triangle for the collider.)
          if (piece.length < 3 || Math.abs(area2(piece)) < 1e-6) continue;
          // Each point from this tile's own samples, held to this cell (a point on the tile's east or south edge is the
          // next tile's to tileAt, which may hold no heights).
          emit(piece, piece.map(([x, z]) => sampleTile(h, n, Math.min(i + 1, Math.max(i, (x - x0) / s)), Math.min(j + 1, Math.max(j, (z - z0) / s)))));
        }
      }
    }
  }
}

/** Twice a polygon's signed area (x, z). */
function area2(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j]![0] * p[i]![1] - p[i]![0] * p[j]![1];
  return a;
}

/** A ground triangle mesh: vertices relative to (cx, 0, cz), x y z a vertex. */
export interface GroundMesh {
  vertices: Float32Array;
  indices: Uint32Array;
}

/**
 * The ground collider of an outlined land (its ring and triangles, triangulate.ts), relative to (cx, cz): with no field
 * data under the ring, exactly the flat mesh it always was (the ring's points at the datum, its triangles as they are);
 * otherwise every triangle cut along the field's sample lines (groundPieces) with each vertex at its height.
 */
export function groundMesh(field: MiamiGroundField | null | undefined, ring: readonly Pt[], tris: ArrayLike<number>, cx: number, cz: number): GroundMesh {
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  if (!groundFieldTouches(field, west, east, north, south)) {
    const vertices = new Float32Array(ring.length * 3);
    ring.forEach(([x, z], i) => {
      vertices[i * 3] = x - cx;
      vertices[i * 3 + 1] = MIAMI_GROUND_DATUM;
      vertices[i * 3 + 2] = z - cz;
    });
    return { vertices, indices: tris instanceof Uint32Array ? tris : Uint32Array.from(tris) };
  }
  const pos: number[] = [];
  const idx: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const tri: Pt[] = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!];
    groundPieces(field, tri, (pts, ys) => {
      const v0 = pos.length / 3;
      pts.forEach(([x, z], k) => pos.push(x - cx, ys[k]!, z - cz));
      for (let k = 1; k + 1 < pts.length; k++) idx.push(v0, v0 + k, v0 + k + 1);
    });
  }
  return { vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/**
 * A building's base (game y): what its prisms' heights are measured from, so `baseY + prismTop` is its roof and
 * `baseY + MASSING_FOOT` its walls' foot. The lowest ground under its footprints' corners, so no building ever floats
 * over its ground on a slope (the foot reaches a metre below; the uphill side meets the ground in its wall). The datum
 * without a field. Never `groundNavd88` from buildings.json: that is the survey's ground, which the game's ground (this
 * module) follows only once a field carries it.
 */
export function miamiBaseY(d: MiamiBlockout, b: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  let base = Infinity;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const k = d.prismRing[p]!;
    for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) base = Math.min(base, miamiGroundY(d.xz[v * 2]!, d.xz[v * 2 + 1]!, field));
  }
  return base === Infinity ? MIAMI_GROUND_DATUM : base;
}
