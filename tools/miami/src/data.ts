/**
 * Types and a loader for the MI0 Miami data in assets/miami (docs/MIAMI-ISLAND.md section 6). Written by
 * tools/miami/py (Overture/OSM outlines, NOAA 2021 LiDAR heights, NOAA CUSP shoreline, packet landmark facts).
 * Coordinates are world metres: x east, z south, Ocean Drive and 5th Street at MIAMI_ORIGIN.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIAMI_ORIGIN = [4500, -8188] as const;
export const MIAMI_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/miami');

export type RoofSource = 'lidar-2021' | 'osm-height' | 'osm-levels' | 'published' | 'planned' | 'estimate';
export type RoofConfidence = 'measured' | 'published' | 'estimated';
export type Appearance = 'existing' | 'future-complete' | 'construction' | 'cleared-lot' | 'omit';
export type Pt = [number, number];

export interface MiamiBuilding {
  id: string;
  osm: string;
  district: 'south-beach' | 'south-pointe' | 'brickell' | 'downtown' | 'outer';
  place?: string;
  outline: Pt[];
  holes?: Pt[][];
  /** Absent: OSM's own outline. `lidar-2021-hand`: redrawn from the LiDAR roof plan (tools/miami/py/handfix.py). */
  outlineSource?: 'lidar-2021-hand';
  roofM: number;
  roofSource: RoofSource;
  roofConfidence: RoofConfidence;
  /** Highest roof level with real area, for podium-plus-tower polygons (LiDAR `multi-level` flag). */
  roofTopM?: number;
  groundNavd88?: number;
  lidarFlags?: string[];
  /** `tower-in-podium` polygons whose tower is a neighbouring OSM footprint (its roof overhangs the shared edge). */
  towerIds?: string[];
  name?: string;
  levels?: number;
  landmark?: string;
  /** Owner point (world metres) and its 64 m cell (#1569, tools/miami/py/grid.py). */
  owner?: Pt;
  cell?: Pt;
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
  /** OSM outline (world metres) for a polygon that is not in buildings.json. */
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

/** assets/miami/civic.json (tools/miami/py/codex_civic.py): the Codex lane A civic research, world metres. */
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

const read = <T>(name: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name), 'utf8')) as T;

export const loadBuildings = (): Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] } =>
  read<Doc<MiamiBuilding> & { parts: MiamiBuildingPart[] }>('buildings.json');
export const loadLandmarks = (): Doc<MiamiLandmark> => read<Doc<MiamiLandmark>>('landmarks.json');
export const loadCivic = (): MiamiCivic => read<MiamiCivic>('civic.json');
