import { describe, expect, it } from 'vitest';
import { pieceKeyAt, pieceSpans } from './keyed-mesh';

// A glass run cut into three panels, chunks 10, 11 and 12 (Casa Luma's glass walls): its frame's posts and rails must
// fall with the panel they frame, or they hang in the air once the glass is gone.
const box = (x0: number, x1: number) => ({ x0, x1, z0: -1, z1: 1 });
const pieces = [{ box: box(0, 2.6), owner: 10 }, { box: box(2.6, 5.2), owner: 11 }, { box: box(5.2, 7.8), owner: 12 }];

describe('trim on a part cut into chunks', () => {
  it('keys each post to the panel it stands in', () => {
    expect(pieceKeyAt(pieces, 1, 0, -1)).toBe(10);
    expect(pieceKeyAt(pieces, 4, 0, -1)).toBe(11);
    expect(pieceKeyAt(pieces, 7.5, 0, -1)).toBe(12);
    expect(pieceKeyAt(pieces, 99, 0, -7)).toBe(-7);
  });

  it('cuts a rail into one length per panel, each with its own key', () => {
    const spans = pieceSpans(pieces, true, 0, 7.8, -1);
    expect(spans.map((s) => s.owner)).toEqual([10, 11, 12]);
    expect(spans[0]).toMatchObject({ a: 0, b: 2.6 });
    expect(spans[2]).toMatchObject({ a: 5.2, b: 7.8 });
    // Together they cover the whole rail, with no gap and no overlap.
    expect(spans.reduce((t, s) => t + (s.b - s.a), 0)).toBeCloseTo(7.8);
  });

  it('keeps a piece with no chunk static, and an uncut part on its one owner', () => {
    expect(pieceKeyAt([{ box: box(0, 2), owner: -1 }], 1, 0, 5)).toBe(-2);
    expect(pieceSpans([{ box: box(0, 2), owner: 4 }], true, 0, 2, -1)).toEqual([{ a: 0, b: 2, owner: 4 }]);
  });
});
