/**
 * A coarse grid over a long coast (real Miami's lands, docs/MIAMI-ISLAND.md MI3: polygons kilometres across with
 * hundreds of vertices), so the ground queries every walker, car and swimmer makes each tick are O(1) away from the
 * shore and look at a handful of edges near it. Pure and import-free: built once per outline (a pure function of a
 * constant polygon) and kept in a WeakMap, like the isles' fields.
 *
 * Each COAST_CELL square cell is either clear of the coast by COAST_EXACT (wholly inside or wholly outside: answered
 * from the cell alone) or near it, with the list of edges that can be within COAST_EXACT of any point in the cell.
 * Inside tests count crossings over the edges in the point's band of z, with the very sums block.ts polygonInside uses,
 * so the answer is polygonInside's.
 */

/** The grid's cell (m). */
export const COAST_CELL = 32;
/** Distances to the coast are exact up to this (m): seabedY's shelf (LAND_REACH, 45.5 m) and the beaches' reach. */
export const COAST_EXACT = 48;

type Ring = readonly (readonly [number, number])[];

export interface CoastGrid {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** Per cell (row-major by z): 0 outside and clear of the coast, 1 inside and clear, 2 near it. */
  cls: Uint8Array;
  /** Per cell, its edges (CSR: cellEdges[cellStart[k] .. cellStart[k + 1]]): every edge within COAST_EXACT of the cell. */
  cellStart: Uint32Array;
  cellEdges: Uint32Array;
  /** Per row of cells, the edges whose z range meets it (the inside test's crossings). */
  bandStart: Uint32Array;
  bandEdges: Uint32Array;
  /** Edge i runs from vertex i - 1 (b) to vertex i (a), as polygonInside counts them. */
  ax: Float64Array;
  az: Float64Array;
  bx: Float64Array;
  bz: Float64Array;
  /** Edge i's outward normal (towards the water), unit. */
  nxs: Float64Array;
  nzs: Float64Array;
  /** Per cell, filled the first time a point in it is asked for its distance past COAST_EXACT (coastDistance). */
  far: Map<number, Uint32Array>;
  /** The ring's box. */
  west: number;
  east: number;
  north: number;
  south: number;
}

/** How far past the coast's box the grid runs (m): past a beach's reach and the shelf's together (water.ts, ~83 m). */
const PAD = 128;

const GRIDS = new WeakMap<Ring, CoastGrid>();

/** The coast's grid (built on first use, then cached for the ring). */
export function coastGrid(ring: Ring): CoastGrid {
  let g = GRIDS.get(ring);
  if (!g) GRIDS.set(ring, (g = buildGrid(ring)));
  return g;
}

