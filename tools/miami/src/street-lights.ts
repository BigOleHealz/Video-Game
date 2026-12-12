/**
 * Miami's street lights (#1440): runs the shared placement (packages/shared/src/world/miami/street-lights.ts) over the
 * committed data and writes assets/miami/street-lights.json in packet-local metres, which `pnpm assets` ships as the
 * table `miami/lamps`. street-lights.test.ts re-runs it and fails if the committed file differs, so the shipped lamps
 * are always the shared function's output.
 *
 *   pnpm miami:lamps          rewrite the file
 *   pnpm miami:lamps --check  fail unless the committed file is what a run makes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import type { MiamiStreetFurnitureTable } from '../../../packages/shared/src/world/miami/furniture';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, miamiLampPoses, type MiamiLampStreet } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_DATA_DIR } from './data';

export const STREET_LIGHTS_FILE = join(MIAMI_DATA_DIR, 'street-lights.json');

/** The file's lamp rows: [x, z, yaw, type, tint, span, mapped] (packet-local metres, enum indices). */
export type LampRow = [number, number, number, number, number, number, 0 | 1];

export interface StreetLightsDoc {
  meta: {
    generator: string;
    frame: string;
    sources: string[];
    note: string;
    columns: string[];
    types: string[];
    tints: string[];
    counts: Record<string, number>;
  };
  lamps: LampRow[];
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export function computeStreetLights(): StreetLightsDoc {
  const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: MiamiLampStreet[] }).items;
  const furniture = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'street-furniture.json'), 'utf8')) as MiamiStreetFurnitureTable;
  const lamps = miamiLampPoses({ streets, furniture, blockout: decodeBlockout(MIAMI_BLOCKOUT_DATA) });
  const counts: Record<string, number> = {};
  for (const l of lamps) counts[l.type] = (counts[l.type] ?? 0) + 1;
  const rows: LampRow[] = lamps.map((l) => {
    const p = miamiToLocal(l.x, l.z);
    return [r2(p.x), r2(p.z), r3(l.yaw), MIAMI_LAMP_TYPES.indexOf(l.type), MIAMI_LAMP_TINTS.indexOf(l.tint), r2(l.span), l.mapped ? 1 : 0];
  });
  return {
    meta: {
      generator: 'tools/miami/src/street-lights.ts (packages/shared/src/world/miami/street-lights.ts miamiLampPoses)',
      frame: 'packet-local metres (world = local + MIAMI_ORIGIN)',
      sources: ['assets/miami/streets.json', 'assets/miami/street-furniture.json', 'packages/shared/src/world/miami/blockout-data.ts'],
      note: 'Placement by rule (#1440): the 22 mapped OpenStreetMap lamps at their places, defaults per street section or class elsewhere. Estimates: docs/miami/approximations.md, Street lights.',
      columns: ['x', 'z', 'yaw', 'type', 'tint', 'span', 'mapped'],
      types: [...MIAMI_LAMP_TYPES],
      tints: [...MIAMI_LAMP_TINTS],
      counts,
    },
    lamps: rows,
  };
}

/** One lamp a line, so a diff shows what moved. */
export function formatStreetLights(doc: StreetLightsDoc): string {
  const head = JSON.stringify({ meta: doc.meta }, null, 2).replace(/\n}$/, '');
  return `${head},\n  "lamps": [\n${doc.lamps.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]\n}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = formatStreetLights(computeStreetLights());
  if (process.argv.includes('--check')) {
    if (readFileSync(STREET_LIGHTS_FILE, 'utf8') !== text) {
      console.error('assets/miami/street-lights.json is stale: run pnpm miami:lamps');
      process.exit(1);
    }
    console.log('street-lights.json is up to date');
  } else {
    writeFileSync(STREET_LIGHTS_FILE, text);
    const doc = JSON.parse(text) as StreetLightsDoc;
    console.log(`wrote ${doc.lamps.length} lamps`, doc.meta.counts);
  }
}
