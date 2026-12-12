import { createRng } from '../../rng';
import type { MiamiBlockout } from './blockout';
import { MiamiFurnitureIndex, type MiamiCompassSide, type MiamiFurnitureSection, type MiamiStreetFurnitureTable } from './furniture';
import { miamiToWorld } from './frame';
import { tileAt, tileKey } from './grid';

/**
 * Real Miami's small street furniture (#1442, docs/MIAMI-ISLAND.md MI7, AUD-13): the mapped bus stops and shelters where
 * OpenStreetMap has them, and benches, litter bins, newspaper boxes, bike racks, parking pay stations and meters and fire
 * hydrants by class defaults along every drawn street. One pure placement (`miamiFurniturePoses`) over the street
 * centrelines (assets/miami/streets.json), the street furniture table (#1340: the 114 stops, the design sections and
 * Ocean Drive's controls) and the blockout (what is drawn as road, the footprints, the districts).
 * tools/miami/src/street-furniture.ts runs it offline into assets/miami/street-furniture-poses.json (packet-local), which
 * `pnpm assets` ships as the table `miami/furniture`: the client's Miami view draws it (miami/furniture-view.ts) and the
 * server's Miami zone makes the solid items colliders from the same records (furniture-physics.ts). A test re-runs it
 * and compares, so the shipped items are always this function's output.
 *
 * The owner's word: class defaults are fine, it needn't be perfect, but mapped things sit where they are. Every spacing
 * and dimension here is an estimate (docs/miami/approximations.md, "Small street furniture").
 */

/** Kinds, in the table's enum order. */
export const MIAMI_FURNITURE_KINDS = ['bus-shelter', 'bus-stop-sign', 'bench', 'bin', 'newspaper-box', 'bike-rack', 'pay-station', 'parking-meter', 'hydrant'] as const;
export type MiamiFurnitureKind = (typeof MIAMI_FURNITURE_KINDS)[number];

/** A solid item's collider, in its own frame (local -z toward the street, feet at y 0). */
export type MiamiFurnitureSolid =
  | { readonly type: 'cylinder'; readonly radius: number; readonly height: number }
  /** Boxes: centre x, y, z and half sizes, six numbers each. */
  | { readonly type: 'boxes'; readonly boxes: readonly (readonly [number, number, number, number, number, number])[] };

export interface MiamiFurnitureSpec {
  /** Plan half extents along the kerb (local x) and across it (local z), m. */
  readonly halfX: number;
  readonly halfZ: number;
  readonly height: number;
  /** A default item's centre stands this far back from the kerb (m): the 0.6 to 1.2 m furniture band. */
  readonly setback: number;
  /** Its collider on the server and in prediction, or null (walk-through: a flagged approximation). */
  readonly solid: MiamiFurnitureSolid | null;
}

/** The bus shelter as built (4.6 x 1.5 m, 2.7 m high: the ticket's), its parts in its own frame (local -z the open front). */
export const MIAMI_SHELTER = {
  length: 4.6,
  depth: 1.5,
  height: 2.7,
  /** The roof slab's underside. */
  roofY: 2.52,
  /** The glass back's plane (local z) and thickness. */
  backZ: 0.68,
  /** The ad panel at the +x end: its centre x, thickness, depth (from the back) and top. */
  ad: { x: 2.2, thick: 0.16, depth: 1.25, top: 2.3 },
} as const;

/** The specs (estimates: docs/miami/approximations.md). Reused models: bench, bin, hydrant, parking-meter (props/street). */
export const MIAMI_FURNITURE_SPECS: Readonly<Record<MiamiFurnitureKind, MiamiFurnitureSpec>> = {
  'bus-shelter': {
    halfX: MIAMI_SHELTER.length / 2,
    halfZ: MIAMI_SHELTER.depth / 2,
    height: MIAMI_SHELTER.height,
    setback: 1.2,
    // Walk-in: the glass back, the ad panel and the roof are solid; the open front and the far end are not.
    solid: {
      type: 'boxes',
      boxes: [
        [0, 1.25, MIAMI_SHELTER.backZ, 2.3, 1.25, 0.06],
        [MIAMI_SHELTER.ad.x, MIAMI_SHELTER.ad.top / 2, MIAMI_SHELTER.backZ - MIAMI_SHELTER.ad.depth / 2, MIAMI_SHELTER.ad.thick / 2, MIAMI_SHELTER.ad.top / 2, MIAMI_SHELTER.ad.depth / 2],
        [0, (MIAMI_SHELTER.roofY + MIAMI_SHELTER.height) / 2, 0, 2.3, (MIAMI_SHELTER.height - MIAMI_SHELTER.roofY) / 2, 0.75],
      ],
    },
  },
  'bus-stop-sign': { halfX: 0.25, halfZ: 0.06, height: 3.0, setback: 0.6, solid: { type: 'cylinder', radius: 0.06, height: 3.0 } },
  bench: { halfX: 0.6, halfZ: 0.26, height: 0.9, setback: 0.95, solid: null },
  bin: { halfX: 0.4, halfZ: 0.29, height: 0.91, setback: 0.9, solid: null },
  'newspaper-box': { halfX: 0.25, halfZ: 0.23, height: 1.05, setback: 0.9, solid: null },
  'bike-rack': { halfX: 0.9, halfZ: 0.05, height: 0.9, setback: 0.9, solid: null },
  'pay-station': { halfX: 0.2, halfZ: 0.17, height: 1.6, setback: 0.75, solid: { type: 'cylinder', radius: 0.22, height: 1.6 } },
  'parking-meter': { halfX: 0.11, halfZ: 0.11, height: 1.45, setback: 0.6, solid: { type: 'cylinder', radius: 0.1, height: 1.45 } },
  hydrant: { halfX: 0.16, halfZ: 0.16, height: 0.8, setback: 0.75, solid: { type: 'cylinder', radius: 0.16, height: 0.8 } },
};

/** Class-default spacings (m; AUD-13, the ticket's, estimates). */
export const MIAMI_FURNITURE_SPACING = {
  /** Commercial frontage: a bin, a bench and a bike rack every this along each side. */
  commercialBin: 40,
  commercialBench: 60,
  bikeRack: 80,
  /** Residential: a bin every this, alternating sides. */
  residentialBin: 80,
  /** Hydrants every this on drivable streets, alternating sides, and one within `hydrantJunction` of every junction. */
  hydrant: 90,
  hydrantJunction: 15,
  /** Meters: one a parking bay (Brickell and Downtown commercial streets; off: MIAMI_SINGLE_SPACE_METERS). */
  meter: 6.7,
} as const;

/**
 * Single-space parking meters (the ticket's "meters every 6.7 m on Brickell and Downtown commercial streets"). Off: the
 * Miami Parking Authority took out nearly all of its single-space meters by 2018 for pay-by-phone and multi-space pay
 * stations, and Miami Beach uses pay stations too, so those block faces get one pay station a side like Miami Beach's
 * (an owner question: docs/miami/approximations.md). True brings the meters back (model and kit unchanged).
 */
export const MIAMI_SINGLE_SPACE_METERS: boolean = false;

/**
 * The least distance between two items of a kind (m, centre to centre), so split OSM junctions and the two one-way
 * centrelines of a divided road don't double them up. A stop's bench and a shelter's count as benches.
 */
export const MIAMI_FURNITURE_MIN_GAP: Readonly<Partial<Record<MiamiFurnitureKind, number>>> = {
  bin: 15,
  bench: 20,
  'pay-station': 25,
  'bike-rack': 60,
};
/** Newspaper boxes: a row at about one commercial junction in this many (seeded), never two rows' junctions within NEWS_ROW_GAP m. */
export const MIAMI_NEWS_ROW_EVERY = 4;
export const MIAMI_NEWS_ROW_GAP = 40;
/** Junction connectors closer than this (m) are one junction (a divided road's crossing is two to four connectors). */
export const MIAMI_JUNCTION_MERGE = 24;

