import { createRng } from '../../rng';
import type { MiamiBlockout } from './blockout';
import { MiamiFurnitureIndex, type MiamiStreetFurnitureTable } from './furniture';
import { miamiToWorld } from './frame';
import { MIAMI_CELL, miamiCellKey, miamiCellOf, tileAt, tileKey, tileOf } from './grid';
import { compassOf, Footprints, lampSeed, Line, MIAMI_DRIVABLE, PointGrid, SegGrid, type MiamiLampStreet } from './street-lights';

/**
 * Real Miami's street trees and palms (#1445, docs/MIAMI-ISLAND.md MI7): where every tree stands, what species it reads
 * as, how tall it is. One pure placement (`miamiTreePoses`) over the OpenStreetMap tree points and planted areas
 * (assets/miami/landuse.json), the street centrelines and the street furniture table (#1340: each design section's
 * palm species and spacing, class defaults elsewhere), the vegetation-density hint (#1336) and the blockout (what is
 * drawn as road, the footprints). tools/miami/src/street-trees.ts runs it offline into assets/miami/street-trees.json
 * (packet-local), which `pnpm assets` ships as the table `miami/trees`; the client draws it with the existing palm and
 * oak models and the server makes the trunks by the carriageways solid. A test re-runs it and compares.
 *
 * Every species is an existing model scaled per instance (CLAUDE.md rule 1, owner rule 2026-12-11): the coconut and the
 * royal palm are `marina-palm`, the live oak and the ornamental tree `hammock-oak`, the sea grape `scrub-near`. The
 * stand-ins, heights, spacings and density maxima are estimates (docs/miami/approximations.md, "Street trees").
 */

/** Species, in the table's enum order. */
export const MIAMI_TREE_SPECIES = ['coconut', 'royal', 'oak', 'ornamental', 'seagrape'] as const;
export type MiamiTreeSpecies = (typeof MIAMI_TREE_SPECIES)[number];

/** Where a tree comes from, in the table's enum order. */
export const MIAMI_TREE_SOURCES = ['mapped', 'street', 'park', 'yard', 'hedge'] as const;
export type MiamiTreeSource = (typeof MIAMI_TREE_SOURCES)[number];

/** The model family a species is drawn with (the existing assets). */
export type MiamiTreeModel = 'palm' | 'oak' | 'scrub';

export interface MiamiTreeSpec {
  readonly model: MiamiTreeModel;
  /** Crown top above the ground (m), [min, max]: each tree's is seeded from its position. */
  readonly height: readonly [number, number];
  /** Most lean off the vertical (radians). */
  readonly lean: number;
}

/** The ticket's table (#1445 acceptance 1). */
export const MIAMI_TREE_SPECS: Readonly<Record<MiamiTreeSpecies, MiamiTreeSpec>> = {
  coconut: { model: 'palm', height: [8, 14], lean: 0.14 },
  // Upright: under 3 degrees.
  royal: { model: 'palm', height: [15, 22], lean: 0.045 },
  oak: { model: 'oak', height: [9, 14], lean: 0 },
  ornamental: { model: 'oak', height: [5, 7], lean: 0 },
  seagrape: { model: 'scrub', height: [2, 4], lean: 0 },
};

/** A species mix: shares summing to about 1. */
type Mix = Partial<Record<MiamiTreeSpecies, number>>;

