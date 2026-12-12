/**
 * Types and a loader for the MI0 Miami data in assets/miami (docs/MIAMI-ISLAND.md section 6). Written by
 * tools/miami/py (Overture/OSM outlines, NOAA 2021 LiDAR heights, NOAA CUSP shoreline, packet landmark facts).
 *
 * Every data file holds packet-local metres (x east, z south, Ocean Drive and 5th Street at (0, 0)) and says so
 * (`"frame": "packet-local"`, #1644). The loaders below give the PLACED view, in world metres, as the generators read it
 * (tools/miami/py/frame.py load_placed): `readPlaced` moves the position keys tools/miami/frame-fields.json names through
 * the frame, bit for bit as frame.py does (shared world/miami/frame.ts miamiExactSum), and each 64 m `cell` by its
 * segment's origin cell. `readLocal` reads a file as it is.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { miamiExactSum, MIAMI_SEGMENTS, miamiSegmentAt, type MiamiSegment } from '../../../packages/shared/src/world/miami/frame';

export const MIAMI_ORIGIN = [4500, -8188] as const;
export const MIAMI_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/miami');
const REPO = resolve(MIAMI_DATA_DIR, '../..');

/** What every data file says its frame is (meta.frame, or a top-level `frame` in a file without meta). */
export const MIAMI_DATA_FRAME = 'packet-local';

/** tools/miami/frame-fields.json: the position keys of each data file (repo-relative paths) and the files with cells. */
export const FRAME_FIELDS = JSON.parse(readFileSync(resolve(MIAMI_DATA_DIR, '../../tools/miami/frame-fields.json'), 'utf8')) as {
  pairs: Record<string, string[]>;
  cells: string[];
};

const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number';

/** Every [x, z] under one of `keys` in a document (nested rings too, and the same keys in objects under them). */
export function pairsIn(doc: unknown, keys: readonly string[], into: [number, number][] = []): [number, number][] {
  const under = (v: unknown): void => {
    if (isPair(v)) into.push(v);
    else if (Array.isArray(v)) v.forEach(under);
    else if (v && typeof v === 'object') walk(v);
  };
  const walk = (d: unknown): void => {
    if (Array.isArray(d)) d.forEach(walk);
    else if (d && typeof d === 'object') for (const [k, v] of Object.entries(d)) (keys.includes(k) ? under : walk)(v);
  };
  walk(doc);
  return into;
}

/** The 64 m world cell holding a segment's origin (frame.py origin_cell): a packet-local cell is the world one less this. */
export const originCell = (s: MiamiSegment): [number, number] => [Math.floor(s.origin.x / 64), Math.floor(s.origin.z / 64)];

function segmentOf(z: number, segments: readonly MiamiSegment[]): MiamiSegment {
  const s = segments === MIAMI_SEGMENTS ? miamiSegmentAt(z) : (segments.find((g) => z >= g.north && z < g.south) ?? null);
  if (!s) throw new Error(`local z ${z} is inside a cut`);
  return s;
}

/**
 * A packet-local data document placed in the world, in place: `path` is the file it came from (for its keys). `segments`
 * is the frame's table (a test moves it; nothing else passes one).
 */
export function placeDoc<T>(doc: T, path: string, segments: readonly MiamiSegment[] = MIAMI_SEGMENTS): T {
  const rel = relative(REPO, resolve(path)).split('\\').join('/');
  if (FRAME_FIELDS.cells.includes(rel)) {
    const visit = (d: unknown): void => {
      if (Array.isArray(d)) d.forEach(visit);
      else if (d && typeof d === 'object') {
        const o = d as { cell?: unknown; owner?: unknown };
        if (isPair(o.cell)) {
          const [cx, cz] = originCell(isPair(o.owner) ? segmentOf(o.owner[1], segments) : segments[0]!);
          o.cell = [o.cell[0] + cx, o.cell[1] + cz];
        }
        Object.values(d).forEach(visit);
      }
    };
    visit(doc);
  }
  for (const p of pairsIn(doc, FRAME_FIELDS.pairs[rel] ?? [])) {
    const s = segmentOf(p[1], segments);
    p[0] = miamiExactSum(p[0], s.origin.x);
    p[1] = miamiExactSum(p[1], s.origin.z);
  }
  return doc;
}

