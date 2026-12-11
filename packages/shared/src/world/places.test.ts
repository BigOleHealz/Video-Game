import { describe, expect, it } from 'vitest';
import { PLACES, placeStart, resolvePlace } from './places';
import { mapPois } from './map';
import { BASE_SPAWN, CITY_WITH_BASE } from './military';
import { fromFirstMiamiFrame, miamiToWorld } from './miami/frame';

describe('place links', () => {
  it('resolves every place in the city with the base, and the pinned ones from their map pins', () => {
    const pois = mapPois(CITY_WITH_BASE);
    for (const p of PLACES) {
      const s = placeStart(CITY_WITH_BASE, p.id, pois);
      expect(s, p.id).not.toBeNull();
      expect(Number.isFinite(s!.yaw), p.id).toBe(true);
      if (p.poi) expect(pois.some((q) => q.id === p.poi), p.id).toBe(true);
    }
    expect(placeStart(CITY_WITH_BASE, 'military')).toMatchObject({ x: BASE_SPAWN.x, z: BASE_SPAWN.z, yaw: BASE_SPAWN.yaw });
  });

  it('gives every place its own id (a second one by the same id could never be reached)', () => {
    const ids = PLACES.map((p) => p.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('faces the place: the casino link looks west at its door', () => {
    const s = placeStart(CITY_WITH_BASE, 'casino')!;
    // The sim's forward is (-sin yaw, -cos yaw): west is -x.
    expect(-Math.sin(s.yaw)).toBeCloseTo(-1);
  });

  it('reads x,z and x,z,yaw, and refuses junk, unknown ids and spots off the map', () => {
    expect(resolvePlace(CITY_WITH_BASE, '10,20')).toMatchObject({ x: 10, z: 20, yaw: 0, id: '' });
    expect(resolvePlace(CITY_WITH_BASE, '10,20,7')!.yaw).toBeCloseTo(7 - 2 * Math.PI);
    expect(resolvePlace(CITY_WITH_BASE, 'sawgrass')!.id).toBe('sawgrass');
    for (const bad of ['', 'nowhere', '10', '10,', ',10', '1,2,3,4', 'NaN,1', '1e9,1', '99999,0', '0,-4000', '0,160', '1;2', 'x'.repeat(40)]) expect(resolvePlace(CITY_WITH_BASE, bad), bad).toBeNull();
  });

  it('still reads an x,z link written before Miami moved north of the map (regression: 700 ticket links)', () => {
    // Ocean Drive at 8th Street was world (4580, 3765) while Miami stood south of the map; that spot is outside the
    // world now, and the same street corner is 12,288 m north.
    const now = miamiToWorld(80, -335);
    expect(resolvePlace(CITY_WITH_BASE, '4580,3765,1.5')).toMatchObject({ x: now.x, z: now.z, yaw: 1.5, id: '' });
    // A spot inside today's world is never shifted, and one that was outside the first Miami sea stays refused.
    expect(resolvePlace(CITY_WITH_BASE, `${now.x},${now.z}`)).toMatchObject({ x: now.x, z: now.z });
    expect(resolvePlace(CITY_WITH_BASE, '4580,1000')).toBeNull();
    expect(resolvePlace(CITY_WITH_BASE, '4580,9000')).toBeNull();
    expect(fromFirstMiamiFrame(10, 20)).toBeNull();
  });
});
