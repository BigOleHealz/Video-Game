/**
 * Miami's waterfront edges (#1341): what every metre of shoreline is (seawall, bulkhead, quay, riprap, beach, natural,
 * mangrove, breakwater, or a bridge pier's footprint) and how high a wall's crest stands, plus the piers, groynes,
 * breakwaters, docks, berths and marinas off it. Built offline by tools/miami/py/waterfront.py into
 * assets/miami/waterfront.json (packet-local metres: x east, z south, origin Ocean Drive and 5th Street).
 *
 * Heights are metres NAVD88, never game y: a reader converts with `navd88ToGameY` (frame.ts). A null crest means no wall
 * top (crestBasis 'none': riprap, beach, natural, mangrove, breakwater, bridge-pier). Every estimate is flagged by its
 * basis and listed in docs/miami/approximations.md; #1343's survey replaces crests in place (same edge ids).
 *
 * Pure lookups over the parsed table; nothing here loads it. Readers to come: the river quays and Brickell/Downtown
 * land (#1219, #1465, #1466), Bayfront Park (#1468), the island marinas and boats (#1491, #1510, #1511), PortMiami's
 * wharves (#1495), the beach dressing (#1446) and the boat landing checks (#1344). When one of them wires it into the
 * game, the table ships through `pnpm assets` (tools/assets/src/miami/registry.ts).
 */
import { miamiCellKey, miamiCellOf } from './grid';

export type MiamiWaterfrontType =
  | 'seawall'
  | 'bulkhead'
  | 'quay'
  | 'riprap'
  | 'beach'
  | 'natural'
  | 'mangrove'
  | 'breakwater'
  | 'bridge-pier';

/** Where an edge's type comes from: a typed Codex reach, an OSM feature, a 2023 orthophoto trace, or a rule. */
export type MiamiWaterfrontTypeBasis = 'codex-survey' | 'osm-mapped' | 'ortho-interpreted' | 'estimated';

/** measured: a LiDAR cap or edge-top measurement; estimated: a proxy or rule (crestSource says which); none: no wall top. */
export type MiamiCrestBasis = 'measured' | 'estimated' | 'dem-ground-control' | 'none';

/** The types whose top is a built crest (the rest have crestNavd88 null). */
export const MIAMI_HARD_EDGES: readonly MiamiWaterfrontType[] = ['seawall', 'bulkhead', 'quay'];

export interface MiamiPromenade {
  readonly name: string;
  readonly kind: 'baywalk' | 'riverwalk';
  /** The OSM way (`w<id>`). */
  readonly osm: string | null;
  readonly surface: string | null;
  /** Only the published Riverwalk width (25 m) is known; null elsewhere. */
  readonly widthM: number | null;
  readonly widthBasis: string | null;
}

export interface MiamiWaterfrontEdge {
  readonly id: string;
  /** The CUSP ring (shoreline.json item id) this edge runs along; null for a Codex reach off the CUSP shore. */
  readonly shorelineId: string | null;
  /** The CUSP land's name (Brickell Key, Miami Beach, ...), null for unnamed islets. */
  readonly place: string | null;
  /** The seawalls.json area of a Codex reach. */
  readonly area: string | null;
  /** Packet-local metres, in the CUSP ring's order. */
  readonly points: readonly (readonly [number, number])[];
  readonly lengthM: number;
  readonly type: MiamiWaterfrontType;
  readonly typeBasis: MiamiWaterfrontTypeBasis;
  /** The record that typed it: a seawalls.json segment id, a port berth id, an OSM way; null for a rule. */
  readonly source: string | null;
  readonly crestNavd88: number | null;
  readonly crestBasis: MiamiCrestBasis;
  /** `seawalls:<id>`, `control:<ids>`, `h2-edge-top-control`, `port:<id>`, `nearest-control:<id>`, `ground-control:<name>`, `rule:...`. */
  readonly crestSource: string | null;
  readonly crestUncertaintyM: number | null;
  readonly faceMaterial: string | null;
  readonly capMaterial: string | null;
  readonly railing: string | null;
  readonly promenade: MiamiPromenade | null;
  readonly confidence: 'high' | 'med' | 'low';
  readonly notes: string | null;
}

export interface MiamiWaterfrontStructure {
  readonly id: string;
  readonly kind: 'pier' | 'groyne' | 'breakwater' | 'dock' | 'berth' | 'crane-quay' | 'marina';
  readonly place: string | null;
  readonly name: string | null;
  /** A line (piers, breakwaters, berths), or one point (a marina known only by position). */
  readonly points?: readonly (readonly [number, number])[];
  /** A polygon (pier decks, marina basins), no closing point. */
  readonly outline?: readonly (readonly [number, number])[];
  readonly deckNavd88: number | null;
  readonly deckBasis: 'estimated' | 'open';
  readonly osm: string | null;
  readonly typeBasis: MiamiWaterfrontTypeBasis;
  readonly confidence: string;
  readonly notes: string | null;
  /** water/marinas.json ids this marina outline carries. */
  readonly register?: readonly string[];
}

