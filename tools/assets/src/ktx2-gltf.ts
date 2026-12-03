import type { Document, Texture } from '@gltf-transform/core';
import { KHRTextureBasisu } from '@gltf-transform/extensions';
import type { EncodeJob, MapKind } from './ktx2';

/** glTF texture slots that hold colour (sampled as sRGB); every other slot holds data (linear). */
const SRGB_SLOTS = new Set(['baseColorTexture', 'emissiveTexture', 'diffuseTexture', 'specularColorTexture', 'sheenColorTexture']);

/**
 * Smaller textures stay WebP: a 256 px map is a third of a megabyte on the GPU either way, while ETC1S's fixed cost
 * would grow its download.
 */
export const MIN_KTX2_SIDE = 512;
/**
 * A texture is swapped for KTX2 only when its file grows by at most this much over the WebP. Detailed colour maps come
 * out smaller as ETC1S; smooth maps and normal maps can grow several times, which the first-download budget can't take.
 */
export const MAX_KTX2_GROWTH = 1.25;
/**
 * ETC1S at our settings never comes in under about this many bytes a texel (mips included) on a map with any detail,
 * so a WebP smaller than this / MAX_KTX2_GROWTH can't pass the size check: it isn't encoded at all. Most WebP model
 * textures are below it, and encoding them only to throw the result away was most of a cold build (13 min).
 */
export const ETC1S_FLOOR_BYTES_PER_TEXEL = 0.075;

/** How a texture's slots decide its encoding, or null when it serves both colour and data (left as WebP). */
export function kindFor(slots: readonly string[]): MapKind | null {
  if (slots.length === 0) return null;
  const color = slots.filter((s) => SRGB_SLOTS.has(s)).length;
  if (color > 0 && color < slots.length) return null;
  if (color) return 'color';
  return slots.every((s) => s === 'normalTexture') ? 'normal' : 'orm';
}

/** WebGPU's block formats need each side a multiple of 4. */
export function blockSize(n: number): number {
  return Math.max(4, Math.round(n / 4) * 4);
}

function slotsOf(doc: Document, texture: Texture): string[] {
  const root = doc.getRoot();
  return [...new Set(texture.getGraph().listParentEdges(texture).filter((e) => e.getParent() !== root).map((e) => e.getName()))];
}

/**
 * Re-encodes a model's textures (already resized and WebP after textureCompress) as KTX2 from their original images
 * (`originals`, taken before textureCompress), keeping each KTX2 only where it doesn't grow the file past
 * MAX_KTX2_GROWTH. KTX2 textures stay block-compressed on the GPU (KHR_texture_basisu; GLTFLoader already has a
 * KTX2Loader): a quarter to an eighth of the RGBA8 that WebP unpacks to.
 */
export async function texturesToKtx2(
  doc: Document,
  originals: ReadonlyMap<Texture, Uint8Array>,
  cache: { knownSize(job: EncodeJob): number | undefined; get(job: EncodeJob): Promise<Uint8Array>; keep(job: EncodeJob, bytes: Uint8Array): void },
): Promise<{ converted: number; kept: number; webpBytes: number; ktx2Bytes: number; texels: number }> {
  const stats = { converted: 0, kept: 0, webpBytes: 0, ktx2Bytes: 0, texels: 0 };
  await Promise.all(
    doc.getRoot().listTextures().map(async (texture) => {
      const size = texture.getSize();
      const webp = texture.getImage();
      const source = originals.get(texture);
      const kind = kindFor(slotsOf(doc, texture));
      if (!size || !webp || !source || !kind || Math.max(size[0], size[1]) < MIN_KTX2_SIDE) return;
      if (webp.byteLength * MAX_KTX2_GROWTH < size[0] * size[1] * ETC1S_FLOOR_BYTES_PER_TEXEL) {
        stats.kept++;
        return;
      }
      const job: EncodeJob = { source, width: blockSize(size[0]), height: blockSize(size[1]), kind, flip: false };
      const limit = webp.byteLength * MAX_KTX2_GROWTH;
      const known = cache.knownSize(job);
      if (known !== undefined && known > limit) {
        stats.kept++;
        return;
      }
      const ktx2 = await cache.get(job);
      if (ktx2.byteLength > limit) {
        stats.kept++;
        return;
      }
      cache.keep(job, ktx2);
      texture.setImage(ktx2).setMimeType('image/ktx2');
      stats.converted++;
      stats.webpBytes += webp.byteLength;
      stats.ktx2Bytes += ktx2.byteLength;
      stats.texels += size[0] * size[1];
    }),
  );
  if (stats.converted) doc.createExtension(KHRTextureBasisu).setRequired(true);
  return stats;
}

/** The images of a document's textures, before anything re-encodes them. */
export function originalImages(doc: Document): Map<Texture, Uint8Array> {
  return new Map(doc.getRoot().listTextures().flatMap((t) => { const img = t.getImage(); return img ? [[t, img] as const] : []; }));
}

