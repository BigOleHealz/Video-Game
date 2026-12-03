import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { compressedTextureBytes } from './texture-ledger';

/** A transcoded KTX2 texture as KTX2Loader hands it over: one data array per mip level. */
function compressed(size: number, format: THREE.CompressedPixelFormat, blockBytes: number): THREE.CompressedTexture {
  const mips: { data: Uint8Array; width: number; height: number }[] = [];
  for (let s = size; s >= 1; s >>= 1) mips.push({ data: new Uint8Array(Math.ceil(s / 4) ** 2 * blockBytes), width: s, height: s });
  return new THREE.CompressedTexture(mips as unknown as ImageData[], size, size, format);
}

describe('compressedTextureBytes', () => {
  it('counts the uploaded mip data of a BC7 texture (1 byte a texel), not three\'s 1 byte a texture', () => {
    const t = compressed(1024, THREE.RGBA_BPTC_Format, 16);
    // 1024² at 1 byte a texel, plus a third for the mip chain (the 4x4 floor rounds the tail up slightly).
    expect(compressedTextureBytes(t)).toBeGreaterThan(1024 * 1024 * 1.33);
    expect(compressedTextureBytes(t)).toBeLessThan(1024 * 1024 * 1.34);
  });

  it('is an eighth of RGBA8 for BC1', () => {
    const t = compressed(512, THREE.RGB_S3TC_DXT1_Format, 8);
    expect(compressedTextureBytes(t) / (512 * 512 * 4 * 1.333)).toBeCloseTo(1 / 8, 2);
  });

  it('falls back to block size x blocks when the levels carry no data', () => {
    const t = new THREE.CompressedTexture([{ width: 256, height: 256 } as unknown as ImageData], 256, 256, THREE.RGB_ETC1_Format);
    expect(compressedTextureBytes(t)).toBe(64 * 64 * 8);
    t.format = THREE.RGBA_ASTC_4x4_Format;
    expect(compressedTextureBytes(t)).toBe(64 * 64 * 16);
  });
});
