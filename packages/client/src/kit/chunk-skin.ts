import type { Chunk } from '@game/shared';
import type { MergedPart } from './assemble';

/**
 * Pre-fractures kit geometry along a destructible building's chunk boxes (from shared
 * `fracture()`, the same boxes the server simulates), so each chunk owns the kit triangles
 * inside it. Triangles are cut at every chunk boundary, then given to the nearest chunk.
 * Chunk ids, sizes and the server are untouched: this only decides what each chunk looks like.
 */

/** Interleaved vertex: position 3, normal 3, uv 2, color 3. */
const STRIDE = 11;
/** Triangles smaller than this (m, longest side of the box round them) are never cut. */
const SMALL = 0.7;

type Poly = number[][];

function lerp(a: number[], b: number[], t: number): number[] {
  const out = new Array<number>(STRIDE);
  for (let i = 0; i < STRIDE; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
  return out;
}

/** Splits a convex polygon by the plane `axis = value`, returning the non-empty sides. */
function split(poly: Poly, axis: number, value: number): Poly[] {
  let below = false;
  let above = false;
  for (const v of poly) {
    if (v[axis]! < value - 1e-5) below = true;
    else if (v[axis]! > value + 1e-5) above = true;
  }
  if (!below || !above) return [poly];
  const lo: Poly = [];
  const hi: Poly = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = a[axis]! - value;
    const db = b[axis]! - value;
    if (da <= 1e-5) lo.push(a);
    if (da >= -1e-5) hi.push(a);
    if ((da < -1e-5 && db > 1e-5) || (da > 1e-5 && db < -1e-5)) {
      const cut = lerp(a, b, da / (da - db));
      lo.push(cut);
      hi.push(cut);
    }
  }
  return [lo, hi].filter((p) => p.length >= 3);
}

/** Squared distance from a point to a chunk's box. */
function boxDistance(c: Chunk, x: number, y: number, z: number): number {
  const dx = Math.max(0, Math.abs(x - c.x) - c.hx);
  const dy = Math.max(0, Math.abs(y - c.y) - c.hy);
  const dz = Math.max(0, Math.abs(z - c.z) - c.hz);
  return dx * dx + dy * dy + dz * dz;
}

/** Triangles of one material sorted by owning chunk, with each chunk's range. */
export interface ChunkedPart {
  vertices: Float32Array;
  /** keys[i] owns triangles [start[i], start[i] + count[i]). */
  keys: number[];
  start: number[];
  count: number[];
}

