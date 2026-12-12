import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { Destruction, DISTRICT_ID_SHIFT, DISTRICT_INDEX_SHIFT, chunkSlot, buildingSlot } from './destruction';
import { MIAMI_DISTRICT_SLOT_MAX, MIAMI_DISTRICT_SLOTS } from './world/miami/grid';
import { MIAMI_TEST_DISTRICT, MIAMI_TEST_ROWS, miamiTestId, withMiamiTestBlock } from './world/miami/test-block';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import type { BlockLayout } from './world/block';

/**
 * Two lazy districts, as these tests always had, but named as F6 (#1574) has them: the test block's north row in the
 * canonical Miami district it stands in (NORTH: `south-beach`, the grid's slot 1), and, for these tests only, its
 * south row relabelled as a district of no Miami name (SOUTH), which takes the first slot above Miami's reserved ones
 * (6). The block itself is one district in the game (world/miami/test-block.ts).
 */
const NORTH = MIAMI_TEST_DISTRICT;
const SOUTH = 'test-annex';
const NORTH_SLOT = MIAMI_DISTRICT_SLOTS[NORTH]!;
const SOUTH_SLOT = MIAMI_DISTRICT_SLOT_MAX + 1;
const south = new Set(MIAMI_TEST_ROWS.south.map(miamiTestId));
const block = withMiamiTestBlock(CITY_WITH_BASE);
const LAYOUT: BlockLayout = { ...block, buildings: block.buildings.map((b) => (south.has(b.id) ? { ...b, district: SOUTH } : b)) };

beforeAll(() => initPhysics());

/** A chunk as plain data, its id taken relative to its building's first. */
const shape = (d: Destruction, id: number) => {
  const c = d.chunk(id)!;
  const b = d.buildingOf(id);
  return { ...c, id: id - b.first };
};

