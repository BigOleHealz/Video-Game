import { sampleCoast, type CoastPolygon } from './coast-polygon';
import type { TropicalIslandPlan } from './tropical-island';
import { SUNBREAK_CACHE, SUNBREAK_CAVE_MESH, SUNBREAK_DRY_ENTRY, SUNBREAK_NORTH_EXIT, SUNBREAK_SEA_MOUTH, SUNBREAK_TERRAIN_CUTOUTS } from '../sunbreak-caves';
import { TreasureKind } from '../reef';

/** The crescent bends around a sheltered west-facing pocket. All coordinates are local metres. */
export const PALM_CAY_COAST: CoastPolygon = { vertices: [
  { x: 60, z: 55, edge: 'limestone' },
  { x: 120, z: 20, edge: 'limestone' },
  { x: 230, z: 18, edge: 'limestone' },
  { x: 320, z: 25, edge: 'limestone' },
  { x: 378, z: 53, edge: 'limestone' },
  { x: 424, z: 95, edge: 'limestone' },
  { x: 432, z: 145, edge: 'limestone' },
  { x: 410, z: 187, edge: 'limestone' },
  { x: 365, z: 205, edge: 'limestone' },
  { x: 345, z: 243, edge: 'sand' },
  { x: 270, z: 270, edge: 'sand' },
  { x: 185, z: 266, edge: 'sand' },
  { x: 120, z: 245, edge: 'sand' },
  { x: 90, z: 225, edge: 'sand' },
  { x: 45, z: 205, edge: 'sand' },
  { x: 125, z: 195, edge: 'sand' },
  { x: 130, z: 155, edge: 'sand' },
  { x: 45, z: 145, edge: 'sand' },
  { x: 25, z: 112, edge: 'limestone' },
] };

/** Thin reef limestone and organic soil rise gently from the sea-level edge to a 3.8 m hammock. */
export function palmCayHeight(x: number, z: number): number {
  const inland = Math.max(0, -sampleCoast(PALM_CAY_COAST, x, z).distance);
  const shoulder = Math.min(1, inland / 24);
  const undulation = 0.045 * Math.sin(x / 17) * Math.sin(z / 21) * shoulder;
  return Math.max(0, Math.min(3.8, inland * 0.18 + undulation));
}

/** One shoreline and one water approach serve both current small boat hulls. */
export const PALM_CAY: TropicalIslandPlan = {
  land: {
    name: 'Palm Cay', kind: 'land', west: 25, east: 432, north: 18, south: 270,
    coast: PALM_CAY_COAST,
    terrainHeight: palmCayHeight,
    terrainCutouts: SUNBREAK_TERRAIN_CUTOUTS,
    coastMouths: [
      { edgeIndex: 5, from: 0.57, to: 0.78, bottomY: -1.6, topY: 0.8 },
      { edgeIndex: 1, from: 0.79, to: 0.89, bottomY: -1.6, topY: 0.1 },
    ],
    interiorCollision: [SUNBREAK_CAVE_MESH],
  },
  apronReach: 42,
  landing: {
    approach: [{ x: 20, z: 175 }, { x: 68, z: 175 }, { x: 108, z: 175 }],
    turn: { x: 98, z: 175 },
    exit: { x: 128, z: 175 },
  },
  walkRoute: [
    { x: 138, z: 175 }, { x: 145, z: 139 }, { x: 192, z: 90 },
    { x: 255, z: 70 }, { x: 300, z: 89 }, { x: 295, z: 145 },
    { x: 270, z: 191 }, { x: 212, z: 217 }, { x: 160, z: 213 },
    { x: 138, z: 175 },
  ],
  pois: [
    { id: 'palm-cay-landing', label: 'Palm Cay cove', kind: 'landing', x: 128, z: 175 },
    { id: 'sunbreak-dry-entry', label: 'Sunbreak Caves', kind: 'cave-dry', ...SUNBREAK_DRY_ENTRY },
    { id: 'sunbreak-north-exit', label: 'North shore exit', kind: 'cave-dry', ...SUNBREAK_NORTH_EXIT },
    { id: 'sunbreak-sea-mouth', label: 'Sunbreak sea mouth', kind: 'cave-sea', ...SUNBREAK_SEA_MOUTH },
    { id: 'palm-cay-rise', label: 'Palm Cay rise', kind: 'viewpoint', x: 226, z: 80 },
  ],
  cache: { ...SUNBREAK_CACHE, kind: TreasureKind.Coins },
};
