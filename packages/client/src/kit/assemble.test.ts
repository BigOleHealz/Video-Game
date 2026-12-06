import { describe, expect, it } from 'vitest';
import { assemble, type KitPieces, type PiecePart } from './assemble';
import type { Placement } from './plan';

const quad = (x0: number, x1: number, y0: number, y1: number): PiecePart => ({
  position: new Float32Array([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0]),
  normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  uv: new Float32Array(8),
  index: [0, 1, 2, 0, 2, 3],
});

const at = (x: number, lit: number): Placement => ({ piece: 'window', x, y: 3, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint: 0xffffff, accent: 0, lit });

describe('assemble: window glass', () => {
  it('keeps the night glow in red and puts each vertex\'s place in its pane in green (up) and blue (across)', () => {
    const kit: KitPieces = new Map([['window', new Map([['glass', quad(0.4, 1.6, 0.9, 2.5)], ['stucco', quad(0, 2, 0, 3)]])]]);
    const out = assemble(kit, [at(0, 0.7), at(5, 0)]);
    const glass = out.get('glass')!;
    const col = Array.from(glass.color);
    // First placement's four corners: (0,0), (1,0), (1,1), (0,1) as (across, up).
    expect(col.slice(0, 12).map((v) => +v.toFixed(3))).toEqual([0.7, 0, 0, 0.7, 0, 1, 0.7, 1, 1, 0.7, 1, 0]);
    // Second placement: dark, same pane coordinates.
    expect(col[12]).toBe(0);
    expect(col[13 + 3 * 2]).toBeCloseTo(1);
    // Other materials are untouched (stucco keeps its tint in every channel).
    const stucco = Array.from(out.get('stucco')!.color);
    expect(stucco[0]).toBeCloseTo(1);
    expect(stucco[1]).toBeCloseTo(1);
  });
});
