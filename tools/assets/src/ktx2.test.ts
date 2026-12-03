import { describe, expect, it } from 'vitest';
import { read, KHR_DF_TRANSFER_SRGB, KHR_DF_TRANSFER_LINEAR } from 'ktx-parse';
import sharp from 'sharp';
import { encodeMap, psnr, upscaleFidelity, SAME_DETAIL_DB } from './ktx2';

/** A 64 px test image: a smooth gradient, or (busy) single-pixel noise. */
async function image(busy: boolean): Promise<Buffer> {
  const px = Buffer.alloc(64 * 64 * 3);
  for (let i = 0; i < 64 * 64; i++) {
    const x = i % 64;
    const y = Math.floor(i / 64);
    const v = busy ? ((x * 7919 + y * 104729) % 251) : x * 4;
    px[i * 3] = v;
    px[i * 3 + 1] = busy ? 255 - v : y * 4;
    px[i * 3 + 2] = 128;
  }
  return sharp(px, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
}

describe('encodeMap', () => {
  it('writes a mipmapped KTX2, sRGB for colour and linear for data maps', async () => {
    const src = await image(false);
    const color = read(await encodeMap(src, 64, 'color'));
    const normal = read(await encodeMap(src, 64, 'normal'));
    expect(color.pixelWidth).toBe(64);
    expect(color.levels.length).toBe(7);
    expect(color.dataFormatDescriptor[0]!.transferFunction).toBe(KHR_DF_TRANSFER_SRGB);
    expect(normal.dataFormatDescriptor[0]!.transferFunction).toBe(KHR_DF_TRANSFER_LINEAR);
  }, 30_000);
});

describe('upscaleFidelity', () => {
  it('lets a smooth map reuse the half-size file but not a detailed one', async () => {
    expect(await upscaleFidelity(await image(false), 64)).toBeGreaterThanOrEqual(SAME_DETAIL_DB);
    expect(await upscaleFidelity(await image(true), 64)).toBeLessThan(SAME_DETAIL_DB);
  });

  it('psnr is infinite for identical images and falls with error', () => {
    const a = new Uint8Array([10, 20, 30]);
    expect(psnr(a, a)).toBe(Infinity);
    expect(psnr(a, new Uint8Array([11, 20, 30]))).toBeGreaterThan(psnr(a, new Uint8Array([20, 20, 30])));
  });
});
