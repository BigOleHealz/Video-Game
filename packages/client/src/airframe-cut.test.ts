import { describe, expect, it } from 'vitest';
import { gearPhase, labelTriangles, slideTriangles, splitGearSource, STRIPPED } from './airframe-cut';

/** One triangle per corner list, flattened. */
const tris = (...t: number[][][]): Float32Array => new Float32Array(t.flat(2));

describe('stripping triangles out of an airframe', () => {
  it('drops triangles wholly inside a strip box, before any rotor takes them, and keeps the rest', () => {
    const pos = tris(
      // 0: a radar dome above the hub: stripped.
      [[0.1, 4.4, 0], [0.3, 4.4, 0.1], [0.2, 4.8, 0]],
      // 1: the hub top, below the strip box: stays with the rotor.
      [[0.1, 3.4, 0], [0.3, 3.5, 0.1], [0.2, 3.6, 0]],
      // 2: a stalk triangle straddling the box floor: stays (only whole triangles go).
      [[0.1, 3.7, 0], [0.1, 4.0, 0.1], [0.2, 3.9, 0]],
    );
    const labels = labelTriangles(pos, [{ hub: [0, 3.5, 0], axis: 'y', radius: 7, band: 0.4 }], [], [{ min: [-1, 3.8, -1], max: [1, 5, 1] }]);
    expect([...labels]).toEqual([STRIPPED, 1, 0]);
  });
});

describe('cutting an airframe into its moving parts', () => {
  it('takes a rotor disc, a tail rotor on one side of the fin, and a gear box, leaving the body', () => {
    const pos = tris(
      // 0: the body, under the disc.
      [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
      // 1: a main rotor blade out at 6 m from the hub at (0, 3, 0).
      [[5, 3, 0], [6, 3, 0.2], [6, 3, -0.2]],
      // 2: the mast top inside the core but below the hub floor: stays with the body.
      [[0.1, 2.5, 0], [0.2, 2.5, 0], [0.1, 2.6, 0.1]],
      // 3: a tail rotor blade beside the fin (x > 0).
      [[0.3, 3, 8], [0.3, 3.8, 8.1], [0.3, 3.1, 8.6]],
      // 4: the fin itself (x < 0): stays.
      [[-0.1, 3, 8], [-0.1, 3.8, 8.1], [-0.1, 3.1, 8.6]],
      // 5: a wheel in the gear box.
      [[1.5, 0.1, 1], [1.6, 0.4, 1.2], [1.5, 0.2, 1.4]],
    );
    const labels = labelTriangles(
      pos,
      [{ hub: [0, 3, 0], axis: 'y', radius: 7, band: 0.4, core: 1, hubFloor: -0.2 }, { hub: [0.3, 3.3, 8.3], axis: 'x', radius: 1, band: 0.25, side: 1 }],
      [{ min: [1.2, 0, 0.5], max: [1.9, 1, 2] }],
    );
    expect([...labels]).toEqual([0, 1, 0, 2, 0, 3]);
  });

  it('leaves out a patch of fin skin the tail rotor disc overlaps', () => {
    const pos = tris([[0.1, 0, 0], [0.1, 0.5, 0], [0.1, 0, 0.5]]);
    expect([...labelTriangles(pos, [{ hub: [0.1, 0, 0], axis: 'x', radius: 1, band: 0.1 }])]).toEqual([1]);
    expect([...labelTriangles(pos, [{ hub: [0.1, 0, 0], axis: 'x', radius: 1, band: 0.1, exclude: { min: [0, -1, -1], max: [0.2, 1, 1] } }])]).toEqual([0]);
  });

  it('folds the legs before the doors shut, and opens the doors before the legs come down', () => {
    expect(gearPhase(0)).toEqual({ legs: 0, doors: 0 });
    expect(gearPhase(1)).toEqual({ legs: 1, doors: 1 });
    // Half way up: legs still folding, doors wide open.
    expect(gearPhase(0.5).doors).toBe(0);
    expect(gearPhase(0.5).legs).toBeGreaterThan(0.5);
    // Legs away before the doors start to move.
    expect(gearPhase(0.73).legs).toBe(1);
    expect(gearPhase(0.73).doors).toBeGreaterThan(0);
    expect(gearPhase(0.9).doors).toBeLessThan(1);
  });
});

describe('sliding a door open', () => {
  it('moves only the triangles wholly inside the box, by the offset', () => {
    // One triangle inside the door's box, one straddling its edge, one outside.
    const pos = new Float32Array([
      -1.3, 1, -2, -1.3, 2, -2, -1.3, 1, -1.5,
      -1.3, 1, -2, -1.3, 2, -0.5, -1.3, 1, -1.5,
      1.3, 1, -2, 1.3, 2, -2, 1.3, 1, -1.5,
    ]);
    const before = Array.from(pos);
    slideTriangles(pos, [{ cut: { min: [-1.8, 0.85, -2.95], max: [-1.1, 2.5, -0.95] }, by: [-0.1, 0, 1.85] }]);
    for (let k = 0; k < 9; k++) expect(pos[k]).toBeCloseTo(before[k]! + [-0.1, 0, 1.85][k % 3]!, 5);
    expect(Array.from(pos.slice(9))).toEqual(before.slice(9).map((v) => Math.fround(v)));
  });
});

describe('splitGearSource', () => {
  // Labels: 0 body, 1-3 gear and doors, 4 a breakup piece, and one already stripped.
  const labels = () => new Uint8Array([0, 1, 2, 3, 4, STRIPPED]);

  it("drops the gear from the simplified body's LOD (Low crushed the F-35's wheels into lumps)", () => {
    const l = labels();
    splitGearSource(l, 1, 4, false);
    expect([...l]).toEqual([0, STRIPPED, STRIPPED, STRIPPED, 4, STRIPPED]);
  });

  it('keeps only the gear and doors from the fine LOD', () => {
    const l = labels();
    splitGearSource(l, 1, 4, true);
    expect([...l]).toEqual([STRIPPED, 1, 2, 3, STRIPPED, STRIPPED]);
  });
});
