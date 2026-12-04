import { coastBounds, sampleCoast, type CoastPolygon } from './coast-polygon';
import type { RoutePoint } from './coast-route';
import type { TropicalIslandPlan } from './tropical-island';

/** Local metres. The two re-entrant mangrove shores leave a broad dry ridge between them. */
export const MANGROVE_KEY_COAST: CoastPolygon = { vertices: [
  { x: 18, z: 105, edge: 'mangrove' },
  { x: 30, z: 78, edge: 'mangrove' },
  { x: 61, z: 57, edge: 'mangrove' },
  { x: 98, z: 47, edge: 'mangrove' },
  { x: 135, z: 52, edge: 'mangrove' },
  { x: 156, z: 65, edge: 'mangrove' },
  { x: 150, z: 84, edge: 'mangrove' },
  { x: 155, z: 108, edge: 'mangrove' },
  { x: 174, z: 116, edge: 'mangrove' },
  { x: 191, z: 105, edge: 'mangrove' },
  { x: 198, z: 79, edge: 'mangrove' },
  { x: 219, z: 66, edge: 'mangrove' },
  { x: 249, z: 73, edge: 'mangrove' },
  { x: 280, z: 91, edge: 'mangrove' },
  { x: 316, z: 112, edge: 'limestone' },
  { x: 334, z: 129, edge: 'limestone' },
  { x: 322, z: 148, edge: 'limestone' },
  { x: 300, z: 155, edge: 'mangrove' },
  { x: 280, z: 159, edge: 'mangrove' },
  { x: 259, z: 173, edge: 'mangrove' },
  { x: 244, z: 199, edge: 'mangrove' },
  { x: 223, z: 207, edge: 'mangrove' },
  { x: 205, z: 191, edge: 'mangrove' },
  { x: 190, z: 174, edge: 'mangrove' },
  { x: 171, z: 172, edge: 'mangrove' },
  { x: 155, z: 186, edge: 'mangrove' },
  { x: 153, z: 218, edge: 'mangrove' },
  { x: 133, z: 229, edge: 'mangrove' },
  { x: 108, z: 229, edge: 'mangrove' },
  { x: 85, z: 238, edge: 'sand' },
  { x: 60, z: 235, edge: 'sand' },
  { x: 38, z: 217, edge: 'sand' },
  { x: 20, z: 190, edge: 'mangrove' },
  { x: 13, z: 155, edge: 'mangrove' },
] };

/** Sand-and-shell ridge, with submerged margins and no artificial tide cycle. */
export function mangroveKeyHeight(x: number, z: number): number {
  const inland = Math.max(0, -sampleCoast(MANGROVE_KEY_COAST, x, z).distance);
  const ridge = 0.94 + 0.06 * Math.sin(x * 0.025) + 0.04 * Math.cos(z * 0.032);
  return Math.min(2.6, inland * 0.075) * ridge;
}

/** Walk the higher ridge and return past both root-lined inlets. */
export const MANGROVE_KEY_WALK: readonly RoutePoint[] = [
  { x: 53, z: 223 }, { x: 70, z: 190 }, { x: 89, z: 154 },
  { x: 108, z: 105 }, { x: 137, z: 128 }, { x: 168, z: 146 },
  { x: 139, z: 169 }, { x: 104, z: 183 }, { x: 72, z: 204 },
  { x: 53, z: 223 },
];

/** Optional shallow north-notch visit; swimmers/waders retrace to the dry ridge. */
export const MANGROVE_KEY_WADE: readonly RoutePoint[] = [
  { x: 137, z: 128 }, { x: 153, z: 126 }, { x: 170, z: 105 },
  { x: 153, z: 126 }, { x: 137, z: 128 },
];

export const MANGROVE_KEY_LOCAL: TropicalIslandPlan = {
  land: {
    name: 'Mangrove Key', kind: 'land', ...coastBounds(MANGROVE_KEY_COAST),
    coast: MANGROVE_KEY_COAST, terrainHeight: mangroveKeyHeight,
  },
  apronReach: 40,
  landing: {
    approach: [{ x: -7, z: 307 }, { x: 37, z: 242 }],
    turn: { x: 25, z: 257 }, exit: { x: 53, z: 223 },
  },
  walkRoute: MANGROVE_KEY_WALK,
  pois: [
    { id: 'mangrove-key-landing', kind: 'landing', label: 'Mangrove Key landing', x: 53, z: 223 },
    { id: 'mangrove-key-overlook', kind: 'overlook', label: 'Mangrove wildlife overlook', x: 108, z: 105 },
  ],
};
