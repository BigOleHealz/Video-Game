import { beforeAll, describe, expect, it } from 'vitest';
import { CAFE_STAFF, CITY, initPhysics, KEEPER_RETURN_SECONDS, MAINLAND, Simulation, TICK_DT } from '@game/shared';
import { LanternCafe } from './lantern-cafe';

beforeAll(() => initPhysics());

const hooks = () => {
  const posted: { x: number; z: number; yaw: number; look: number }[] = [];
  const alive = new Set<number>();
  return {
    posted,
    alive,
    api: {
      post: (x: number, z: number, yaw: number, look: number) => {
        posted.push({ x, z, yaw, look });
        alive.add(posted.length);
        return posted.length;
      },
      isAlive: (id: number) => alive.has(id),
    },
  };
};

describe('LanternCafe', () => {
  it('posts the barista, the scooper and the customer at their marks', () => {
    const h = hooks();
    new LanternCafe(new Simulation(CITY), h.api);
    expect(h.posted).toEqual(CAFE_STAFF.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw, look: s.look })));
  });

  it('puts nobody anywhere without the café in the layout', () => {
    const h = hooks();
    new LanternCafe(new Simulation(MAINLAND), h.api);
    expect(h.posted).toHaveLength(0);
  });

  it('brings a killed person back at the same mark after the keeper delay', () => {
    const h = hooks();
    const cafe = new LanternCafe(new Simulation(CITY), h.api);
    h.alive.delete(1);
    cafe.step(10);
    expect(h.posted).toHaveLength(CAFE_STAFF.length);
    cafe.step(10 + Math.round((KEEPER_RETURN_SECONDS - 1) / TICK_DT));
    expect(h.posted).toHaveLength(CAFE_STAFF.length);
    cafe.step(10 + Math.round((KEEPER_RETURN_SECONDS + 1) / TICK_DT));
    expect(h.posted).toHaveLength(CAFE_STAFF.length + 1);
    expect(h.posted.at(-1)).toEqual({ x: CAFE_STAFF[0]!.x, z: CAFE_STAFF[0]!.z, yaw: CAFE_STAFF[0]!.yaw, look: CAFE_STAFF[0]!.look });
  });
});
