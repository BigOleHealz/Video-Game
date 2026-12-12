import { describe, expect, it } from 'vitest';
import { insideLand } from '../block';
import { CITY_WITH_BASE } from '../military';
import { resolvePlace } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutBuildingAt, decodeBlockout } from './blockout';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { MIAMI_BEACH } from './lands';
import { provideMiamiCoast } from './coast-provide';
import { districtsOf } from '../../destruction';
import { districtOfTile, MIAMI_DISTRICT_SLOTS, tileAt } from './grid';
import { MIAMI_TEST_DISTRICT, MIAMI_TEST_SPOT, withMiamiTestBlock } from './test-block';

describe("MI2's lazy-destruction test block", () => {
  it('stands on Miami Beach in the open, clear of every MI3 building, and its place link starts beside it', () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const copies = withMiamiTestBlock(CITY_WITH_BASE).buildings.filter((b) => b.district);
    expect(copies).toHaveLength(8);
    for (const b of copies) {
      for (let u = -0.5; u <= 0.5; u += 0.25) {
        for (let v = -0.5; v <= 0.5; v += 0.25) {
          const [x, z] = [b.x + u * b.w, b.z + v * b.d];
          expect(insideLand(MIAMI_BEACH, x, z), `${b.id} on land`).toBe(true);
          expect(blockoutBuildingAt(d, x, z, 3), `${b.id} clear of the massing`).toBe(-1);
        }
      }
    }
    expect(blockoutBuildingAt(d, MIAMI_TEST_SPOT.x, MIAMI_TEST_SPOT.z, 3)).toBe(-1);
    expect(copies.every((b) => Math.abs(b.x - MIAMI_TEST_SPOT.x) > b.w / 2 + 1 || Math.abs(b.z - MIAMI_TEST_SPOT.z) > b.d / 2 + 1)).toBe(true);
    const start = resolvePlace(CITY_WITH_BASE, 'miami-test-block')!;
    expect(Math.hypot(start.x - MIAMI_TEST_SPOT.x, start.z - MIAMI_TEST_SPOT.z)).toBeLessThan(3);
  });

  it('carries the canonical district of the tiles it stands in, with that district\'s slot (F6 #1574)', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const layout = withMiamiTestBlock(CITY_WITH_BASE);
    const copies = layout.buildings.filter((b) => b.district);
    expect(copies).toHaveLength(8);
    for (const b of copies) {
      // Its middle and its four corners: every tile it touches is one district's, the one it names.
      for (const [x, z] of [[b.x, b.z], [b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2], [b.x - b.w / 2, b.z + b.d / 2], [b.x + b.w / 2, b.z + b.d / 2]] as const) {
        const t = tileAt(x, z);
        expect(districtOfTile(d, t.tx, t.tz)?.id, b.id).toBe(b.district);
      }
      expect(b.district).toBe(MIAMI_TEST_DISTRICT);
    }
    // One lazy district, on the canonical slot the grid and tiles/index.json give it.
    const districts = districtsOf(layout);
    expect(districts.map((x) => [x.name, x.slot, x.footprints.length])).toEqual([['south-beach', MIAMI_DISTRICT_SLOTS['south-beach'], 8]]);
    expect(districts[0]!.slot).toBe(d.districts.find((x) => x.id === 'south-beach')!.slot);
  });
});
