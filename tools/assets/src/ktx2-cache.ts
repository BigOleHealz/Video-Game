import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KTX2_SETTINGS, KTX2_VERSION, type EncodeJob } from './ktx2';

/** Bump when the encoder's output changes for the same input (a new ktx2-encoder, a changed encodeImage). */
const ENCODER_ID = 'ktx2-encoder@0.6.0';

/** Everything an encode's output depends on. */
export function jobKey(job: EncodeJob): string {
  return createHash('sha256')
    .update(job.source)
    .update(JSON.stringify([job.width, job.height, job.kind, job.flip, KTX2_SETTINGS[job.kind], KTX2_VERSION, ENCODER_ID]))
    .digest('hex')
    .slice(0, 32);
}

/**
 * Model texture encodes, kept in the repository (assets/ktx2-cache) so a cold build (every Render deploy, every CI
 * run) reads them instead of spending ~8 minutes in the encoder. `sizes.json` holds the size of every encode the
 * pipeline has tried, including the ones it threw away for growing the file, so those are never tried again; only
 * kept encodes are stored as files. A build that changes a model's textures writes the new encodes here: commit them.
 */
export class Ktx2Cache {
  private sizes: Record<string, number>;
  private looked = new Set<string>();
  private kept = new Set<string>();
  /** Encodes this build had to run (each one is new to the cache). */
  misses = 0;

  constructor(
    private dir: string,
    private encode: (job: EncodeJob) => Promise<Uint8Array>,
  ) {
    const index = join(dir, 'sizes.json');
    this.sizes = existsSync(index) ? (JSON.parse(readFileSync(index, 'utf8')) as Record<string, number>) : {};
  }

  /** The size the job's encode came out at before, when the cache has tried it. */
  knownSize(job: EncodeJob): number | undefined {
    const key = jobKey(job);
    this.looked.add(key);
    return this.sizes[key];
  }

  /** The job's encode, read from the cache when it has it. */
  async get(job: EncodeJob): Promise<Uint8Array> {
    const key = jobKey(job);
    this.looked.add(key);
    const file = join(this.dir, `${key}.ktx2`);
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
    this.misses++;
    const bytes = await this.encode(job);
    this.sizes[key] = bytes.byteLength;
    return bytes;
  }

  /** Stores an encode the build kept, so later builds read it. */
  keep(job: EncodeJob, bytes: Uint8Array): void {
    const key = jobKey(job);
    this.kept.add(key);
    const file = join(this.dir, `${key}.ktx2`);
    if (existsSync(file)) return;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(file, bytes);
  }

  /**
   * Writes the size index. With `prune` (only after a build that looked at every model), drops what no model uses any
   * more: sizes nothing looked up and files nothing kept.
   */
  save(prune: boolean): void {
    mkdirSync(this.dir, { recursive: true });
    if (prune) {
      for (const key of Object.keys(this.sizes)) if (!this.looked.has(key)) delete this.sizes[key];
      for (const name of readdirSync(this.dir)) {
        if (name.endsWith('.ktx2') && !this.kept.has(name.slice(0, -'.ktx2'.length))) rmSync(join(this.dir, name));
      }
    }
    const sorted = Object.fromEntries(Object.entries(this.sizes).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(join(this.dir, 'sizes.json'), `${JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"')}\n`);
  }
}
