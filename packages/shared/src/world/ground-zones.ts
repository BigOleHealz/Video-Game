import { STRIP_POOLS } from './strip-pools';
import { AIRPORT_LANDS } from './isla-larga';
import { TUNNEL_PORTAL_LANDS, tunnelUnder } from './mudshark-tunnel';
import { CASINO_GARDEN } from '../casino/geometry';
import { MARE_LOT } from '../estates/palazzo-mare';
import { PELICAN_PUMPS } from '../fuel';
import { MARKET_ALLEY } from '../market/index';
import { createRng } from '../rng';
import { CUL_DE_SAC_RADIUS, shoreEdges, type BlockLayout, type Road } from './block';
import { DOCK_LANDS } from './city';
import { OVERLOOK, OVERLOOK_APPROACH } from './lantern-park';
import { BASE_LANDS } from './military';
import { PALMA_QUAY } from './resort';
import type { Rect } from './estates';
import { CASA_LOT } from '../estates/casa-luma';
import { STRIP_BEACHWALK, STRIP_LANDS, STRIP_NORTH, STRIP_SOUTH, STRIP_X } from './the-strip';


/** The paved band along every seawall, kept clear for the waterfront walk. */
export const SEAWALL_WALK = 4;
/** Grass stands back this far from a building's walls (an apron of paving at its foot). */
const APRON = 1.5;
/** Lots that are someone else's: the estate gardens (estate-grounds.ts draws them), the market alley, Pelican Fuel's forecourt. */
const RESERVED: readonly Rect[] = [
  [-41, -476, -8, -445],
  // Palazzo Mare's whole lot: its lawns, terraces and pool are its own (estates/palazzo-mare.ts).
  [MARE_LOT.west, MARE_LOT.north, MARE_LOT.east, MARE_LOT.south],
  // Casa Luma's lot lays its own lawns, paving, terrace and palms (casa-luma-view.ts).
  [CASA_LOT.west, CASA_LOT.north, CASA_LOT.east, CASA_LOT.south],
  [MARKET_ALLEY.west - 3, MARKET_ALLEY.north - 3, MARKET_ALLEY.east + 3, MARKET_ALLEY.south + 3],
  [PELICAN_PUMPS.x - 18, PELICAN_PUMPS.z - 8, PELICAN_PUMPS.x + 8, PELICAN_PUMPS.z + 8],
  // The casino's formal garden lays its own paving, beds and palms.
  [CASINO_GARDEN.west, CASINO_GARDEN.north, CASINO_GARDEN.east, CASINO_GARDEN.south],
  // Lantern Park's Sunset Overlook and its paved approach (lantern-park.ts).
  [OVERLOOK.west, OVERLOOK.north, OVERLOOK.east, OVERLOOK.south],
  OVERLOOK_APPROACH,
];
/** Buildings that keep a wider paved plaza round them. */
const PLAZA_APRON: Record<string, number> = { cafe: 7, bank: 4 };

/** Grass grid resolution (m). */
const CELL = 1;

function inRoadZone(r: Road, x: number, z: number, sidewalk: number): boolean {
  const along = r.axis === 'ns' ? z : x;
  const across = r.axis === 'ns' ? x : z;
  if (Math.abs(across - r.at) < r.width / 2 + sidewalk && along > r.from - 0.01 && along < r.to + 0.01) return true;
  if (r.culDeSac) {
    const t = r.culDeSac === 'from' ? r.from + CUL_DE_SAC_RADIUS : r.to - CUL_DE_SAC_RADIUS;
    const [cx, cz] = r.axis === 'ns' ? [r.at, t] : [t, r.at];
    return Math.hypot(x - cx, z - cz) < CUL_DE_SAC_RADIUS + sidewalk;
  }
  return false;
}

const inRect = (r: Rect, x: number, z: number, pad = 0) => x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad;

/**
 * The open ground of each island, as a grid of 1 m cells: true where nothing stands, so it can be lawn. Not roads and
 * their sidewalks, buildings and their aprons, the promenade along the seawall, the reserved lots, the beaches, the
 * docks or the casino's quay (casino-forecourt.ts dresses that).
 */
type Grid = { x0: number; z0: number; cols: number; rows: number; open: Uint8Array };
/** Which open-ground grid: the city's, or the Strip's (the-strip.ts), which is 5 km east and would stretch one grid over the bay. */
export type GroundGroup = 'city' | 'strip';
const grids = new WeakMap<BlockLayout, Map<GroundGroup, Grid>>();