export interface MiamiWaterfrontTable {
  readonly meta: Readonly<Record<string, unknown>>;
  readonly edges: readonly MiamiWaterfrontEdge[];
  readonly structures: readonly MiamiWaterfrontStructure[];
}

/** The nearest edge to a point: the edge, how far, the foot of the perpendicular and its fraction `t` along the edge. */
export interface MiamiEdgeHit {
  readonly edge: MiamiWaterfrontEdge;
  readonly distance: number;
  readonly x: number;
  readonly z: number;
  readonly t: number;
}

/** Indexes a table's edges on the 64 m Miami cell grid (packet-local cells) once, for repeated `edgeAt` calls. */
export class MiamiWaterfrontIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly byId = new Map<string, number>();
  /** Cumulative length at each vertex, per edge. */
  private readonly along: Float64Array[] = [];

  constructor(readonly table: MiamiWaterfrontTable) {
    table.edges.forEach((e, k) => {
      this.byId.set(e.id, k);
      const acc = new Float64Array(e.points.length);
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      e.points.forEach(([x, z], i) => {
        if (i > 0) acc[i] = acc[i - 1]! + Math.hypot(x - e.points[i - 1]![0], z - e.points[i - 1]![1]);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      });
      this.along.push(acc);
      const lo = miamiCellOf(minX, minZ);
      const hi = miamiCellOf(maxX, maxZ);
      for (let cx = lo.cx; cx <= hi.cx; cx++) {
        for (let cz = lo.cz; cz <= hi.cz; cz++) {
          const key = miamiCellKey(cx, cz);
          const list = this.cells.get(key);
          if (list) list.push(k);
          else this.cells.set(key, [k]);
        }
      }
    });
  }

  /** The edge with this id, or undefined. */
  edge(id: string): MiamiWaterfrontEdge | undefined {
    const k = this.byId.get(id);
    return k === undefined ? undefined : this.table.edges[k];
  }

  /**
   * The nearest typed edge within `radius` metres of packet-local (x, z), or null. Ties go to the edge listed first, so
   * the answer depends only on the table and the point.
   */
  edgeAt(x: number, z: number, radius: number): MiamiEdgeHit | null {
    let best: MiamiEdgeHit | null = null;
    let bestK = Infinity;
    const seen = new Set<number>();
    const lo = miamiCellOf(x - radius, z - radius);
    const hi = miamiCellOf(x + radius, z + radius);
    for (let cx = lo.cx; cx <= hi.cx; cx++) {
      for (let cz = lo.cz; cz <= hi.cz; cz++) {
        for (const k of this.cells.get(miamiCellKey(cx, cz)) ?? []) {
          if (seen.has(k)) continue;
          seen.add(k);
          const hit = this.nearestOn(k, x, z);
          if (hit.distance > radius) continue;
          if (!best || hit.distance < best.distance || (hit.distance === best.distance && k < bestK)) {
            best = hit;
            bestK = k;
          }
        }
      }
    }
    return best;
  }

  /**
   * An edge's crest in metres NAVD88 at fraction `t` (0..1, clamped) along it, or null where it has none. The crest is
   * one value per edge today (a survey that measures a profile can vary it along the edge without changing callers).
   * Unknown ids give null. Game y: `navd88ToGameY(crest)`.
   */
  crestYAt(edgeId: string, t: number): number | null {
    const e = this.edge(edgeId);
    if (!e || !Number.isFinite(t)) return null;
    return e.crestNavd88;
  }

  private nearestOn(k: number, x: number, z: number): MiamiEdgeHit {
    const e = this.table.edges[k]!;
    const acc = this.along[k]!;
    const total = acc[acc.length - 1]!;
    let best = { d2: Infinity, x: 0, z: 0, s: 0 };
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1]!;
      const [bx, bz] = e.points[i]!;
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
      const px = ax + u * dx;
      const pz = az + u * dz;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < best.d2) best = { d2, x: px, z: pz, s: acc[i - 1]! + u * Math.sqrt(len2) };
    }
    return { edge: e, distance: Math.sqrt(best.d2), x: best.x, z: best.z, t: total > 0 ? best.s / total : 0 };
  }
}

/** One-off lookup (builds the index each call; keep a MiamiWaterfrontIndex for many). */
export function edgeAt(table: MiamiWaterfrontTable, x: number, z: number, radius: number): MiamiEdgeHit | null {
  return new MiamiWaterfrontIndex(table).edgeAt(x, z, radius);
}

/** One-off crest lookup: metres NAVD88 or null (see MiamiWaterfrontIndex.crestYAt). */
export function crestYAt(table: MiamiWaterfrontTable, edgeId: string, t: number): number | null {
  const e = table.edges.find((q) => q.id === edgeId);
  if (!e || !Number.isFinite(t)) return null;
  return e.crestNavd88;
}
