import { createRng } from '../rng';
import { noise3 } from '../sea-arches';
import { WATER_LEVEL } from '../water';
// (A cycle: sunbreak.ts asks here for the sumps' dips. Nothing here touches it until the flooded level is first laid out.)
import { cayInland, cayNaturalHeight, PALM_CAY } from './cays';
import { sunbreakLayout } from './sunbreak';

/*
 * The Sunbreak Caves' flooded level: drowned passages and great caverns in the limestone under the labyrinth, for divers.
 *
 * Sumps drop from a few of the labyrinth's wading galleries: the floor dips into a funnel and then a shaft, full of sea
 * water, down to a network of tunnels 6 to 24 m under the sea's level. The tunnels join a handful of caverns far bigger
 * than any real key could hold (up to 30 m across and 15 m high, with flat silt floors), loop round, and branch into
 * dead ends. Two caverns have an air pocket trapped under a dome in their roof. Out of breath, a diver is carried along
 * the tunnels to the nearest air (a sump or a pocket), as in Blackwater Caves.
 *
 * Unlike the labyrinth's 2.5D plan, this level is a 3D graph (like Blackwater Caves): capsules along the edges and
 * flattened balls for the caverns and domes, their signed distances blended. It's always at least ROOF_GAP under the
 * labyrinth's floors (but in the shafts) and keeps well inside the key's coast, so the rock round it is never thin.
 * sunbreak.ts meshes it with the labyrinth, as one rock. Pure and seeded.
 */

/** A point on the flooded level's graph: centre (world), and the bore's radius there. */
export interface FloodNode {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** A cavern's lobe: a flattened ball (radii rx across, ry up), cut flat at `floor`. */
export interface FloodLobe {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  floor: number;
  /** The graph node at the cavern's middle. */
  node: number;
}

/** An air pocket under a dome in a cavern's roof: its water surface, and how far out from (x, z) it holds air. */
export interface FloodPocket {
  x: number;
  z: number;
  surface: number;
  radius: number;
  /** Top of the dome. */
  top: number;
  node: number;
}

/** A sump: where a labyrinth gallery's floor drops into the flooded level. */
export interface FloodSump {
  x: number;
  z: number;
  /** The gallery's floor round it, the funnel's lip. */
  lip: number;
  /** The funnel's rim radius, and the shaft's. */
  rim: number;
  shaft: number;
  /** The shaft's foot (world y) and graph nodes at its top and foot. */
  foot: number;
  top: number;
  footNode: number;
}

export interface SunbreakFloodLayout {
  nodes: readonly FloodNode[];
  edges: readonly (readonly [number, number])[];
  lobes: readonly FloodLobe[];
  pockets: readonly FloodPocket[];
  sumps: readonly FloodSump[];
  /** Graph nodes that are caverns' middles, and dead ends. */
  caverns: readonly number[];
  deadEnds: readonly number[];
}

/** The deepest the flooded level goes (world y): short of where the tank drains twice as fast (30 m). */
export const FLOOD_FLOOR = WATER_LEVEL - 27;
/** The highest its roof comes (but in the sumps' shafts): a couple of metres of rock under the labyrinth's floors. */
export const FLOOD_ROOF = WATER_LEVEL - 3.4;

const SEED = 0x5b13;
const CAVERNS = 5;
const BUCKET = 8;
/** How far past a bore's wall (m) anything wants the field (the mesh's shell plus the noise). */
const REACH = 5;
/** Bumps on the walls (m): the most the noise moves a wall. */
export const FLOOD_NOISE = 0.9;

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

const inland = (x: number, z: number): number => cayInland(PALM_CAY, x, z);

/** A primitive of the field: a capsule (an edge), a cavern's lobe or a pocket's dome. */
type Prim =
  | { kind: 0; ax: number; ay: number; az: number; bx: number; by: number; bz: number; ra: number; rb: number; len2: number }
  | { kind: 1; x: number; y: number; z: number; rx: number; ry: number; floor: number }
  | { kind: 2; x: number; y: number; z: number; rx: number; ry: number };

interface Built {
  layout: SunbreakFloodLayout;
  prims: Prim[];
  /** Per bucket: the primitives within reach, and the lowest and highest y they want. */
  buckets: ({ prims: number[]; y0: number; y1: number } | undefined)[];
  bnx: number;
  x0: number;
  z0: number;
  toAir: number[];
  nextToAir: number[];
  edgeLen: number[];
}

let built: Built | null = null;

function segDist3(px: number, py: number, pz: number, a: FloodNode, b: FloodNode): { d: number; t: number } {
  const [bx, by, bz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((px - a.x) * bx + (py - a.y) * by + (pz - a.z) * bz) / (bx * bx + by * by + bz * bz || 1)));
  return { d: Math.hypot(px - a.x - bx * t, py - a.y - by * t, pz - a.z - bz * t), t };
}