/** What a data document says its frame is: meta.frame, or a top-level `frame` in a file without meta (frame.py frame_of). */
export function miamiFrameOf(doc: unknown): string | null {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const d = doc as { meta?: unknown; frame?: unknown };
  const meta = d.meta && typeof d.meta === 'object' ? (d.meta as { frame?: unknown }) : d;
  return typeof meta.frame === 'string' ? meta.frame : null;
}

/** The committed data files (repo-relative): every JSON file under assets/miami, and the two kept in tools/miami/py. */
export function miamiDataFiles(): string[] {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.json') ? [join(d, e.name)] : []));
  return [...walk(MIAMI_DATA_DIR), join(REPO, 'tools/miami/py/handfix.json'), join(REPO, 'tools/miami/py/crossings-manifest.json')]
    .map((f) => relative(REPO, f).split('\\').join('/'))
    .sort();
}

/** The files among `files` (repo-relative) that don't say `"frame": "packet-local"`. */
export function miamiFilesOffFrame(files: readonly string[], root = REPO): string[] {
  return files.filter((f) => miamiFrameOf(JSON.parse(readFileSync(join(root, f), 'utf8'))) !== MIAMI_DATA_FRAME);
}

/** A data file under assets/miami as it is on disk (packet-local). */
export const readLocal = <T>(name: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name), 'utf8')) as T;

/** A data file under assets/miami placed in the world (the generators' view of it). */
export const readPlaced = <T>(name: string): T => placeDoc(readLocal<T>(name), join(MIAMI_DATA_DIR, name));

export type RoofSource = 'lidar-2021' | 'osm-height' | 'osm-levels' | 'published' | 'planned' | 'estimate';
export type RoofConfidence = 'measured' | 'published' | 'estimated';
export type Appearance = 'existing' | 'future-complete' | 'construction' | 'cleared-lot' | 'omit';
export type Pt = [number, number];

/** The research packet's 17 islands (`island-terrain-summary.csv`), the values of `MiamiBuilding.island` (#1335). */
export const MIAMI_ISLAND_IDS = [
  'key-biscayne', 'virginia-key', 'fisher-island', 'brickell-key', 'terminal-island', 'star-island', 'portmiami',
  'palm-island', 'hibiscus-island', 'monument-island', 'watson-causeway', 'biscayne-island', 'san-marco', 'belle-isle',
  'san-marino', 'rivo-alto', 'di-lido',
] as const;
export type MiamiIslandId = (typeof MIAMI_ISLAND_IDS)[number];

export interface MiamiBuilding {
  id: string;
  /** The OSM way or relation (`w…`/`r…`); null on a LiDAR trace (#1337). */
  osm: string | null;
  /**
   * Where the outline comes from: `osm` (OpenStreetMap, via Overture or the native extract; hand fixes keep it), or
   * `lidar-trace` (#1337, tools/miami/py/lidar_trace.py): traced from the NOAA 2021 LiDAR class-6 roof on an island
   * where OSM has no footprint. A trace is a low-confidence shape (no hand-detailed facades, #1348).
   */
  footprintSource?: 'osm' | 'lidar-trace';
  district: 'south-beach' | 'south-pointe' | 'brickell' | 'downtown' | 'outer';
  place?: string;
  /** The island it stands on (point-on-surface in the island's NOAA CUSP outline; tools/miami/py/islands.py, #1335). */
  island?: MiamiIslandId;
  /** Only in buildings-beyond.json: centred south of MIAMI_SEA (Key Biscayne, southern Virginia Key). */
  beyondSea?: true;
  outline: Pt[];
  holes?: Pt[][];
  /**
   * Absent: OSM's own outline via Overture. `lidar-2021-hand`: redrawn from the LiDAR roof plan (handfix.py).
   * `osm-native-2026-12-10`: an OSM way from the packet's native extract that Overture's snapshot lacks (beyond.py).
   */
  outlineSource?: 'lidar-2021-hand' | 'osm-native-2026-12-10';
  /** Island buildings changed after the 2021 LiDAR (islands.py POST_2021): their status and its evidence. */
  status2026?: string;
  statusEvidenceDate?: string;
  statusSources?: string[];
  roofM: number;
  roofSource: RoofSource;
  roofConfidence: RoofConfidence;
  /** Highest roof level with real area, for podium-plus-tower polygons (LiDAR `multi-level` flag). */
  roofTopM?: number;
  /** Ground under the building, NAVD88 (LiDAR ring P50); null where no ground was measured, never 0 for a gap. */
  groundNavd88?: number | null;
  lidarFlags?: string[];
  /** `tower-in-podium` polygons whose tower is a neighbouring OSM footprint (its roof overhangs the shared edge). */
  towerIds?: string[];
  name?: string;
  levels?: number;
  landmark?: string;
  /** Owner point and its 64 m cell (world once placed; packet-local on disk) (#1569, tools/miami/py/grid.py). */
  owner?: Pt;
  cell?: Pt;
  /** LiDAR traces only: the traced outline's area (m²) and the 2021 class-6 returns inside it. */
  traceAreaM2?: number;
  traceClass6Points?: number;
  /**
   * LiDAR traces only. Absent: squared (every corner 90° or straight, except where the trace meets a neighbour's wall:
   * it is cut by that footprint, so the shared wall is the neighbour's own). `oblique`: the roof has a curved or
   * diagonal wall of 12 m or more, so its outline is the Douglas-Peucker raster outline with its near-axis edges
   * squared.
   */
  traceShape?: 'oblique';
  /**
   * LiDAR traces only: the id of the OSM building in buildings.json this trace continues. The trace lies within 1.5 m
   * of that footprint and its roof within 1.5 m of that building's roof: the rest of a building OSM draws too small.
   * Island builds merge it into that building (one massing, that building's facade) instead of building a second box.
   */
  extends?: string;
}

