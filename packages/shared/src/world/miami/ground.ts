import type { MiamiBlockout } from './blockout';
import { MIAMI_TILE, tileAt, tileKey, tileOf } from './grid';

/**
 * Miami's one ground height (F3 #1571, docs/miami/ARCHITECTURE.md section 3): cars, walkers, the zone's ground
 * collider, building bases and the drawn ground all read it; game y 0 (the datum) where no field covers it, and none
 * ships yet. In the entry chunk, so small: making and cutting along a field is ground-mesh.ts (lazy).
 */

export const MIAMI_GROUND_DATUM = 0;

/**
 * Heights per 256 m tile (ground-mesh.ts makeGroundField): by tileKey, (n + 1)² game-y samples (n = MIAMI_TILE / step)
 * row by row from the tile's north-west corner, shared edges equal. cut: lays a flat convex polygon on it, in pieces.
 */
export interface MiamiGroundField {
  readonly step: number;
  readonly tiles: ReadonlyMap<number, Float32Array>;
  readonly cut: (poly: readonly Pt[], emit: (pts: readonly Pt[], ys: readonly number[]) => void) => void;
}

type Pt = readonly [number, number];

/** The shipped field: none until terrain data comes (#1217, #1338). */
export const MIAMI_GROUND_FIELD: MiamiGroundField | null = null;

/** Miami's ground at (x, z): bilinear between the field's four nearest samples, or the datum off its tiles. */
export function miamiGroundY(x: number, z: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  const { tx, tz } = tileAt(x, z);
  const h = field.tiles.get(tileKey(tx, tz));
  return h ? sampleTile(h, MIAMI_TILE / field.step, (x - tx * MIAMI_TILE) / field.step, (z - tz * MIAMI_TILE) / field.step) : MIAMI_GROUND_DATUM;
}

/** A tile's heights (n samples a side) at (u, v) samples from its north-west corner, bilinear, held to the tile. */
export function sampleTile(h: Float32Array, n: number, u: number, v: number): number {
  const i = Math.min(n - 1, Math.max(0, Math.floor(u)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(v)));
  const fu = Math.min(1, Math.max(0, u - i));
  const fv = Math.min(1, Math.max(0, v - j));
  const r = n + 1;
  const [a, b, c, d] = [h[j * r + i]!, h[j * r + i + 1]!, h[(j + 1) * r + i]!, h[(j + 1) * r + i + 1]!];
  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}

/** Whether the field holds heights for any tile touching the box. */
export function groundFieldTouches(field: MiamiGroundField | null | undefined, west: number, east: number, north: number, south: number): boolean {
  if (!field?.tiles.size) return false;
  const a = tileAt(west, north);
  const b = tileAt(east, south);
  for (const key of field.tiles.keys()) {
    const { tx, tz } = tileOf(key);
    if (tx >= a.tx && tx <= b.tx && tz >= a.tz && tz <= b.tz) return true;
  }
  return false;
}

/** The field Miami's lands carry (Land.groundField), or the shipped one. */
export function groundFieldOf(lands: readonly { zone?: 'miami'; groundField?: MiamiGroundField | null }[]): MiamiGroundField | null {
  for (const l of lands) if (l.zone === 'miami' && l.groundField !== undefined) return l.groundField;
  return MIAMI_GROUND_FIELD;
}

/**
 * An outlined land's ground collider from its ring and triangles, relative to (cx, cz): with no field data under it,
 * exactly the flat mesh it always was; otherwise each triangle cut along the samples, every vertex at its height.
 */
export function groundMesh(field: MiamiGroundField | null | undefined, ring: readonly Pt[], tris: ArrayLike<number>, cx: number, cz: number): { vertices: Float32Array; indices: Uint32Array } {
  let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
  if (!field || !groundFieldTouches(field, w, e, n, s)) {
    const vertices = new Float32Array(ring.length * 3);
    ring.forEach(([x, z], i) => vertices.set([x - cx, MIAMI_GROUND_DATUM, z - cz], i * 3));
    return { vertices, indices: tris instanceof Uint32Array ? tris : Uint32Array.from(tris) };
  }
  const pos: number[] = [];
  const idx: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    field.cut([ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!], (pts, ys) => {
      const v0 = pos.length / 3;
      pts.forEach(([x, z], k) => pos.push(x - cx, ys[k]!, z - cz));
      for (let k = 1; k + 1 < pts.length; k++) idx.push(v0, v0 + k, v0 + k + 1);
    });
  }
  return { vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/**
 * A building's base (game y): the lowest ground under its footprints' corners, so none floats on a slope. Its prisms
 * stand on it (baseY + prismTop, baseY + MASSING_FOOT). Never groundNavd88 or 0.
 */
export function miamiBaseY(d: Pick<MiamiBlockout, 'buildingPrism' | 'prismRing' | 'ringStart' | 'xz'>, b: number, field: MiamiGroundField | null | undefined = MIAMI_GROUND_FIELD): number {
  if (!field) return MIAMI_GROUND_DATUM;
  let base = Infinity;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const k = d.prismRing[p]!;
    for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) base = Math.min(base, miamiGroundY(d.xz[v * 2]!, d.xz[v * 2 + 1]!, field));
  }
  return base === Infinity ? MIAMI_GROUND_DATUM : base;
}
