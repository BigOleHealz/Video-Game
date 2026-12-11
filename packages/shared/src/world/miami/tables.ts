/**
 * Miami's data tables as the game reads them (#1551, docs/miami/ARCHITECTURE.md section 2 "Data tables"): `pnpm assets`
 * (tools/assets/src/miami/) builds each registered table from `assets/miami/` into one content-hashed `.bin` under
 * `dist-assets/miami/` with a manifest id (`miami/ground`, ...). This module reads that container: pure, no DOM, no `fs`,
 * no zlib (sections stored deflated are inflated by the caller, which knows its platform: node's zlib on the server,
 * DecompressionStream in the browser).
 *
 * The container ("MIAT", little-endian):
 *
 *   0   'MIAT'
 *   4   u16 format version (MIAMI_TABLE_FORMAT)
 *   6   u16 schema version (the table's own, from the registry)
 *   8   u32 record count
 *   12  32 bytes: SHA-256 of the table's source files, in registry order
 *   44  u32 meta length, then the meta as UTF-8 JSON (the registry's shipped fields only), padded to 4 bytes
 *   ..  u32 section count, then 16 bytes a section: i16 tx, i16 tz, u16 column, u16 flags, u32 offset, u32 length
 *   ..  the sections, each starting on a 4-byte boundary (so a typed array can view one in place)
 *
 * A section is one column of one tile. `tx, tz` are packet-local tile indices (world tile minus the tile holding
 * MIAMI_ORIGIN, so a whole-tile move of the frame changes no file), or WHOLE_TABLE for a table that isn't split by tile.
 * `column` indexes the meta's `columns` list where the table has one. Flag 1: the section is raw deflate.
 *
 * A table is loaded whole (they are small: the ground is 0.5 MB) and kept as these compressed sections; a reader
 * decodes the tiles it needs and drops them again (the ground: ground-store.ts).
 */

export const MIAMI_TABLE_MAGIC = 'MIAT';
export const MIAMI_TABLE_FORMAT = 1;
/** The tile index of a section that isn't one tile's. */
export const WHOLE_TABLE = -32768;
/** Section flag: the bytes are raw deflate. */
export const SECTION_DEFLATE = 1;
export const HEADER_BYTES = 44;
export const SECTION_ENTRY_BYTES = 16;

/** The tables `pnpm assets` builds (tools/assets/src/miami/registry.ts). Game code names a table only by its id. */
export const MIAMI_TABLE_IDS = ['miami/ground', 'miami/bathymetry'] as const;
export type MiamiTableId = (typeof MIAMI_TABLE_IDS)[number];

/** A table's manifest entry (dist-assets/manifest.json `miami`). */
export interface MiamiTableEntry {
  /** Path under game-assets/, content-hashed. */
  readonly file: string;
  readonly bytes: number;
  readonly records: number;
  readonly schemaVersion: number;
  /** SHA-256 (hex) of the table's source files, as in the header. */
  readonly sourceSha256: string;
}

export interface MiamiTableSection {
  readonly tx: number;
  readonly tz: number;
  readonly column: number;
  readonly flags: number;
  readonly offset: number;
  readonly length: number;
}

/** A decoded container: header, meta and the section directory over the file's bytes (nothing copied). */
export interface MiamiTableFile {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly records: number;
  readonly sourceSha256: string;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly sections: readonly MiamiTableSection[];
  /** The bytes, 4-byte aligned (section views rely on it). */
  readonly bytes: Uint8Array;
}

/** UTF-8 to a string by hand: shared has no DOM or node typings (TextDecoder), and the strings here are small. */
export function utf8(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++]!;
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 0x1f) << 6) | (b[i++]! & 0x3f);
    else if (c < 0xf0) cp = ((c & 0x0f) << 12) | ((b[i++]! & 0x3f) << 6) | (b[i++]! & 0x3f);
    else cp = ((c & 0x07) << 18) | ((b[i++]! & 0x3f) << 12) | ((b[i++]! & 0x3f) << 6) | (b[i++]! & 0x3f);
    out += String.fromCodePoint(cp);
  }
  return out;
}

/** Copies the bytes when they don't start on a 4-byte boundary (a node Buffer from the pool may not). */
function aligned(bytes: Uint8Array): Uint8Array {
  return bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
}

