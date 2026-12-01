/**
 * One-off importer for the CC0 PBR materials listed in assets/materials/materials.json.
 * Downloads each ambientCG 1K-JPG set and packs it into the three source maps the pipeline
 * reads: color.jpg, normal.jpg (OpenGL convention) and orm.jpg (R = ambient occlusion,
 * G = roughness, B = metalness, as three.js reads them). Run with `pnpm --filter @game/assets
 * import-materials`; it skips materials that already have all three maps.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const repo = resolve(import.meta.dirname, '../../..');
const root = join(repo, 'assets/materials');
const SIZE = 1024;

interface Entry {
  source: 'ambientCG' | 'Sketchfab';
  asset: string;
  tile: number;
}

const materials = JSON.parse(readFileSync(join(root, 'materials.json'), 'utf8')) as Record<string, Entry>;

async function channel(file: string | undefined, fallback: number): Promise<Buffer> {
  if (!file) return Buffer.alloc(SIZE * SIZE, fallback);
  return sharp(file).resize(SIZE, SIZE).greyscale().extractChannel(0).raw().toBuffer();
}

for (const [id, entry] of Object.entries(materials)) {
  const out = join(root, id);
  if (['color.jpg', 'normal.jpg', 'orm.jpg'].every((f) => existsSync(join(out, f)))) continue;
  const work = mkdtempSync(join(tmpdir(), `material-${id}-`));
  try {
    const zip = join(work, 'set.zip');
    const res = await fetch(`https://ambientcg.com/get?file=${entry.asset}_1K-JPG.zip`);
    if (!res.ok) throw new Error(`${entry.asset}: HTTP ${res.status}`);
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    execFileSync('unzip', ['-oq', zip, '-d', work]);
    const find = (suffix: string) => readdirSync(work).find((f) => f.endsWith(`_${suffix}.jpg`));
    const path = (suffix: string) => {
      const f = find(suffix);
      return f ? join(work, f) : undefined;
    };
    mkdirSync(out, { recursive: true });
    await sharp(path('Color')).resize(SIZE, SIZE).jpeg({ quality: 90, mozjpeg: true }).toFile(join(out, 'color.jpg'));
    await sharp(path('NormalGL')).resize(SIZE, SIZE).jpeg({ quality: 92, mozjpeg: true }).toFile(join(out, 'normal.jpg'));
    const [ao, rough, metal] = await Promise.all([channel(path('AmbientOcclusion'), 255), channel(path('Roughness'), 200), channel(path('Metalness'), 0)]);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      orm[i * 3] = ao[i]!;
      orm[i * 3 + 1] = rough[i]!;
      orm[i * 3 + 2] = metal[i]!;
    }
    await sharp(orm, { raw: { width: SIZE, height: SIZE, channels: 3 } }).jpeg({ quality: 90, mozjpeg: true }).toFile(join(out, 'orm.jpg'));
    console.log(`${id}: ${entry.asset}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