/** The Strip's own reserved ground: the beachwalk along the dune line, paved for the boardwalk's landings. */
const STRIP_RESERVED: readonly Rect[] = [
  [STRIP_X.dune - STRIP_BEACHWALK, STRIP_NORTH, STRIP_X.dune, STRIP_SOUTH],
  // A paved path along the north end, where the Strip's lands meet North Point's dunes (no seawall there).
  [STRIP_X.bay, STRIP_NORTH, STRIP_X.dune, STRIP_NORTH + SEAWALL_WALK],
  // The towers' pool decks (strip-pools.ts): paved, not lawn.
  ...STRIP_POOLS.map((p): Rect => [p.deck.west, p.deck.north, p.deck.east, p.deck.south]),
];

export function openGround(layout: BlockLayout, group: GroundGroup = 'city'): Grid {
  let byGroup = grids.get(layout);
  if (!byGroup) grids.set(layout, (byGroup = new Map()));
  const cached = byGroup.get(group);
  if (cached) return cached;
  const all = layout.lands.filter((l) => l.kind === 'land' && !l.zone && !DOCK_LANDS.includes(l) && l.name !== PALMA_QUAY.name && !BASE_LANDS.some((b) => b.name === l.name) && !AIRPORT_LANDS.includes(l) && !TUNNEL_PORTAL_LANDS.includes(l));
  const lands = all.filter((l) => STRIP_LANDS.includes(l) === (group === 'strip'));
  const reserved = group === 'strip' ? STRIP_RESERVED : RESERVED;
  if (lands.length === 0) {
    const empty = { x0: 0, z0: 0, cols: 0, rows: 0, open: new Uint8Array(0) };
    byGroup.set(group, empty);
    return empty;
  }
  const x0 = Math.floor(Math.min(...lands.map((l) => l.west)));
  const z0 = Math.floor(Math.min(...lands.map((l) => l.north)));
  const cols = Math.ceil(Math.max(...lands.map((l) => l.east)) - x0) / CELL;
  const rows = Math.ceil(Math.max(...lands.map((l) => l.south)) - z0) / CELL;
  const open = new Uint8Array(cols * rows);
  const hasPortal = layout.lands.some((l) => TUNNEL_PORTAL_LANDS.includes(l));
  const box = { west: x0, east: x0 + cols * CELL, north: z0, south: z0 + rows * CELL };
  const shores = shoreEdges(layout.lands).filter((e) =>
    e.axis === 'x' ? e.to + SEAWALL_WALK >= box.west && e.from - SEAWALL_WALK <= box.east && e.at + SEAWALL_WALK >= box.north && e.at - SEAWALL_WALK <= box.south : e.to + SEAWALL_WALK >= box.north && e.from - SEAWALL_WALK <= box.south && e.at + SEAWALL_WALK >= box.west && e.at - SEAWALL_WALK <= box.east,
  );
  const nearShore = (x: number, z: number) =>
    shores.some((e) => {
      const [along, across] = e.axis === 'x' ? [x, z] : [z, x];
      return along > e.from - SEAWALL_WALK && along < e.to + SEAWALL_WALK && Math.abs(across - e.at) < SEAWALL_WALK;
    });
  // Only what reaches the grid's box can touch a cell (the Strip's grid would otherwise test the whole city's roads).
  const [gx1, gz1] = [x0 + cols * CELL, z0 + rows * CELL];
  const reaches = (w: number, e: number, n: number, so: number, pad: number) => e + pad >= x0 && w - pad <= gx1 && so + pad >= z0 && n - pad <= gz1;
  // (Not the isle the Strip's blocks stand on, North Point's: its box takes in the whole Strip.)
  const others = layout.lands.filter((l) => !lands.includes(l) && !l.madeAt && reaches(l.west, l.east, l.north, l.south, 0));
  const streets = [...layout.roads, ...(layout.highways ?? [])].filter((r) => {
    const reach = r.width / 2 + layout.sidewalk + CUL_DE_SAC_RADIUS;
    return r.axis === 'ns' ? reaches(r.at, r.at, Math.min(r.from, r.to), Math.max(r.from, r.to), reach) : reaches(Math.min(r.from, r.to), Math.max(r.from, r.to), r.at, r.at, reach);
  });
  const blocks = layout.buildings.filter((b) => reaches(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2, 8));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = x0 + (i + 0.5) * CELL;
      const z = z0 + (j + 0.5) * CELL;
      if (!lands.some((l) => x > l.west && x < l.east && z > l.north && z < l.south)) continue;
      // Not where another land (a beach, a bridge, a dock, the quay) overlaps.
      if (others.some((l) => x > l.west && x < l.east && z > l.north && z < l.south)) continue;
      if (streets.some((r) => inRoadZone(r, x, z, layout.sidewalk))) continue;
      if (blocks.some((b) => Math.abs(x - b.x) < b.w / 2 + (PLAZA_APRON[b.id] ?? APRON) && Math.abs(z - b.z) < b.d / 2 + (PLAZA_APRON[b.id] ?? APRON))) continue;
      if (reserved.some((r) => inRect(r, x, z))) continue;
      if (nearShore(x, z)) continue;
      // The Mudshark Tunnel's mouth across the mainland's promenade is road (tunnel-view.ts), not lawn.
      if (hasPortal && tunnelUnder(x, z) !== undefined) continue;
      open[j * cols + i] = 1;
    }
  }
  // Drop slivers: a lawn needs at least 2 m of width both ways, so clear any cell without a 2x2 block of open cells round it.
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && open[j * cols + i] === 1;
  const keep = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!at(i, j)) continue;
      const square = (di: number, dj: number) => at(i + di, j) && at(i, j + dj) && at(i + di, j + dj);
      if (square(1, 1) || square(-1, 1) || square(1, -1) || square(-1, -1)) keep[j * cols + i] = 1;
    }
  }
  const grid = { x0, z0, cols, rows, open: keep };
  byGroup.set(group, grid);
  return grid;
}