function layoutFlood(): Built {
  const rng = createRng(SEED);
  const maze = sunbreakLayout();
  const nodes: FloodNode[] = [];
  const edges: [number, number][] = [];
  const lobes: FloodLobe[] = [];
  const pockets: FloodPocket[] = [];
  const sumps: FloodSump[] = [];
  const caverns: number[] = [];
  const add = (n: FloodNode): number => nodes.push(n) - 1;
  const link = (a: number, b: number) => edges.push([a, b]);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rng.next();

  // Candidate places on a 4 m grid, well inside the coast and under the labyrinth's reach.
  const cands: { x: number; z: number; i: number }[] = [];
  for (let z = -458; z <= -176; z += 4) {
    for (let x = 1156; x <= 1360; x += 4) {
      const i = inland(x, z);
      if (i > 16) cands.push({ x, z, i });
    }
  }

  // The caverns: spread out as far from each other as they'll go, each as big as the rock round it allows.
  const centres: { x: number; z: number; rx: number }[] = [];
  for (let c = 0; c < CAVERNS && cands.length; c++) {
    let best = cands[0]!;
    let score = -Infinity;
    for (const p of cands) {
      const room = Math.min(15, p.i - 7, p.x - 1140 - 8, 1372 - 8 - p.x, p.z + 472 - 8, -160 - 8 - p.z);
      if (room < 9) continue;
      const apart = centres.length ? Math.min(...centres.map((q) => Math.hypot(p.x - q.x, p.z - q.z) - q.rx)) : 100;
      const s = Math.min(apart, 70) + room * 1.5 + rng.next() * 4;
      if (s > score) {
        score = s;
        best = p;
      }
    }
    const rx = Math.min(15, best.i - 7, best.x - 1140 - 8, 1372 - 8 - best.x, best.z + 472 - 8, -160 - 8 - best.z);
    if (rx < 9) break;
    if (centres.some((q) => Math.hypot(best.x - q.x, best.z - q.z) < q.rx + rx + 10)) break;
    centres.push({ x: best.x, z: best.z, rx });
  }
  for (const c of centres) {
    const ry = between(6.5, 8.5);
    const top = FLOOD_ROOF - between(0.2, 2.2);
    const y = top - ry;
    const floor = Math.max(FLOOD_FLOOR + 1, y - ry * between(0.45, 0.6));
    const n = add({ x: c.x, y: floor + 3, z: c.z, r: 3 });
    caverns.push(n);
    lobes.push({ x: c.x, y, z: c.z, rx: c.rx, ry, floor, node: n });
    // Two or three more lobes, so a cavern isn't a plain bowl: bays and alcoves round its sides, a lower roof here and there.
    const extra = 2 + rng.int(0, 2);
    for (let k = 0; k < extra; k++) {
      const a = rng.next() * Math.PI * 2;
      const off = c.rx * between(0.45, 0.75);
      const [lx, lz] = [c.x + Math.cos(a) * off, c.z + Math.sin(a) * off];
      const lrx = c.rx * between(0.45, 0.7);
      if (inland(lx, lz) < lrx + 6 || lx - lrx < 1146 || lx + lrx > 1366 || lz - lrx < -466 || lz + lrx > -166) continue;
      const lry = ry * between(0.55, 0.85);
      const ly = Math.min(FLOOD_ROOF - 0.4 - lry, y - between(0, 2.5));
      lobes.push({ x: lx, y: ly, z: lz, rx: lrx, ry: lry, floor: Math.max(floor + between(-0.6, 1.2), FLOOD_FLOOR + 1), node: n });
    }
  }

  // The tunnels between caverns: a tree joining them all by the shortest links, and one more link for a loop.
  const pairs: [number, number, number][] = [];
  for (let a = 0; a < centres.length; a++) for (let b = a + 1; b < centres.length; b++) pairs.push([a, b, Math.hypot(centres[a]!.x - centres[b]!.x, centres[a]!.z - centres[b]!.z)]);
  pairs.sort((p, q) => p[2] - q[2]);
  const group = centres.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  const joins: [number, number][] = [];
  let loops = 0;
  for (const [a, b] of pairs) {
    if (root(a) !== root(b)) {
      group[root(a)] = root(b);
      joins.push([a, b]);
    } else if (loops < 2) {
      loops++;
      joins.push([a, b]);
    }
  }
  /** A winding tunnel from node a to node b: a few jittered points between, each inside the coast with rock round it. */
  const tunnel = (a: number, b: number, rLo: number, rHi: number): number[] => {
    const [na, nb] = [nodes[a]!, nodes[b]!];
    const len = Math.hypot(nb.x - na.x, nb.z - na.z);
    const steps = Math.max(2, Math.round(len / 14));
    const [px, pz] = [-(nb.z - na.z) / (len || 1), (nb.x - na.x) / (len || 1)];
    const path = [a];
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const r = between(rLo, rHi);
      let placed = -1;
      for (let tries = 0; tries < 6 && placed < 0; tries++) {
        const side = (rng.next() - 0.5) * 2 * Math.min(10, len * 0.18) * (1 - tries / 6);
        const x = na.x + (nb.x - na.x) * t + px * side;
        const z = na.z + (nb.z - na.z) * t + pz * side;
        if (inland(x, z) < r + 8 && tries < 5) continue;
        const y = Math.min(FLOOD_ROOF - r - 0.3, Math.max(FLOOD_FLOOR + r + 0.5, na.y + (nb.y - na.y) * t + between(-4, 4)));
        placed = add({ x, y, z, r });
      }
      link(path[path.length - 1]!, placed);
      path.push(placed);
    }
    link(path[path.length - 1]!, b);
    path.push(b);
    return path;
  };
  const tunnelNodes: number[] = [];
  for (const [a, b] of joins) tunnelNodes.push(...tunnel(caverns[a]!, caverns[b]!, 1.7, 2.6).slice(1, -1));

  // Side passages that end blind (a small chamber at the end), off the tunnels.
  const deadEnds: number[] = [];
  for (let k = 0; k < 7 && tunnelNodes.length; k++) {
    const from = tunnelNodes[rng.int(0, tunnelNodes.length)]!;
    const f = nodes[from]!;
    for (let tries = 0; tries < 8; tries++) {
      const a = rng.next() * Math.PI * 2;
      const len = between(14, 26);
      const [x, z] = [f.x + Math.cos(a) * len, f.z + Math.sin(a) * len];
      const r = between(2.6, 3.6);
      if (inland(x, z) < r + 9) continue;
      const y = Math.min(FLOOD_ROOF - r - 0.4, Math.max(FLOOD_FLOOR + r + 0.5, f.y + between(-5, 4)));
      // Not into a cavern or another passage's way.
      if (lobes.some((l) => Math.hypot(x - l.x, z - l.z) < l.rx + r + 4)) continue;
      const end = add({ x, y, z, r });
      const mid = add({ x: (x + f.x) / 2 + between(-3, 3), y: (y + f.y) / 2 + between(-1.5, 1.5), z: (z + f.z) / 2 + between(-3, 3), r: between(1.6, 2.1) });
      link(from, mid);
      link(mid, end);
      deadEnds.push(end);
      break;
    }
  }

  // Air pockets under domes in two caverns' roofs.
  for (const c of caverns.slice(0, 2)) {
    const l = lobes.find((q) => q.node === c)!;
    const top = Math.min(FLOOD_ROOF, l.y + l.ry + 1.6);
    const ry = 2.4;
    const cy = top - ry;
    const rx = Math.min(6.5, l.rx * 0.5);
    lobes.push({ x: l.x, y: cy, z: l.z, rx, ry, floor: -Infinity, node: -1 - pockets.length });
    pockets.push({ x: l.x, z: l.z, surface: cy, radius: rx - 0.6, top, node: add({ x: l.x, y: cy, z: l.z, r: 2 }) });
    link(c, pockets[pockets.length - 1]!.node);
  }

  // The sumps: wading galleries of the labyrinth, spread out, away from where it opens to the sky, near the flooded level.
  // (Only blind alcoves, so a sump never cuts a dry way through the labyrinth.)
  const blind = new Set(maze.deadEnds);
  const wet = maze.nodes
    .map((n, i) => ({ n, i }))
    .filter(({ n, i }) => blind.has(i) && i !== maze.cacheNode && n.floor <= WATER_LEVEL - 0.4 && n.r >= 2.0 && inland(n.x, n.z) > 11)
    .filter(({ n }) => !maze.entrances.some((e) => Math.hypot(n.x - e.x, n.z - e.z) < e.cut + 8) && !maze.skylights.some((s) => Math.hypot(n.x - s.x, n.z - s.z) < s.r + 8));
  const chosen: { x: number; z: number; lip: number; r: number }[] = [];
  for (let k = 0; k < 4; k++) {
    let best: (typeof wet)[number] | undefined;
    let score = -Infinity;
    for (const w of wet) {
      const apart = chosen.length ? Math.min(...chosen.map((c) => Math.hypot(w.n.x - c.x, w.n.z - c.z))) : 80;
      if (apart < 30) continue;
      const near = Math.min(...nodes.map((q) => Math.hypot(w.n.x - q.x, w.n.z - q.z)));
      const s = Math.min(apart, 90) - near * 0.8 + rng.next() * 6;
      if (s > score) {
        score = s;
        best = w;
      }
    }
    if (!best) break;
    chosen.push({ x: best.n.x, z: best.n.z, lip: best.n.floor, r: best.n.r });
  }
  for (const c of chosen) {
    const shaft = 1.7;
    const foot = WATER_LEVEL - 7.5;
    const top = add({ x: c.x, y: WATER_LEVEL - 1.0, z: c.z, r: shaft });
    const footNode = add({ x: c.x, y: foot, z: c.z, r: shaft + 0.2 });
    link(top, footNode);
    // On to the nearest of the tunnels (or a cavern).
    let near = -1;
    let d = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const q = nodes[i]!;
      if (i === top || i === footNode || pockets.some((p) => p.node === i) || q.y > FLOOD_ROOF - 1) continue;
      const dd = Math.hypot(q.x - c.x, q.z - c.z, (q.y - foot) * 0.5);
      if (dd < d) {
        d = dd;
        near = i;
      }
    }
    if (near >= 0) tunnel(footNode, near, 1.6, 2.1);
    sumps.push({ x: c.x, z: c.z, lip: c.lip, rim: Math.min(3.4, c.r + 0.6), shaft, foot, top: WATER_LEVEL - 1.0, footNode });
  }

  // The field's primitives, and buckets over the plan for quick lookups.
  const prims: Prim[] = [];
  for (const [a, b] of edges) {
    const [na, nb] = [nodes[a]!, nodes[b]!];
    prims.push({ kind: 0, ax: na.x, ay: na.y, az: na.z, bx: nb.x, by: nb.y, bz: nb.z, ra: na.r, rb: nb.r, len2: (nb.x - na.x) ** 2 + (nb.y - na.y) ** 2 + (nb.z - na.z) ** 2 });
  }
  for (const l of lobes) {
    if (l.node >= 0) prims.push({ kind: 1, x: l.x, y: l.y, z: l.z, rx: l.rx, ry: l.ry, floor: l.floor });
    else prims.push({ kind: 2, x: l.x, y: l.y, z: l.z, rx: l.rx, ry: l.ry });
  }
  const [x0, z0, x1, z1] = [1140, -472, 1372, -160];
  const bnx = Math.ceil((x1 - x0) / BUCKET);
  const bnz = Math.ceil((z1 - z0) / BUCKET);
  const buckets: Built['buckets'] = new Array(bnx * bnz);
  prims.forEach((p, i) => {
    const [px0, px1, pz0, pz1, py0, py1] =
      p.kind === 0
        ? [Math.min(p.ax, p.bx) - Math.max(p.ra, p.rb), Math.max(p.ax, p.bx) + Math.max(p.ra, p.rb), Math.min(p.az, p.bz) - Math.max(p.ra, p.rb), Math.max(p.az, p.bz) + Math.max(p.ra, p.rb), Math.min(p.ay, p.by) - Math.max(p.ra, p.rb), Math.max(p.ay, p.by) + Math.max(p.ra, p.rb)]
        : [p.x - p.rx, p.x + p.rx, p.z - p.rx, p.z + p.rx, p.kind === 1 ? Math.max(p.floor, p.y - p.ry) : p.y - p.ry, p.y + p.ry];
    for (let bk = Math.max(0, Math.floor((pz0 - REACH - z0) / BUCKET)); bk <= Math.min(bnz - 1, Math.floor((pz1 + REACH - z0) / BUCKET)); bk++) {
      for (let bi = Math.max(0, Math.floor((px0 - REACH - x0) / BUCKET)); bi <= Math.min(bnx - 1, Math.floor((px1 + REACH - x0) / BUCKET)); bi++) {
        const k = bk * bnx + bi;
        const b = (buckets[k] ??= { prims: [], y0: Infinity, y1: -Infinity });
        b.prims.push(i);
        b.y0 = Math.min(b.y0, py0 - REACH);
        b.y1 = Math.max(b.y1, py1 + REACH);
      }
    }
  });

  // Along the graph to air (the sumps' tops and the pockets): for carrying a diver out of breath.
  const edgeLen = edges.map(([a, b]) => Math.hypot(nodes[a]!.x - nodes[b]!.x, nodes[a]!.y - nodes[b]!.y, nodes[a]!.z - nodes[b]!.z));
  const toAir = nodes.map(() => Infinity);
  for (const s of sumps) toAir[s.footNode - 1] = 0;
  for (const p of pockets) toAir[p.node] = 0;
  for (let it = 0; it < nodes.length; it++) {
    let changed = false;
    edges.forEach(([a, b], e) => {
      if (toAir[a]! + edgeLen[e]! < toAir[b]!) {
        toAir[b] = toAir[a]! + edgeLen[e]!;
        changed = true;
      }
      if (toAir[b]! + edgeLen[e]! < toAir[a]!) {
        toAir[a] = toAir[b]! + edgeLen[e]!;
        changed = true;
      }
    });
    if (!changed) break;
  }
  const nextToAir = nodes.map((_, n) => {
    let best = n;
    let cost = Infinity;
    edges.forEach(([a, b], e) => {
      const other = a === n ? b : b === n ? a : -1;
      if (other >= 0 && edgeLen[e]! + toAir[other]! < cost) {
        cost = edgeLen[e]! + toAir[other]!;
        best = other;
      }
    });
    return best;
  });
  return { layout: { nodes, edges, lobes, pockets, sumps, caverns, deadEnds }, prims, buckets, bnx, x0, z0, toAir, nextToAir, edgeLen };
}