/** The 1.5 x 2.4 m boarding area kept clear at the kerb by every stop (along the kerb, then deep from it). */
export const MIAMI_BOARDING = { along: 2.4, deep: 1.5 } as const;
/** No item within this of a crosswalk's landing or a driveway's mouth (m, to the item's outline). */
export const MIAMI_FURNITURE_LANDING_CLEAR = 3;
/** No item within this of a lamp, a signal pole or a tree pit (m, to the item's outline). */
export const MIAMI_FURNITURE_POLE_CLEAR = 1.5;
/** A sign-post stop gets a bench where its sidewalk is at least this wide (m). */
export const MIAMI_STOP_BENCH_WIDTH = 2.5;
/** A default item leaves at least this much sidewalk clear behind it (m), or isn't placed (hydrants need less). */
const CLEAR_PATH = 1.2;
const HYDRANT_CLEAR_PATH = 0.5;
/** Two items' outlines never come closer than this (m), except a row of newspaper boxes. */
const ITEM_GAP = 0.4;
/** A default item's outline stays this far off a drawn carriageway (m). */
const CARRIAGEWAY_MARGIN = 0.1;
/**
 * Medians and traffic islands get nothing: a carriageway within an item's clear path behind it, or a carriageway running
 * along the kerb (within PARALLEL_DOT of its direction) within MEDIAN_PROBE m behind it before any building, rejects it.
 */
const MEDIAN_PROBE = 12;
const PARALLEL_DOT = 0.7;
/** A mapped stop whose outline crosses the drawn carriageway is pushed back from the street at most this far (m). */
export const MIAMI_STOP_NUDGE_MAX = 1.5;
/** Sampling step along a street (m). */
const STEP = 1;
/** A run of drawn street shorter than this gets no line items (m). */
const MIN_RUN = 4;
/** Newspaper boxes in a row stand this far apart (m, centre to centre). */
const NEWS_PITCH = 0.56;

/** Newspaper box colours (sRGB), by the record's variant. Plain liveries: no title or brand is printed on them. */
export const MIAMI_NEWS_COLOURS = [0x2f5fa8, 0xc7352c, 0xe8c547, 0x2e7d4f, 0xf2efe6, 0x2b2b2b] as const;

/** Street classes cars drive that get hydrants and the kerb items (no sidewalks along motorways, trunks or service lanes). */
export const MIAMI_FURNISHED_DRIVABLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'unknown', 'living_street']);
/** Classes with commercial frontage while #1356's ground-floor uses haven't landed (the ticket's fallback). */
export const MIAMI_COMMERCIAL_CLASSES = new Set(['primary', 'secondary', 'tertiary', 'pedestrian']);
/** Classes assumed to have kerb parking while #1450's flags haven't landed (an estimate: not the arterials). */
export const MIAMI_KERB_PARKING_CLASSES = new Set(['secondary', 'tertiary', 'residential', 'unclassified']);
/** Classes whose connectors count as junction arms (driveways don't). */
const JUNCTION_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'unknown', 'service', 'living_street', 'pedestrian']);

/** A park side's kinds (Ocean Drive's park side, and footpaths with no buildings along them). */
const PARK_KINDS: ReadonlySet<MiamiFurnitureKind> = new Set<MiamiFurnitureKind>(['bin', 'bench']);
/** A footpath is fronted by buildings when one stands within these distances (m) past its edge at FRONTAGE_SHARE of its stations, FRONTAGE_STEP apart. */
const FRONTAGE_PROBES = [2, 6, 12, 20] as const;
const FRONTAGE_STEP = 10;
const FRONTAGE_SHARE = 0.25;

/** The design sections: Ocean Drive's west (building-side) sidewalk is the clear path and café band (#1449); its east is the park side. */
export const OCEAN_DRIVE_WEST = 'streetscape-01';
export const OCEAN_DRIVE_EAST = 'streetscape-02';
/**
 * Sections dressed by their own tickets, which take nothing here: the Beachwalk through Lummus Park (#1446). (The
 * Riverwalk and the Brickell Key baywalk are footways, which no default furnishes.)
 */
export const MIAMI_FURNITURE_EXCLUDED_SECTIONS: ReadonlySet<string> = new Set(['streetscape-07']);

/** One item. World metres. */
export interface MiamiFurniturePose {
  x: number;
  z: number;
  /** Turn about +y (three's rotation.y): local -z points at the street. */
  yaw: number;
  kind: MiamiFurnitureKind;
  /** A colour index (newspaper boxes: MIAMI_NEWS_COLOURS), else 0. */
  variant: number;
  /** One of the mapped stops, at its OpenStreetMap place. */
  mapped: boolean;
  /** The street it furnishes (streets.json id), or null. */
  streetId: string | null;
}

/** What the placement reads of a streets.json item (world metres). */
export interface MiamiFurnitureStreet {
  readonly id: string;
  readonly class: string;
  readonly subclass?: string | null;
  readonly widthM: number;
  readonly points: readonly (readonly [number, number])[];
  /** [connector index, fraction along the line]. */
  readonly connectors?: readonly (readonly [number, number])[];
}

/**
 * Ground-floor uses (#1356, when it lands): whether a street's side has storefronts. Null takes the ticket's fallback
 * (MIAMI_COMMERCIAL_CLASSES).
 */
export interface MiamiFrontageUses {
  commercial(streetId: string, side: MiamiCompassSide): boolean;
}

export interface MiamiFurnitureInput {
  readonly streets: readonly MiamiFurnitureStreet[];
  readonly furniture: MiamiStreetFurnitureTable;
  /** The decoded blockout: what is drawn as road, the footprints, the districts. */
  readonly blockout: MiamiBlockout;
  /** Ground-floor uses, or null for the class fallback. */
  readonly uses?: MiamiFrontageUses | null;
  /** Whether a point is on land (the coast's rings); without it, every drawn street's side counts. */
  readonly onLand?: (x: number, z: number) => boolean;
  /**
   * Lamp posts, signal poles and tree pits to keep clear of (world metres; streetlights #1440, signals #1441, trees
   * #1445), when their tables exist.
   */
  readonly keepClear?: readonly { readonly x: number; readonly z: number }[];
  /** Single-space meters on Brickell's and Downtown's commercial block faces in place of pay stations (default MIAMI_SINGLE_SPACE_METERS). */
  readonly singleSpaceMeters?: boolean;
}

/** A 32-bit FNV-1a of a string (a street's seed). */
export function furnitureSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The yaw that points an item's local -z along (ax, az). */
export const furnitureYaw = (ax: number, az: number): number => Math.atan2(-ax, -az);

export function segDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** An item's plan rectangle: centre, its local x axis (along the kerb) in world, half extents. */
export interface FurnitureRect {
  x: number;
  z: number;
  /** cos and sin of the local x axis: local x = (ux, uz), local z = (-uz, ux). */
  ux: number;
  uz: number;
  hx: number;
  hz: number;
}

/** The plan rectangle of an item (or any rectangle) at (x, z) turned by yaw (three's rotation.y). */
export function furnitureRect(x: number, z: number, yaw: number, hx: number, hz: number): FurnitureRect {
  // rotation.y by yaw takes local x (1, 0, 0) to (cos yaw, 0, -sin yaw).
  return { x, z, ux: Math.cos(yaw), uz: -Math.sin(yaw), hx, hz };
}

/** Distance from a point to a rectangle's outline (0 inside). */
export function rectDistance(r: FurnitureRect, px: number, pz: number): number {
  const dx = px - r.x;
  const dz = pz - r.z;
  // Local coordinates: along x (ux, uz) and z: rotation.y takes local z (0, 0, 1) to (sin yaw, 0, cos yaw) = (-uz, ux).
  const lx = dx * r.ux + dz * r.uz;
  const lz = dx * -r.uz + dz * r.ux;
  const ox = Math.max(Math.abs(lx) - r.hx, 0);
  const oz = Math.max(Math.abs(lz) - r.hz, 0);
  return Math.hypot(ox, oz);
}