/** Each design section's species (from its `palmSpecies` text) and spacing where the table has none (m). */
export const MIAMI_SECTION_TREES: Readonly<Record<string, { mix: Mix; spacing?: number }>> = {
  'streetscape-01': { mix: { coconut: 0.85, royal: 0.15 } },
  'streetscape-02': { mix: { coconut: 1 } },
  'streetscape-03': { mix: { coconut: 0.5, royal: 0.5 } },
  'streetscape-04': { mix: { coconut: 0.45, oak: 0.55 } },
  'streetscape-05': { mix: { coconut: 0.5, ornamental: 0.5 }, spacing: 10 },
  'streetscape-06': { mix: { coconut: 0.5, oak: 0.5 }, spacing: 10 },
  'streetscape-08': { mix: { coconut: 0.4, royal: 0.2, oak: 0.4 } },
  'streetscape-09': { mix: { royal: 0.88, coconut: 0.12 } },
  'streetscape-10': { mix: { royal: 0.35, ornamental: 0.3, oak: 0.35 } },
  'streetscape-11': { mix: { royal: 0.5, coconut: 0.5 } },
  'streetscape-12': { mix: { coconut: 0.5, royal: 0.2, ornamental: 0.3 } },
  'streetscape-13': { mix: { royal: 0.6, oak: 0.4 } },
  'streetscape-14': { mix: { coconut: 0.6, royal: 0.4 } },
  'streetscape-15': { mix: { coconut: 0.4, oak: 0.6 }, spacing: 20 },
};
/** Sections this ticket leaves to another: the Beachwalk's palm belt and dune (#1446). */
const SECTIONS_ELSEWHERE = new Set(['streetscape-07']);

type Layout = 'both' | 'staggered' | 'one';

/** The class defaults (estimates, #1445 acceptance 3): species, spacing (m) and which sides. Null: no street trees. */
export function classTrees(cls: string, subclass?: string | null): { mix: Mix; spacing: number; layout: Layout } | null {
  switch (cls) {
    case 'primary':
    case 'secondary':
      return { mix: { coconut: 0.7, royal: 0.3 }, spacing: 12, layout: 'both' };
    case 'tertiary':
      return { mix: { coconut: 0.5, oak: 0.5 }, spacing: 15, layout: 'staggered' };
    case 'residential':
    case 'unclassified':
    case 'unknown':
      return { mix: { oak: 0.85, coconut: 0.15 }, spacing: 18, layout: 'one' };
    case 'living_street':
    case 'pedestrian':
      return subclass === 'crosswalk' ? null : { mix: { coconut: 0.6, ornamental: 0.4 }, spacing: 12, layout: 'staggered' };
    default:
      return null;
  }
}

/** Pits sit in the furniture band this far from the kerb (m). */
export const MIAMI_TREE_KERB_SETBACK = 0.9;
/** No default tree within this of a mapped one (m). */
export const MIAMI_TREE_MAPPED_CLEAR = 4;
/** Nor within this of a lamp post (m). */
export const MIAMI_TREE_LAMP_CLEAR = 1.5;
/** Nor within this of a crosswalk's landing or a driveway's mouth (m). */
export const MIAMI_TREE_CROSSWALK_CLEAR = 3;
/** Nor within this of a bus stop or shelter (its boarding area, m). */
export const MIAMI_TREE_STOP_CLEAR = 6;
/** Nor within this of a junction mouth (m, beyond the widest arm's half width): the corner's sight lines. */
export const MIAMI_TREE_JUNCTION_CLEAR = 5;
/** A trunk this near a carriageway's edge is solid on the server (m). */
export const MIAMI_TREE_SOLID_REACH = 1.5;
/** The solid trunks' radius (m). */
export const MIAMI_TRUNK_RADIUS = 0.2;
/** Two default trees never closer than this (m). */
const DEDUPE = 4;
/** No default tree nearer a carriageway's edge than this (m). */
const CARRIAGEWAY_MARGIN = 0.5;

/**
 * Park planting's class maxima (trees per m² at a density hint of 1, #1445 acceptance 4) and species. A planted area of
 * a class not listed gets none.
 */