export function chunkPart(part: MergedPart, chunks: readonly Chunk[], skip?: (x: number, y: number, z: number) => boolean): ChunkedPart {
  // A coarse grid of chunk boxes, so each triangle meets only the chunks near it: their faces are the only planes that
  // can cut it, and one of them owns each piece.
  const CELL = 2;
  const grid = new Map<number, number[]>();
  const keyOf = (gx: number, gy: number, gz: number) => (gx + 512) * 1048576 + (gy + 64) * 4096 + (gz + 512);
  chunks.forEach((c, ci) => {
    for (let gx = Math.floor((c.x - c.hx) / CELL); gx <= Math.floor((c.x + c.hx) / CELL); gx++)
      for (let gy = Math.floor((c.y - c.hy) / CELL); gy <= Math.floor((c.y + c.hy) / CELL); gy++)
        for (let gz = Math.floor((c.z - c.hz) / CELL); gz <= Math.floor((c.z + c.hz) / CELL); gz++) {
          const k = keyOf(gx, gy, gz);
          const list = grid.get(k);
          if (list) list.push(ci);
          else grid.set(k, [ci]);
        }
  });
  // The chunks in the grid cells round a box, each once, in the order the cells are walked (which decides ties for the
  // nearest chunk, so it must not change). A stamp per chunk instead of a set: this runs for every triangle.
  const stamp = new Uint32Array(chunks.length);
  let epoch = 0;
  const found: Chunk[] = [];
  const near = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pad: number): Chunk[] => {
    found.length = 0;
    epoch++;
    for (let gx = Math.floor((x0 - pad) / CELL); gx <= Math.floor((x1 + pad) / CELL); gx++)
      for (let gy = Math.floor((y0 - pad) / CELL); gy <= Math.floor((y1 + pad) / CELL); gy++)
        for (let gz = Math.floor((z0 - pad) / CELL); gz <= Math.floor((z1 + pad) / CELL); gz++) {
          const list = grid.get(keyOf(gx, gy, gz));
          if (!list) continue;
          for (const ci of list) {
            if (stamp[ci] === epoch) continue;
            stamp[ci] = epoch;
            found.push(chunks[ci]!);
          }
        }
    return found;
  };
  const byChunk = new Map<number, number[]>();
  const { position: P, normal: N, uv: U, color: C, index: I } = part;
  const vert = (i: number): number[] => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!, U[i * 2]!, U[i * 2 + 1]!, C[i * 3]!, C[i * 3 + 1]!, C[i * 3 + 2]!];
  /** Appends vertex `i` of the part, as `vert` would give it. */
  const put = (list: number[], i: number): void => {
    list.push(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!, U[i * 2]!, U[i * 2 + 1]!, C[i * 3]!, C[i * 3 + 1]!, C[i * 3 + 2]!);
  };
  const nearest = (candidates: readonly Chunk[], cx: number, cy: number, cz: number): number[] => {
    let best = candidates[0]!;
    let bestD = Infinity;
    for (const c of candidates) {
      const d = boxDistance(c, cx, cy, cz);
      if (d < bestD) { bestD = d; best = c; }
    }
    let list = byChunk.get(best.id);
    if (!list) byChunk.set(best.id, (list = []));
    return list;
  };
  const min = [0, 0, 0];
  const max = [0, 0, 0];
  for (let t = 0; t < I.length; t += 3) {
    const ia = I[t]!;
    const ib = I[t + 1]!;
    const ic = I[t + 2]!;
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(P[ia * 3 + a]!, P[ib * 3 + a]!, P[ic * 3 + a]!);
      max[a] = Math.max(P[ia * 3 + a]!, P[ib * 3 + a]!, P[ic * 3 + a]!);
    }
    let candidates: readonly Chunk[] = near(min[0]!, min[1]!, min[2]!, max[0]!, max[1]!, max[2]!, 0.05);
    // Nothing near (a stray roof prop): every chunk competes for it.
    if (candidates.length === 0) candidates = near(min[0]!, min[1]!, min[2]!, max[0]!, max[1]!, max[2]!, 6);
    if (candidates.length === 0) candidates = chunks;
    // Small details (frames, mullions, sills) go whole to one chunk: cutting them buys nothing a viewer sees and
    // triples the triangle count. Only triangles that span a chunk boundary by a real distance are cut.
    const small = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) < SMALL;
    let cuts: number[][] | null = null;
    for (let axis = 0; axis < 3 && !small; axis++) {
      let values: Set<number> | null = null;
      for (const c of candidates) {
        const centre = axis === 0 ? c.x : axis === 1 ? c.y : c.z;
        const half = axis === 0 ? c.hx : axis === 1 ? c.hy : c.hz;
        for (const v of [centre - half, centre + half]) if (v > min[axis]! + 1e-5 && v < max[axis]! - 1e-5) (values ??= new Set()).add(+v.toFixed(4));
      }
      if (values) (cuts ??= [[], [], []])[axis] = [...values].sort((p, q) => p - q);
    }
    if (!cuts) {
      // Nothing cuts it (most triangles): whole, to the chunk nearest its middle.
      const cx = (P[ia * 3]! + P[ib * 3]! + P[ic * 3]!) / 3;
      const cy = (P[ia * 3 + 1]! + P[ib * 3 + 1]! + P[ic * 3 + 1]!) / 3;
      const cz = (P[ia * 3 + 2]! + P[ib * 3 + 2]! + P[ic * 3 + 2]!) / 3;
      // A cut-out (the stairwell's opening through the roof deck) draws nothing.
      if (skip?.(cx, cy, cz)) continue;
      const list = nearest(candidates, cx, cy, cz);
      put(list, ia);
      put(list, ib);
      put(list, ic);
      continue;
    }
    let polys: Poly[] = [[vert(ia), vert(ib), vert(ic)]];
    for (let axis = 0; axis < 3; axis++) for (const value of cuts[axis]!) polys = polys.flatMap((p) => split(p, axis, value));
    for (const p of polys) {
      let cx = 0, cy = 0, cz = 0;
      for (const v of p) { cx += v[0]!; cy += v[1]!; cz += v[2]!; }
      cx /= p.length; cy /= p.length; cz /= p.length;
      if (skip?.(cx, cy, cz)) continue;
      const list = nearest(candidates, cx, cy, cz);
      for (let i = 1; i < p.length - 1; i++) {
        for (const x of p[0]!) list.push(x);
        for (const x of p[i]!) list.push(x);
        for (const x of p[i + 1]!) list.push(x);
      }
    }
  }
  const keys = [...byChunk.keys()].sort((a, b) => a - b);
  const total = keys.reduce((n, k) => n + byChunk.get(k)!.length, 0);
  const vertices = new Float32Array(total);
  const start: number[] = [];
  const count: number[] = [];
  let o = 0;
  for (const k of keys) {
    const list = byChunk.get(k)!;
    vertices.set(list, o);
    start.push(o / STRIDE / 3);
    count.push(list.length / STRIDE / 3);
    o += list.length;
  }
  return { vertices, keys, start, count };
}

