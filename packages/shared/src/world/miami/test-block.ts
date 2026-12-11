import type { BlockLayout, Footprint } from '../block';

/**
 * A development-only test block for lazy destruction (docs/MIAMI-ISLAND.md MI2): copies of eight of Isla Larga town's
 * walk-in buildings (a tower among them) set down on MI1's Miami Beach slab near Ocean Drive and 5th, in two lazy
 * districts. Never in the shipped layout: the unit tests use it, and a local server and client both opt in
 * (MIAMI_TEST_BLOCK=1 on the server, VITE_MIAMI_TEST_BLOCK=1 for the client) to try it in the real game. MI3 onwards
 * put Miami's real buildings in their own districts.
 */
export const MIAMI_TEST_OFFSET = { x: -370, z: 3960 } as const;

/** The two test districts and the town buildings each copies. */
export const MIAMI_TEST_DISTRICTS: Readonly<Record<string, readonly string[]>> = {
  'miami-test-north': ['isla-apartments-n1', 'isla-shops-n1', 'isla-cafe', 'isla-shops-n2', 'isla-tower-w1'],
  'miami-test-south': ['isla-shops-s1', 'isla-apartments-s1', 'isla-shops-s2'],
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
      extra.push({ ...b, id: miamiTestId(id), x: b.x + MIAMI_TEST_OFFSET.x, z: b.z + MIAMI_TEST_OFFSET.z, district });
    }
  }
  return { ...layout, buildings: [...layout.buildings, ...extra] };
}
