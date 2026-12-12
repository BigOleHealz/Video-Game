import { describe, expect, it } from 'vitest';
import { checkFacade, colourOf, colourRefs, faceFrames, HERO_SEAT_INTO, outlineArea, recordRoofM, seatFacade, storeyBase, tallestRoofM, volumeRoofM, wingVertices, type FacadeRecord, type SiteItem } from './deco-facade';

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

  it('checks the dressing: site palms, umbrellas and canopies, porch wraps and pylon tops, and their colours', () => {
    const sound = record({
      colours: { wall: '#f4efe6', trim: '#7fc8d8', glass: '#5a7d8a', frame: '#e8e8e8', accent: '#3a98a4', neon: '#35e4ff' },
      faces: [
        {
          edge: 1,
          features: [
            { type: 'porch', out: 3, cafe: 4, umbrellas: 2, umbrella: 'accent', wrap: 6 },
            { type: 'pylon', u0: 4, u1: 6, y1: 14, depth: 2, steps: [{ inset: 0.3, h: 0.5 }] },
            { type: 'fin', u: 5, w: 1, out: 1, y0: 4, y1: 10, signFace: 'both', sign: { text: 'X', colour: 'neon', day: '#203040' } },
            { type: 'porthole', u: 2, y: 8, r: 0.4, lit: false },
          ],
        },
      ],
      site: [
        { type: 'palm', x: 12, z: 5, h: 10 },
        { type: 'umbrella', x: 12, z: 8, colour: 'accent', stripe: '#ffffff', table: true },
        { type: 'canopy', outline: [[11, 0], [14, 0], [14, 3]], h: 3 },
        { type: 'bar', x: 13, z: 1, w: 2, d: 0.8, yaw: 0, front: 'glassblock' },
      ],
    });
    expect(checkFacade(sound, CW, 11)).toEqual([]);
    const refs = colourRefs(sound);
    expect(refs).toContain('#203040'); // a sign's day paint
    expect(refs).toContain('#ffffff'); // an umbrella's stripe
    expect(refs.filter((c) => c === 'accent').length).toBe(2); // the porch's umbrellas and the site's umbrella
    const bad = record({
      faces: [
        {
          edge: 1,
          features: [
            { type: 'porch', out: 3, wrap: -1 },
            { type: 'pylon', u0: 4, u1: 6, y1: 14, steps: [{ inset: 0.3, h: 0 }] },
            { type: 'fin', u: 5, w: 1, out: 1, y0: 4, y1: 10, sign: { text: 'X', colour: 'neon', day: 'navy' } },
          ],
        },
      ],
      site: [
        { type: 'palm', x: 12, z: 5, h: 40 },
        { type: 'umbrella', x: 12, z: 8, r: 9, colour: '#ffffff' },
        { type: 'canopy', outline: [[11, 0], [14, 0]], h: 3 },
      ],
    });
    const errs = checkFacade(bad, CW, 11).join('\n');
    expect(errs).toMatch(/porch has a negative wrap/);
    expect(errs).toMatch(/pylon has a depth or step/);
    expect(errs).toMatch(/colour 'navy' is neither/);
    expect(errs).toMatch(/a palm 40 m tall/);
    expect(errs).toMatch(/an umbrella 9 m across/);
    expect(errs).toMatch(/a canopy needs 3 or more points/);
  });

  describe('stacked massing (volumes)', () => {
    /** A 20 by 10 m bar, clockwise, with a vertex halfway along each long side: the east half (vertices 1 to 4) is a wing. */
    const BAR: [number, number][] = [
      [0, 0],
      [10, 0],
      [20, 0],
      [20, 10],
      [10, 10],
      [0, 10],
    ];

    it('checks the tallest roof, main or volume, against the measured one', () => {
      const low = record({ volumes: [{ from: 1, to: 4, floors: 2 }] });
      expect(volumeRoofM(low, low.volumes![0]!)).toBeCloseTo(4 + 3 + 1);
      expect(tallestRoofM(low)).toBeCloseTo(11);
      expect(checkFacade(low, BAR, 11)).toEqual([]);
      // A block on the roof two storeys up is now the tallest: the measured roof must be its.
      const block = record({ volumes: [{ from: 1, to: 4, floors: 2 }, { outline: [[3, 3], [7, 3], [7, 7], [3, 7]], floors: 5, colour: 'trim' }] });
      expect(tallestRoofM(block)).toBeCloseTo(17);
      expect(checkFacade(block, BAR, 11).join()).toMatch(/builds a 17.00 m roof/);
      expect(checkFacade(block, BAR, 17)).toEqual([]);
      // A slim tower may rise past it (like a pylon), up to a tenth of the footprint between them.
      const tower = record({ volumes: [{ outline: [[3, 3], [7, 3], [7, 7], [3, 7]], floors: 6, tower: true }] });
      expect(tallestRoofM(tower)).toBeCloseTo(11);
      expect(checkFacade(tower, BAR, 11)).toEqual([]);
      const fat = record({ volumes: [{ outline: [[2, 2], [8, 2], [8, 8], [2, 8]], floors: 6, tower: true }] });
      expect(checkFacade(fat, BAR, 11).join()).toMatch(/towers cover 18.0% of the footprint/);
      expect(checkFacade(record({ volumes: [{ from: 1, to: 4, floors: 6, tower: true }] }), BAR, 11).join()).toMatch(/a tower is a block/);
      // Without volumes the tallest roof is the main one.
      expect(tallestRoofM(record())).toBe(recordRoofM(record()));
    });

    it('walks a wing round the outline, wrapping', () => {
      expect(wingVertices({ from: 1, to: 4, floors: 1 }, 6)).toEqual([1, 2, 3, 4]);
      expect(wingVertices({ from: 4, to: 1, floors: 1 }, 6)).toEqual([4, 5, 0, 1]);
    });

    it('catches unsound volumes', () => {
      const bad = record({
        corners: [{ at: 4, radius: 2 }],
        colours: { wall: '#f4efe6', trim: '#7fc8d8', glass: '#5a7d8a', frame: '#e8e8e8' },
        volumes: [
          { from: 1, to: 4, floors: 2 },
          { from: 3, to: 5, floors: 2 },
          { from: 0, to: 1, floors: 2 },
          { from: 2, to: 9, floors: 2 },
          { floors: 2 },
          { from: 0, to: 2, outline: [[1, 1], [2, 1], [2, 2]], floors: 2 },
          { outline: [[1, 1], [25, 1], [2, 2]], floors: 2.5, colour: 'accent' },
        ],
      });
      const errs = checkFacade(bad, BAR, 11).join('\n');
      expect(errs).toMatch(/volume 1: edge 3 is in two wings/);
      expect(errs).toMatch(/volume 2: a wing spans 2 to 4 edges, not 1/);
      expect(errs).toMatch(/volume 3: from 2 and to 9 must be vertices/);
      expect(errs).toMatch(/volume 4 needs either/);
      expect(errs).toMatch(/volume 5 needs either/);
      expect(errs).toMatch(/volume 6 has floors 2.5/);
      expect(errs).toMatch(/block point \(25, 1\) is outside/);
      expect(errs).toMatch(/rounded corner at vertex 4 is a wing's end/);
      expect(errs).toMatch(/colour 'accent' is neither/);
      // A chord that cuts across the outside (an L's notch) is refused.
      const L: [number, number][] = [
        [0, 0],
        [10, 0],
        [10, 4],
        [4, 4],
        [4, 10],
        [0, 10],
      ];
      expect(checkFacade(record({ volumes: [{ from: 2, to: 4, floors: 2 }] }), L, 11).join()).toMatch(/chord from vertex 4 to 2 leaves the footprint/);
    });
  });
});

