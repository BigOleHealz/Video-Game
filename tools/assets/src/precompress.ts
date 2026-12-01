import { brotliCompressSync, constants } from 'node:zlib';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/**
 * Built file types worth sending as Brotli. Meshopt output is made to be followed by a general-purpose
 * compressor (its byte streams are laid out for it), and models were going over the wire raw: Brotli takes
 * about a quarter off the models and clip sets a player downloads at the spawn. Images and audio are
 * already compressed and gain nothing.
 */
export const PRECOMPRESSED = new Set(['.glb', '.hdr']);
/** Quality 9 is within 2% of 11 on these files at a twentieth of the time (about 6 s for every model). */
const QUALITY = 9;
/** A copy that saves less than this is not written, so the server sends the file as it is. */
const MIN_SAVING = 0.03;

export function brotli(bytes: Uint8Array): Buffer {
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength } });
}

/**
 * Writes a `.br` copy beside every built file of a compressible type under `root` that lacks one. Names are
 * content hashed, so an existing copy is always current. Returns the raw and compressed bytes it wrote.
 */
export function precompress(root: string): { files: number; raw: number; compressed: number } {
  const stats = { files: 0, raw: 0, compressed: 0 };
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (!PRECOMPRESSED.has(extname(name).toLowerCase()) || existsSync(`${path}.br`)) continue;
      const raw = readFileSync(path);
      const packed = brotli(raw);
      if (packed.byteLength > raw.byteLength * (1 - MIN_SAVING)) continue;
      writeFileSync(`${path}.br`, packed);
      stats.files++;
      stats.raw += raw.byteLength;
      stats.compressed += packed.byteLength;
    }
  };
  if (existsSync(root)) walk(root);
  return stats;
}
