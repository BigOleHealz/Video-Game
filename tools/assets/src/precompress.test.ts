import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { precompress } from './precompress';

describe('precompress', () => {
  it('writes a Brotli copy beside each model that decodes to the same bytes, once', () => {
    const out = mkdtempSync(join(tmpdir(), 'br-'));
    mkdirSync(join(out, 'models'));
    // Repetitive like meshopt streams, so it compresses.
    const model = Buffer.from('glTF'.repeat(5000));
    writeFileSync(join(out, 'models', 'a.lod0.0123456789.glb'), model);
    writeFileSync(join(out, 'models', 'b.webp'), Buffer.alloc(4000, 7));
    const first = precompress(out);
    expect(first.files).toBe(1);
    expect(brotliDecompressSync(readFileSync(join(out, 'models', 'a.lod0.0123456789.glb.br')))).toEqual(model);
    // Images are already compressed: never copied.
    expect(existsSync(join(out, 'models', 'b.webp.br'))).toBe(false);
    // Names are content hashed, so a second build leaves existing copies alone.
    expect(precompress(out).files).toBe(0);
  });

  it('skips a file Brotli cannot shrink', () => {
    const out = mkdtempSync(join(tmpdir(), 'br-'));
    const noise = randomBytes(4096);
    writeFileSync(join(out, 'noise.glb'), noise);
    expect(precompress(out).files).toBe(0);
    expect(existsSync(join(out, 'noise.glb.br'))).toBe(false);
  });
});
