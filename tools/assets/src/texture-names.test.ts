import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { CONTENT_NAME_PREFIX, nameTexturesByContent } from './texture-names';

describe('nameTexturesByContent', () => {
  it('gives the same picture the same name and different pictures different names', () => {
    const doc = new Document();
    const a = doc.createTexture('Image_0').setMimeType('image/webp').setImage(new Uint8Array([1, 2, 3]));
    const b = doc.createTexture('Image_1').setMimeType('image/webp').setImage(new Uint8Array([1, 2, 3]));
    const c = doc.createTexture('Image_2').setMimeType('image/webp').setImage(new Uint8Array([1, 2, 4]));
    const ktx = doc.createTexture('Image_3').setMimeType('image/ktx2').setImage(new Uint8Array([1, 2, 3]));
    nameTexturesByContent(doc);
    expect(a.getName().startsWith(CONTENT_NAME_PREFIX)).toBe(true);
    expect(a.getName()).toBe(b.getName());
    expect(c.getName()).not.toBe(a.getName());
    expect(ktx.getName()).not.toBe(a.getName());
  });
});