export const MIAMI_PLANTING: Readonly<Record<string, { perM2: number; mix: Mix; source: MiamiTreeSource }>> = {
  park: { perM2: 1 / 150, mix: { coconut: 0.45, oak: 0.4, royal: 0.05, ornamental: 0.1 }, source: 'park' },
  garden: { perM2: 1 / 150, mix: { coconut: 0.45, ornamental: 0.35, royal: 0.2 }, source: 'park' },
  grass: { perM2: 1 / 150, mix: { coconut: 0.6, oak: 0.3, ornamental: 0.1 }, source: 'park' },
  recreation_ground: { perM2: 1 / 300, mix: { coconut: 0.6, oak: 0.4 }, source: 'park' },
  dog_park: { perM2: 1 / 300, mix: { oak: 0.6, coconut: 0.4 }, source: 'park' },
  wood: { perM2: 1 / 60, mix: { oak: 0.8, coconut: 0.2 }, source: 'park' },
  forest: { perM2: 1 / 60, mix: { oak: 0.8, coconut: 0.2 }, source: 'park' },
  heath: { perM2: 1 / 40, mix: { seagrape: 0.85, coconut: 0.15 }, source: 'hedge' },
  scrub: { perM2: 1 / 40, mix: { seagrape: 0.85, coconut: 0.15 }, source: 'hedge' },
};
/** Points sampled over a cell to measure an area's share of it (8 by 8). */
const AREA_SAMPLES = 8 * 8;

/** The density hint where #1336's raster has no cell (South Beach and the mainland are outside it): an estimate. */
export const MIAMI_DEFAULT_DENSITY = 0.35;
/**
 * Yard planting (#1445 acceptance 4; #1352 leaves yards' trees here): the blockout's houses (ground-standing buildings
 * under YARD_HOUSE_M2 and YARD_HOUSE_TOP high: South Beach's and the mainland's; the islands' houses aren't in the
 * blockout yet) each get a palm, plus one more per YARD_M2_PER_TREE of the lot's open
 * ground (the lot taken as YARD_LOT_FACTOR times the house), times the density hint, in a ring 2.5 to 9 m out from the
 * house. No lot outlines ship, so the lot is an estimate (docs/miami/approximations.md).
 */
export const YARD_HOUSE_M2 = 700;
export const YARD_HOUSE_TOP = 12;
export const YARD_M2_PER_TREE = 300;
export const YARD_LOT_FACTOR = 2.5;
// Mostly palms: a yard tree stands a few metres off the house, where an oak's 10 m crown would pass through its walls.
const YARD_MIX: Mix = { coconut: 0.7, royal: 0.1, ornamental: 0.17, oak: 0.03 };

/** Sea grape hedge along a park's waterfront: a bush every this many metres (m), this far in from the water's line. */
export const HEDGE_STEP = 3.2;
export const HEDGE_INSET = 2.5;
/** The park classes whose waterfront gets the hedge. */
const HEDGE_PARKS = new Set(['park', 'garden', 'grass', 'recreation_ground']);

/** A mapped tree's species in a park, garden or lawn: mostly palms (Miami's parks are palm-planted), some shade trees. */
const MAPPED_IN_AREA: Mix = { coconut: 0.65, royal: 0.1, oak: 0.25 };

/** Parks this ticket leaves to another: Lummus Park's palm rows and dune (#1446). */
const PARKS_ELSEWHERE = /lummus/i;

/** One tree. World metres. */
export interface MiamiTree {
  x: number;
  z: number;
  /** Turn about its trunk. */
  yaw: number;
  species: MiamiTreeSpecies;
  /** Crown top above the ground (m). */
  height: number;
  /** Lean off the vertical (radians), toward `leanYaw` (the direction (sin, cos) of it in x, z). */
  lean: number;
  leanYaw: number;
  source: MiamiTreeSource;
  /** A trunk by a carriageway: a collider on the server. */
  solid: boolean;
}

/** A planted area of landuse.json (world metres): its class, outer ring and holes. */
export interface MiamiTreeArea {
  readonly class: string;
  readonly name?: string | null;
  readonly outline: readonly (readonly [number, number])[];
  readonly holes?: readonly (readonly (readonly [number, number])[])[];
}

