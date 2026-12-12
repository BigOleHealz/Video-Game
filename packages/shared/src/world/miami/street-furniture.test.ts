import { describe, expect, it } from 'vitest';
import type { MiamiBlockout } from './blockout';
import type { MiamiClassFurniture, MiamiStreetFurnitureTable } from './furniture';
import { MIAMI_FURNITURE_EXCLUDED_SECTIONS, miamiFurniturePoses, type MiamiFurnitureStreet } from './street-furniture';

/**
 * The street furniture placement (#1442) on a made-up street, for what the real data can't pin down alone. The real
 * Miami run and its checks are tools/miami/src/street-furniture.test.ts.
 */

const defaults: MiamiClassFurniture = { lampType: 'cobra', lampSpacingM: null, lampHeightM: null, palmSpacingM: null, sidewalkWidthM: [2, 3], shelterEveryM: null, basis: 'estimate' };

/** A blockout with one asphalt street (no buildings, no districts). */
function blockoutOf(points: readonly (readonly [number, number])[], width: number): MiamiBlockout {
  return {
    ids: [],
    buildingPrism: new Uint32Array(1),
    buildingCell: new Uint32Array(0),
    buildingTile: new Uint32Array(0),
    districts: [],
    tileDistrict: new Map(),
    prismBottom: new Float32Array(0),
    prismTop: new Float32Array(0),
    prismRing: new Uint32Array(0),
    ringStart: new Uint32Array(1),
    xz: new Float64Array(0),
    streetKind: new Uint8Array([0]),
    streetWidth: new Float32Array([width]),
    streetStart: new Uint32Array([0, points.length]),
    streetXz: Float64Array.from(points.flat()),
    useKind: new Uint8Array(0),
    useRing: new Uint32Array(1),
    useRingStart: new Uint32Array(1),
    useXz: new Float64Array(0),
  };
}

describe('Miami street furniture placement (#1442)', () => {
  it("labels a street's compass sides by its direction where each item stands, so an L-shaped street's sides don't flip (regression)", () => {
    // North 200 m, then east 200 m (x east, z south), a commercial street with no buildings along it, far west (the
    // mainland). A section that takes nothing (another ticket's) dresses its west side only.
    const points: [number, number][] = [
      [-6000, 0],
      [-6000, -200],
      [-5800, -200],
    ];
    const street: MiamiFurnitureStreet = { id: 'l-street', class: 'tertiary', widthM: 10, points };
    const excluded = [...MIAMI_FURNITURE_EXCLUDED_SECTIONS][0]!;
    const furniture: MiamiStreetFurnitureTable = {
      meta: {},
      points: [],
      designControls: [],
      classDefaults: { tertiary: defaults, unknown: defaults },
      sections: [
        {
          id: excluded,
          district: 'test',
          street: 'L Street',
          segment: 'west side',
          side: 'west',
          streetIds: [street.id],
          lampType: 'cobra',
          lampSpacingM: null,
          lampHeightM: null,
          palmSpecies: null,
          palmSpacingM: null,
          sidewalkWidthM: [3, 3],
          sidewalkBasis: 'estimated',
          pedestrianClearM: null,
          cafeBandM: null,
          controls: [],
          cafeOrShelterLayout: null,
          basis: 'estimated',
          confidence: 'test',
          source: 'test',
          photoRef: null,
          checked: 'test',
        },
      ],
    };
    const { items } = miamiFurniturePoses({ streets: [street], furniture, blockout: blockoutOf(points, 10) });
    expect(items.length).toBeGreaterThan(4);
    // The north leg's west side (that section's) has nothing; its east side does.
    const northLeg = items.filter((i) => i.z > -195);
    expect(northLeg.filter((i) => i.x < -6000)).toEqual([]);
    expect(northLeg.filter((i) => i.x > -6000).length).toBeGreaterThan(0);
    // The east leg's north side is the same side of the line as the north leg's west, but it's north, not west: it
    // takes the defaults (end to end, the street's chord runs north-east, which called the whole side west).
    const eastLeg = items.filter((i) => i.x > -5995);
    expect(eastLeg.filter((i) => i.z < -200).length).toBeGreaterThan(0);
    expect(eastLeg.filter((i) => i.z > -200).length).toBeGreaterThan(0);
  });
});