/** `buildings.json` `meta.lidarTraces` (#1337): the method's constants and each traced island's roof coverage. */
export interface MiamiLidarTraceMeta {
  source: string;
  method: Record<string, number | number[]>;
  tiles: number;
  islands: Record<
    string,
    {
      osm: number;
      traced: number;
      /** 2021 class-6 roof cells (1 m) on the island's land or within 30 m, less the sites changed after 2021. */
      roofAreaM2: number;
      /** Share of those cells within 1 m of an OSM footprint, then of an OSM footprint or a trace (null: no roof). */
      coverageOsm: number | null;
      coverage: number | null;
      tracedAreaM2: number;
    }
  >;
}

export interface MiamiBuildingPart {
  id: string;
  /** The OSM building part; absent on shafts traced from the LiDAR (`pt-lidar-*`, outlineSource `lidar-2021`). */
  osm?: string;
  outlineSource?: 'lidar-2021';
  buildingId: string | null;
  outline: Pt[];
  roofM?: number;
  roofSource?: RoofSource;
  roofConfidence?: RoofConfidence;
  minHeightM?: number;
  levels?: number;
  name?: string;
}

export interface MiamiLandmark {
  key: string;
  kind: string;
  district: string;
  realName: string;
  realAddress: string;
  gameName: string | null;
  gameNamePending: string | null;
  status2026: string | null;
  statusEvidenceDate: string | null;
  appearance: Appearance | null;
  appearanceSource: string | null;
  measuredRoofM: number | null;
  publishedHeightM: number | null;
  plannedHeightM: number | null;
  site: Pt | null;
  siteSource: string | null;
  buildingId: string | null;
  partId?: string;
  locatedBy: string | null;
  sources: string[];
  shafts?: { key: string; site: Pt; measuredRoofM: number }[];
  /** Civic landmarks (civic.json, #1346): extra fields. */
  origin?: string;
  ticket?: number | null;
  signatureFeatures?: string | null;
  siteFeatures?: string[];
  buildingIds?: string[];
  photos?: string[];
  crownApexM?: number;
  heightNote?: string;
  /** South Beach additions (sb-landmarks.json, #1333): extra fields. */
  measuredRoofYear?: number | null;
  realNameKept?: boolean;
  realNameReason?: 'public' | 'residential' | 'historic-name' | 'street';
  positionUncertaintyM?: number;
  /** A lifeguard station's OSM stand (a small building way), which is not its footprint. */
  markerBuildingId?: string;
  designNote?: string;
  packetRoofM?: number;
  roofRangeM?: [number, number];
  hostLandmark?: string;
  yearBuilt?: number | null;
  style?: string | null;
  features?: string | null;
  colors?: string | null;
}

