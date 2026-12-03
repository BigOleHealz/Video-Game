import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

/** Which map of a PBR texture set an image is: decides the Basis mode and colour space. */
export type MapKind = 'color' | 'normal' | 'orm';

/**
 * Basis settings per map kind, for KTX2 GPU textures that stay block-compressed in GPU memory (BC7/BC1 on desktop,
 * ASTC/ETC2 on phones) instead of unpacking to RGBA8 like WebP does: a quarter to an eighth of the memory.
 * - Colour: ETC1S, perceptual, with the sRGB transfer function in the file so the loader samples it as sRGB.
 *   ETC1S colour files come out smaller than the WebP they replace.
 * - Normal: ETC1S with Basis' normal-map preset (linear, tuned for vectors). UASTC keeps finer detail but its files
 *   are 5-8x the WebP's, which the first-download budget can't take.
 * - ORM: ETC1S, linear. Roughness/AO/metal maps are mostly smooth, so they compress to almost nothing.
 */
export const KTX2_SETTINGS: Record<MapKind, { qualityLevel: number; normal: boolean; srgb: boolean }> = {
  color: { qualityLevel: 128, normal: false, srgb: true },
  normal: { qualityLevel: 192, normal: true, srgb: false },
  orm: { qualityLevel: 64, normal: false, srgb: false },
};

/** Bump when the settings above change, to re-encode every map. */
export const KTX2_VERSION = 2;

/**
 * Encodes one map as a mipmapped KTX2 at `size` px square. The image is flipped vertically first: KTX2 textures upload
 * top row first with flipY off, while the WebP maps they replace were flipped by the browser on upload. Without the flip
 * every tiling pattern would mirror and normal maps would light bumps from below.
 */
export async function encodeMap(source: Buffer | string, size: number, kind: MapKind): Promise<Uint8Array> {
  return encodeImage({ source, width: size, height: size, kind, flip: true });
}

/** One image to encode: resized to `width` x `height` (each a multiple of 4, as WebGPU's block formats need). */
export interface EncodeJob {
  source: Uint8Array | string;
  width: number;
  height: number;
  kind: MapKind;
  /** Flip vertically first: for maps the browser used to flip on upload (material sets), not glTF textures. */
  flip: boolean;
}

/** Encodes one image as a mipmapped KTX2 with the settings for its kind. Alpha is kept when the image has any. */
export async function encodeImage(job: EncodeJob): Promise<Uint8Array> {
  const s = KTX2_SETTINGS[job.kind];
  return encodeToKTX2(new Uint8Array(0), {
    isUASTC: false,
    qualityLevel: s.qualityLevel,
    compressionLevel: 2,
    isNormalMap: s.normal,
    isPerceptual: s.srgb,
    isSetKTX2SRGBTransferFunc: s.srgb,
    generateMipmap: true,
    isKTX2File: true,
    imageDecoder: async () => {
      let img = sharp(job.source).resize(job.width, job.height, { fit: 'fill' });
      if (job.flip) img = img.flip();
      const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
    },
  });
}

/**
 * PSNR (dB) of a map at `size` against the same map halved and scaled back up: how much detail the full size adds. At
 * SAME_DETAIL_DB or more the difference is below what JPEG at quality 90 loses, so the half-size file is drawn in its place.
 * That matters for KTX2 more than it did for WebP: a smooth 1024 px map was a few KB of WebP but is ~140 KB of ETC1S, and
 * it costs four times the GPU memory of the half-size map for nothing visible.
 */
export async function upscaleFidelity(source: Buffer | string, size: number): Promise<number> {
  const full = await sharp(source).resize(size, size).removeAlpha().raw().toBuffer();
  const half = await sharp(source).resize(size >> 1, size >> 1).png().toBuffer();
  const back = await sharp(half).resize(size, size).removeAlpha().raw().toBuffer();
  return psnr(full, back);
}

export function psnr(a: Uint8Array, b: Uint8Array): number {
  let se = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - b[i]!;
    se += d * d;
  }
  return se === 0 ? Infinity : 10 * Math.log10((255 * 255) / (se / a.length));
}

/** See `upscaleFidelity`. */
export const SAME_DETAIL_DB = 40;

/** Encodes maps on a pool of worker threads (one Basis encoder each). `close()` when done. */
export function encoderPool(threads = Math.max(1, Math.min(8, availableParallelism() - 1))): { encode(job: EncodeJob): Promise<Uint8Array>; close(): Promise<void> } {
  const workers = Array.from({ length: threads }, () => new Worker(new URL('./ktx2-worker.ts', import.meta.url)));
  const pending = new Map<number, { resolve(b: Uint8Array): void; reject(e: Error): void }>();
  let next = 0;
  for (const w of workers) {
    w.on('message', (m: { id: number; bytes?: Uint8Array; error?: string }) => {
      const p = pending.get(m.id)!;
      pending.delete(m.id);
      if (m.bytes) p.resolve(new Uint8Array(m.bytes));
      else p.reject(new Error(m.error));
    });
  }
  return {
    encode(job) {
      const id = next++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        workers[id % threads]!.postMessage({ id, job });
      });
    },
    async close() {
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}
