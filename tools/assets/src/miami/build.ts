import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MiamiTableEntry } from '../../../../packages/shared/src/world/miami/tables';
import { writeMiamiTable } from './container';
import { MIAMI_TABLES, type MiamiTableSpec } from './registry';

/** Bump to rebuild every Miami table after a change to the container or this step. */
const MIAMI_STEP_VERSION = 1;

/** The content-hashed output name of a table (served under game-assets/, immutable). */
export function tableFileName(id: string, bytes: Uint8Array): string {
  return `${id}.${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.bin`;
}

/** The cache key of a table: its sources' bytes, its schema and this step's version. */
export function tableKey(repo: string, spec: MiamiTableSpec): string {
  const h = createHash('sha256').update(`miami v${MIAMI_STEP_VERSION} ${spec.id} s${spec.schemaVersion} ${spec.shipped.join(',')}`);
  for (const f of spec.sources) h.update(f).update(readFileSync(join(repo, f)));
  return h.digest('hex');
}

/**
 * Builds every registered table into `outRoot/miami/` (skipping one whose sources and schema haven't changed since
 * the cached build) and returns the manifest's `miami` section.
 */
export function buildMiamiTables(repo: string, outRoot: string, cache: Record<string, { key: string; entry: MiamiTableEntry }>, log: (s: string) => void = console.log): Record<string, MiamiTableEntry> {
  const out: Record<string, MiamiTableEntry> = {};
  mkdirSync(join(outRoot, 'miami'), { recursive: true });
  for (const spec of MIAMI_TABLES) {
    const key = tableKey(repo, spec);
    const cached = cache[`miami:${spec.id}`];
    if (cached?.key === key && existsSync(join(outRoot, cached.entry.file))) {
      out[spec.id] = cached.entry;
      continue;
    }
    const table = spec.build(repo);
    const bytes = writeMiamiTable(table);
    const file = tableFileName(spec.id, bytes);
    writeFileSync(join(outRoot, file), bytes);
    out[spec.id] = { file, bytes: bytes.byteLength, records: table.records, schemaVersion: spec.schemaVersion, sourceSha256: table.sourceSha256 };
    cache[`miami:${spec.id}`] = { key, entry: out[spec.id]! };
    const sourceBytes = spec.sources.reduce((s, f) => s + readFileSync(join(repo, f)).byteLength, 0);
    log(`${spec.id}: ${table.records} records, ${table.sections.length} sections, ${(bytes.byteLength / 1e3).toFixed(0)} KB (sources ${(sourceBytes / 1e3).toFixed(0)} KB)`);
  }
  return out;
}
