import { createHash } from 'node:crypto';
import type { Document } from '@gltf-transform/core';

/** The prefix of a texture name that is its content hash (the client shares textures by it). */
export const CONTENT_NAME_PREFIX = 'content:';

/**
 * Names every texture by a hash of its encoded image. A model's LODs keep the full-size texture wherever the source is
 * already smaller than the LOD's cap, and a few models share images, so the same picture ships in several files. The
 * client keys loaded textures by this name and uploads each picture once, whichever file it came from.
 */
export function nameTexturesByContent(doc: Document): void {
  for (const texture of doc.getRoot().listTextures()) {
    const image = texture.getImage();
    if (!image) continue;
    const hash = createHash('sha256').update(texture.getMimeType()).update(image).digest('hex').slice(0, 24);
    texture.setName(CONTENT_NAME_PREFIX + hash);
  }
}
