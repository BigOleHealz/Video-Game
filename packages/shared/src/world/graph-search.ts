/**
 * Route search that scales from the city's few hundred lanes to Miami's 33k (docs/miami/ARCHITECTURE.md, #1576):
 * a binary heap for Dijkstra and A*, compact adjacency arrays (CSR) and a uniform cell index for "nearest lane" and
 * "what's within r" queries. Pure and deterministic, so the searches that use it give the answers their old linear
 * scans gave, ties included (see SearchHeap).
 */

/**
 * A binary min-heap of integer ids, each pushed with a key and a tie-breaker: pops the lowest key, and among equal
 * keys the lowest tie. The old searches scanned an open set for its first lowest entry, so a tie of "when it joined
 * the open set" (or "its index", for a scan in index order) gives exactly their order. Entries are never updated in
 * place: push again with the lower key and skip stale entries when they pop.
 */
export class SearchHeap {
  private ids: Int32Array;
  private keys: Float64Array;
  private ties: Float64Array;
  length = 0;
  /** The key and tie of the entry the last pop returned. */
  key = 0;
  tie = 0;

  constructor(capacity = 64) {
    this.ids = new Int32Array(capacity);
    this.keys = new Float64Array(capacity);
    this.ties = new Float64Array(capacity);
  }

  clear(): void {
    this.length = 0;
  }

  push(id: number, key: number, tie: number): void {
    if (this.length === this.ids.length) this.grow();
    let i = this.length++;
    const { ids, keys, ties } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pk = keys[p]!;
      if (pk < key || (pk === key && ties[p]! <= tie)) break;
      ids[i] = ids[p]!;
      keys[i] = pk;
      ties[i] = ties[p]!;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
    ties[i] = tie;
  }

  /** The id with the lowest (key, tie); its key goes in `key`. Only call while length > 0. */
  pop(): number {
    const { ids, keys, ties } = this;
    const top = ids[0]!;
    this.key = keys[0]!;
    this.tie = ties[0]!;
    const n = --this.length;
    if (n > 0) {
      const id = ids[n]!;
      const key = keys[n]!;
      const tie = ties[n]!;
      let i = 0;
      const half = n >> 1;
      while (i < half) {
        let c = 2 * i + 1;
        const r = c + 1;
        if (r < n && (keys[r]! < keys[c]! || (keys[r] === keys[c] && ties[r]! < ties[c]!))) c = r;
        if (key < keys[c]! || (key === keys[c] && tie <= ties[c]!)) break;
        ids[i] = ids[c]!;
        keys[i] = keys[c]!;
        ties[i] = ties[c]!;
        i = c;
      }
      ids[i] = id;
      keys[i] = key;
      ties[i] = tie;
    }
    return top;
  }

  /**
   * Gives every entry a new key, `key(id, tie)`, or drops it where that is NaN (a stale entry), and restores the heap:
   * for a search that keeps its frontier while its goal moves (Traffic's goal fields).
   */
  rekey(key: (id: number, tie: number) => number): void {
    const { ids, keys, ties } = this;
    let n = 0;
    for (let i = 0; i < this.length; i++) {
      const k = key(ids[i]!, ties[i]!);
      if (Number.isNaN(k)) continue;
      ids[n] = ids[i]!;
      keys[n] = k;
      ties[n] = ties[i]!;
      n++;
    }
    this.length = n;
    // Heapify: rebuild the order from the last parent up.
    for (let i = (n >> 1) - 1; i >= 0; i--) {
      const id = ids[i]!;
      const key0 = keys[i]!;
      const tie = ties[i]!;
      let j = i;
      for (;;) {
        let c = 2 * j + 1;
        if (c >= n) break;
        const r = c + 1;
        if (r < n && (keys[r]! < keys[c]! || (keys[r] === keys[c] && ties[r]! < ties[c]!))) c = r;
        if (key0 < keys[c]! || (key0 === keys[c] && tie <= ties[c]!)) break;
        ids[j] = ids[c]!;
        keys[j] = keys[c]!;
        ties[j] = ties[c]!;
        j = c;
      }
      ids[j] = id;
      keys[j] = key0;
      ties[j] = tie;
    }
  }

  /** Bytes held. */
  get bytes(): number {
    return this.ids.byteLength + this.keys.byteLength + this.ties.byteLength;
  }