export interface MiamiTreeInput {
  readonly streets: readonly MiamiLampStreet[];
  readonly furniture: MiamiStreetFurnitureTable;
  readonly blockout: MiamiBlockout;
  /** The OpenStreetMap tree points (world metres), in file order. */
  readonly mapped: readonly (readonly [number, number])[];
  /** Planted areas (park, grass, garden, wood, heath, scrub...). */
  readonly areas: readonly MiamiTreeArea[];
  /** Pools, ponds and fountains: no tree in them. */
  readonly wet: readonly MiamiTreeArea[];
  /** The density hint per 64 m cell (grid.ts miamiCellKey), 0..1. */
  readonly density: ReadonlyMap<number, number>;
  /** The shoreline's lines (world metres, shoreline.json): sea grape hedges where a park meets the water. */
  readonly shore?: readonly (readonly (readonly [number, number])[])[];
  /** Lamp posts (world metres): no tree within MIAMI_TREE_LAMP_CLEAR. */
  readonly lamps: readonly (readonly [number, number])[];
}

/** Picks a species from a mix with a 0..1 draw. */
function pick(mix: Mix, u: number): MiamiTreeSpecies {
  let total = 0;
  for (const s of MIAMI_TREE_SPECIES) total += mix[s] ?? 0;
  let at = u * total;
  for (const s of MIAMI_TREE_SPECIES) {
    at -= mix[s] ?? 0;
    if (at < 0) return s;
  }
  return MIAMI_TREE_SPECIES.find((s) => (mix[s] ?? 0) > 0) ?? 'coconut';
}

/** A 0..1 hash of a position (the per-tree seed: scale, turn and lean come from where it stands). */
function posHash(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) | 0, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A tree of a species at (x, z): its height, turn and lean seeded from the position. */
function grow(x: number, z: number, species: MiamiTreeSpecies, source: MiamiTreeSource, leanToward?: number): MiamiTree {
  const spec = MIAMI_TREE_SPECS[species];
  const height = spec.height[0] + (spec.height[1] - spec.height[0]) * posHash(x, z, 1);
  const yaw = posHash(x, z, 2) * Math.PI * 2;
  const lean = spec.lean * (0.25 + 0.75 * posHash(x, z, 3));
  const leanYaw = leanToward !== undefined ? leanToward + (posHash(x, z, 4) - 0.5) * 0.8 : posHash(x, z, 4) * Math.PI * 2;
  return { x, z, yaw, species, height, lean, leanYaw, source, solid: false };
}

/** Whether (x, z) is inside an area (its outline, not its holes). */
function inArea(a: MiamiTreeArea, x: number, z: number): boolean {
  const ring = (r: readonly (readonly [number, number])[]): boolean => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, zi] = r[i]!;
      const [xj, zj] = r[j]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
  if (!ring(a.outline)) return false;
  for (const h of a.holes ?? []) if (ring(h)) return false;
  return true;
}

interface Box {
  w: number;
  e: number;
  n: number;
  s: number;
}
const boxOf = (a: MiamiTreeArea): Box => {
  const b = { w: Infinity, e: -Infinity, n: Infinity, s: -Infinity };
  for (const [x, z] of a.outline) {
    b.w = Math.min(b.w, x);
    b.e = Math.max(b.e, x);
    b.n = Math.min(b.n, z);
    b.s = Math.max(b.s, z);
  }
  return b;
};

