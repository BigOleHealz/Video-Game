import type { BlockLayout, Footprint } from '../block';
import { miamiToWorld } from './frame';

/**
 * A development-only test block for lazy destruction (docs/MIAMI-ISLAND.md MI2): copies of eight of Isla Larga town's
 * walk-in buildings (a tower among them) set down on open ground in Miami Beach's Flamingo Park, clear of MI3's
 * massing, in the grid's canonical district of the tiles they stand in: `south-beach`, slot 1 (F1/F6: a kit district
 * inside Miami is one of the grid's, never a name of its own; a test holds it through tileAt and districtOfTile).
 * Never in the shipped layout: the unit tests use it, and a local server and client both
 * opt in (MIAMI_TEST_BLOCK=1 on the server, VITE_MIAMI_TEST_BLOCK=1 for the client) to try it in the real game, at the
 * place link `?at=miami-test-block`. MI14 puts Miami's real buildings in their own districts.
 */
/** Where the first copied building (isla-apartments-n1) stands, in packet-local metres (docs/miami/ARCHITECTURE.md 3). */
const ANCHOR_LOCAL = { x: -562, z: -1234 } as const;
/** The town building the block is placed by. */
const ANCHOR_SOURCE = { x: 4698, z: -33.5 } as const;

/** How far each copy is moved from its town building (world metres, from the anchor through the Miami frame). */
export const MIAMI_TEST_OFFSET = (() => {
  const at = miamiToWorld(ANCHOR_LOCAL.x, ANCHOR_LOCAL.z);
  return { x: at.x - ANCHOR_SOURCE.x, z: at.z - ANCHOR_SOURCE.z } as const;
})();

/** The place link's spot: on the park's grass west of the block, and the point it faces (the block's middle). */
export const MIAMI_TEST_SPOT = miamiToWorld(ANCHOR_LOCAL.x - 78, ANCHOR_LOCAL.z + 24);
export const MIAMI_TEST_LOOK = miamiToWorld(ANCHOR_LOCAL.x + 6, ANCHOR_LOCAL.z + 24);

/** The canonical district the block stands in (Flamingo Park's tiles: grid.ts MIAMI_DISTRICTS). */
export const MIAMI_TEST_DISTRICT = 'south-beach';
/** The town buildings the block copies: its north row, then its south row. */
export const MIAMI_TEST_ROWS: Readonly<Record<'north' | 'south', readonly string[]>> = {
  north: ['isla-apartments-n1', 'isla-shops-n1', 'isla-cafe', 'isla-shops-n2', 'isla-tower-w1'],
  south: ['isla-shops-s1', 'isla-apartments-s1', 'isla-shops-s2'],
};
/** The block's districts and the town buildings each copies: one, the canonical district it stands in. */
export const MIAMI_TEST_DISTRICTS: Readonly<Record<string, readonly string[]>> = {
  [MIAMI_TEST_DISTRICT]: [...MIAMI_TEST_ROWS.north, ...MIAMI_TEST_ROWS.south],
};

/** A copy's id. */
export const miamiTestId = (source: string): string => `miami-test-${source.replace(/^isla-/, '')}`;

/** `layout` with the test block's buildings appended (after every other building, so no core id moves). */
export function withMiamiTestBlock(layout: BlockLayout): BlockLayout {
  const extra: Footprint[] = [];
  for (const [district, ids] of Object.entries(MIAMI_TEST_DISTRICTS)) {
    for (const id of ids) {
      const b = layout.buildings.find((x) => x.id === id);
      if (!b) throw new Error(`test block source ${id} is not in the layout`);
      if (id === 'isla-apartments-n1' && (b.x !== ANCHOR_SOURCE.x || b.z !== ANCHOR_SOURCE.z)) throw new Error('test block anchor moved in the town layout');
      extra.push({ ...b, id: miamiTestId(id), x: b.x + MIAMI_TEST_OFFSET.x, z: b.z + MIAMI_TEST_OFFSET.z, district });
    }
  }
  return { ...layout, buildings: [...layout.buildings, ...extra] };
}