/** The open cells merged into rectangles: runs along each row, stacked where the next row's run matches. */
export function lawnRects(layout: BlockLayout): Rect[] {
  return [...rectsOf(openGround(layout)), ...rectsOf(openGround(layout, 'strip'))];
}

function rectsOf({ x0, z0, cols, rows, open }: Grid): Rect[] {
  const rects: Rect[] = [];
  let live = new Map<string, { i0: number; i1: number; j0: number }>();
  for (let j = 0; j <= rows; j++) {
    const runs = new Map<string, { i0: number; i1: number; j0: number }>();
    if (j < rows) {
      for (let i = 0; i < cols; ) {
        if (!open[j * cols + i]) { i++; continue; }
        const i0 = i;
        while (i < cols && open[j * cols + i]) i++;
        const key = `${i0},${i}`;
        runs.set(key, { i0, i1: i, j0: live.get(key)?.j0 ?? j });
      }
    }
    for (const [key, r] of live) if (!runs.has(key)) rects.push([x0 + r.i0 * CELL, z0 + r.j0 * CELL, x0 + r.i1 * CELL, z0 + j * CELL]);
    live = runs;
  }
  return rects;
}

/**
 * Where the lawns meet paving: the outline of the open cells as straight segments [x0, z0, x1, z1], merged along each
 * row and column, with `out` the side the paving is on (for the edging strip).
 */
export function lawnEdges(layout: BlockLayout): { x0: number; z0: number; x1: number; z1: number }[] {
  return [...edgesOf(openGround(layout)), ...edgesOf(openGround(layout, 'strip'))];
}

function edgesOf(g: Grid): { x0: number; z0: number; x1: number; z1: number }[] {
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < g.cols && j < g.rows && g.open[j * g.cols + i] === 1;
  const out: { x0: number; z0: number; x1: number; z1: number }[] = [];
  // Horizontal edges: between row j-1 and j.
  for (let j = 0; j <= g.rows; j++) {
    for (let i = 0; i < g.cols; ) {
      if (at(i, j) === at(i, j - 1)) { i++; continue; }
      const above = at(i, j - 1);
      const i0 = i;
      while (i < g.cols && at(i, j) !== at(i, j - 1) && at(i, j - 1) === above) i++;
      out.push({ x0: g.x0 + i0 * CELL, z0: g.z0 + j * CELL, x1: g.x0 + i * CELL, z1: g.z0 + j * CELL });
    }
  }
  for (let i = 0; i <= g.cols; i++) {
    for (let j = 0; j < g.rows; ) {
      if (at(i, j) === at(i - 1, j)) { j++; continue; }
      const left = at(i - 1, j);
      const j0 = j;
      while (j < g.rows && at(i, j) !== at(i - 1, j) && at(i - 1, j) === left) j++;
      out.push({ x0: g.x0 + i * CELL, z0: g.z0 + j0 * CELL, x1: g.x0 + i * CELL, z1: g.z0 + j * CELL });
    }
  }
  return out;
}

/**
 * Palms for the lawns, on a loose grid inside every lawn big enough to hold one, and along the promenade 2 m in from
 * each seawall, clear of roads, buildings, reserved lots and the beaches. `spacing` widens on low tiers.
 */