/** Areas indexed by 64 m cell of their box, for point-in-area lookups. */
class AreaIndex {
  private readonly cells = new Map<number, number[]>();
  readonly boxes: Box[];
  constructor(readonly areas: readonly MiamiTreeArea[]) {
    this.boxes = areas.map(boxOf);
    this.boxes.forEach((b, i) => {
      const a = miamiCellOf(b.w, b.n);
      const c = miamiCellOf(b.e, b.s);
      for (let cx = a.cx; cx <= c.cx; cx++) {
        for (let cz = a.cz; cz <= c.cz; cz++) {
          const k = miamiCellKey(cx, cz);
          (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(i);
        }
      }
    });
  }
  /** Areas whose box touches a cell. */
  inCell(key: number): readonly number[] {
    return this.cells.get(key) ?? [];
  }
  /** The first area containing (x, z), or -1. */
  at(x: number, z: number): number {
    const { cx, cz } = miamiCellOf(x, z);
    for (const i of this.inCell(miamiCellKey(cx, cz))) {
      const b = this.boxes[i]!;
      if (x >= b.w && x <= b.e && z >= b.n && z <= b.s && inArea(this.areas[i]!, x, z)) return i;
    }
    return -1;
  }
  /** Every cell key any area touches, sorted. */
  keys(): number[] {
    return [...this.cells.keys()].sort((a, b) => a - b);
  }
}

/**
 * Every Miami tree (world metres), in a stable order: the mapped trees first (file order), then the street trees
 * street by street (by id), then the planted areas cell by cell. Deterministic: no Math.random, no clock.
 */
export function miamiTreePoses(input: MiamiTreeInput): MiamiTree[] {
  const { blockout: d, furniture } = input;
  const index = new MiamiFurnitureIndex(furniture);

  // What is drawn: every street and path with its half width (no tree on one), and the carriageways alone.
  const drawn = new SegGrid(16);
  const asphalt = new SegGrid(16);
  for (let i = 0; i < d.streetKind.length; i++) {
    const half = d.streetWidth[i]! / 2;
    for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
      const [x0, z0, x1, z1] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
      drawn.add(x0, z0, x1, z1, half, half + 2);
      if (d.streetKind[i] === 0) asphalt.add(x0, z0, x1, z1, half, half + 2);
    }
  }
  const clearOf = (g: SegGrid, x: number, z: number): number => {
    let best = Infinity;
    for (const i of g.near(x, z)) best = Math.min(best, g.clearance(i, x, z));
    return best;
  };
  const centreDrawn = (x: number, z: number): boolean => clearOf(drawn, x, z) < 0;
  const footprints = new Footprints(d);
  const wet = new AreaIndex(input.wet);

