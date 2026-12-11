import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { HEADER_BYTES, MIAMI_TABLE_FORMAT, MIAMI_TABLE_MAGIC, SECTION_DEFLATE, SECTION_ENTRY_BYTES, STRINGS_COLUMN, WHOLE_TABLE, type MiamiColumn } from '../../../../packages/shared/src/world/miami/tables';

/**
 * Writes the MIAT container (format: packages/shared/src/world/miami/tables.ts, which reads it). Offline only.
 */

export interface SectionIn {
  /** Packet-local tile, or WHOLE_TABLE for both. */
  tx: number;
  tz: number;
  column: number;
  bytes: Uint8Array;
  /** Stored as raw deflate (already, or deflate it here: `deflate`). */
  deflated?: boolean;
  /** Deflate it here (level 9) when that saves bytes. */
  deflate?: boolean;
}

export interface TableIn {
  schemaVersion: number;
  records: number;
  /** SHA-256 hex of the sources. */
  sourceSha256: string;
  meta: Record<string, unknown>;
  sections: SectionIn[];
}

const pad4 = (n: number): number => (4 - (n % 4)) % 4;

export function writeMiamiTable(t: TableIn): Uint8Array {
  const meta = new TextEncoder().encode(JSON.stringify(t.meta));
  const stored = t.sections.map((s) => {
    if (s.deflated) return { s, bytes: s.bytes, flags: SECTION_DEFLATE };
    if (s.deflate) {
      const d = deflateRawSync(s.bytes, { level: 9 });
      if (d.byteLength < s.bytes.byteLength) return { s, bytes: new Uint8Array(d.buffer, d.byteOffset, d.byteLength), flags: SECTION_DEFLATE };
    }
    return { s, bytes: s.bytes, flags: 0 };
  });
  const metaEnd = HEADER_BYTES + 4 + meta.length;
  const dirStart = metaEnd + pad4(metaEnd);
  let at = dirStart + 4 + stored.length * SECTION_ENTRY_BYTES;
  const offsets = stored.map((x) => {
    at += pad4(at);
    const o = at;
    at += x.bytes.length;
    return o;
  });
  const out = new Uint8Array(at);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = MIAMI_TABLE_MAGIC.charCodeAt(i);
  view.setUint16(4, MIAMI_TABLE_FORMAT, true);
  view.setUint16(6, t.schemaVersion, true);
  view.setUint32(8, t.records, true);
  if (!/^[0-9a-f]{64}$/.test(t.sourceSha256)) throw new Error('writeMiamiTable: sourceSha256 must be 64 hex digits');
  for (let i = 0; i < 32; i++) out[12 + i] = parseInt(t.sourceSha256.slice(i * 2, i * 2 + 2), 16);
  view.setUint32(HEADER_BYTES, meta.length, true);
  out.set(meta, HEADER_BYTES + 4);
  view.setUint32(dirStart, stored.length, true);
  stored.forEach((x, i) => {
    const e = dirStart + 4 + i * SECTION_ENTRY_BYTES;
    if (x.s.tx < -32768 || x.s.tx > 32767 || x.s.tz < -32768 || x.s.tz > 32767) throw new Error('writeMiamiTable: tile index out of i16 range');
    view.setInt16(e, x.s.tx, true);
    view.setInt16(e + 2, x.s.tz, true);
    view.setUint16(e + 4, x.s.column, true);
    view.setUint16(e + 6, x.flags, true);
    view.setUint32(e + 8, offsets[i]!, true);
    view.setUint32(e + 12, x.bytes.length, true);
    out.set(x.bytes, offsets[i]!);
  });
  return out;
}

/** SHA-256 hex over the sources' bytes, in order (the header's sourceSha256). */
export function sourcesSha256(files: readonly Uint8Array[]): string {
  const h = createHash('sha256');
  for (const f of files) h.update(f);
  return h.digest('hex');
}

/**
 * The registry's columnar shape: records to one section a column (WHOLE_TABLE, deflated) plus the string table.
 * `get(record, column)` reads a value; numbers for f32/cm16/u8/u32, a string for `str`, [x, z][] for `line`.
 * `u8` columns map through `enums[name]` (a value not in the list throws: the registry must list every value).
 */
export function encodeColumns(records: readonly unknown[], columns: readonly MiamiColumn[], get: (r: unknown, c: MiamiColumn) => unknown, enums: Readonly<Record<string, readonly string[]>> = {}): { sections: SectionIn[]; strings: string[] } {
  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  const n = records.length;
  const sections: SectionIn[] = columns.map((c, column) => {
    let bytes: Uint8Array;
    switch (c.type) {
      case 'f32': {
        const a = new Float32Array(n);
        records.forEach((r, i) => (a[i] = num(get(r, c), c)));
        bytes = new Uint8Array(a.buffer);
        break;
      }
      case 'cm16': {
        const a = new Int16Array(n);
        records.forEach((r, i) => {
          const cm = Math.round(num(get(r, c), c) * 100);
          if (cm < -32768 || cm > 32767) throw new Error(`column ${c.name}: ${cm} cm is out of int16 range`);
          a[i] = cm;
        });
        bytes = new Uint8Array(a.buffer);
        break;
      }
      case 'u8': {
        const list = enums[c.name];
        if (!list || list.length > 256) throw new Error(`column ${c.name}: needs an enum list of at most 256 values`);
        const a = new Uint8Array(n);
        records.forEach((r, i) => {
          const k = list.indexOf(String(get(r, c)));
          if (k < 0) throw new Error(`column ${c.name}: ${JSON.stringify(get(r, c))} is not in its enum`);
          a[i] = k;
        });
        bytes = a;
        break;
      }
      case 'u32':
      case 'str': {
        const a = new Uint32Array(n);
        records.forEach((r, i) => {
          const v = get(r, c);
          if (c.type === 'u32') a[i] = num(v, c);
          else {
            const s = String(v ?? '');
            let k = stringIndex.get(s);
            if (k === undefined) stringIndex.set(s, (k = strings.push(s) - 1));
            a[i] = k;
          }
        });
        bytes = new Uint8Array(a.buffer);
        break;
      }
      case 'line': {
        const lines = records.map((r) => get(r, c) as readonly (readonly [number, number])[]);
        const offsets = new Uint32Array(n + 1);
        lines.forEach((l, i) => (offsets[i + 1] = offsets[i]! + l.length));
        const pts = new Float32Array(offsets[n]! * 2);
        let k = 0;
        for (const l of lines) {
          for (const [x, z] of l) {
            pts[k++] = x;
            pts[k++] = z;
          }
        }
        bytes = new Uint8Array(offsets.byteLength + pts.byteLength);
        bytes.set(new Uint8Array(offsets.buffer), 0);
        bytes.set(new Uint8Array(pts.buffer), offsets.byteLength);
        break;
      }
    }
    return { tx: WHOLE_TABLE, tz: WHOLE_TABLE, column, bytes, deflate: true };
  });
  if (strings.length) sections.push({ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: STRINGS_COLUMN, bytes: stringTable(strings), deflate: true });
  return { sections, strings };
}

function num(v: unknown, c: MiamiColumn): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`column ${c.name}: ${JSON.stringify(v)} is not a finite number`);
  return v;
}

function stringTable(strings: readonly string[]): Uint8Array {
  const enc = new TextEncoder();
  const parts = strings.map((s) => enc.encode(s));
  const out = new Uint8Array(parts.reduce((s, p) => s + 4 + p.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const p of parts) {
    view.setUint32(at, p.length, true);
    out.set(p, at + 4);
    at += 4 + p.length;
  }
  return out;
}