/** A rectangle's corners, centre and edge midpoints (the sample points the placement checks). */
function samples(r: FurnitureRect): [number, number][] {
  const out: [number, number][] = [[r.x, r.z]];
  const vx: [number, number] = [r.ux * r.hx, r.uz * r.hx];
  const vz: [number, number] = [-r.uz * r.hz, r.ux * r.hz];
  for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (a || b) out.push([r.x + vx[0] * a + vz[0] * b, r.z + vx[1] * a + vz[1] * b]);
  return out;
}

/** Whether two rectangles overlap (separating axes). */
export function rectsOverlap(a: FurnitureRect, b: FurnitureRect, gap = 0): boolean {
  const axes: [number, number][] = [
    [a.ux, a.uz],
    [-a.uz, a.ux],
    [b.ux, b.uz],
    [-b.uz, b.ux],
  ];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [ax, az] of axes) {
    const ra = a.hx * Math.abs(a.ux * ax + a.uz * az) + a.hz * Math.abs(-a.uz * ax + a.ux * az);
    const rb = b.hx * Math.abs(b.ux * ax + b.uz * az) + b.hz * Math.abs(-b.uz * ax + b.ux * az);
    if (Math.abs(dx * ax + dz * az) >= ra + rb + gap) return false;
  }
  return true;
}

/** A uniform grid of segments, for nearest-distance queries. */
class SegGrid {
  private readonly cells = new Map<number, number[]>();
  /** Segments: x0 z0 x1 z1 halfWidth. */
  readonly segs: number[] = [];
  constructor(private readonly size: number) {}
  private key(cx: number, cz: number): number {
    return cx * 1e6 + cz;
  }
  add(x0: number, z0: number, x1: number, z1: number, half: number, pad: number): void {
    const i = this.segs.length / 5;
    this.segs.push(x0, z0, x1, z1, half);
    const s = this.size;
    for (let cx = Math.floor((Math.min(x0, x1) - pad) / s); cx <= Math.floor((Math.max(x0, x1) + pad) / s); cx++) {
      for (let cz = Math.floor((Math.min(z0, z1) - pad) / s); cz <= Math.floor((Math.max(z0, z1) + pad) / s); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(i);
        else this.cells.set(k, [i]);
      }
    }
  }
  near(x: number, z: number): readonly number[] {
    return this.cells.get(this.key(Math.floor(x / this.size), Math.floor(z / this.size))) ?? [];
  }
  /** Distance from (x, z) to segment i, less its half width. */
  clearance(i: number, x: number, z: number): number {
    const s = this.segs;
    return segDistance(x, z, s[i * 5]!, s[i * 5 + 1]!, s[i * 5 + 2]!, s[i * 5 + 3]!) - s[i * 5 + 4]!;
  }
  /** A segment whose strip holds (x, z), or -1. */
  hit(x: number, z: number): number {
    for (const i of this.near(x, z)) if (this.clearance(i, x, z) < 0) return i;
    return -1;
  }
  /** Segment i's unit direction. */
  dir(i: number): [number, number] {
    const s = this.segs;
    const dx = s[i * 5 + 2]! - s[i * 5]!;
    const dz = s[i * 5 + 3]! - s[i * 5 + 1]!;
    const l = Math.hypot(dx, dz);
    return l > 1e-9 ? [dx / l, dz / l] : [1, 0];
  }
  /** The least clearance of (x, z) to any segment near it (Infinity with none). */
  least(x: number, z: number): number {
    let best = Infinity;
    for (const i of this.near(x, z)) best = Math.min(best, this.clearance(i, x, z));
    return best;
  }
}

/** Items placed so far (their rectangles), in 8 m cells. */
class RectGrid {
  private readonly cells = new Map<number, number[]>();
  readonly rects: FurnitureRect[] = [];
  readonly kinds: (MiamiFurnitureKind | 'boarding')[] = [];
  private key(cx: number, cz: number): number {
    return cx * 1e6 + cz;
  }
  add(r: FurnitureRect, kind: MiamiFurnitureKind | 'boarding'): void {
    const i = this.rects.length;
    this.rects.push(r);
    this.kinds.push(kind);
    const reach = Math.hypot(r.hx, r.hz);
    for (let cx = Math.floor((r.x - reach) / 8); cx <= Math.floor((r.x + reach) / 8); cx++) {
      for (let cz = Math.floor((r.z - reach) / 8); cz <= Math.floor((r.z + reach) / 8); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(i);
        else this.cells.set(k, [i]);
      }
    }
  }
  /** Drops every rectangle from the n-th on (an abandoned row of newspaper boxes). */
  truncate(n: number): void {
    if (n >= this.rects.length) return;
    const rects = this.rects.splice(0);
    const kinds = this.kinds.splice(0);
    this.cells.clear();
    for (let i = 0; i < n; i++) this.add(rects[i]!, kinds[i]!);
  }
  /** Whether r overlaps any rectangle (outlines closer than gap), skipping those `skip` says to. */
  hits(r: FurnitureRect, gap: number, from = Infinity): boolean {
    const reach = Math.hypot(r.hx, r.hz) + gap;
    const seen = new Set<number>();
    for (let cx = Math.floor((r.x - reach) / 8); cx <= Math.floor((r.x + reach) / 8); cx++) {
      for (let cz = Math.floor((r.z - reach) / 8); cz <= Math.floor((r.z + reach) / 8); cz++) {
        for (const i of this.cells.get(this.key(cx, cz)) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          if (i >= from) continue;
          if (rectsOverlap(r, this.rects[i]!, gap)) return true;
        }
      }
    }
    return false;
  }
  /** Whether an item of `kind` (or of any of the kinds) stands within r of (x, z). */
  anyKind(kind: MiamiFurnitureKind | readonly MiamiFurnitureKind[], x: number, z: number, radius: number): boolean {
    const want = (k: MiamiFurnitureKind | 'boarding'): boolean => (typeof kind === 'string' ? k === kind : (kind as readonly string[]).includes(k));
    for (let cx = Math.floor((x - radius) / 8); cx <= Math.floor((x + radius) / 8); cx++) {
      for (let cz = Math.floor((z - radius) / 8); cz <= Math.floor((z + radius) / 8); cz++) {
        for (const i of this.cells.get(this.key(cx, cz)) ?? []) {
          if (!want(this.kinds[i]!)) continue;
          const q = this.rects[i]!;
          if (Math.hypot(q.x - x, q.z - z) < radius) return true;
        }
      }
    }
    return false;
  }
}

/** Points (lamps, landings), in cells, for "anything within r" queries. */
class PointGrid {
  private readonly cells = new Map<number, number[]>();
  readonly xz: number[] = [];
  constructor(private readonly size: number) {}
  private key(cx: number, cz: number): number {
    return cx * 1e6 + cz;
  }
  add(x: number, z: number): void {
    const i = this.xz.length / 2;
    this.xz.push(x, z);
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    const list = this.cells.get(k);
    if (list) list.push(i);
    else this.cells.set(k, [i]);
  }
  /** Whether any point lies within `clear` of the rectangle's outline (clear plus its reach at most the cell size). */
  nearRect(r: FurnitureRect, clear: number): boolean {
    const reach = Math.hypot(r.hx, r.hz) + clear;
    for (let cx = Math.floor((r.x - reach) / this.size); cx <= Math.floor((r.x + reach) / this.size); cx++) {
      for (let cz = Math.floor((r.z - reach) / this.size); cz <= Math.floor((r.z + reach) / this.size); cz++) {
        for (const p of this.cells.get(this.key(cx, cz)) ?? []) if (rectDistance(r, this.xz[p * 2]!, this.xz[p * 2 + 1]!) < clear) return true;
      }
    }
    return false;
  }
}

