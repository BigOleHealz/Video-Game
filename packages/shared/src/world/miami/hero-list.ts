/**
 * Real Miami's hero hotels (MI5 on, docs/miami/facades.md): drawn and made solid from their facade records
 * (hero-solids.ts), not the blockout. Not in the first download: the barrel has only their ids (heroes.ts, kept equal by
 * hero-colliders.test.ts). Add one in both, then `pnpm --filter @game/miami hero-footprints`.
 */
export interface MiamiHero {
  /** Landmark key (assets/miami/landmarks.json) and facade record name. */
  key: string;
  /** Footprint id (assets/miami/buildings.json). */
  buildingId: string;
  /** `?at=` place that shows it, if any. */
  place?: string;
}

export const MIAMI_HEROES: readonly MiamiHero[] = [
  { key: 'colony', buildingId: 'sb-w435587753', place: 'coloni' },
  { key: 'breakwater', buildingId: 'sb-w380875541', place: 'breakwaiter' },
  { key: 'clevelander', buildingId: 'sb-w688392280', place: 'brooklyner' },
  { key: 'cardozo', buildingId: 'sb-w380861903', place: 'cardoza' },
];