function flood(): Built {
  return (built ??= layoutFlood());
}

/** The flooded level's layout: graph, caverns, pockets and sumps. */
export function sunbreakFlood(): SunbreakFloodLayout {
  return flood().layout;
}

function bucketAt(x: number, z: number): Built['buckets'][number] {
  const f = flood();
  const bi = Math.floor((x - f.x0) / BUCKET);
  const bk = Math.floor((z - f.z0) / BUCKET);
  if (bi < 0 || bk < 0 || bi >= f.bnx || bk * f.bnx >= f.buckets.length) return undefined;
  return f.buckets[bk * f.bnx + bi];
}

/** Whether (x, z) is anywhere over the flooded level (within `pad` m of a bucket that holds it; quick rejection). */
export function nearSunbreakFlood(x: number, z: number, pad = 0): boolean {
  if (x < 1140 - pad || x > 1372 + pad || z < -472 - pad || z > -160 + pad) return false;
  if (pad <= 0) return bucketAt(x, z) !== undefined;
  for (const [dx, dz] of [[0, 0], [-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]] as const) if (bucketAt(x + dx, z + dz)) return true;
  return false;
}

/** The heights (world y) over (x, z) the flooded level's field is wanted between, or undefined where it isn't there. */
export function sunbreakFloodRange(x: number, z: number): { y0: number; y1: number } | undefined {
  return bucketAt(x, z);
}