/** assets/miami/sb-landmarks.json (tools/miami/py/codex_sb_landmarks.py, #1333): packet-local metres. */
export interface MiamiSbLandmarks {
  meta: { packetFrame: { utmOriginE: number; utmOriginN: number }; dropped: Record<string, number> } & Record<string, unknown>;
  rows: MiamiLandmark[];
  supplements: { key: string; buildingId: string; measuredRoofM: number; measuredRoofYear: number; packetRoofM: number; roofSource: string }[];
  footprints: {
    key: string;
    osm: string;
    buildingId: string;
    packetCentroid: Pt;
    packetAreaM2: number;
    areaM2: number;
    centroidOffsetM: number;
    packetRoofM: number;
    roofM: number;
  }[];
  checks: ({ key: string } & Record<string, unknown>)[];
}

/** assets/miami/nightlife.json (#1334, tools/miami/py/nightlife.py): one row per venue, packet-local metres. */
export interface MiamiNightlifeVenue {
  key: string;
  realName: string;
  realAddress: string;
  district: 'south-beach' | 'brickell' | 'downtown';
  area: string;
  type: string;
  status2026: 'open' | 'closed' | 'unverified';
  statusEvidenceDate: string;
  statusSources: string[];
  statusBasis: string;
  level: 'street' | 'basement' | 'upper-floor' | 'rooftop';
  floor: number | null;
  roofTerrace: boolean;
  setting: 'indoor' | 'outdoor' | 'both';
  settingBasis: 'published' | 'estimated';
  signageNotes: string | null;
  signageBasis: string;
  hostLandmark: string | null;
  buildingId: string;
  siteSource: 'osm-footprint' | 'host-landmark' | 'address-point';
  site: Pt;
  locatedBy: string;
  sharesBuildingWith: string | null;
  dataArea: string | null;
  outsideDataAreaM?: number;
  placement: 'build' | 'street-front-only' | 'not-built';
  formerOf: string | null;
  movedTo: string | null;
  movedFrom: string | null;
  gameName: string;
  confidence: string | null;
  notes: string;
  sources: string[];
}

export interface MiamiNightlife {
  meta: { description: string; frame: string; packetFrame: Record<string, unknown>; sources: Record<string, string>; licence: string; generated: string; generator: string; fields: Record<string, string> };
  items: MiamiNightlifeVenue[];
}

export interface CivicFootprint {
  landmark: string;
  osm: string;
  buildingId?: string;
  inBuildings: boolean;
  contextOnly?: boolean;
  role?: string;
  roofM?: number;
  roofTopM?: number;
  buildingsRoofM?: number;
  groundNavd88?: number;
  deviationM?: number;
  publishedHeightM?: number;
  /** OSM outline (world metres once placed) for a polygon that is not in buildings.json. */
  outline?: Pt[];
}

export interface CivicPhotoRef {
  landmark: string;
  kind: string;
  url: string;
  view: string;
  year: number | null;
  licence: string;
  author: string;
  quality: 'good' | 'doubtful' | 'not-a-photo';
  flags: string[];
}

export interface CivicSiteFeature {
  landmark: string;
  id: string;
  feature: string;
  kind: string;
  xz?: Pt;
  lengthM?: number;
  widthM?: number;
  heightM?: number;
  basis: string;
  confidence: string;
}

/** assets/miami/civic.json (tools/miami/py/codex_civic.py): the Codex lane A civic research (loadCivic: placed, world metres). */
export interface MiamiCivic {
  meta: { generated: string; counts: Record<string, unknown>; rejected: Record<string, unknown> };
  tickets: { ticket: number; title: string; landmarks: string[]; status: 'ready' | 'partial'; fields: string[]; gaps: string[] }[];
  landmarks: Record<string, unknown>[];
  facades: Record<string, unknown>[];
  footprints: CivicFootprint[];
  siteFeatures: CivicSiteFeature[];
  finControls: Record<string, unknown>[];
  canopyControls: Record<string, unknown>[];
  deckElevations: Record<string, unknown>[];
  venueLayouts: Record<string, unknown>[];
  photos: CivicPhotoRef[];
  heightNotes: Record<string, unknown>[];
}

interface Doc<T> {
  meta: Record<string, unknown>;
  items: T[];
}

const read = readPlaced;

export const loadBuildings = (): Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] } =>
  read<Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] }>('buildings.json');
/** #1335: island buildings south of the Miami sea, same schema plus `beyondSea` (tools/miami/py/beyond.py). */
export const loadBuildingsBeyond = (): Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] } =>
  read<Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] }>('buildings-beyond.json');
