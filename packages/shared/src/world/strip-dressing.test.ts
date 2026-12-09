import { describe, expect, it } from 'vitest';
import { stripDressing } from './strip-dressing';
import { islaStatics, islaTrunks } from './isla-dressing';
import { stripWorksDeck } from './strip-works';
import { STRIP_POOLS } from './strip-pools';
import { STRIP_NORTH, STRIP_SOUTH, STRIP_X } from './the-strip';

describe('the Strip beach dressing', () => {
  const d = stripDressing();

  it('is the same every time (seeded)', () => {
    expect(stripDressing()).toEqual(d);
  });

  it('dresses the whole beach: towers, umbrella sets, dune planting, palms, seats', () => {
    expect(d.towers.length).toBe(6);
    expect(d.sunbeds.length).toBeGreaterThan(60);
    expect(d.scrub.length).toBeGreaterThan(150);
    expect(d.grass.length).toBeGreaterThan(400);
    expect(d.palms.length).toBeGreaterThan(70);
    // Two at each access ramp, two on each pool deck, and every other palm's along the cove's promenade.
    expect(d.benches.length).toBeGreaterThan(12 + STRIP_POOLS.length * 2 + 4);
    expect(d.plants.length).toBeGreaterThan(200);
  });

  it('keeps everything on the Strip, from the bay to the sea, and out of the pools', () => {
    for (const p of [...d.towers, ...d.sunbeds, ...d.scrub, ...d.grass, ...d.palms, ...d.benches, ...d.bins]) {
      expect(p.z).toBeGreaterThan(STRIP_NORTH);
      expect(p.z).toBeLessThan(STRIP_SOUTH);
      expect(p.x).toBeGreaterThan(STRIP_X.bay);
      expect(p.x).toBeLessThan(STRIP_X.sea);
      for (const pool of STRIP_POOLS) expect(p.x > pool.pit.west - 1 && p.x < pool.pit.east + 1 && p.z > pool.pit.north - 1 && p.z < pool.pit.south + 1, `${p.x} ${p.z}`).toBe(false);
    }
  });

  it('plants and builds nothing on the boardwalk or its ramps', () => {
    for (const p of [...d.scrub, ...d.grass, ...d.sunbeds, ...d.towers, ...d.palms]) expect(stripWorksDeck(p.x, p.z), `${p.x} ${p.z}`).toBeUndefined();
    const solids = [...islaStatics(d, false), ...islaTrunks(d).map((t) => ({ x: t.x, z: t.z }))];
    for (const b of solids) expect(stripWorksDeck(b.x, b.z)).toBeUndefined();
  });

  it('leaves the town-only solids (walls, shelters, playground, lamps) out', () => {
    const n = d.sunbeds.length * 3 + d.towers.length * 5 + d.benches.length + d.tables.length;
    expect(islaStatics(d, false).length).toBe(n);
  });
});