/**
 * Caps for the faces of each chunk that run through the wall (its cut edges), so a broken wall
 * shows a solid core instead of a hollow shell. A cap is keyed chunk * 6 + face and drawn only
 * while its chunk stands and nothing stands across that face.
 */
export interface Caps {
  part: ChunkedPart;
  /** For each cap key, the chunks touching across that face. */
  across: Map<number, number[]>;
}

const FACES: [number, number][] = [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]];

export function buildCaps(chunks: readonly Chunk[]): Caps {
  const across = new Map<number, number[]>();
  const keys: number[] = [];
  const start: number[] = [];
  const count: number[] = [];
  const data: number[] = [];
  const centre = (c: Chunk) => [c.x, c.y, c.z];
  const half = (c: Chunk) => [c.hx, c.hy, c.hz];
  for (const c of chunks) {
    const h = half(c);
    const thin = h.indexOf(Math.min(...h));
    FACES.forEach(([axis, sign], f) => {
      if (axis === thin) return;
      if (axis === 1 && sign < 0 && c.y - c.hy <= 0.05) return; // on the ground
      const key = c.id * 6 + f;
      const p = centre(c);
      const touching = chunks.filter((o) => {
        if (o === c || o.building !== c.building) return false;
        const oc = centre(o);
        const oh = half(o);
        if (Math.abs(oc[axis]! - (p[axis]! + sign * (h[axis]! + oh[axis]!))) > 0.06) return false;
        return [0, 1, 2].every((a) => a === axis || Math.abs(oc[a]! - p[a]!) < oh[a]! + h[a]! - 0.01);
      });
      across.set(key, touching.map((o) => o.id));
      // A quad on that face, a hair inside the box.
      const inset = 0.004;
      const [u, v] = [0, 1, 2].filter((a) => a !== axis) as [number, number];
      const corner = (su: number, sv: number): number[] => {
        const q = [0, 0, 0];
        q[axis] = p[axis]! + sign * (h[axis]! - inset);
        q[u] = p[u]! + su * (h[u]! - inset);
        q[v] = p[v]! + sv * (h[v]! - inset);
        const n = [0, 0, 0];
        n[axis] = sign;
        // UVs in metres along the two in-face axes.
        return [q[0]!, q[1]!, q[2]!, n[0]!, n[1]!, n[2]!, q[u]!, q[v]!, 1, 1, 1];
      };
      const quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      // Wind so the face points along +sign on its axis: (u x v) has the sign of the axis permutation.
      const even = (axis === 0 && u === 1) || (axis === 1 && u === 2) || (axis === 2 && u === 0);
      const flip = (sign > 0) !== even;
      const tri = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      keys.push(key);
      start.push(data.length / STRIDE / 3);
      count.push(2);
      for (const i of tri) data.push(...quad[i]!);
    });
  }
  return { part: { vertices: new Float32Array(data), keys, start, count }, across };
}

