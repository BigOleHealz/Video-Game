import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileAt, tileKey } from './grid';
import { groundFieldTouches, MIAMI_GROUND_DATUM, sampleTile, type MiamiGroundField } from './ground';

/**
 * Laying flat ground on Miami's height field (F3 #1571, ground.ts): making a field and cutting polygons along its
 * samples. Out of the entry chunk (subpath @game/shared/miami-ground): only the lazy Miami view, the DEM loader and tests
 * import it.
 */

type Pt = readonly [number, number];

/** A field from its samples (ground.ts MiamiGroundField: per tileKey, (MIAMI_TILE / step + 1)² game-y heights). */
export function makeGroundField(step: number, tiles: ReadonlyMap<number, Float32Array>): MiamiGroundField {
  const n = MIAMI_TILE / step;
  if (!Number.isInteger(n) || n < 1) throw new Error(`Miami ground: a ${step} m step doesn't divide the tile`);
  for (const [key, h] of tiles) if (h.length !== (n + 1) * (n + 1)) throw new Error(`Miami ground: tile ${key} has ${h.length} samples`);
  const field: MiamiGroundField = { step, tiles, cut: (poly, emit) => cutOnField(field, n, poly, emit) };
  return field;
}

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

/** Twice a polygon's signed area (x, z). */
function area2(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j]![0] * p[i]![1] - p[i]![0] * p[j]![1];
  return a;
}

/**
 * A flat convex piece of ground (x, z, wound either way) laid on the field: `emit` gets each piece with every point's
 * height. With no field tile under it, the piece whole at the datum; over a tile with heights, cut along its sample
 * lines so each piece lies in one sample cell (exact where the surface is linear across a cell, within centimetres of
 * the bilinear one for real terrain at a few metres a sample). The pieces keep the polygon's winding.
 */
export function groundPieces(field: MiamiGroundField | null | undefined, poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void): void {
  if (poly.length < 3) return;
  if (!field) emit(poly, poly.map(() => MIAMI_GROUND_DATUM));
  else field.cut(poly, emit);
}

function cutOnField(field: MiamiGroundField, n: number, poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void): void {
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of poly) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  if (!groundFieldTouches(field, west, east, north, south)) {
    emit(poly, poly.map(() => MIAMI_GROUND_DATUM));
    return;
  }
  const a = tileAt(west, north);
  const b = tileAt(east, south);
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
  return makeGroundField(step, new Map([[tileKey(tx, tz), h]]));
}