describe('lazy destruction districts', () => {
  it("leaves the core city's chunks and buildings exactly as they were", () => {
    const before = new Destruction(CITY_WITH_BASE);
    const after = new Destruction(LAYOUT);
    expect(after.chunks).toEqual(before.chunks);
    expect(after.buildings.map((b) => [b.id, b.index, b.first, b.count])).toEqual(before.buildings.map((b) => [b.id, b.index, b.first, b.count]));
    // Nothing of the districts is built yet.
    expect(after.loadedChunks).toBe(before.chunks.length);
    expect(after.districts.map((d) => [d.name, d.slot])).toEqual([[NORTH, 1], [SOUTH, 6]]);
    expect([NORTH_SLOT, SOUTH_SLOT]).toEqual([1, 6]);
  });

  it("takes a Miami district's slot from the grid's table whatever the layout's order, and numbers other names above the reserved slots", () => {
    // The annex first in the layout, a second stray name, and a brickell building after them all.
    const stray = { ...block.buildings.find((b) => b.id === miamiTestId('isla-cafe'))!, id: 'stray-cafe', district: 'elsewhere' };
    const brickell = { ...block.buildings.find((b) => b.id === miamiTestId('isla-shops-n1'))!, id: 'brickell-shops', district: 'brickell' };
    const annex = LAYOUT.buildings.filter((b) => b.district === SOUTH);
    const rest = LAYOUT.buildings.filter((b) => b.district !== SOUTH);
    const shuffled: BlockLayout = { ...LAYOUT, buildings: [...annex, stray, ...rest, brickell] };
    const d = new Destruction(shuffled);
    expect(d.districts.map((x) => [x.name, x.slot])).toEqual([['south-beach', 1], ['brickell', 2], [SOUTH, 6], ['elsewhere', 7]]);
    // The same buildings get the same ids as in LAYOUT's order: a Miami district's never depend on what else is there.
    const plain = new Destruction(LAYOUT);
    expect(d.wake(NORTH)!.map((b) => [b.id, b.index, b.first, b.count])).toEqual(plain.wake(NORTH)!.map((b) => [b.id, b.index, b.first, b.count]));
    const b = d.wake('brickell')![0]!;
    expect([chunkSlot(b.first), buildingSlot(b.index)]).toEqual([2, 2]);
    // A chunk id of a district that isn't built finds its table by slot (a client's apply), though slots 3 to 5 are empty.
    const far = new Destruction(shuffled);
    const strayFirst = 7 << DISTRICT_ID_SHIFT;
    expect(far.apply([strayFirst])).toEqual([strayFirst]);
    expect(far.built('elsewhere')).toBe(true);
    expect(far.built(SOUTH)).toBe(false);
    expect(far.ensureBuilding(SOUTH_SLOT << DISTRICT_INDEX_SHIFT)?.district).toBe(SOUTH);
  });

  it('builds a closed district on no blast, and an open one as before (districtOpen: the server\'s Miami zone asleep)', () => {
    const d = new Destruction(LAYOUT);
    const target = LAYOUT.buildings.find((b) => b.district === NORTH)!;
    const other = LAYOUT.buildings.find((b) => b.district === SOUTH)!;
    d.districtOpen = (district) => district.name !== NORTH;
    expect(d.near(target.x, 1, target.z + target.d / 2 + 0.5, 3)).toEqual([]);
    expect(d.built(NORTH)).toBe(false);
    expect(d.near(other.x, 1, other.z + other.d / 2 + 0.5, 3).length).toBeGreaterThan(0);
    expect(d.built(SOUTH)).toBe(true);
    // Asked for by name it is built all the same (the zone's own wake).
    expect(d.wake(NORTH)!.length).toBe(MIAMI_TEST_ROWS.north.length);
    d.districtOpen = null;
    expect(d.near(target.x, 1, target.z + target.d / 2 + 0.5, 3).length).toBeGreaterThan(0);
  });

  it('builds a district with identical chunks whether built lazily or with everything', () => {
    const eager = new Destruction(LAYOUT, { eager: true });
    const lazy = new Destruction(LAYOUT);
    // Built in the other order: each district's ids are its own, so the order doesn't matter.
    lazy.wake(SOUTH);
    lazy.wake(NORTH);
    for (const name of [NORTH, SOUTH]) {
      const ours = [...lazy.loadedBuildings()].filter((b) => b.district === name);
      const theirs = [...eager.loadedBuildings()].filter((b) => b.district === name);
      expect(ours.map((b) => [b.id, b.index, b.first, b.count])).toEqual(theirs.map((b) => [b.id, b.index, b.first, b.count]));
      for (const b of ours) {
        expect(lazy.chunksOf(b)).toEqual(eager.chunksOf(b));
        expect(b.fixtures).toEqual(theirs.find((x) => x.id === b.id)!.fixtures);
        for (let i = 0; i < b.count; i++) expect(shape(lazy, b.first + i)).toEqual(shape(eager, b.first + i));
      }
    }
  });

  it("gives a district's chunks and buildings its own slot over the low bits", () => {
    const d = new Destruction(LAYOUT);
    const built = d.wake(SOUTH)!;
    expect(built.length).toBe(MIAMI_TEST_ROWS.south.length);
    expect(built[0]!.first).toBe(SOUTH_SLOT << DISTRICT_ID_SHIFT);
    expect(built.map((b) => b.index)).toEqual(built.map((_, i) => (SOUTH_SLOT << DISTRICT_INDEX_SHIFT) | i));
    for (const b of built) {
      expect(chunkSlot(b.first)).toBe(SOUTH_SLOT);
      expect(buildingSlot(b.index)).toBe(SOUTH_SLOT);
      expect(d.building(b.index)).toBe(b);
      expect(d.buildingOf(b.first + b.count - 1)).toBe(b);
    }
    expect(d.wake(SOUTH)).toBeNull();
  });

  it('builds a district on its first hit (a blast reaching into it), and the hit breaks it', () => {
    const d = new Destruction(LAYOUT);
    const woken: string[] = [];
    d.onWake = (_b, district) => woken.push(district.name);
    const target = LAYOUT.buildings.find((b) => b.district === NORTH)!;
    const ids = d.near(target.x, 1, target.z + target.d / 2 + 0.5, 3);
    expect(woken).toEqual([NORTH]);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => chunkSlot(id) === NORTH_SLOT)).toBe(true);
    expect(d.destroy(ids).length).toBeGreaterThanOrEqual(ids.length);
  });

  it("builds a district when the server names one of its chunks (a client's apply), and collapses it like the core's", () => {
    const server = new Destruction(LAYOUT);
    const client = new Destruction(LAYOUT);
    const b = server.wake(NORTH)!.find((x) => !x.plan.tower)!;
    const ground = server.chunksOf(b).filter((c) => c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id);
    const fell = server.destroy(ground);
    expect(server.downIn(b)).toBe(b.count);
    expect(client.built(NORTH)).toBe(false);
    expect(client.apply(fell).sort((p, q) => p - q)).toEqual([...fell].sort((p, q) => p - q));
    expect(client.built(NORTH)).toBe(true);
    expect(client.downIn(client.building(b.index)!)).toBe(b.count);
  });

  it('frees a district only once it stands whole, and builds it again the same', () => {
    const d = new Destruction(LAYOUT);
    const first = d.wake(SOUTH)!;
    const before = first.map((b) => d.chunksOf(b));
    const b = first[0]!;
    const hit = d.near(b.footprint.x, 1, b.footprint.z + b.footprint.d / 2 + 0.5, 3);
    d.destroy(hit);
    expect(d.free(SOUTH)).toBeNull();
    d.restore(b.index);
    expect(d.order).toEqual([]);
    expect(d.free(SOUTH)).toEqual(first);
    expect(d.built(SOUTH)).toBe(false);
    expect(d.chunk(b.first)).toBeUndefined();
    expect(d.building(b.index)).toBeUndefined();
    expect(d.isAlive(b.first)).toBe(false);
    const again = d.wake(SOUTH)!;
    expect(again.map((x) => d.chunksOf(x))).toEqual(before);
  });

  it("adds a district's collision when it is built and takes every collider out again when it is freed", () => {
    const sim = new Simulation(LAYOUT);
    const idle = sim.physics.colliderCount;
    const built = sim.wakeDistrict(NORTH)!;
    const awake = sim.physics.colliderCount;
    expect(awake - idle).toBeGreaterThanOrEqual(built.reduce((n, b) => n + b.count, 0));
    // Damage, rubble and a mound, then the rebuild: freeing it leaves the world as it was before it was built.
    const b = built.find((x) => !x.plan.tower)!;
    sim.breakChunks(sim.destruction.chunksOf(b).filter((c) => c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id));
    expect(sim.destruction.downIn(b)).toBe(b.count);
    expect(sim.freeDistrict(NORTH)).toBe(false);
    sim.restoreBuilding(b.index);
    expect(sim.physics.colliderCount).toBe(awake);
    expect(sim.freeDistrict(NORTH)).toBe(true);
    expect(sim.physics.colliderCount).toBe(idle);
    sim.dispose();
  });
});