/**
 * Writes the visible triangles' indices to the front of `index` and returns how many indices
 * to draw. Called only when chunks fall, so it runs a few times per collapse, not per frame.
 */
export function compactIndex(part: ChunkedPart, visible: (key: number) => boolean, index: Uint32Array): number {
  let o = 0;
  for (let i = 0; i < part.keys.length; i++) {
    if (!visible(part.keys[i]!)) continue;
    const first = part.start[i]! * 3;
    const n = part.count[i]! * 3;
    for (let k = 0; k < n; k++) index[o++] = first + k;
  }
  return o;
}

export const VERTEX_STRIDE = STRIDE;

/** An axis-aligned box, for `cutOut`. */
export interface CutBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/**
 * The merged part with everything inside `boxes` cut away: triangles that cross a box are split along its faces and the
 * pieces inside dropped. An intact tower's kit roof is whole; this opens it over the stairwell (as its chunks leave
 * the opening out). Triangles clear of every box keep their indices untouched.
 */
export function cutOut(part: MergedPart, boxes: readonly CutBox[]): MergedPart {
  if (!boxes.length) return part;
  const vert = (i: number): number[] => [
    part.position[i * 3]!, part.position[i * 3 + 1]!, part.position[i * 3 + 2]!,
    part.normal[i * 3]!, part.normal[i * 3 + 1]!, part.normal[i * 3 + 2]!,
    part.uv[i * 2]!, part.uv[i * 2 + 1]!,
    part.color[i * 3]!, part.color[i * 3 + 1]!, part.color[i * 3 + 2]!,
  ];
  const kept: number[] = [];
  const added: number[][] = [];
  let touched = false;
  for (let t = 0; t < part.index.length; t += 3) {
    const ids = [part.index[t]!, part.index[t + 1]!, part.index[t + 2]!];
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const i of ids) for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, part.position[i * 3 + a]!);
      hi[a] = Math.max(hi[a]!, part.position[i * 3 + a]!);
    }
    const hits = boxes.filter((b) => lo[0]! < b.x1 && hi[0]! > b.x0 && lo[1]! < b.y1 && hi[1]! > b.y0 && lo[2]! < b.z1 && hi[2]! > b.z0);
    if (!hits.length) {
      kept.push(...ids);
      continue;
    }
    touched = true;
    let polys: Poly[] = [ids.map(vert)];
    for (const b of hits) {
      const bounds: [number, number, number][] = [[0, b.x0, b.x1], [1, b.y0, b.y1], [2, b.z0, b.z1]];
      for (const [axis, v0, v1] of bounds) polys = polys.flatMap((p) => split(p, axis, v0)).flatMap((p) => split(p, axis, v1));
      polys = polys.filter((p) => {
        const c = [0, 1, 2].map((a) => p.reduce((s, v) => s + v[a]!, 0) / p.length);
        return !(c[0]! > b.x0 && c[0]! < b.x1 && c[1]! > b.y0 && c[1]! < b.y1 && c[2]! > b.z0 && c[2]! < b.z1);
      });
    }
    for (const p of polys) for (let i = 1; i < p.length - 1; i++) added.push(p[0]!, p[i]!, p[i + 1]!);
  }
  if (!touched) return part;
  const base = part.position.length / 3;
  const n = base + added.length;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const color = new Float32Array(n * 3);
  position.set(part.position);
  normal.set(part.normal);
  uv.set(part.uv);
  color.set(part.color);
  added.forEach((v, k) => {
    const i = base + k;
    position.set(v.slice(0, 3), i * 3);
    normal.set(v.slice(3, 6), i * 3);
    uv.set(v.slice(6, 8), i * 2);
    color.set(v.slice(8, 11), i * 3);
  });
  const index = new Uint32Array(kept.length + added.length);
  index.set(kept);
  for (let k = 0; k < added.length; k++) index[kept.length + k] = base + k;
  return { position, normal, uv, color, index };
}