function buildGrid(ring: Ring): CoastGrid {
  const n = ring.length;
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, z);
    south = Math.max(south, z);
  }
  const C = COAST_CELL;
  const M = COAST_EXACT;
  // The grid reaches PAD past the box: further out every caller has the box's distance (water.ts distanceOut).
  const x0 = west - PAD;
  const z0 = north - PAD;
  const nx = Math.ceil((east + PAD - x0) / C);
  const nz = Math.ceil((south + PAD - z0) / C);
  const [ax, az, bx, bz, nxs, nzs] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  let area2 = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    ax[i] = ring[i]![0];
    az[i] = ring[i]![1];
    bx[i] = ring[j]![0];
    bz[i] = ring[j]![1];
    area2 += bx[i]! * az[i]! - ax[i]! * bz[i]!;
  }
  const sense = area2 >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const [ex, ez] = [ax[i]! - bx[i]!, az[i]! - bz[i]!];
    const len = Math.hypot(ex, ez) || 1;
    nxs[i] = (sense * ez) / len;
    nzs[i] = (-sense * ex) / len;
  }
  // Cells: each edge's box grown by COAST_EXACT marks the cells it may be near (a superset is harmless).
  const cells = nx * nz;
  const count = new Uint32Array(cells + 1);
  const span = (i: number) => {
    const c0 = Math.max(0, Math.floor((Math.min(ax[i]!, bx[i]!) - M - x0) / C));
    const c1 = Math.min(nx - 1, Math.floor((Math.max(ax[i]!, bx[i]!) + M - x0) / C));
    const r0 = Math.max(0, Math.floor((Math.min(az[i]!, bz[i]!) - M - z0) / C));
    const r1 = Math.min(nz - 1, Math.floor((Math.max(az[i]!, bz[i]!) + M - z0) / C));
    return [c0, c1, r0, r1] as const;
  };
  for (let i = 0; i < n; i++) {
    const [c0, c1, r0, r1] = span(i);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) count[r * nx + c]!++;
  }
  const cellStart = new Uint32Array(cells + 1);
  for (let k = 0; k < cells; k++) cellStart[k + 1] = cellStart[k]! + count[k]!;
  const cellEdges = new Uint32Array(cellStart[cells]!);
  const fill = cellStart.slice(0, cells);
  for (let i = 0; i < n; i++) {
    const [c0, c1, r0, r1] = span(i);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cellEdges[fill[r * nx + c]!++] = i;
  }
  // Bands: the edges whose z range meets each row (no margin: only crossings count).
  const bandCount = new Uint32Array(nz);
  const rows = (i: number) => [Math.max(0, Math.floor((Math.min(az[i]!, bz[i]!) - z0) / C)), Math.min(nz - 1, Math.floor((Math.max(az[i]!, bz[i]!) - z0) / C))] as const;
  for (let i = 0; i < n; i++) {
    const [r0, r1] = rows(i);
    for (let r = r0; r <= r1; r++) bandCount[r]!++;
  }
  const bandStart = new Uint32Array(nz + 1);
  for (let r = 0; r < nz; r++) bandStart[r + 1] = bandStart[r]! + bandCount[r]!;
  const bandEdges = new Uint32Array(bandStart[nz]!);
  const bandFill = bandStart.slice(0, nz);
  for (let i = 0; i < n; i++) {
    const [r0, r1] = rows(i);
    for (let r = r0; r <= r1; r++) bandEdges[bandFill[r]!++] = i;
  }
  const g: CoastGrid = { x0, z0, nx, nz, cls: new Uint8Array(cells), cellStart, cellEdges, bandStart, bandEdges, ax, az, bx, bz, nxs, nzs, far: new Map(), west, east, north, south };
  // A cell with no edge near it is all inside or all outside: its centre says which.
  for (let r = 0; r < nz; r++) {
    for (let c = 0; c < nx; c++) {
      const k = r * nx + c;
      g.cls[k] = cellStart[k + 1]! > cellStart[k]! ? 2 : crossingsInside(g, x0 + (c + 0.5) * C, z0 + (r + 0.5) * C) ? 1 : 0;
    }
  }
  return g;
}