export function groundPalmPoses(layout: BlockLayout, spacing = 14): { x: number; z: number; yaw: number; scale: number }[] {
  const rng = createRng(0x6a55);
  const out: { x: number; z: number; yaw: number; scale: number }[] = [];
  const clear = (x: number, z: number) =>
    ![...layout.roads, ...(layout.highways ?? [])].some((r) => inRoadZone(r, x, z, layout.sidewalk - 1)) &&
    !layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(z - b.z) < b.d / 2 + 2) &&
    !RESERVED.some((r) => inRect(r, x, z, 1)) &&
    !out.some((p) => Math.hypot(p.x - x, p.z - z) < spacing * 0.6);
  const push = (x: number, z: number) => {
    const yaw = rng.next() * Math.PI * 2;
    const scale = 1.05 + rng.next() * 0.4;
    if (clear(x, z)) out.push({ x, z, yaw, scale });
  };
  // The city's lawns (the Strip plants its own gardens: strip-grounds.ts).
  for (const [w, n, e, s] of rectsOf(openGround(layout))) {
    if (e - w < 5 || s - n < 5) continue;
    const nx = Math.max(1, Math.floor((e - w) / spacing));
    const nz = Math.max(1, Math.floor((s - n) / spacing));
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) push(w + ((a + 0.5) * (e - w)) / nx, n + ((b + 0.5) * (s - n)) / nz);
  }
  const lands = layout.lands.filter((l) => l.kind === 'land' && !l.zone && !DOCK_LANDS.includes(l) && l.name !== PALMA_QUAY.name && !BASE_LANDS.some((b) => b.name === l.name) && !AIRPORT_LANDS.includes(l));
  for (const e of shoreEdges(layout.lands)) {
    // Along this island's own seawalls only (not the beach, the quay or the docks).
    const inward = -e.out * 2;
    for (let t = e.from + spacing / 2; t < e.to - 2; t += spacing) {
      const [x, z] = e.axis === 'x' ? [t, e.at + inward] : [e.at + inward, t];
      if (!lands.some((l) => x > l.west + 1 && x < l.east - 1 && z > l.north + 1 && z < l.south - 1)) continue;
      if (layout.lands.some((l) => !lands.includes(l) && x > l.west - 2 && x < l.east + 2 && z > l.north - 2 && z < l.south + 2)) continue;
      push(x, z);
    }
  }
  return out;
}

/** Metres between the promenade's benches along a seawall (every other gap between the promenade palms at 14 m). */
export const PROMENADE_BENCH_SPACING = 28;
/** How far in from the seawall's face a promenade bench stands (m): its back to the walk, looking over the parapet. */
export const PROMENADE_BENCH_INSET = 1.5;

/**
 * Benches along the promenade, facing the water over the seawall: halfway between the promenade palms, on the same
 * lands and with the same clearances (roads, building aprons, reserved lots, other lands' edges). `yaw` turns the
 * street bench model, which faces +z at yaw 0 (checked in the game: a bench at yaw 0 has its seat on its +z side).
 */
export function promenadeBenchPoses(layout: BlockLayout): { x: number; z: number; yaw: number }[] {
  const out: { x: number; z: number; yaw: number }[] = [];
  const clear = (x: number, z: number) =>
    ![...layout.roads, ...(layout.highways ?? [])].some((r) => inRoadZone(r, x, z, layout.sidewalk)) &&
    !layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(z - b.z) < b.d / 2 + 2) &&
    !RESERVED.some((r) => inRect(r, x, z, 1));
  const lands = layout.lands.filter((l) => l.kind === 'land' && !l.zone && !DOCK_LANDS.includes(l) && l.name !== PALMA_QUAY.name && !BASE_LANDS.some((b) => b.name === l.name) && !AIRPORT_LANDS.includes(l));
  for (const e of shoreEdges(layout.lands)) {
    const inward = -e.out * PROMENADE_BENCH_INSET;
    // Facing out over the water: the model faces +z at yaw 0, so its facing (sin yaw, cos yaw) is the edge's normal.
    const [nx, nz] = e.axis === 'x' ? [0, e.out] : [e.out, 0];
    const yaw = Math.atan2(nx, nz);
    for (let t = e.from + PROMENADE_BENCH_SPACING / 2; t < e.to - 4; t += PROMENADE_BENCH_SPACING) {
      const [x, z] = e.axis === 'x' ? [t, e.at + inward] : [e.at + inward, t];
      if (!lands.some((l) => x > l.west + 2 && x < l.east - 2 && z > l.north + 1 && z < l.south - 1)) continue;
      if (layout.lands.some((l) => !lands.includes(l) && x > l.west - 3 && x < l.east + 3 && z > l.north - 3 && z < l.south + 3)) continue;
      if (clear(x, z)) out.push({ x, z, yaw });
    }
  }
  return out;
}