  private grow(): void {
    const n = this.ids.length * 2;
    const ids = new Int32Array(n);
    const keys = new Float64Array(n);
    const ties = new Float64Array(n);
    ids.set(this.ids);
    keys.set(this.keys);
    ties.set(this.ties);
    this.ids = ids;
    this.keys = keys;
    this.ties = ties;
  }
}

/** Directed edges as compact arrays: node n's edges are start[n] .. start[n + 1] - 1, in the order they were given. */
export interface Csr {
  start: Int32Array;
  to: Int32Array;
  weight: Float64Array;
  /** A caller's number per edge (which turn of the lane it is, say). */
  tag: Int32Array;
}

/** Packs `from`/`to`/`weight`/`tag` edge lists over `nodes` nodes into a Csr, keeping each node's edges in order. */
export function buildCsr(nodes: number, from: ArrayLike<number>, to: ArrayLike<number>, weight: ArrayLike<number>, tag?: ArrayLike<number>): Csr {
  const m = from.length;
  const start = new Int32Array(nodes + 1);
  for (let e = 0; e < m; e++) start[from[e]! + 1]!++;
  for (let n = 0; n < nodes; n++) start[n + 1]! += start[n]!;
  const fill = start.slice(0, nodes);
  const t = new Int32Array(m);
  const w = new Float64Array(m);
  const g = new Int32Array(m);
  for (let e = 0; e < m; e++) {
    const k = fill[from[e]!]!++;
    t[k] = to[e]!;
    w[k] = weight[e]!;
    g[k] = tag ? tag[e]! : 0;
  }
  return { start, to: t, weight: w, tag: g };
}

export const csrBytes = (c: Csr): number => c.start.byteLength + c.to.byteLength + c.weight.byteLength + c.tag.byteLength;

/** Grid cell for the search index: the world's 64 m streaming cell (Miami's grid is the same size, #1569). */
export const SEARCH_CELL = 64;

/**
 * Line segments (lanes, sidewalk edges; points are segments of no length) bucketed into square cells, for the
 * nearest segment to a point and the segments near one. Built once; the segments don't move.
 */
export class SegmentGrid {
  readonly count: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly cellStart: Int32Array;
  private readonly items: Int32Array;
  private readonly seen: Uint32Array;
  private stamp = 0;

