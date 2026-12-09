import { beachGround } from '../water';
import { openGround } from './ground-zones';
import type { BlockLayout } from './block';

/** What the tyres are on: paving (asphalt, concrete, sidewalk), or soft ground that only scrubs and throws dust. */
export type TyreSurface = 'hard' | 'sand' | 'grass';

/** The ground under (x, z): the beach (its land and the slope into the water), a lawn, else paving. */
export function tyreSurface(layout: BlockLayout, x: number, z: number): TyreSurface {
  if (layout.lands.some((l) => l.kind === 'sand' && x >= l.west && x <= l.east && z >= l.north && z <= l.south)) return 'sand';
  if (beachGround(layout.lands, x, z) !== undefined) return 'sand';
  for (const g of [openGround(layout), openGround(layout, 'strip')]) {
    const i = Math.floor(x - g.x0);
    const j = Math.floor(z - g.z0);
    if (i >= 0 && j >= 0 && i < g.cols && j < g.rows && g.open[j * g.cols + i] === 1) return 'grass';
  }
  return 'hard';
}
