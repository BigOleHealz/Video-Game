/**
 * Real Miami's hero buildings (docs/MIAMI-ISLAND.md MI5 onwards): footprints dressed by a hand-written facade record
 * (assets/miami/facades/<key>.json, read by the client's Deco kit) instead of the blockout's plain massing. MI3's
 * blockout neither draws nor collides these ids: each hero's collider is its own zone part (blockout-physics.ts
 * heroPartsOf, keyed heroPartKey), made from its record (deco-facade.ts heroColliders, issue #1573). Each later landmark
 * phase appends its own. A new hero's footprint goes into assets/miami/hero-footprints.json and its record into
 * shared hero-data.ts (`pnpm --filter @game/miami hero-footprints` writes both).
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