  // Junctions (as the lamps': three or more arms of drivable streets), crosswalk landings and driveway mouths, stops.
  const lines = new Map<string, Line>();
  const arms = new Map<number, { n: number; x: number; z: number; w: number }>();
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
    if (!MIAMI_DRIVABLE.has(s.class) || s.subclass === 'driveway') continue;
    for (const [c, t] of s.connectors ?? []) {
      const p = line.at(t * line.length);
      const j = arms.get(c) ?? { n: 0, x: p.x, z: p.z, w: 0 };
      j.n += t <= 1e-6 || t >= 1 - 1e-6 ? 1 : 2;
      j.w = Math.max(j.w, s.widthM);
      arms.set(c, j);
    }
  }
  const junctions = new SegGrid(32);
  for (const j of arms.values()) if (j.n >= 3) junctions.add(j.x, j.z, j.x, j.z, MIAMI_TREE_JUNCTION_CLEAR + j.w / 2, MIAMI_TREE_JUNCTION_CLEAR + j.w / 2);
  const nearJunction = (x: number, z: number): boolean => clearOf(junctions, x, z) < 0;
  const stops = new PointGrid(8);
  for (const p of furniture.points) {
    if (p.kind === 'street-lamp') continue;
    const w = miamiToWorld(p.x, p.z);
    stops.add(w.x, w.z);
  }
  const lamps = new PointGrid(8);
  for (const [x, z] of input.lamps) lamps.add(x, z);

  const out: MiamiTree[] = [];
  const mappedGrid = new PointGrid(8);
  const placed = new PointGrid(8);
  const areas = new AreaIndex(input.areas);
  // The parks this ticket leaves to another (Lummus Park, #1446): its mapped trees are coconut palms, and nothing of ours
  // is planted inside it.
  const elsewhere = new AreaIndex(input.areas.filter((a) => a.name && PARKS_ELSEWHERE.test(a.name)));

  // Mapped trees, where they are: the section's species by a sectioned street, an area's in a park or yard, else a palm.
  const sectionLines: { line: Line; id: string; mix: Mix }[] = [];
  for (const s of input.streets) {
    const sec = index.sectionsFor(s.id)[0];
    const line = lines.get(s.id);
    const recipe = sec ? MIAMI_SECTION_TREES[sec.id] : undefined;
    if (line && recipe) sectionLines.push({ line, id: s.id, mix: recipe.mix });
  }
  const sectionGrid = new SegGrid(32);
  const sectionOfSeg: Mix[] = [];
  for (const sl of sectionLines) {
    const pts = sl.line.pts;
    for (let i = 1; i < pts.length; i++) {
      sectionGrid.add(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1], 0, 14);
      sectionOfSeg.push(sl.mix);
    }
  }
  input.mapped.forEach(([x, z]) => {
    let mix: Mix | null = null;
    let best = 14;
    for (const i of sectionGrid.near(x, z)) {
      const dd = sectionGrid.clearance(i, x, z);
      if (dd < best) {
        best = dd;
        mix = sectionOfSeg[i]!;
      }
    }
    let species: MiamiTreeSpecies;
    if (mix) species = pick(mix, posHash(x, z, 5));
    else if (elsewhere.at(x, z) >= 0) species = 'coconut';
    else species = areas.at(x, z) >= 0 ? pick(MAPPED_IN_AREA, posHash(x, z, 5)) : 'coconut';
    const t = grow(x, z, species, 'mapped');
    t.solid = clearOf(asphalt, x, z) < MIAMI_TREE_SOLID_REACH;
    out.push(t);
    mappedGrid.add(x, z);
    placed.add(x, z);
  });

  /** The common checks for a default tree. */
  const free = (x: number, z: number, gap = DEDUPE): boolean =>
    !mappedGrid.any(x, z, MIAMI_TREE_MAPPED_CLEAR) &&
    !placed.any(x, z, gap) &&
    !lamps.any(x, z, MIAMI_TREE_LAMP_CLEAR) &&
    !footprints.inside(x, z) &&
    wet.at(x, z) < 0;

  // Street trees: street by street, each side from its section or the class default.
  const streets = input.streets.filter((s) => s.points.length >= 2).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const s of streets) {
    const line = lines.get(s.id)!;
    const L = line.length;
    const classRecipe = classTrees(s.class, s.subclass);
    const half = s.widthM / 2;
    const paved = !MIAMI_DRIVABLE.has(s.class) || s.class === 'living_street';
    const startPt = line.pts[0]!;
    const endPt = line.pts[line.pts.length - 1]!;
    let dx = endPt[0] - startPt[0];
    let dz = endPt[1] - startPt[1];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const sides: { sign: 1 | -1; mix: Mix; spacing: number; layout: Layout }[] = [];
    for (const sign of [1, -1] as const) {
      const side = compassOf(-dz * sign, dx * sign);
      const f = index.furnitureFor(s, side);
      if (f.source === 'section') {
        if (SECTIONS_ELSEWHERE.has(f.section.id)) continue;
        if (f.section.side !== null && f.section.side !== side) continue;
        const recipe = MIAMI_SECTION_TREES[f.section.id];
        if (!recipe) continue;
        const r = f.section.palmSpacingM;
        sides.push({ sign, mix: recipe.mix, spacing: r ? (r[0] + r[1]) / 2 : recipe.spacing ?? 12, layout: 'both' });
      } else if (classRecipe) sides.push({ sign, mix: classRecipe.mix, spacing: classRecipe.spacing, layout: classRecipe.layout });
    }
    if (!sides.length) continue;
    const rng = createRng(lampSeed(`trees:${s.id}`));
    const layout = sides[0]!.layout;
    const lit = layout === 'one' && sides.length === 2 ? [sides[rng.int(0, 2)]!] : sides;
    const offset = paved ? Math.max(0, half - 1.2) : half + MIAMI_TREE_KERB_SETBACK;
    lit.forEach((side, k) => {
      const stagger = layout === 'staggered' && k === 1 ? side.spacing / 2 : 0;
      // Stations every spacing from a seeded start, along the drawn (on land) stretches of the line.
      for (let t = side.spacing / 2 + stagger + rng.next() * 2; t < L; t += side.spacing) {
        const q = line.at(t);
        if (!centreDrawn(q.x, q.z)) continue;
        const nx = -q.dz * side.sign;
        const nz = q.dx * side.sign;
        const x = q.x + nx * offset;
        const z = q.z + nz * offset;
        if (!paved && nearJunction(x, z)) continue;
        if (landings.any(x, z, MIAMI_TREE_CROSSWALK_CLEAR) || stops.any(x, z, MIAMI_TREE_STOP_CLEAR)) continue;
        if (clearOf(asphalt, x, z) < CARRIAGEWAY_MARGIN) continue;
        if (!free(x, z)) continue;
        // Away from paving that isn't its own (a footway beside it, a plaza's path) only by its carriageway's rule.
        const tree = grow(x, z, pick(side.mix, posHash(x, z, 5)), 'street', Math.atan2(-nx, -nz));
        tree.solid = clearOf(asphalt, x, z) < MIAMI_TREE_SOLID_REACH;
        out.push(tree);
        placed.add(x, z);
      }
    });
  }

  // Sea grape hedges where a park meets the water: along the shoreline, a step in on whichever side is park.
  for (const line of input.shore ?? []) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1]!;
      const [bx, bz] = line[i]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
      for (let t = HEDGE_STEP / 2; t < len; t += HEDGE_STEP) {
        for (const sign of [1, -1]) {
          const x = ax + ux * t - uz * sign * HEDGE_INSET;
          const z = az + uz * t + ux * sign * HEDGE_INSET;
          const k = areas.at(x, z);
          if (k < 0) continue;
          const area = input.areas[k]!;
          if (!HEDGE_PARKS.has(area.class) || (area.name && PARKS_ELSEWHERE.test(area.name))) continue;
          if (clearOf(drawn, x, z) < 1.2 || elsewhere.at(x, z) >= 0 || !free(x, z, 2.5)) continue;
          out.push(grow(x, z, 'seagrape', 'hedge'));
          placed.add(x, z);
        }
      }
    }
  }

  // Yards: the blockout's houses, building by building (seeded by its id).
  for (let b = 0; b < d.ids.length; b++) {
    const p = d.buildingPrism[b]!;
    if (d.prismBottom[p]! > 0 || d.prismTop[p]! > YARD_HOUSE_TOP) continue;
    const ring = d.prismRing[p]!;
    const a0 = d.ringStart[ring]!;
    const a1 = d.ringStart[ring + 1]!;
    let area2 = 0;
    let cx = 0;
    let cz = 0;
    for (let i = a0, j = a1 - 1; i < a1; j = i++) {
      area2 += d.xz[j * 2]! * d.xz[i * 2 + 1]! - d.xz[i * 2]! * d.xz[j * 2 + 1]!;
      cx += d.xz[i * 2]!;
      cz += d.xz[i * 2 + 1]!;
    }
    const m2 = Math.abs(area2) / 2;
    if (m2 > YARD_HOUSE_M2 || m2 < 40 || a1 - a0 < 3) continue;
    cx /= a1 - a0;
    cz /= a1 - a0;
    const hint = input.density.get(miamiCellKey(miamiCellOf(cx, cz).cx, miamiCellOf(cx, cz).cz)) ?? MIAMI_DEFAULT_DENSITY;
    const want = 1 + Math.round(((YARD_LOT_FACTOR - 1) * m2 * hint) / YARD_M2_PER_TREE);
    const rng = createRng(lampSeed(`yard:${d.ids[b]}`));
    let got = 0;
    for (let tries = 0; tries < want * 12 && got < want; tries++) {
      // Out from a point on the outline, away from the house's middle.
      const v = a0 + rng.int(0, a1 - a0);
      const w = v + 1 < a1 ? v + 1 : a0;
      const t = rng.next();
      const ex = d.xz[v * 2]! + (d.xz[w * 2]! - d.xz[v * 2]!) * t;
      const ez = d.xz[v * 2 + 1]! + (d.xz[w * 2 + 1]! - d.xz[v * 2 + 1]!) * t;
      const ox = ex - cx;
      const oz = ez - cz;
      const ol = Math.hypot(ox, oz) || 1;
      const out2 = 2.5 + rng.next() * 6.5;
      const x = ex + (ox / ol) * out2;
      const z = ez + (oz / ol) * out2;
      if (clearOf(drawn, x, z) < 1.5 || !free(x, z, 4.5)) continue;
      out.push(grow(x, z, pick(YARD_MIX, posHash(x, z, 5)), 'yard'));
      placed.add(x, z);
      got++;
    }
  }

  // Planted areas: per 64 m cell, density x the class maximum, by seeded Poisson-disc darts inside the area.
  for (const key of areas.keys()) {
    const list = areas.inCell(key);
    const rng = createRng(lampSeed(`cell:${key}`));
    for (const ai of list) {
      const area = input.areas[ai]!;
      const plant = MIAMI_PLANTING[area.class];
      if (!plant || (area.name && PARKS_ELSEWHERE.test(area.name))) continue;
      const box = areas.boxes[ai]!;
      // The cell's square (grid.ts: cells are MIAMI_CELL a side from the origin), clipped to the area's box.
      const c = tileOf(key);
      const w = Math.max(box.w, c.tx * MIAMI_CELL);
      const e = Math.min(box.e, (c.tx + 1) * MIAMI_CELL);
      const n = Math.max(box.n, c.tz * MIAMI_CELL);
      const so = Math.min(box.s, (c.tz + 1) * MIAMI_CELL);
      if (!(e > w && so > n)) continue;
      // The area's share of the cell: an 8 x 8 sample.
      let inside = 0;
      // (A point two areas share belongs to the first: a garden inside a park is planted once.)
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (areas.at(w + ((i + 0.5) * (e - w)) / 8, n + ((j + 0.5) * (so - n)) / 8) === ai) inside++;
      if (!inside) continue;
      const m2 = (inside / AREA_SAMPLES) * (e - w) * (so - n);
      const hint = input.density.get(key) ?? MIAMI_DEFAULT_DENSITY;
      const want = Math.round(hint * plant.perM2 * m2);
      if (want <= 0) continue;
      const gap = Math.max(3, Math.min(12, 0.7 / Math.sqrt(Math.max(1e-6, hint * plant.perM2))));
      let got = 0;
      for (let tries = 0; tries < want * 20 && got < want; tries++) {
        const x = w + rng.next() * (e - w);
        const z = n + rng.next() * (so - n);
        if (areas.at(x, z) !== ai || elsewhere.at(x, z) >= 0) continue;
        if (clearOf(drawn, x, z) < 1.2) continue;
        if (!free(x, z, gap)) continue;
        const species = pick(plant.mix, posHash(x, z, 5));
        out.push(grow(x, z, species, plant.source));
        placed.add(x, z);
        got++;
      }
    }
  }
  return out;
}

/** Trees in a 256 m tile (grid.ts), by tile key: what a reader takes near it. */
export function treesByTile(trees: readonly { x: number; z: number }[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  trees.forEach((t, i) => {
    const k = tileAt(t.x, t.z);
    const key = tileKey(k.tx, k.tz);
    (out.get(key) ?? out.set(key, []).get(key)!).push(i);
  });
  return out;
}