/** Reads a container's header and directory. Throws on a wrong magic, format or a section past the end. */
export function readMiamiTable(input: Uint8Array): MiamiTableFile {
  const bytes = aligned(input);
  if (bytes.length < HEADER_BYTES + 8) throw new Error('Miami table: too short');
  const magic = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (magic !== MIAMI_TABLE_MAGIC) throw new Error(`Miami table: bad magic ${JSON.stringify(magic)}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const formatVersion = view.getUint16(4, true);
  if (formatVersion !== MIAMI_TABLE_FORMAT) throw new Error(`Miami table: format ${formatVersion}, this build reads ${MIAMI_TABLE_FORMAT}`);
  let sha = '';
  for (let i = 12; i < 44; i++) sha += bytes[i]!.toString(16).padStart(2, '0');
  const metaLength = view.getUint32(HEADER_BYTES, true);
  const metaStart = HEADER_BYTES + 4;
  if (metaStart + metaLength > bytes.length) throw new Error('Miami table: meta runs past the end');
  const meta = JSON.parse(utf8(bytes.subarray(metaStart, metaStart + metaLength))) as Record<string, unknown>;
  let at = metaStart + metaLength;
  at += (4 - (at % 4)) % 4;
  const count = view.getUint32(at, true);
  at += 4;
  const sections: MiamiTableSection[] = [];
  for (let i = 0; i < count; i++, at += SECTION_ENTRY_BYTES) {
    const s = { tx: view.getInt16(at, true), tz: view.getInt16(at + 2, true), column: view.getUint16(at + 4, true), flags: view.getUint16(at + 6, true), offset: view.getUint32(at + 8, true), length: view.getUint32(at + 12, true) };
    if (s.offset + s.length > bytes.length || s.offset % 4) throw new Error(`Miami table: section ${i} is out of bounds or unaligned`);
    sections.push(Object.freeze(s));
  }
  return Object.freeze({ formatVersion, schemaVersion: view.getUint16(6, true), records: view.getUint32(8, true), sourceSha256: sha, meta: Object.freeze(meta), sections: Object.freeze(sections), bytes });
}

/** A section's stored bytes (still deflated if its flag says so). A view: nothing copied. */
export function sectionBytes(file: MiamiTableFile, s: MiamiTableSection): Uint8Array {
  return file.bytes.subarray(s.offset, s.offset + s.length);
}

/** The section for a tile (packet-local) and column, or undefined. */
export function findSection(file: MiamiTableFile, tx: number, tz: number, column = 0): MiamiTableSection | undefined {
  return file.sections.find((s) => s.tx === tx && s.tz === tz && s.column === column);
}

/** Inflates raw deflate: the platform's (node zlib or the browser's DecompressionStream), given by the caller. */
export type Inflate = (deflated: Uint8Array) => Promise<Uint8Array>;

/** A section's bytes, inflated when stored deflated. */
export async function sectionData(file: MiamiTableFile, s: MiamiTableSection, inflate: Inflate): Promise<Uint8Array> {
  const raw = sectionBytes(file, s);
  return s.flags & SECTION_DEFLATE ? aligned(await inflate(raw)) : raw;
}

/**
 * Columns: how a table's records are laid out when it has the registry's columnar shape (meta `columns`, one section
 * per column, or per column and tile). Every column holds one value per record, in record order.
 *
 * - `f32`: world or packet-local metres, Float32Array
 * - `cm16`: heights in centimetres, Int16Array (half a centimetre of rounding at most)
 * - `u8`: an enum, Uint8Array indexing meta `enums[name]`
 * - `u32`: counts and ids, Uint32Array
 * - `str`: Uint32Array indexing the string table (meta `strings`: deduplicated, in the strings section)
 * - `line`: a polyline per record: Uint32Array offsets (records + 1, in points) then Float32Array x, z pairs
 */
export type MiamiColumnType = 'f32' | 'cm16' | 'u8' | 'u32' | 'str' | 'line';
export interface MiamiColumn {
  readonly name: string;
  readonly type: MiamiColumnType;
}
/** The column index of the string table's section in a columnar table. */
export const STRINGS_COLUMN = 0xffff;

/** A decoded column (frozen typed arrays: tables are shared by every room in a process and never change). */
export type MiamiColumnData = Float32Array | Int16Array | Uint8Array | Uint32Array | { readonly offsets: Uint32Array; readonly points: Float32Array };

/** Views one column's (inflated) bytes as its typed array. */
export function columnView(type: MiamiColumnType, data: Uint8Array, records: number): MiamiColumnData {
  const { buffer, byteOffset } = data;
  switch (type) {
    case 'f32':
      return new Float32Array(buffer, byteOffset, records);
    case 'cm16':
      return new Int16Array(buffer, byteOffset, records);
    case 'u8':
      return new Uint8Array(buffer, byteOffset, records);
    case 'u32':
    case 'str':
      return new Uint32Array(buffer, byteOffset, records);
    case 'line': {
      const offsets = new Uint32Array(buffer, byteOffset, records + 1);
      const points = new Float32Array(buffer, byteOffset + (records + 1) * 4, offsets[records]! * 2);
      return { offsets, points };
    }
  }
}

/** The string table: UTF-8 strings each preceded by its u32 byte length, in index order. */
export function readStrings(data: Uint8Array): string[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: string[] = [];
  for (let at = 0; at < data.length; ) {
    const n = view.getUint32(at, true);
    out.push(utf8(data.subarray(at + 4, at + 4 + n)));
    at += 4 + n;
  }
  return out;
}

/** Packs a packet-local tile into a number key (for maps of a table's tiles). */
export const localTileKey = (tx: number, tz: number): number => (tx + 32768) * 65536 + (tz + 32768);
