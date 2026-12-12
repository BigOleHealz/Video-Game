/**
 * Miami's small street furniture (#1442): runs the shared placement (packages/shared/src/world/miami/street-furniture.ts
 * miamiFurniturePoses) over the committed data and writes assets/miami/street-furniture-poses.json in packet-local
 * metres, which `pnpm assets` ships as the table `miami/furniture`. street-furniture.test.ts re-runs it and fails if the
 * committed file differs, so the shipped items are always the shared function's output.
 *
 * Keep-clear inputs: the street lights (#1440, assets/miami/street-lights.json) and street trees (#1445,
 * assets/miami/street-trees.json) are read when they exist, so furniture stays 1.5 m off every lamp post and tree pit.
 * When either lands (or changes), re-run this: the test says so.
 *
 *   pnpm miami:furniture          rewrite the file
 *   pnpm miami:furniture --check  fail unless the committed file is what a run makes
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLand } from '../../../packages/shared/src/world/block';
import { decodeBlockout, type MiamiBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide';
import { COAST_LANDINGS } from '../../../packages/shared/src/world/miami/crossings-data';
import type { MiamiStreetFurnitureTable } from '../../../packages/shared/src/world/miami/furniture';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { MIAMI_FURNITURE_KINDS, miamiFurniturePoses, type MiamiFurnitureLayout, type MiamiFurnitureStreet } from '../../../packages/shared/src/world/miami/street-furniture';
import { MIAMI_DATA_DIR, MIAMI_DATA_FRAME, readLocal, readPlaced } from './data';

export const STREET_FURNITURE_POSES_FILE = join(MIAMI_DATA_DIR, 'street-furniture-poses.json');
/** Keep-clear sources, read when present (packet-local rows starting x, z). */
export const KEEP_CLEAR_SOURCES = [
  { file: 'street-lights.json', key: 'lamps' },
  { file: 'street-trees.json', key: 'trees' },
] as const;

/** The file's rows: [x, z, yaw, kind, variant, mapped] (packet-local metres, enum indices). */
export type FurnitureRow = [number, number, number, number, number, 0 | 1];

export interface StreetFurniturePosesDoc {
  meta: {
    generator: string;
    frame: string;
    sources: string[];
    note: string;
    columns: string[];
    kinds: string[];
    counts: Record<string, number>;
  };
  items: FurnitureRow[];
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The placement's inputs as the tool reads them (tests reuse them). */
export function furnitureInputs(): { streets: MiamiFurnitureStreet[]; furniture: MiamiStreetFurnitureTable; blockout: MiamiBlockout; keepClear: { x: number; z: number }[]; keepSources: string[] } {
  // streets.json is packet-local: placed in the world through the frame (#1644); the furniture table's points stay
  // packet-local (the placement places them with miamiToWorld).
  const streets = readPlaced<{ items: MiamiFurnitureStreet[] }>('streets.json').items;
  const furniture = readLocal<MiamiStreetFurnitureTable>('street-furniture.json');
  const keepClear: { x: number; z: number }[] = [];
  const keepSources: string[] = [];
  for (const { file, key } of KEEP_CLEAR_SOURCES) {
    const path = join(MIAMI_DATA_DIR, file);
    if (!existsSync(path)) continue;
    keepSources.push(`assets/miami/${file}`);
    const rows = (JSON.parse(readFileSync(path, 'utf8')) as Record<string, number[][]>)[key] ?? [];
    for (const r of rows) keepClear.push(miamiToWorld(r[0]!, r[1]!));
  }
  return { streets, furniture, blockout: decodeBlockout(MIAMI_BLOCKOUT_DATA), keepClear, keepSources };
}

/** Runs the placement (the coast's rings give the land test). */
export function runFurniture(): { layout: MiamiFurnitureLayout; keepSources: string[] } {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  const { keepSources, ...input } = furnitureInputs();
  const lands = { lands: [...MIAMI_LANDS] };
  const layout = miamiFurniturePoses({ ...input, onLand: (x, z) => onLand(lands, x, z) });
  return { layout, keepSources };
}

export function computeStreetFurniture(): StreetFurniturePosesDoc {
  const { layout, keepSources } = runFurniture();
  const counts: Record<string, number> = {};
  for (const k of MIAMI_FURNITURE_KINDS) counts[k] = 0;
  for (const it of layout.items) counts[it.kind]!++;
  const items: FurnitureRow[] = layout.items.map((it) => {
    const p = miamiToLocal(it.x, it.z);
    return [r2(p.x), r2(p.z), r3(it.yaw), MIAMI_FURNITURE_KINDS.indexOf(it.kind), it.variant, it.mapped ? 1 : 0];
  });
  return {
    meta: {
      generator: 'tools/miami/src/street-furniture.ts (packages/shared/src/world/miami/street-furniture.ts miamiFurniturePoses)',
      frame: MIAMI_DATA_FRAME,
      sources: ['assets/miami/streets.json', 'assets/miami/street-furniture.json', 'packages/shared/src/world/miami/blockout-data.ts', 'packages/shared/src/world/miami/coast-data.ts', ...keepSources],
      note: 'Packet-local metres (world = local + MIAMI_ORIGIN). Placement by rule (#1442): the 114 mapped OpenStreetMap bus stops and shelters at their places, benches, bins, newspaper boxes, bike racks, pay stations, meters and hydrants by class defaults. Estimates: docs/miami/approximations.md, Small street furniture.',
      columns: ['x', 'z', 'yaw', 'kind', 'variant', 'mapped'],
      kinds: [...MIAMI_FURNITURE_KINDS],
      counts,
    },
    items,
  };
}

/** One item a line, so a diff shows what moved. */
export function formatStreetFurniture(doc: StreetFurniturePosesDoc): string {
  const head = JSON.stringify({ meta: doc.meta }, null, 2).replace(/\n}$/, '');
  return `${head},\n  "items": [\n${doc.items.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]\n}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = formatStreetFurniture(computeStreetFurniture());
  if (process.argv.includes('--check')) {
    if (readFileSync(STREET_FURNITURE_POSES_FILE, 'utf8') !== text) {
      console.error('assets/miami/street-furniture-poses.json is stale: run pnpm miami:furniture');
      process.exit(1);
    }
    console.log('street-furniture-poses.json is up to date');
  } else {
    writeFileSync(STREET_FURNITURE_POSES_FILE, text);
    const doc = JSON.parse(text) as StreetFurniturePosesDoc;
    console.log(`wrote ${doc.items.length} items`, doc.meta.counts);
  }
}