  /** `seg(i, out)` writes segment i's ends into out as [ax, az, bx, bz]. */
  constructor(count: number, seg: (i: number, out: number[]) => void, readonly cell = SEARCH_CELL) {
    this.count = count;
    const s = [0, 0, 0, 0];
    const box = new Float64Array(count * 4);
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      seg(i, s);
      const x0 = Math.min(s[0]!, s[2]!);
      const z0 = Math.min(s[1]!, s[3]!);
      const x1 = Math.max(s[0]!, s[2]!);
      const z1 = Math.max(s[1]!, s[3]!);
      box[i * 4] = x0;
      box[i * 4 + 1] = z0;
      box[i * 4 + 2] = x1;
      box[i * 4 + 3] = z1;
      if (x0 < minX) minX = x0;
      if (z0 < minZ) minZ = z0;
      if (x1 > maxX) maxX = x1;
      if (z1 > maxZ) maxZ = z1;
    }
    if (!count) minX = minZ = maxX = maxZ = 0;
    this.minX = minX;
    this.minZ = minZ;
    this.nx = Math.max(1, Math.floor((maxX - minX) / cell) + 1);
    this.nz = Math.max(1, Math.floor((maxZ - minZ) / cell) + 1);
    const cells = this.nx * this.nz;
    const start = new Int32Array(cells + 1);
    const span = (i: number, visit: (c: number) => void): void => {
      const cx0 = this.cx(box[i * 4]!);
      const cz0 = this.cz(box[i * 4 + 1]!);
      const cx1 = this.cx(box[i * 4 + 2]!);
      const cz1 = this.cz(box[i * 4 + 3]!);
      for (let z = cz0; z <= cz1; z++) for (let x = cx0; x <= cx1; x++) visit(z * this.nx + x);
    };
    for (let i = 0; i < count; i++) span(i, (c) => start[c + 1]!++);
    for (let c = 0; c < cells; c++) start[c + 1]! += start[c]!;
    const fill = start.slice(0, cells);
    const items = new Int32Array(start[cells]!);
    // In index order within each cell, so callers that keep the first of equals keep the lowest index.
    for (let i = 0; i < count; i++) span(i, (c) => (items[fill[c]!++] = i));
    this.cellStart = start;
    this.items = items;
    this.seen = new Uint32Array(count);
  }

  private cx(x: number): number {
    return Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.minX) / this.cell)));
  }

  private cz(z: number): number {
    return Math.min(this.nz - 1, Math.max(0, Math.floor((z - this.minZ) / this.cell)));
  }

  private nextStamp(): number {
    if (++this.stamp === 0xffffffff) {
      this.seen.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  /**
   * The segment with the lowest `cost(i)` (ties to the lowest index), or -1 when none is finite within `maxDist`.
   * `cost(i)` must be at least the distance from (x, z) to segment i (a distance plus a penalty, or Infinity to skip it):
   * cells are searched outward in rings and the search stops once no unsearched cell can hold a lower cost.
   */
  nearest(x: number, z: number, cost: (i: number) => number, maxDist = Infinity): number {
    if (!this.count) return -1;
    const stamp = this.nextStamp();
    // The query's cell, unclamped: rings around it bound how near the cells in them can be.
    const qx = Math.floor((x - this.minX) / this.cell);
    const qz = Math.floor((z - this.minZ) / this.cell);
    const maxK = Math.max(Math.abs(qx), Math.abs(qx - (this.nx - 1)), Math.abs(qz), Math.abs(qz - (this.nz - 1)));
    let best = -1;
    let bestCost = Infinity;
    for (let k = 0; k <= maxK; k++) {
      const floor = (k - 1) * this.cell;
      if (floor > maxDist || (best >= 0 && bestCost < floor)) break;
      const x0 = Math.max(0, qx - k);
      const x1 = Math.min(this.nx - 1, qx + k);
      const z0 = Math.max(0, qz - k);
      const z1 = Math.min(this.nz - 1, qz + k);
      for (let cz = z0; cz <= z1; cz++) {
        const edgeRow = cz === qz - k || cz === qz + k;
        for (let cx = x0; cx <= x1; cx++) {
          if (!edgeRow && cx !== qx - k && cx !== qx + k) continue;
          const c = cz * this.nx + cx;
          for (let j = this.cellStart[c]!, e = this.cellStart[c + 1]!; j < e; j++) {
            const i = this.items[j]!;
            if (this.seen[i] === stamp) continue;
            this.seen[i] = stamp;
            const d = cost(i);
            if (d > maxDist) continue;
            if (d < bestCost || (d === bestCost && i < best)) {
              bestCost = d;
              best = i;
            }
          }
        }
      }
    }
    return best;
  }

  /**
   * Every segment whose box comes within the box (x0, z0)-(x1, z1) widened to whole cells, each once, in ascending
   * index order (a superset: callers measure the real distance).
   */
  within(x0: number, z0: number, x1: number, z1: number, out: number[] = []): number[] {
    out.length = 0;
    if (!this.count) return out;
    const stamp = this.nextStamp();
    const cx0 = this.cx(x0);
    const cx1 = this.cx(x1);
    const cz0 = this.cz(z0);
    const cz1 = this.cz(z1);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cz * this.nx + cx;
        for (let j = this.cellStart[c]!, e = this.cellStart[c + 1]!; j < e; j++) {
          const i = this.items[j]!;
          if (this.seen[i] === stamp) continue;
          this.seen[i] = stamp;
          out.push(i);
        }
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** Every segment near (x, z) within about r (see within). */
  around(x: number, z: number, r: number, out: number[] = []): number[] {
    return this.within(x - r, z - r, x + r, z + r, out);
  }

  /** Bytes held. */
  get bytes(): number {
    return this.cellStart.byteLength + this.items.byteLength + this.seen.byteLength;
  }
}

/** Distance from (x, z) to the segment from (ax, az) along unit (dx, dz) for `length` metres. */
export function distToRun(x: number, z: number, ax: number, az: number, dx: number, dz: number, length: number): number {
  const t = Math.max(0, Math.min(length, (x - ax) * dx + (z - az) * dz));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** Reverses a Csr's edges (tags kept). */
export function reverseCsr(c: Csr): Csr {
  const n = c.start.length - 1;
  const from: number[] = [];
  const to: number[] = [];
  const w: number[] = [];
  const tag: number[] = [];
  for (let u = 0; u < n; u++) {
    for (let k = c.start[u]!; k < c.start[u + 1]!; k++) {
      from.push(c.to[k]!);
      to.push(u);
      w.push(c.weight[k]!);
      tag.push(c.tag[k]!);
    }
  }
  return buildCsr(n, from, to, w, tag);
}

/** Full Dijkstra from `source` over `g`, into `out` (Infinity where it can't reach). */
function dijkstraInto(g: Csr, source: number, out: Float64Array, heap: SearchHeap): void {
  out.fill(Infinity);
  out[source] = 0;
  heap.clear();
  heap.push(source, 0, 0);
  while (heap.length) {
    const u = heap.pop();
    if (heap.key !== out[u]) continue;
    for (let k = g.start[u]!, e = g.start[u + 1]!; k < e; k++) {
      const v = g.to[k]!;
      const c = heap.key + g.weight[k]!;
      if (c < out[v]!) {
        out[v] = c;
        heap.push(v, c, v);
      }
    }
  }
}

/**
 * ALT landmarks (Goldberg and Harrelson, "Computing the shortest path: A* search meets graph theory", 2005): exact
 * distances from and to a few landmark nodes on the network's rim give, by the triangle inequality, a lower bound on
 * the distance between any two nodes far tighter than the straight line, so A* over a city-size network settles a
 * small fraction of the nodes. Closing edges (rubble) only lengthens real routes, so the bounds stay safe.
 * Distances are kept as float32, and each bound is shaved by a hair so rounding never lifts it past the truth.
 */
export class Landmarks {
  readonly count: number;
  private readonly n: number;
  /** fromL[k * n + v]: distance from landmark k to v. toL[k * n + v]: from v to landmark k. */
  private readonly fromL: Float32Array;
  private readonly toL: Float32Array;

  /** `picks` are the landmark nodes (see rimNodes). */
  constructor(g: Csr, picks: readonly number[]) {
    const n = g.start.length - 1;
    this.n = n;
    this.count = picks.length;
    this.fromL = new Float32Array(n * picks.length);
    this.toL = new Float32Array(n * picks.length);
    const back = reverseCsr(g);
    const d = new Float64Array(n);
    const heap = new SearchHeap(1024);
    picks.forEach((p, k) => {
      dijkstraInto(g, p, d, heap);
      this.fromL.set(d, k * n);
      dijkstraInto(back, p, d, heap);
      this.toL.set(d, k * n);
    });
  }

  /** A lower bound on the distance from u to t (0 when nothing is known; Infinity when t can't be reached from u). */
  bound(u: number, t: number): number {
    const n = this.n;
    let best = 0;
    for (let k = 0, o = 0; k < this.count; k++, o += n) {
      // d(u, t) >= d(L, t) - d(L, u)   and   d(u, t) >= d(u, L) - d(t, L)
      const a = this.fromL[o + t]! - this.fromL[o + u]!;
      const b = this.toL[o + u]! - this.toL[o + t]!;
      const m = a > b ? a : b;
      if (m > best) best = m;
    }
    if (best === Infinity) return Infinity;
    return best > 0 ? best - (0.05 + best * 1e-6) : 0;
  }

  get bytes(): number {
    return this.fromL.byteLength + this.toL.byteLength;
  }
}

/**
 * `count` landmark nodes spread over a network, far from each other (farthest-point picking: the node furthest from
 * the middle, then each time the node furthest from every pick so far), among nodes `use` accepts. Deterministic.
 * Spread-out landmarks bound well in every direction (Goldberg and Werneck's "farthest" selection, by straight line).
 */
export function rimNodes(n: number, x: (i: number) => number, z: (i: number) => number, count = 8, use: (i: number) => boolean = () => true): number[] {
  let cx = 0;
  let cz = 0;
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (!use(i)) continue;
    cx += x(i);
    cz += z(i);
    m++;
  }
  if (!m) return [];
  cx /= m;
  cz /= m;
  // Distance from each node to the nearest pick (the middle, to begin with).
  const near = new Float64Array(n);
  for (let i = 0; i < n; i++) near[i] = use(i) ? Math.hypot(x(i) - cx, z(i) - cz) : -1;
  const picks: number[] = [];
  for (let k = 0; k < count; k++) {
    let best = -1;
    for (let i = 0; i < n; i++) if (near[i]! > 0 && (best < 0 || near[i]! > near[best]!)) best = i;
    if (best < 0) break;
    picks.push(best);
    const px = x(best);
    const pz = z(best);
    for (let i = 0; i < n; i++) if (near[i]! > 0) near[i] = Math.min(near[i]!, Math.hypot(x(i) - px, z(i) - pz));
  }
  return picks;
}