export const loadLandmarks = (): Doc<MiamiLandmark> => read<Doc<MiamiLandmark>>('landmarks.json');
export const loadCivic = (): MiamiCivic => read<MiamiCivic>('civic.json');
export const loadSbLandmarks = (): MiamiSbLandmarks => read<MiamiSbLandmarks>('sb-landmarks.json');
export const loadNightlife = (): MiamiNightlife => read<MiamiNightlife>('nightlife.json');

/** #1336 (tools/miami/py/island_realm.py): packet-local. `false` inside the Miami sea, `true` outside, or across its wall. */
export type BeyondSea = boolean | 'partial';
export interface MiamiIsland {
  id: MiamiIslandId;
  name: string;
  group: string;
  sourceShpRecord: number;
  /** [CUSP record, ring (0 outer), clip part (0 = whole)]. */
  sourceRings: [number, number, number][];
  areaM2: number;
  groundNavd88: { p05: number; p50: number; p95: number; p99: number };
  groundCoveragePct: number;
  beyondSea: BeyondSea;
  seaShare: number;
  access: 'bridge' | 'ferry-only' | 'boat-only';
  gameLand?: string;
  outline: Pt[];
  holes: Pt[][];
  /** Partial islands only: the outline cut at the sea wall, a boolean flag per piece. */
  seaParts?: { beyondSea: boolean; areaM2: number; outline: Pt[]; holes?: Pt[][] }[];
}
export interface MiamiIslandStreet {
  /** A streets.json item id (geometry, class, oneway and width are there). */
  street?: string;
  /** An added way: `osm-w…` (native OSM) or `<overture id>#beyond…` (the part past the sea wall). */
  id?: string;
  osm?: string;
  island: MiamiIslandId;
  class?: string;
  name?: string;
  oneway?: 'forward' | 'backward';
  lanes?: number;
  widthM?: number;
  widthSource?: 'osm-width' | 'osm-lanes' | 'class-default';
  bridge?: boolean;
  access?: 'private' | 'destination' | 'customers' | 'no';
  accessAt?: [number, number][];
  source?: string;
  continues?: string;
  beyondSea?: BeyondSea;
  points?: Pt[];
}
export interface MiamiIslandFeature {
  id: string;
  kind: string;
  osm: string;
  island: MiamiIslandId;
  name?: string;
  beyondSea: BeyondSea;
  /** Every piece of the same OSM element (same class) in landuse.json: the geometry is there. */
  landuse?: string[];
  /** `overture-2026-11-18.0`: past the sea wall, geometry here. */
  source?: string;
  point?: Pt;
  points?: Pt[];
  outline?: Pt[];
  holes?: Pt[][];
  parts?: { outline: Pt[]; holes?: Pt[][] }[];
  lines?: Pt[][];
}
export interface MiamiIslandLandmark {
  id: string;
  name: string;
  island: MiamiIslandId;
  role: string;
  site: Pt;
  positionUncertaintyM: number;
  source: 'noaa-ortho-2023' | 'usda-naip' | 'osm' | 'published' | 'lidar-2021';
  imageryYear?: number;
  beyondSea: BeyondSea;
  osm?: string;
  siteShiftM?: number;
  trace?: { point?: Pt; points?: Pt[]; outline?: Pt[]; holes?: Pt[][] };
  heightPublishedM?: number;
  heightLidarM?: number;
  notes: string;
  sourceUrls: string[];
}
export interface MiamiVegetationCell {
  /** The world 64 m cell's centre, packet-local. */
  center: Pt;
  island?: MiamiIslandId;
  density?: number;
  pixels?: number;
  inventoryTrees?: number;
}
export const loadIslands = (): Doc<MiamiIsland> => read<Doc<MiamiIsland>>('islands.json');
export const loadIslandStreets = (): Doc<MiamiIslandStreet> => read<Doc<MiamiIslandStreet>>('island-streets.json');
export const loadIslandFeatures = (): Doc<MiamiIslandFeature> => read<Doc<MiamiIslandFeature>>('island-features.json');
export const loadIslandLandmarks = (): Doc<MiamiIslandLandmark> => read<Doc<MiamiIslandLandmark>>('island-landmarks.json');
export const loadVegetationDensity = (): Doc<MiamiVegetationCell> => read<Doc<MiamiVegetationCell>>('vegetation-density.json');