/** Distance from (x, y, z) to the bores without the walls' noise (within FLOOD_NOISE of the true one). */
function rough(list: readonly number[], prims: readonly Prim[], x: number, y: number, z: number, k: number): number {
  let best = Infinity;
  for (const i of list) {
    const p = prims[i]!;
    let d: number;
    if (p.kind === 0) {
      const [bx, by, bz] = [p.bx - p.ax, p.by - p.ay, p.bz - p.az];
      const t = Math.min(1, Math.max(0, ((x - p.ax) * bx + (y - p.ay) * by + (z - p.az) * bz) / (p.len2 || 1)));
      d = Math.hypot(x - p.ax - bx * t, y - p.ay - by * t, z - p.az - bz * t) - (p.ra + (p.rb - p.ra) * t);
    } else {
      const q = Math.hypot((x - p.x) / p.rx, (y - p.y) / p.ry, (z - p.z) / p.rx);
      d = (q - 1) * Math.min(p.rx, p.ry);
      if (p.kind === 1) d = Math.max(d, p.floor - y);
    }
    best = k > 0 ? smin(best, d, k) : Math.min(best, d);
  }
  return best;
}

/**
 * The flooded level's water at (x, y, z): signed distance (m, roughly) to the nearest wall, negative inside the
 * tunnels, caverns and domes. Infinity away from them.
 */
