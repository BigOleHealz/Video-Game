import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, MAINLAND, MARCH, MARCH_CENTRE, MARCHERS, marcherAt, PED_HEALTH, TICK_DT } from '@game/shared';
import { Room } from './room';
import { PilarMarch } from './pilar-march';

beforeAll(() => initPhysics());

const SECOND = Math.round(1 / TICK_DT);
const run = (room: Room, ticks: number) => {
  for (let i = 0; i < ticks; i++) room.step();
};

describe('the march on Cayo Pilar', () => {
  it('is out only while a player is near the island, and goes home once nobody is', () => {
    const room = new Room(CITY, { peds: 0 });
    run(room, 2);
    expect(room.march.active).toBe(false);
    const body = room.addPlayer({ x: MARCH_CENTRE.x + 150, z: MARCH_CENTRE.z, yaw: 0 });
    run(room, 2);
    expect(room.march.active).toBe(true);
    expect(room.march.present()).toHaveLength(MARCHERS.length);
    const me = room.sim.players.get(body.id)!;
    room.sim.setPlayer(body.id, { ...me, x: MARCH_CENTRE.x + MARCH.far + 50 });
    run(room, 2);
    expect(room.march.active).toBe(false);
    expect(room.march.present()).toHaveLength(0);
    for (const id of room.march.ids()) expect(id).toBe(0);
    room.dispose();
  });

  it("isn't in a world without Cayo Pilar", () => {
    const room = new Room(MAINLAND, { peds: 0 });
    room.addPlayer({ x: MARCH_CENTRE.x, z: MARCH_CENTRE.z, yaw: 0 });
    run(room, 3);
    expect(room.march.active).toBe(false);
    room.dispose();
  });

  it('walks the loop in formation, each marcher a pedestrian in their place', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer({ x: MARCH_CENTRE.x + 150, z: MARCH_CENTRE.z, yaw: 0 });
    run(room, 1);
    const s0 = room.march.progress;
    run(room, 10 * SECOND);
    expect(room.march.progress - s0).toBeCloseTo(MARCH.speed * 10, 0);
    const ids = room.march.ids();
    MARCHERS.forEach((m, i) => {
      const p = room.peds.peds.get(ids[i]!)!;
      expect(p.health).toBe(PED_HEALTH);
      expect(p.look).toBe(m.look);
      const want = marcherAt(m, room.march.progress);
      expect(Math.hypot(p.x - want.x, p.z - want.z), `marcher ${i}`).toBeLessThan(0.5);
    });
    room.dispose();
  });

  it('halts while frightened, and picks up again once calm', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer({ x: MARCH_CENTRE.x + 150, z: MARCH_CENTRE.z, yaw: 0 });
    run(room, 2);
    const front = room.peds.peds.get(room.march.ids()[2]!)!;
    room.peds.alarm(front.x, front.z, 30, room.tick);
    run(room, 2);
    const held = room.march.progress;
    run(room, 2 * SECOND);
    expect(room.march.progress).toBe(held);
    run(room, 60 * SECOND);
    expect(room.march.progress).toBeGreaterThan(held + 5);
    room.dispose();
  });

  it('replaces a marcher killed, a minute later, out of sight', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer({ x: MARCH_CENTRE.x + 150, z: MARCH_CENTRE.z, yaw: 0 });
    run(room, 2);
    const id = room.march.ids()[7]!;
    room.peds.damage(id, PED_HEALTH, room.tick);
    run(room, 3);
    expect(room.march.ids()[7]).toBe(0);
    run(room, 62 * SECOND);
    expect(room.march.ids()[7]).not.toBe(0);
    room.dispose();
  });

  it('holds up traffic: cars queue behind it and wait, and nobody is run down', () => {
    const room = new Room(CITY, { peds: 0, traffic: 20, seed: 3 });
    room.addPlayer({ x: MARCH_CENTRE.x + 120, z: MARCH_CENTRE.z - 150, yaw: 0 });
    // Sampled every few seconds over three minutes: cars keep coming up behind the march and crawling at its pace.
    let held = 0;
    let samples = 0;
    for (let t = 0; t < 180; t += 3) {
      run(room, 3 * SECOND);
      samples++;
      const ids = room.march.ids();
      for (const id of room.march.queued()) {
        const v = room.sim.vehicles.get(id)!;
        let closest = Infinity;
        for (const p of ids) {
          const q = room.peds.peds.get(p);
          if (q) closest = Math.min(closest, Math.hypot(q.x - v.x, q.z - v.z));
        }
        if (closest < 12 && Math.abs(v.speed) < MARCH.speed + 1) {
          held++;
          break;
        }
      }
    }
    expect(held / samples).toBeGreaterThan(0.6);
    const ids = room.march.ids();
    for (const id of ids) expect(room.peds.peds.get(id)?.health ?? 0, `marcher ${id}`).toBe(PED_HEALTH);
    room.dispose();
  });

  it('is sent only to players near enough to see it', () => {
    expect(PilarMarch.sees(MARCH_CENTRE.x, MARCH_CENTRE.z + 100)).toBe(true);
    expect(PilarMarch.sees(MARCH_CENTRE.x + MARCH.send + 1, MARCH_CENTRE.z)).toBe(false);
  });
});
