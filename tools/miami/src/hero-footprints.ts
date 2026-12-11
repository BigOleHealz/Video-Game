/**
 * Writes assets/miami/hero-footprints.json: the footprint (outline, measured roof, ground height) of every MIAMI_HEROES
 * id, copied from buildings.json. The client's hero view (packages/client/src/miami/deco-heroes-view.ts) reads this small
 * file instead of the whole 3.4 MB buildings.json, which as a module would stay in the heap after Miami is freed.
 *
 * Run after buildings.json changes (py/build.py, py/handfix.py apply) or a hero joins MIAMI_HEROES:
 *
 *   pnpm --filter @game/miami hero-footprints
 *
 * facades.test.ts fails while the file differs from what this would write.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIAMI_HEROES } from '../../../packages/shared/src/world/miami/heroes.ts';
import { loadBuildings, MIAMI_DATA_DIR, type MiamiBuilding, type Pt } from './data.ts';

export const HERO_FOOTPRINTS_FILE = join(MIAMI_DATA_DIR, 'hero-footprints.json');
export const HERO_FOOTPRINTS_COMMAND = 'pnpm --filter @game/miami hero-footprints';

export interface HeroFootprintDoc {
  meta: { source: string; command: string };
  items: { id: string; outline: Pt[]; roofM: number; groundNavd88?: number }[];
}

/** The hero footprints, in MIAMI_HEROES order. Throws if a hero's id is not in buildings.json. */
export function heroFootprints(buildings: readonly MiamiBuilding[] = loadBuildings().items): HeroFootprintDoc {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const items = MIAMI_HEROES.map((h) => {
    const b = byId.get(h.buildingId);
    if (!b) throw new Error(`hero ${h.key}: footprint ${h.buildingId} is not in buildings.json`);
    return { id: b.id, outline: b.outline, roofM: b.roofM, ...(b.groundNavd88 !== undefined ? { groundNavd88: b.groundNavd88 } : {}) };
  });
  return { meta: { source: 'assets/miami/buildings.json, MIAMI_HEROES ids (OpenStreetMap outlines via Overture, NOAA 2021 LiDAR roofs)', command: HERO_FOOTPRINTS_COMMAND }, items };
}

/** The file's text: one footprint per line, so a re-traced outline shows as a one-line diff. */
export function heroFootprintsText(doc: HeroFootprintDoc = heroFootprints()): string {
  const items = doc.items.map((it) => `    ${JSON.stringify(it)}`).join(',\n');
  return `{\n  "meta": ${JSON.stringify(doc.meta)},\n  "items": [\n${items}\n  ]\n}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(HERO_FOOTPRINTS_FILE, heroFootprintsText());
  console.log(`wrote ${HERO_FOOTPRINTS_FILE}`);
}