export function sunbreakFloodBore(x: number, y: number, z: number): number {
  const b = bucketAt(x, z);
  if (!b || y < b.y0 || y > b.y1) return Infinity;
  const f = flood();
  const d = rough(b.prims, f.prims, x, y, z, 1.4);
  if (d > REACH + FLOOD_NOISE) return d;
  // Knobbly walls, bigger rock in the caverns.
  return d + noise3(x * 0.16, y * 0.2, z * 0.16, SEED + 1) * 0.55 + noise3(x * 0.5, y * 0.5, z * 0.5, SEED + 2) * 0.32;
}

/** The noise-free distance (for skipping samples far from any wall): within FLOOD_NOISE of sunbreakFloodBore. */
export function sunbreakFloodRough(x: number, y: number, z: number): number {
  const b = bucketAt(x, z);
  if (!b || y < b.y0 || y > b.y1) return Infinity;
  return rough(b.prims, flood().prims, x, y, z, 1.4);
}

/** Whether a point is in the flooded level's water (or within `pad` of its wall). */
export function inSunbreakFlood(x: number, y: number, z: number, pad = 0.4): boolean {
  if (y > WATER_LEVEL + 1 || !nearSunbreakFlood(x, z)) return false;
  return sunbreakFloodBore(x, y, z) < pad;
}