/** Whether (x, z) is inside a ring of xz pairs from `start` to `end` (vertices) in a flat array. */
function insideRing(xz: Float64Array, start: number, end: number, x: number, z: number): boolean {
  let inside = false;
  for (let i = start, j = end - 1; i < end; j = i++) {
    const xi = xz[i * 2]!;
    const zi = xz[i * 2 + 1]!;
    const xj = xz[j * 2]!;
    const zj = xz[j * 2 + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const FOOT_CELL = 32;

/** The blockout's ground-standing footprints (each prism's outline), by 32 m cell of their box. */
class Footprints {
  private readonly cells = new Map<number, number[]>();
  constructor(private readonly d: MiamiBlockout) {
    const s = FOOT_CELL;
    for (let p = 0; p < d.prismBottom.length; p++) {
      if (d.prismBottom[p]! > 0) continue;
      const r = d.prismRing[p]!;
      const a = d.ringStart[r]!;
      const b = d.ringStart[r + 1]!;
      let [w, e, n, so] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let v = a; v < b; v++) {
        w = Math.min(w, d.xz[v * 2]!);
        e = Math.max(e, d.xz[v * 2]!);
        n = Math.min(n, d.xz[v * 2 + 1]!);
        so = Math.max(so, d.xz[v * 2 + 1]!);
      }
      for (let cx = Math.floor(w / s); cx <= Math.floor(e / s); cx++) {
        for (let cz = Math.floor(n / s); cz <= Math.floor(so / s); cz++) {
          const k = cx * 1e6 + cz;
          const list = this.cells.get(k);
          if (list) list.push(r);
          else this.cells.set(k, [r]);
        }
      }
    }
  }
  inside(x: number, z: number): boolean {
    const k = Math.floor(x / FOOT_CELL) * 1e6 + Math.floor(z / FOOT_CELL);
    const d = this.d;
    for (const r of this.cells.get(k) ?? []) if (insideRing(d.xz, d.ringStart[r]!, d.ringStart[r + 1]!, x, z)) return true;
    return false;
  }
}

/** A polyline measured along its length. */
class Line {
  readonly cum: number[] = [0];
  constructor(readonly pts: readonly (readonly [number, number])[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  }
  get length(): number {
    return this.cum[this.cum.length - 1]!;
  }
  /** Point and unit direction at arc length s. */
  at(s: number): { x: number; z: number; dx: number; dz: number } {
    const n = this.pts.length;
    let i = 1;
    while (i < n - 1 && this.cum[i]! < s) i++;
    const a = this.pts[i - 1]!;
    const b = this.pts[i]!;
    const seg = this.cum[i]! - this.cum[i - 1]!;
    const t = seg > 0 ? Math.max(0, Math.min(1, (s - this.cum[i - 1]!) / seg)) : 0;
    const dx = seg > 0 ? (b[0] - a[0]) / seg : 1;
    const dz = seg > 0 ? (b[1] - a[1]) / seg : 0;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz };
  }
  /** The nearest point of the line to (x, z): its arc length and distance. */
  nearest(x: number, z: number): { s: number; d: number } {
    let best = { s: 0, d: Infinity };
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, az] = this.pts[i - 1]!;
      const [bx, bz] = this.pts[i]!;
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
      if (d < best.d) best = { s: this.cum[i - 1]! + t * Math.sqrt(l2), d };
    }
    return best;
  }
}

/** The compass side a normal (nx, nz) points to (x east, z south). */
export function compassOf(nx: number, nz: number): MiamiCompassSide {
  if (Math.abs(nx) >= Math.abs(nz)) return nx > 0 ? 'east' : 'west';
  return nz > 0 ? 'south' : 'north';
}

/** The district of a world point (by its tile's buildings), or null where its tile has none. */
export function furnitureDistrict(d: MiamiBlockout, x: number, z: number): string | null {
  const t = tileAt(x, z);
  const k = d.tileDistrict.get(tileKey(t.tx, t.tz));
  return k === undefined ? null : (d.districts[k]?.id ?? null);
}

/** Miami Beach (pay stations) or the mainland (meters): the district, else west of the bay's middle is the mainland. */
function onMiamiBeach(d: MiamiBlockout, x: number, z: number): boolean {
  const id = furnitureDistrict(d, x, z);
  if (id === 'south-beach') return true;
  if (id === 'brickell' || id === 'downtown') return false;
  return x > miamiToWorld(-3000, 0).x;
}

/** Priority of a class (bigger streets are furnished first, so their items win a contested spot). */
const CLASS_ORDER = ['trunk', 'primary', 'secondary', 'tertiary', 'pedestrian', 'residential', 'unclassified', 'unknown', 'living_street'];
const rank = (cls: string): number => {
  const i = CLASS_ORDER.indexOf(cls);
  return i < 0 ? CLASS_ORDER.length : i;
};

const mean = (r: readonly [number, number] | null | undefined, fallback: number): number => (r ? (r[0] + r[1]) / 2 : fallback);

/** A stop's boarding area (MIAMI_BOARDING at the kerb) and the item it belongs to (tests). */
export interface MiamiBoardingArea extends FurnitureRect {
  /** The stop's source id. */
  stop: string;
}

/** What `miamiFurniturePoses` returns: the items, and each stop's boarding area (kept clear; tests). */
export interface MiamiFurnitureLayout {
  items: MiamiFurniturePose[];
  boarding: MiamiBoardingArea[];
  /** Mapped stops pushed back off the drawn carriageway (their outline crossed it): the stop's id and how far (m). */
  nudged: { stop: string; by: number }[];
  /** Pedestrian streets with no buildings along a side, furnished as a park's path (bins and benches only): street ids. */
  parkPaths: string[];
  /** Each mapped stop: its kind, the clear sidewalk measured behind its kerb (m) and whether it got a bench beside it. */
  stops: { stop: string; kind: 'bus-shelter' | 'bus-stop-sign'; sidewalk: number; bench: boolean }[];
  /** The junctions (connectors where three or more arms meet, merged within MIAMI_JUNCTION_MERGE) that were furnished. */
  junctions: { x: number; z: number; commercial: boolean; row: boolean; drivable: boolean; connectors: [number, number][] }[];
}

/**
 * Every Miami street furniture item (world metres), in a stable order: the mapped stops first (in table order, each
 * shelter or sign post then its bench), then the junction items, then street by street (bigger classes first, then by
 * id). Deterministic: seeded by street id, no Math.random, no clock.
 */
