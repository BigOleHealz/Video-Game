import { beforeAll, describe, expect, it } from 'vitest';
import { CAMP_DOGS, CAMP_PEOPLE, CITY, initPhysics, MAINLAND, PED_HEALTH, TICK_DT } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const SECOND = Math.round(1 / TICK_DT);
const run = (room: Room, ticks: number) => {
  for (let i = 0; i < ticks; i++) room.step();
};

describe('the camp under the highway: its people and dogs', () => {
  it('posts everyone at their marks, and ties up the dogs by their tents', () => {
    const room = new Room(CITY, { peds: 0 });
    const ids = room.campCrowd.ids();
    expect(ids).toHaveLength(CAMP_PEOPLE.length);
    CAMP_PEOPLE.forEach((person, i) => {
      expect(room.peds.peds.get(ids[i]!)).toMatchObject({ x: person.x, z: person.z, health: PED_HEALTH, look: person.look });
    });
    const dogs = room.campCrowd.dogIds();
    expect(dogs).toHaveLength(CAMP_DOGS.length);
    const shot = room.dogs.snapshot();
    CAMP_DOGS.forEach((d, i) => {
      const s = shot.find((q) => q.id === dogs[i]);
      expect(s, `dog ${i}`).toBeDefined();
      expect(Math.hypot(s!.x - d.x, s!.z - d.z)).toBeLessThan(0.5);
    });
    room.dispose();
  });

  it('has nobody there in a world without Cayo Pilar', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    expect(room.campCrowd.ids()).toHaveLength(0);
    expect(room.campCrowd.dogIds()).toHaveLength(0);
    room.dispose();
  });

  it("doesn't count the tied dogs against the walkers' dogs", () => {
    const room = new Room(CITY, { peds: 40, dogs: 8 });
    run(room, 5 * SECOND);
    const camp = new Set(room.campCrowd.dogIds());
    const walked = room.dogs.snapshot().filter((d) => !camp.has(d.id));
    expect(walked.length).toBeGreaterThan(0);
    room.dispose();
  });

  it('brings a killed resident back at their mark a minute later', () => {
    const room = new Room(CITY, { peds: 0 });
    const id = room.campCrowd.ids()[0]!;
    room.peds.damage(id, PED_HEALTH, room.tick);
    run(room, 3);
    expect(room.campCrowd.ids()[0]).toBe(0);
    run(room, 62 * SECOND);
    const back = room.campCrowd.ids()[0]!;
    expect(back).not.toBe(0);
    expect(room.peds.peds.get(back)).toMatchObject({ x: CAMP_PEOPLE[0]!.x, z: CAMP_PEOPLE[0]!.z, health: PED_HEALTH });
    room.dispose();
  });
});