/** The air pocket whose column (x, y, z) is in, if any (under its dome, down to the cavern's floor). */
export function sunbreakFloodPocketAt(x: number, y: number, z: number): FloodPocket | undefined {
  if (!nearSunbreakFlood(x, z)) return undefined;
  for (const p of flood().layout.pockets) {
    if (Math.hypot(x - p.x, z - p.z) > p.radius) continue;
    if (y > FLOOD_FLOOR - 1 && y < p.top) return p;
  }
  return undefined;
}

/** The edge nearest (x, y, z), and how far along it. */
function nearestEdge(x: number, y: number, z: number): { e: number; t: number } {
  const f = flood();
  let best = { e: 0, t: 0 };
  let d = Infinity;
  f.layout.edges.forEach(([a, b], e) => {
    const s = segDist3(x, y, z, f.layout.nodes[a]!, f.layout.nodes[b]!);
    if (s.d < d) {
      d = s.d;
      best = { e, t: s.t };
    }
  });
  return best;
}

/** Where a diver out of breath in the flooded level is carried next: the node on the shortest way to air. */
export function sunbreakFloodCarry(x: number, y: number, z: number): FloodNode {
  const f = flood();
  const { e, t } = nearestEdge(x, y, z);
  const [a, b] = f.layout.edges[e]!;
  const len = f.edgeLen[e]!;
  const n = t * len + f.toAir[a]! <= (1 - t) * len + f.toAir[b]! ? a : b;
  const target = f.layout.nodes[n]!;
  if (f.toAir[n]! > 0 && Math.hypot(target.x - x, target.y - y, target.z - z) < 0.6) return f.layout.nodes[f.nextToAir[n]!]!;
  // At a sump's top already: straight up to the surface.
  return target;
}