describe('decks and low walls seated against the building (seatFacade, issue #1573)', () => {
  // The 10 m square building (x 0..10, z 0..10, z south); its south face is z = 10.
  const seated = (site: SiteItem[]) => seatFacade(record({ site }), CW).site!;
  const deck = (outline: [number, number][]): SiteItem => ({ type: 'deck', outline, h: 0.45 });

  it("runs a deck edge that stops short of the wall into it, and leaves its other edges where they were", () => {
    for (const outline of [
      [[1, 10.4], [9, 10.4], [9, 16], [1, 16]],
      [[1, 16], [9, 16], [9, 10.4], [1, 10.4]],
    ] as [number, number][][]) {
      const out = seated([deck(outline)])[0]!;
      expect(out.type).toBe('deck');
      if (out.type !== 'deck') continue;
      for (const [i, [x, z]] of outline.entries()) {
        const [sx, sz] = out.outline[i]!;
        // The north edge (z 10.4, 0.4 m short) goes SEAT_INTO past the wall; the street side stays.
        if (z === 10.4) expect([sx, sz]).toEqual([x, expect.closeTo(10 - HERO_SEAT_INTO, 5)]);
        else expect([sx, sz]).toEqual([x, z]);
      }
    }
  });

  it('leaves a deck alone that stands clear of the building, or whose near edge faces away from it', () => {
    const clear = deck([[1, 12], [9, 12], [9, 16], [1, 16]]);
    expect(seated([clear])[0]).toEqual(clear);
    // Its east edge is near the building's south-east corner, but its outside is the street to the east.
    const beside = deck([[10.3, 10.4], [14, 10.4], [14, 16], [10.3, 16]]);
    const out = seated([beside])[0]!;
    expect(out.type === 'deck' && out.outline.map(([x]) => x)).toEqual([10.3, 14, 14, 10.3]);
  });

  it("runs a low wall that stops short of the building on into it, not one that doesn't reach it", () => {
    const [short, far] = seated([
      { type: 'wall', points: [[5, 14], [5, 10.3]], h: 0.7 },
      { type: 'wall', points: [[2, 14], [2, 12]], h: 0.7 },
    ]);
    expect(short!.type === 'wall' && short!.points[0]).toEqual([5, 14]);
    expect(short!.type === 'wall' && short!.points[1]![1]).toBeLessThan(10 - HERO_SEAT_INTO + 0.06);
    expect(far!.type === 'wall' && far!.points).toEqual([[2, 14], [2, 12]]);
  });
});