export function miamiFurniturePoses(input: MiamiFurnitureInput): MiamiFurnitureLayout {
  const { blockout: d, furniture } = input;
  const index = new MiamiFurnitureIndex(furniture);
  const uses = input.uses ?? null;
  const onLand = input.onLand ?? (() => true);

  // What is drawn: asphalt (carriageways) and paving (malls, walks), 16 m cells.
  const drawn = new SegGrid(16);
  const asphalt = new SegGrid(16);
  for (let i = 0; i < d.streetKind.length; i++) {
    const half = d.streetWidth[i]! / 2;
    for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
      const [x0, z0, x1, z1] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
      drawn.add(x0, z0, x1, z1, 0, 1);
      if (d.streetKind[i] === 0) asphalt.add(x0, z0, x1, z1, half, half + 1);
    }
  }
  const onDrawn = (x: number, z: number): boolean => drawn.least(x, z) < 0.6;
  const footprints = new Footprints(d);

  const byId = new Map(input.streets.map((s) => [s.id, s] as const));
  // Lines, junctions (connectors where three or more arms meet; each keeps its widest arm), driveways and crosswalks.
  const lines = new Map<string, Line>();
  const arms = new Map<number, { n: number; x: number; z: number; w: number; list: { street: MiamiFurnitureStreet; s: number; out: 1 | -1 }[] }>();
  const driveways = new SegGrid(8);
  const landings = new PointGrid(8);
  for (const s of input.streets) {
    if (s.points.length < 2) continue;
    const line = new Line(s.points);
    lines.set(s.id, line);
    if (s.subclass === 'crosswalk' || s.subclass === 'driveway') {
      const a = s.points[0]!;
      const b = s.points[s.points.length - 1]!;
      landings.add(a[0], a[1]);
      landings.add(b[0], b[1]);
    }
    if (s.subclass === 'driveway') {
      for (let i = 1; i < s.points.length; i++) driveways.add(s.points[i - 1]![0], s.points[i - 1]![1], s.points[i]![0], s.points[i]![1], s.widthM / 2, s.widthM / 2 + 1);
      continue;
    }
    if (!JUNCTION_CLASSES.has(s.class)) continue;
    for (const [c, t] of s.connectors ?? []) {
      const at = t * line.length;
      const p = line.at(at);
      const j = arms.get(c) ?? { n: 0, x: p.x, z: p.z, w: 0, list: [] };
      const end = t <= 1e-6 || t >= 1 - 1e-6;
      j.n += end ? 1 : 2;
      j.w = Math.max(j.w, s.widthM);
      if (t > 1e-6) j.list.push({ street: s, s: at, out: -1 });
      if (t < 1 - 1e-6) j.list.push({ street: s, s: at, out: 1 });
      arms.set(c, j);
    }
  }
  const junctions = [...arms.entries()]
    .filter(([, j]) => j.n >= 3)
    .map(([c, j]) => ({ c, ...j }))
    .sort((a, b) => a.c - b.c);
  // The junction mouth: the widest arm's half width plus the crosswalk's landing.
  const mouth = (w: number): number => w / 2 + MIAMI_FURNITURE_LANDING_CLEAR + 0.5;
  const junctionGrid = new SegGrid(32);
  for (const j of junctions) junctionGrid.add(j.x, j.z, j.x, j.z, mouth(j.w), mouth(j.w));
  const nearJunction = (x: number, z: number): boolean => junctionGrid.least(x, z) < 0;

  // Ocean Drive's building-side sidewalk (its clear path and café band, #1449's): a keep-out strip along each of its
  // street's segments, so no item of any street (a cross street's corner bin) stands in it.
  const keepOut = new RectGrid();
  for (const section of furniture.sections) {
    if (section.id !== OCEAN_DRIVE_WEST) continue;
    const band = mean(section.sidewalkWidthM, 4.4196);
    for (const id of section.streetIds) {
      const s = byId.get(id);
      const line = s ? lines.get(id) : undefined;
      if (!s || !line) continue;
      for (let i = 1; i < s.points.length; i++) {
        const [ax, az] = s.points[i - 1]!;
        const [bx, bz] = s.points[i]!;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
        // The normal toward the section's side.
        let [nx, nz] = [-dz, dx];
        if (compassOf(nx, nz) !== section.side) [nx, nz] = [-nx, -nz];
        if (compassOf(nx, nz) !== section.side) continue;
        const off = s.widthM / 2 + band / 2;
        keepOut.add(furnitureRect((ax + bx) / 2 + nx * off, (az + bz) / 2 + nz * off, Math.atan2(-dz, dx), len / 2 + 0.5, band / 2), 'boarding');
      }
    }
  }

  const keep = new PointGrid(8);
  for (const p of input.keepClear ?? []) keep.add(p.x, p.z);
  // The paths other tickets dress (the Beachwalk, #1446): no item of any street stands on them.
  const excludedPaths = new SegGrid(16);
  for (const section of furniture.sections) {
    if (!MIAMI_FURNITURE_EXCLUDED_SECTIONS.has(section.id)) continue;
    for (const id of section.streetIds) {
      const s = byId.get(id);
      if (!s) continue;
      for (let i = 1; i < s.points.length; i++) excludedPaths.add(s.points[i - 1]![0], s.points[i - 1]![1], s.points[i]![0], s.points[i]![1], s.widthM / 2 + 0.3, s.widthM / 2 + 1.3);
    }
  }

  const items: MiamiFurniturePose[] = [];
  const boarding: MiamiBoardingArea[] = [];
  const nudged: { stop: string; by: number }[] = [];
  const stops: MiamiFurnitureLayout['stops'] = [];
  const meters = input.singleSpaceMeters ?? MIAMI_SINGLE_SPACE_METERS;
  const placed = new RectGrid();

  /** Clear sidewalk from a kerb point outward along (nx, nz): to the first footprint or carriageway, at most 8 m. */
  const sidewalkWidth = (kx: number, kz: number, nx: number, nz: number): number => {
    for (let w = 0.25; w <= 8; w += 0.25) {
      const x = kx + nx * w;
      const z = kz + nz * w;
      if (footprints.inside(x, z) || asphalt.least(x, z) < 0 || !onLand(x, z)) return w - 0.25;
    }
    return 8;
  };

  /**
   * Whether a carriageway lies behind a point of an item's back edge (outward along (nx, nz) from `half` m): within its
   * clear path, or one running along the kerb within MEDIAN_PROBE m before any building (the item is on a median;
   * `parallel` false skips that: a mapped stop's bench stands where its stop does).
   */
  const medianBehind = (x: number, z: number, nx: number, nz: number, half: number, clear: number, parallel = true): boolean => {
    for (let w = half + 0.1; w <= half + MEDIAN_PROBE; w += 0.25) {
      const px = x + nx * w;
      const pz = z + nz * w;
      if (footprints.inside(px, pz)) return false;
      const i = asphalt.hit(px, pz);
      if (i < 0) continue;
      if (w <= half + clear) return true;
      if (!parallel) return false;
      // The kerb runs along (-nz, nx).
      const [dx, dz] = asphalt.dir(i);
      return Math.abs(dx * -nz + dz * nx) >= PARALLEL_DOT;
    }
    return false;
  };

  interface Try {
    kind: MiamiFurnitureKind;
    x: number;
    z: number;
    yaw: number;
    variant?: number;
    streetId: string | null;
    /** The kerb's outward normal (from the street), for the clear path behind the item. */
    nx: number;
    nz: number;
    /** A row of newspaper boxes: skip the overlap test against the row's own boxes (placed from this index on). */
    row?: number;
    /** A mapped stop's bench: not held to the benches' MIAMI_FURNITURE_MIN_GAP (the stop has it whatever stands near). */
    stop?: boolean;
  }

  /** Every check a default item passes (the ticket's "never" list); places it and returns true, or false. */
  const tryPlace = (t: Try): boolean => {
    const spec = MIAMI_FURNITURE_SPECS[t.kind];
    const r = furnitureRect(t.x, t.z, t.yaw, spec.halfX, spec.halfZ);
    const pts = samples(r);
    for (const [x, z] of pts) {
      if (asphalt.least(x, z) < CARRIAGEWAY_MARGIN) return false;
      if (footprints.inside(x, z)) return false;
      if (!onLand(x, z)) return false;
      if (excludedPaths.least(x, z) < 0) return false;
      for (const i of driveways.near(x, z)) if (driveways.clearance(i, x, z) < 0.3) return false;
    }
    if (landings.nearRect(r, MIAMI_FURNITURE_LANDING_CLEAR)) return false;
    if (keep.nearRect(r, MIAMI_FURNITURE_POLE_CLEAR)) return false;
    if (keepOut.hits(r, 0)) return false;
    // A clear walking path behind it (three points along its back edge), and no median: nothing on a strip between two
    // carriageways (a divided road's inner sides, a traffic island).
    const clear = t.kind === 'hydrant' ? HYDRANT_CLEAR_PATH : CLEAR_PATH;
    for (const a of [-1, 0, 1]) {
      const bx = t.x + r.ux * r.hx * a + t.nx * (spec.halfZ + clear);
      const bz = t.z + r.uz * r.hx * a + t.nz * (spec.halfZ + clear);
      if (footprints.inside(bx, bz)) return false;
      if (medianBehind(t.x + r.ux * r.hx * a, t.z + r.uz * r.hx * a, t.nx, t.nz, spec.halfZ, CLEAR_PATH, !t.stop)) return false;
    }
    // Newspaper boxes and bike racks stand by shops: a building within 20 m behind the spot itself.
    if ((t.kind === 'newspaper-box' || t.kind === 'bike-rack') && !FRONTAGE_PROBES.some((o) => footprints.inside(t.x + t.nx * (spec.halfZ + o), t.z + t.nz * (spec.halfZ + o)))) return false;
    const gap = MIAMI_FURNITURE_MIN_GAP[t.kind];
    if (gap !== undefined && !t.stop && placed.anyKind(t.kind === 'bench' ? ['bench', 'bus-shelter'] : t.kind, t.x, t.z, gap)) return false;
    if (placed.hits(r, ITEM_GAP, t.row)) return false;
    placed.add(r, t.kind);
    items.push({ x: t.x, z: t.z, yaw: t.yaw, kind: t.kind, variant: t.variant ?? 0, mapped: false, streetId: t.streetId });
    return true;
  };

  // 1. The mapped stops, at their places, facing their street; each one's boarding area and, at a sign post on a wide
  // enough sidewalk, a bench beside it.
  const stopBenches: { stop: MiamiFurnitureLayout['stops'][number]; tries: Try[] }[] = [];
  for (const p of furniture.points) {
    if (p.kind !== 'bus-stop' && p.kind !== 'bus-shelter') continue;
    const w = { ...miamiToWorld(p.x, p.z) };
    // Its street, or the nearest drivable street within 30 m (one shelter has none).
    let street = p.streetId ? byId.get(p.streetId) : undefined;
    if (!street) {
      let best = 30;
      for (const s of input.streets) {
        if (!MIAMI_FURNISHED_DRIVABLE.has(s.class) && s.class !== 'trunk') continue;
        const line = lines.get(s.id);
        if (!line) continue;
        const n = line.nearest(w.x, w.z);
        if (n.d < best) [best, street] = [n.d, s];
      }
    }
    const line = street ? lines.get(street.id) : undefined;
    let ax = 0;
    let az = -1;
    let kerb = { x: w.x, z: w.z, dx: 1, dz: 0 };
    if (street && line) {
      const n = line.nearest(w.x, w.z);
      const q = line.at(n.s);
      ax = q.x - w.x;
      az = q.z - w.z;
      const l = Math.hypot(ax, az);
      if (l > 1e-6) [ax, az] = [ax / l, az / l];
      else [ax, az] = [-q.dz, q.dx];
      const half = street.widthM / 2;
      kerb = { x: q.x - ax * half, z: q.z - az * half, dx: q.dx, dz: q.dz };
    }
    const yaw = furnitureYaw(ax, az);
    const kind: MiamiFurnitureKind = p.kind === 'bus-shelter' ? 'bus-shelter' : 'bus-stop-sign';
    const spec = MIAMI_FURNITURE_SPECS[kind];
    // Mapped where it stands, unless its outline crosses the drawn carriageway (whose widths are class defaults, often
    // wider than the real street): then pushed straight back from the street until it's clear, at most MIAMI_STOP_NUDGE_MAX.
    const crosses = (x: number, z: number): boolean => samples(furnitureRect(x, z, yaw, spec.halfX, spec.halfZ)).some(([sx, sz]) => asphalt.least(sx, sz) < 0);
    if (crosses(w.x, w.z)) {
      for (let by = 0.05; by <= MIAMI_STOP_NUDGE_MAX + 1e-9; by += 0.05) {
        if (crosses(w.x - ax * by, w.z - az * by)) continue;
        // A few centimetres more, so the collider stands clear of the drawn edge.
        const total = Math.round((by + 0.05) * 100) / 100;
        w.x -= ax * total;
        w.z -= az * total;
        nudged.push({ stop: p.id, by: total });
        break;
      }
    }
    const own = furnitureRect(w.x, w.z, yaw, spec.halfX, spec.halfZ);
    items.push({ x: w.x, z: w.z, yaw, kind, variant: 0, mapped: true, streetId: street?.id ?? null });
    placed.add(own, kind);
    // The boarding area: 2.4 m along the kerb by 1.5 m deep from it, at the stop; slid along the kerb (away from the
    // shelter's ad end, local -x) until it's clear of the stop itself.
    const along = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const deepX = -ax;
    const deepZ = -az;
    const kerbS = (w.x - kerb.x) * along.x + (w.z - kerb.z) * along.z;
    let area: FurnitureRect | null = null;
    for (let slide = 0; slide <= 8; slide += 0.25) {
      const cx = kerb.x + along.x * (kerbS - slide) + deepX * (MIAMI_BOARDING.deep / 2);
      const cz = kerb.z + along.z * (kerbS - slide) + deepZ * (MIAMI_BOARDING.deep / 2);
      const r = furnitureRect(cx, cz, yaw, MIAMI_BOARDING.along / 2, MIAMI_BOARDING.deep / 2);
      if (!rectsOverlap(r, own, 0.05)) {
        area = r;
        break;
      }
    }
    if (area) {
      boarding.push({ ...area, stop: p.id });
      placed.add(area, 'boarding');
    }
    if (kind === 'bus-shelter') {
      // Its open front: the walk between the shelter and the kerb stays clear (no meter or pay station in the doorway).
      const front = (w.x - kerb.x) * deepX + (w.z - kerb.z) * deepZ - spec.halfZ;
      if (front > 0.05) {
        const mid = front / 2;
        const r = furnitureRect(kerb.x + along.x * kerbS + deepX * mid, kerb.z + along.z * kerbS + deepZ * mid, yaw, spec.halfX, mid);
        placed.add(r, 'boarding');
      }
    }
    if (kind === 'bus-stop-sign') {
      // The sidewalk: measured from the kerb to the first footprint or carriageway, or the section's published width
      // where it has one (up to a metre more than measured: the drawn carriageway's class widths eat into it).
      const walk = sidewalkWidth(kerb.x, kerb.z, deepX, deepZ);
      const section = street ? index.furnitureFor(street, compassOf(-ax, -az)) : null;
      const sectionWidth = section?.source === 'section' ? mean(section.section.sidewalkWidthM, 0) : 0;
      const sidewalk = Math.max(walk, Math.min(sectionWidth, walk + 1));
      const stop = { stop: p.id, kind, sidewalk, bench: false };
      stops.push(stop);
      if (sidewalk >= MIAMI_STOP_BENCH_WIDTH) {
        // Beside the post, either side, in line with it (or, where that leaves no clear path behind, in the furniture band).
        const back = Math.max((w.x - kerb.x) * deepX + (w.z - kerb.z) * deepZ, MIAMI_FURNITURE_SPECS.bench.setback);
        const tries: Try[] = [];
        for (const b of back > MIAMI_FURNITURE_SPECS.bench.setback + 0.05 ? [back, MIAMI_FURNITURE_SPECS.bench.setback] : [back]) {
          for (const off of [1.4, 2.0, -1.4, -2.0, 2.6, -2.6, 3.2, -3.2]) tries.push({ kind: 'bench', x: kerb.x + along.x * (kerbS + off) - ax * b, z: kerb.z + along.z * (kerbS + off) - az * b, yaw, streetId: street?.id ?? null, nx: -ax, nz: -az, stop: true });
        }
        stopBenches.push({ stop, tries });
      }
    } else stops.push({ stop: p.id, kind, sidewalk: sidewalkWidth(kerb.x, kerb.z, deepX, deepZ), bench: false });
  }
  // A stop's bench: the first of its spots that passes.
  for (const { stop, tries } of stopBenches) {
    for (const t of tries) {
      if (tryPlace(t)) {
        items[items.length - 1]!.mapped = true;
        stop.bench = true;
        break;
      }
    }
  }

  // Each side of a street where an item stands: its section or class recipe and what it may hold. The compass side comes
  // from the street's own direction at that spot (not its end-to-end chord), so a curved or L-shaped street's sides keep
  // their labels all along.
  interface Side {
    sign: 1 | -1;
    commercial: boolean;
    section: MiamiFurnitureSection | null;
    /** Only these kinds (Ocean Drive's park side and a park's paths: bins and benches), or null for the defaults. */
    only: ReadonlySet<MiamiFurnitureKind> | null;
    /** Buildings line it (bike racks stand only where they do). */
    fronted: boolean;
  }
  const frontedCache = new Map<string, boolean>();
  /** True when buildings line a street's side: a footprint within 20 m of the edge at a quarter or more of 10 m stations. */
  const fronted = (s: MiamiFurnitureStreet, line: Line, sign: 1 | -1): boolean => {
    const key = `${s.id}|${sign}`;
    const known = frontedCache.get(key);
    if (known !== undefined) return known;
    let stations = 0;
    let hits = 0;
    for (let t = 0; t <= line.length; t += FRONTAGE_STEP) {
      const q = line.at(t);
      const nx = -q.dz * sign;
      const nz = q.dx * sign;
      stations++;
      if (FRONTAGE_PROBES.some((o) => footprints.inside(q.x + nx * (s.widthM / 2 + o), q.z + nz * (s.widthM / 2 + o)))) hits++;
    }
    const out = hits >= stations * FRONTAGE_SHARE;
    frontedCache.set(key, out);
    return out;
  };
  const parkPaths = new Set<string>();
  const sideCache = new Map<string, Side | null>();
  /** Side `sign` (+1 is the normal (-dz, dx)) of a street at arc length t, or null where it takes nothing. */
  const sideAt = (s: MiamiFurnitureStreet, line: Line, t: number, sign: 1 | -1): Side | null => {
    const q = line.at(Math.max(0, Math.min(line.length, t)));
    const compass = compassOf(-q.dz * sign, q.dx * sign);
    const key = `${s.id}|${sign}|${compass}`;
    const known = sideCache.get(key);
    if (known !== undefined) return known;
    const f = index.furnitureFor(s, compass);
    const section = f.source === 'section' && (f.section.side === null || f.section.side === compass) ? f.section : null;
    let side: Side | null = null;
    // Ocean Drive's building side (the clear path and the café band, #1449) and the sections other tickets dress take nothing.
    if (!section || (section.id !== OCEAN_DRIVE_WEST && !MIAMI_FURNITURE_EXCLUDED_SECTIONS.has(section.id))) {
      let only: ReadonlySet<MiamiFurnitureKind> | null = section?.id === OCEAN_DRIVE_EAST ? PARK_KINDS : null;
      let commercial = uses ? uses.commercial(s.id, compass) : MIAMI_COMMERCIAL_CLASSES.has(s.class);
      const lined = fronted(s, line, sign);
      // A footpath with no buildings along it (a park's paths): a park's bins and benches, not a shopping street's.
      if (!uses && s.class === 'pedestrian' && !lined) {
        commercial = false;
        only = PARK_KINDS;
        parkPaths.add(s.id);
      }
      side = { sign, commercial, section, only, fronted: lined };
    }
    sideCache.set(key, side);
    return side;
  };

  /**
   * Places `kind` on a street's side at arc length t, its local -z to the street (newspaper boxes face the walk), where
   * that side takes the kind (and passes `need`).
   */
  const atStreet = (s: MiamiFurnitureStreet, line: Line, t: number, sign: 1 | -1, kind: MiamiFurnitureKind, extra: Partial<Try> = {}, need?: (side: Side) => boolean): boolean => {
    if (t < 0 || t > line.length) return false;
    const side = sideAt(s, line, t, sign);
    if (!side || (side.only && !side.only.has(kind)) || (need && !need(side))) return false;
    const q = line.at(t);
    const nx = -q.dz * sign;
    const nz = q.dx * sign;
    const spec = MIAMI_FURNITURE_SPECS[kind];
    const paved = s.class === 'pedestrian';
    // On a mall, just inside its edge; elsewhere back from the kerb in the furniture band.
    const off = paved ? Math.max(0.5, s.widthM / 2 - 1.0) : s.widthM / 2 + spec.setback;
    const x = q.x + nx * off;
    const z = q.z + nz * off;
    const facing = kind === 'newspaper-box' ? furnitureYaw(nx, nz) : furnitureYaw(-nx, -nz);
    return tryPlace({ kind, x, z, yaw: facing, streetId: s.id, nx, nz, ...extra });
  };
  const SIGNS = [1, -1] as const;
  const shops = (side: Side): boolean => side.commercial && !side.only;

  const streets = input.streets
    .filter((s) => s.points.length >= 2 && (MIAMI_FURNISHED_DRIVABLE.has(s.class) || s.class === 'pedestrian') && s.subclass !== 'driveway')
    .slice()
    .sort((a, b) => rank(a.class) - rank(b.class) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const furnished = new Set(streets.map((s) => s.id));

  // 2. Junctions: a hydrant within 15 m of each connector (first, so every junction has one), a bin at its commercial
  // corners (MIAMI_FURNITURE_MIN_GAP apart), and at about one commercial junction in four a row of two to four newspaper
  // boxes at one corner. Connectors within MIAMI_JUNCTION_MERGE are one junction (a divided road's crossing, a split
  // OSM junction): the row is the merged junction's, measured from its centre.
  const live = junctions.filter((j) => onDrawn(j.x, j.z) && j.list.some((a) => furnished.has(a.street.id)));
  const parent = live.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const jcells = new Map<number, number[]>();
  const jkey = (cx: number, cz: number): number => cx * 1e6 + cz;
  live.forEach((j, i) => {
    const cx = Math.floor(j.x / MIAMI_JUNCTION_MERGE);
    const cz = Math.floor(j.z / MIAMI_JUNCTION_MERGE);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) for (const k of jcells.get(jkey(x, z)) ?? []) if (Math.hypot(live[k]!.x - j.x, live[k]!.z - j.z) < MIAMI_JUNCTION_MERGE) parent[root(i)] = root(k);
    (jcells.get(jkey(cx, cz)) ?? jcells.set(jkey(cx, cz), []).get(jkey(cx, cz))!).push(i);
  });
  const groups = new Map<number, (typeof live)[number][]>();
  live.forEach((j, i) => {
    const r = root(i);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(j);
  });
  const rows: { x: number; z: number }[] = [];
  const junctionsOut: MiamiFurnitureLayout['junctions'] = [];
  for (const members of [...groups.values()].sort((a, b) => a[0]!.c - b[0]!.c)) {
    const cx = members.reduce((n, j) => n + j.x, 0) / members.length;
    const cz = members.reduce((n, j) => n + j.z, 0) / members.length;
    const commercialArms: { a: (typeof members)[number]['list'][number]; r: number; signs: (1 | -1)[] }[] = [];
    for (const j of members) {
      const own = j.list.filter((a) => furnished.has(a.street.id)).sort((a, b) => rank(a.street.class) - rank(b.street.class) || (a.street.id < b.street.id ? -1 : a.street.id > b.street.id ? 1 : 0) || a.out - b.out);
      if (!own.length) continue;
      const rng = createRng(furnitureSeed(`junction:${own[0]!.street.id}:${j.c}`));
      const r = mouth(j.w);
      const armAt = (a: (typeof own)[number], past: number): number => a.s + a.out * past;
      // Hydrant: the first arm and side that takes one within the reach (alternating sides from a seeded start).
      if (!placed.anyKind('hydrant', j.x, j.z, MIAMI_FURNITURE_SPACING.hydrantJunction)) {
        // The furnished arms first, then a service lane's (a hydrant by the junction, whichever kerb takes it).
        const arms = [...own, ...j.list.filter((a) => !furnished.has(a.street.id) && a.street.class !== 'pedestrian' && lines.has(a.street.id)).sort((a, b) => (a.street.id < b.street.id ? -1 : a.street.id > b.street.id ? 1 : 0) || a.out - b.out)];
        const start = rng.int(0, own.length * 2);
        outer: for (let k = 0; k < arms.length * 2; k++) {
          // Every arm on both sides: arm by k / 2, side by k's parity.
          const a = arms[Math.floor((start + k) / 2) % arms.length]!;
          if (a.street.class === 'pedestrian') continue;
          const line = lines.get(a.street.id)!;
          const sign = (start + k) % 2 === 0 ? 1 : -1;
          for (let past = r - 1; past <= r + 6; past += 0.5) {
            // The hydrant itself within the reach (its centreline point plus its offset to the kerb side).
            const q = line.at(armAt(a, past));
            if (Math.hypot(Math.hypot(q.x - j.x, q.z - j.z), a.street.widthM / 2 + MIAMI_FURNITURE_SPECS.hydrant.setback) > MIAMI_FURNITURE_SPACING.hydrantJunction - 0.2) break;
            if (atStreet(a.street, line, armAt(a, past), sign, 'hydrant')) break outer;
          }
        }
      }
      // Commercial corners: a bin on each side of each arm with shops, the gap between bins allowing.
      for (const a of own) {
        const line = lines.get(a.street.id)!;
        const signs = SIGNS.filter((sign) => {
          const side = sideAt(a.street, line, armAt(a, r + 1), sign);
          return side !== null && (side.commercial || side.only?.has('bin') === true);
        });
        for (const sign of signs) for (const past of [r + 0.6, r + 1.6, r + 2.6]) if (atStreet(a.street, line, armAt(a, past), sign, 'bin')) break;
        const shopSigns = signs.filter((sign) => shops(sideAt(a.street, line, armAt(a, r + 1), sign)!));
        if (shopSigns.length) commercialArms.push({ a, r, signs: shopSigns });
      }
    }
    const commercial = commercialArms.length > 0;
    let row = false;
    // The newspaper row: seeded by the junction's first connector, at about one commercial junction in MIAMI_NEWS_ROW_EVERY.
    const rng = createRng(furnitureSeed(`news:${members[0]!.c}`));
    if (commercial && rng.int(0, MIAMI_NEWS_ROW_EVERY) === 0 && !rows.some((p) => Math.hypot(p.x - cx, p.z - cz) < MIAMI_NEWS_ROW_GAP)) {
      // Its corner: the arms and sides with shops in a seeded order, the first that takes the whole row.
      const corners = commercialArms.flatMap((c) => c.signs.map((sign) => ({ ...c, sign })));
      const first = rng.int(0, corners.length);
      const n = rng.int(2, 5);
      const colours = [rng.int(0, MIAMI_NEWS_COLOURS.length), rng.int(0, MIAMI_NEWS_COLOURS.length), rng.int(0, MIAMI_NEWS_COLOURS.length), rng.int(0, MIAMI_NEWS_COLOURS.length)];
      corners: for (let k = 0; k < corners.length; k++) {
        const pick = corners[(first + k) % corners.length]!;
        const line = lines.get(pick.a.street.id)!;
        // The row's first box just past the corner bin; the whole row or nothing.
        for (const past of [pick.r + 2.4, pick.r + 3.4, pick.r + 4.4]) {
          const start = items.length;
          const startRects = placed.rects.length;
          let ok = true;
          for (let i = 0; i < n && ok; i++) ok = atStreet(pick.a.street, line, pick.a.s + pick.a.out * (past + i * NEWS_PITCH), pick.sign, 'newspaper-box', { variant: colours[i]!, row: startRects });
          if (ok) {
            row = true;
            rows.push({ x: cx, z: cz });
            break corners;
          }
          // Undo a part row.
          items.length = start;
          placed.truncate(startRects);
        }
      }
    }
    const drivable = members.some((j) => j.list.some((a) => furnished.has(a.street.id) && a.street.class !== 'pedestrian'));
    junctionsOut.push({ x: cx, z: cz, commercial, row, drivable, connectors: members.map((j) => [j.x, j.z]) });
  }

  // 3. Along each street, in runs of drawn street clear of junction mouths.
  for (const s of streets) {
    const line = lines.get(s.id)!;
    const rng = createRng(furnitureSeed(s.id));
    const paved = s.class === 'pedestrian';
    const L = line.length;
    const runs: [number, number][] = [];
    let start = -1;
    for (let t = 0; t <= L + 1e-9; t += STEP) {
      const q = line.at(Math.min(t, L));
      const ok = onDrawn(q.x, q.z) && (paved || !nearJunction(q.x, q.z));
      if (ok && start < 0) start = t;
      if ((!ok || t + STEP > L + 1e-9) && start >= 0) {
        const end = ok ? Math.min(t, L) : t - STEP;
        if (end - start >= MIN_RUN) runs.push([start, end]);
        start = -1;
      }
    }
    if (!runs.length) continue;
    const mid = line.at(L / 2);
    const beach = onMiamiBeach(d, mid.x, mid.z);
    // A line of items every `spacing` from `phase` into each run (plus a little seeded jitter), on one side, where it passes `need`.
    const every = (sign: 1 | -1, kind: MiamiFurnitureKind, spacing: number, phase: number, need: (side: Side) => boolean, jitter = 2): void => {
      for (const [a, b] of runs) {
        for (let t = a + phase; t <= b + 1e-6; t += spacing) {
          const j = (rng.next() * 2 - 1) * jitter;
          // Try the spot, then a metre or two either way.
          for (const nudge of [0, 1.5, -1.5, 3]) if (t + j + nudge >= a && t + j + nudge <= b && atStreet(s, line, t + j + nudge, sign, kind, {}, need)) break;
        }
      }
    };
    const firstSide = rng.int(0, 2);
    // Hydrants: every 90 m, alternating sides (the other side where the wanted one takes none), on drivable streets.
    if (!paved) {
      let k = firstSide;
      for (const [a, b] of runs) {
        for (let t = a + MIAMI_FURNITURE_SPACING.hydrant / 2; t <= b; t += MIAMI_FURNITURE_SPACING.hydrant) {
          const want = SIGNS[k % 2]!;
          k++;
          const q = line.at(t);
          if (placed.anyKind('hydrant', q.x, q.z, MIAMI_FURNITURE_SPACING.hydrant / 3 + s.widthM / 2)) continue;
          tries: for (const sign of [want, -want as 1 | -1]) for (const nudge of [0, 2, -2, 4, -4]) if (atStreet(s, line, t + nudge, sign, 'hydrant')) break tries;
        }
      }
    }
    const parkOrShops = (side: Side): boolean => side.commercial || side.only !== null;
    for (const sign of SIGNS) {
      every(sign, 'bin', MIAMI_FURNITURE_SPACING.commercialBin, MIAMI_FURNITURE_SPACING.commercialBin / 2, parkOrShops);
      every(sign, 'bench', MIAMI_FURNITURE_SPACING.commercialBench, 14, parkOrShops);
      // Bike racks: shopping frontage only (a commercial side buildings line).
      every(sign, 'bike-rack', MIAMI_FURNITURE_SPACING.bikeRack, 28, (side) => shops(side) && side.fronted);
    }
    // Residential: a bin every 80 m, alternating sides.
    {
      let k = firstSide;
      for (const [a, b] of runs) {
        for (let t = a + MIAMI_FURNITURE_SPACING.residentialBin / 2; t <= b; t += MIAMI_FURNITURE_SPACING.residentialBin) {
          const sign = SIGNS[k % 2]!;
          k++;
          for (const nudge of [0, 2, -2, 4]) if (atStreet(s, line, t + nudge, sign, 'bin', {}, (side) => !parkOrShops(side))) break;
        }
      }
    }
    // Kerb parking (assumed on these classes until #1450's flags): a pay station per block face on Miami Beach and on
    // Brickell's and Downtown's commercial streets (or, with MIAMI_SINGLE_SPACE_METERS, a meter a bay on the latter).
    if (!paved && MIAMI_KERB_PARKING_CLASSES.has(s.class)) {
      const need = (side: Side): boolean => !side.only && side.section?.id !== OCEAN_DRIVE_EAST && (beach || side.commercial);
      for (const sign of SIGNS) {
        for (const [a, b] of runs) {
          if (meters && !beach) {
            const n = Math.floor((b - a) / MIAMI_FURNITURE_SPACING.meter);
            const first = a + (b - a - (n - 1) * MIAMI_FURNITURE_SPACING.meter) / 2;
            for (let i = 0; i < n; i++) atStreet(s, line, first + i * MIAMI_FURNITURE_SPACING.meter, sign, 'parking-meter', {}, need);
            continue;
          }
          if (b - a < 25) continue;
          const m = (a + b) / 2;
          for (const nudge of [0, 3, -3, 6, -6, 9, -9]) if (atStreet(s, line, m + nudge, sign, 'pay-station', {}, need)) break;
        }
      }
    }
  }
  return { items, boarding, nudged, stops, parkPaths: [...parkPaths].sort(), junctions: junctionsOut };
}

/** Items by 256 m tile (grid.ts tileKey): what a tile draws. */
export function furnitureByTile(items: readonly { x: number; z: number }[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  items.forEach((l, i) => {
    const t = tileAt(l.x, l.z);
    const k = tileKey(t.tx, t.tz);
    const list = out.get(k);
    if (list) list.push(i);
    else out.set(k, [i]);
  });
  return out;
}