/** The even-odd test over the edges in the point's band (block.ts crosses, the same sums). */
function crossingsInside(g: CoastGrid, x: number, z: number): boolean {
  const r = Math.floor((z - g.z0) / COAST_CELL);
  if (r < 0 || r >= g.nz) return false;
  let inside = false;
  for (let k = g.bandStart[r]!, end = g.bandStart[r + 1]!; k < end; k++) {
    const i = g.bandEdges[k]!;
    const [xi, zi, xj, zj] = [g.ax[i]!, g.az[i]!, g.bx[i]!, g.bz[i]!];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The cell (x, z) falls in, or -1 off the grid. */
function cellOf(g: CoastGrid, x: number, z: number): number {
  const c = Math.floor((x - g.x0) / COAST_CELL);
  const r = Math.floor((z - g.z0) / COAST_CELL);
  return c < 0 || c >= g.nx || r < 0 || r >= g.nz ? -1 : r * g.nx + c;
}

/** Whether (x, z) is inside the coast (polygonInside's answer). */
export function coastInside(g: CoastGrid, x: number, z: number): boolean {
  const k = cellOf(g, x, z);
  if (k < 0) return false;
  const cls = g.cls[k]!;
  return cls === 2 ? crossingsInside(g, x, z) : cls === 1;
}

/** Squared distance from (x, z) to edge i. */
function edge2(g: CoastGrid, i: number, x: number, z: number): number {
  const [xj, zj] = [g.bx[i]!, g.bz[i]!];
  const [ex, ez] = [g.ax[i]! - xj, g.az[i]! - zj];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
  const [dx, dz] = [x - (xj + ex * t), z - (zj + ez * t)];
  return dx * dx + dz * dz;
}

/**
 * Signed distance from (x, z) to the coast, negative inside, its size capped at `cap` (at most COAST_EXACT): exact while
 * under the cap, ±cap past it.
 */
export function coastSigned(g: CoastGrid, x: number, z: number, cap: number): number {
  const k = cellOf(g, x, z);
  if (k < 0) return cap;
  const cls = g.cls[k]!;
  if (cls !== 2) return cls === 1 ? -cap : cap;
  let best = cap * cap;
  for (let e = g.cellStart[k]!, end = g.cellStart[k + 1]!; e < end; e++) {
    const d2 = edge2(g, g.cellEdges[e]!, x, z);
    if (d2 < best) best = d2;
  }
  const d = Math.min(cap, Math.sqrt(best));
  return crossingsInside(g, x, z) ? -d : d;
}

/**
 * Distance from (x, z) to the coast, unsigned and exact at any range: near the coast from the cell's list; further out
 * from the cell's own short list of the edges that can be nearest to any point in it (worked out the first time the
 * cell is asked, as block.ts nearestCandidates does); off the grid, from every edge.
 */
export function coastDistance(g: CoastGrid, x: number, z: number): number {
  const k = cellOf(g, x, z);
  if (k < 0) {
    let best = Infinity;
    for (let i = 0; i < g.ax.length; i++) best = Math.min(best, edge2(g, i, x, z));
    return Math.sqrt(best);
  }
  let best = Infinity;
  if (g.cls[k] === 2) {
    for (let e = g.cellStart[k]!, end = g.cellStart[k + 1]!; e < end; e++) best = Math.min(best, edge2(g, g.cellEdges[e]!, x, z));
    if (best <= COAST_EXACT * COAST_EXACT) return Math.sqrt(best);
  }
  best = Infinity;
  for (const i of farCandidates(g, k)) best = Math.min(best, edge2(g, i, x, z));
  return Math.sqrt(best);
}

/**
 * The edges that can be nearest to some point of cell k: for the cell's centre c and half diagonal h, every point p of
 * it has |d(p, e) - d(c, e)| <= h, so an edge with d(c, e) > min(d(c, .)) + 2h is never the nearest.
 */
function farCandidates(g: CoastGrid, k: number): Uint32Array {
  const known = g.far.get(k);
  if (known) return known;
  const [cx, cz] = [g.x0 + ((k % g.nx) + 0.5) * COAST_CELL, g.z0 + (Math.floor(k / g.nx) + 0.5) * COAST_CELL];
  const n = g.ax.length;
  const d = new Float64Array(n);
  let nearest = Infinity;
  for (let i = 0; i < n; i++) nearest = Math.min(nearest, (d[i] = Math.sqrt(edge2(g, i, cx, cz))));
  const limit = nearest + COAST_CELL * Math.SQRT2 + 1e-6;
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (d[i]! <= limit) keep.push(i);
  const list = Uint32Array.from(keep);
  g.far.set(k, list);
  return list;
}

/** An edge of the coast near a point: which, its outward normal, and the point's signed distance from its line (+ out). */
export interface CoastEdgeHit {
  edge: number;
  nx: number;
  nz: number;
  distance: number;
}

/**
 * The edge (among those `use` lets through) whose line (x, z) is nearest, within `reach` (at most COAST_EXACT) of it and
 * beside it (its foot on the edge, not past either end); null if none.
 */
export function coastEdgeNear(g: CoastGrid, x: number, z: number, reach: number, use: (edge: number) => boolean): CoastEdgeHit | null {
  const k = cellOf(g, x, z);
  if (k < 0 || g.cls[k] !== 2) return null;
  let best: CoastEdgeHit | null = null;
  for (let e = g.cellStart[k]!, end = g.cellStart[k + 1]!; e < end; e++) {
    const i = g.cellEdges[e]!;
    const [xj, zj] = [g.bx[i]!, g.bz[i]!];
    const [ex, ez] = [g.ax[i]! - xj, g.az[i]! - zj];
    const len2 = ex * ex + ez * ez;
    if (len2 <= 0) continue;
    const t = ((x - xj) * ex + (z - zj) * ez) / len2;
    if (t < 0 || t > 1) continue;
    const distance = (x - xj) * g.nxs[i]! + (z - zj) * g.nzs[i]!;
    if (Math.abs(distance) > reach || (best && Math.abs(distance) >= Math.abs(best.distance))) continue;
    if (!use(i)) continue;
    best = { edge: i, nx: g.nxs[i]!, nz: g.nzs[i]!, distance };
  }
  return best;
}
