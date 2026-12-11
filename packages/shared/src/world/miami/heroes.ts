/**
 * Real Miami's hero buildings (docs/MIAMI-ISLAND.md MI5 onwards): footprints dressed by a hand-written facade record
 * (assets/miami/facades/<key>.json, read by the client's Deco kit) instead of the blockout's plain massing. The heroes
 * have no colliders of their own: until MI3's blockout (branch miami-blockout) lands they have none at all; it keeps a
 * solid collider for every footprint, heroes included, and only skips drawing massing for these ids. Each later
 * landmark phase appends its own. A new hero's footprint goes into assets/miami/hero-footprints.json too
 * (`pnpm --filter @game/miami hero-footprints`).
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

export const MIAMI_HERO_IDS: ReadonlySet<string> = new Set(MIAMI_HEROES.map((h) => h.buildingId));

export const isMiamiHero = (buildingId: string): boolean => MIAMI_HERO_IDS.has(buildingId);