/**
 * How dark it is in the flooded level at (x, y, z): black down in it, fading in over a sump's top few metres (looking
 * down a sump from the dry gallery, or just under its surface, the gallery's own light still reaches).
 */
export function sunbreakFloodDark(x: number, y: number, z: number): number {
  if (!inSunbreakFlood(x, y, z, 1.5)) return 0;
  const d = WATER_LEVEL - y;
  return 0.7 * smooth(0.2, 2.5, d) + 0.3 * smooth(2.5, 6, d);
}

/**
 * A sump's funnel and shaft at (x, z): the floor's height there (the gallery's floor dips into a funnel, then drops
 * sheer into the shaft), or Infinity away from every sump.
 */
export function sunbreakSumpDip(x: number, z: number): number {
  for (const s of flood().layout.sumps) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d >= s.rim) continue;
    // A gentle funnel (a walker wades down it until they swim), then the shaft's walls.
    const funnel = s.lip - (s.rim - d) * 0.6;
    const drop = s.shaft + 0.25;
    return d > drop ? funnel : Math.min(funnel, s.lip - (s.rim - drop) * 0.6 - (drop - d) * 6);
  }
  return Infinity;
}

/** Whether (x, z) is over a sump's shaft (walkers that drop in there swim). */
export function inSunbreakSump(x: number, z: number): boolean {
  return flood().layout.sumps.some((s) => Math.hypot(x - s.x, z - s.z) < s.rim);
}

/** Exported for tests: the ground a sump sits in. */
export const sunbreakFloodGround = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/** Whether any of the flooded level's field lies over the square x0..x1, z0..z1 (pad m round it). */
export function sunbreakFloodOver(x0: number, z0: number, x1: number, z1: number, pad = 0): boolean {
  for (let z = z0 - pad; z <= z1 + pad + BUCKET - 1e-6; z += BUCKET / 2) {
    for (let x = x0 - pad; x <= x1 + pad + BUCKET - 1e-6; x += BUCKET / 2) if (bucketAt(Math.min(x, x1 + pad), Math.min(z, z1 + pad))) return true;
  }
  return false;
}
