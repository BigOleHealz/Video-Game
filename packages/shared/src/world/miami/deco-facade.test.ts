import { describe, expect, it } from 'vitest';
import { checkFacade, colourOf, faceFrames, outlineArea, recordRoofM, storeyBase, type FacadeRecord } from './deco-facade';

/** A 10 m square, clockwise seen from above (x east, z south): north edge first, then east, south, west. */
const CW: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];
const CCW = [...CW].reverse();

const record = (over: Partial<FacadeRecord> = {}): FacadeRecord => ({
  key: 'sample',
  buildingId: 'sb-test',
  gameName: 'The Sample',
  floors: 3,
  groundM: 4,
  floorToFloorM: 3,
  parapetM: 1,
  windowPattern: 'punched',
  colours: { wall: '#f4efe6', trim: '#7fc8d8', glass: '#5a7d8a', frame: '#e8e8e8' },
  provenance: {},
  refs: { photos: ['https://commons.wikimedia.org/wiki/File:Example.jpg'] },
  ...over,
});

describe('facade frames (deco-facade.ts)', () => {
  for (const [name, ring] of [
    ['clockwise', CW],
    ['anticlockwise', CCW],
  ] as const) {
    it(`points every normal out and runs u left to right as seen from outside (${name} ring)`, () => {
      const frames = faceFrames(ring);
      const [cx, cz] = [5, 5];
      for (const f of frames) {
        expect(f.length).toBeCloseTo(10);
        // The edge's midpoint plus its normal is farther from the centre: the normal points out.
        const mx = f.x + f.ux * f.length * 0.5;
        const mz = f.z + f.uz * f.length * 0.5;
        expect(Math.hypot(mx + f.nx - cx, mz + f.nz - cz)).toBeGreaterThan(Math.hypot(mx - cx, mz - cz));
        // u is the viewer's right: facing the wall (looking along -n), right is (-n) x up = (nz, -nx).
        expect(f.ux).toBeCloseTo(f.nz);
        expect(f.uz).toBeCloseTo(-f.nx);
        // The left end is a corner of the ring, and walking u along the face stays on the edge.
        const ends = [ring[f.edge]!, ring[(f.edge + 1) % ring.length]!];
        expect(ends.some(([x, z]) => Math.abs(x - f.x) < 1e-9 && Math.abs(z - f.z) < 1e-9)).toBe(true);
        const [ex, ez] = [f.x + f.ux * f.length, f.z + f.uz * f.length];
        expect(ends.some(([x, z]) => Math.abs(x - ex) < 1e-9 && Math.abs(z - ez) < 1e-9)).toBe(true);
      }
    });
  }

  it('names the compass direction each face looks', () => {
    // CW edge 0 runs along z = 0, the north side: it faces north, and its left end (seen from the north) is the east one.
    const f = faceFrames(CW);
    expect(f.map((x) => Math.round(x.facing))).toEqual([0, 90, 180, 270]);
    expect([f[0]!.x, f[0]!.z]).toEqual([10, 0]);
    expect(faceFrames(CCW).map((x) => Math.round(x.facing))).toEqual([180, 90, 0, 270]);
    expect(outlineArea(CW)).toBeGreaterThan(0);
    expect(outlineArea(CCW)).toBeLessThan(0);
  });
});

describe('facade records (deco-facade.ts)', () => {
  it('builds its roof from the storeys and resolves colours by name or hex', () => {
    const r = record();
    expect(recordRoofM(r)).toBeCloseTo(4 + 2 * 3 + 1);
    expect(storeyBase(r, 0)).toBe(0);
    expect(storeyBase(r, 2)).toBe(7);
    expect(colourOf(r, 'trim')).toBe('#7fc8d8');
    expect(colourOf(r, '#123456')).toBe('#123456');
    expect(colourOf(r, 'neon')).toBe('#f4efe6');
    expect(colourOf(r, undefined, 'glass')).toBe('#5a7d8a');
  });

  it('passes a sound record', () => {
    const r = record({
      corners: [{ at: 1, radius: 3 }],
      faces: [{ edge: 1, bays: [{ w: 3 }, { w: 0, windows: 'pair' }, { w: 3 }], features: [{ type: 'eyebrow', storeys: [1, 2], out: 0.6 }] }],
    });
    expect(checkFacade(r, CW, 11)).toEqual([]);
  });

  it('catches a wrong roof, bad edges, bays that miss the wall, off-wall features, bad colours and corners', () => {
    expect(checkFacade(record(), CW, 14).join()).toMatch(/roof/);
    const bad = record({
      colours: { wall: 'white', trim: '#7fc8d8', glass: '#5a7d8a', frame: '#e8e8e8' },
      corners: [{ at: 7, radius: 2 }, { at: 2, radius: 9 }],
      faces: [
        { edge: 4 },
        { edge: [0, 0] },
        { edge: 1, bays: [{ w: 3 }, { w: 3 }], features: [{ type: 'fin', u: 14, w: 0.4, out: 1, y0: 3, y1: 10, colour: 'accent' }] },
      ],
      litShare: 2,
    });
    const errs = checkFacade(bad, CW, 11).join('\n');
    expect(errs).toMatch(/colour wall 'white'/);
    expect(errs).toMatch(/edge 4 is not an edge/);
    expect(errs).toMatch(/edge 0 has two face specs/);
    expect(errs).toMatch(/bays add to 6.00 m on a 10.00 m wall/);
    expect(errs).toMatch(/fin at u 14/);
    expect(errs).toMatch(/vertex 7 is not on the outline/);
    expect(errs).toMatch(/vertex 2 has radius 9/);
    expect(errs).toMatch(/litShare/);
    expect(errs).toMatch(/colour 'accent' is neither/);
    expect(checkFacade(record({ refs: { photos: [] } }), CW, 11).join()).toMatch(/photo/);
  });
});
