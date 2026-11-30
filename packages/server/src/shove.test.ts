import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, MAINLAND, SPRINT_SPEED, RUN_SPEED } from '@game/shared';
import { Room } from './room';
import { SHOVE_CARRY } from './pedestrians';

beforeAll(() => initPhysics());

/** One walker, frozen in place for the test, and where they stand. */
function oneWalker() {
  const room = new Room(MAINLAND, { peds: 1 });
  room.step();
  const ped = [...room.peds.peds.values()][0]!;
  return { room, ped };
}

describe('running into people', () => {
  it('a sprint into someone ahead knocks them flying the way the runner was going', () => {
    const { room, ped } = oneWalker();
    // Coming from the east at a sprint, half a metre short of them.
    const knocked = room.peds.shove(ped.x + 0.5, ped.y, ped.z, -SPRINT_SPEED, 0, room.tick);
    expect(knocked).toBe(1);
    expect(ped.downUntil).toBeGreaterThan(room.tick);
    expect(ped.kvx).toBeCloseTo(-SPRINT_SPEED * SHOVE_CARRY, 5);
    // Already down: not knocked again.
    expect(room.peds.shove(ped.x + 0.5, ped.y, ped.z, -SPRINT_SPEED, 0, room.tick)).toBe(0);
  });

  it('a jog into someone startles them aside but leaves them standing', () => {
    const { room, ped } = oneWalker();
    expect(room.peds.shove(ped.x + 0.5, ped.y, ped.z, -RUN_SPEED, 0, room.tick)).toBe(0);
    expect(ped.downUntil).toBe(0);
    expect(ped.fleeUntil).toBeGreaterThan(room.tick);
  });

  it('leaves alone people beside or behind the runner, out of reach, and posted staff', () => {
    const { room, ped } = oneWalker();
    // Just west of them and running on west: they are behind.
    expect(room.peds.shove(ped.x - 0.5, ped.y, ped.z, -SPRINT_SPEED, 0, room.tick)).toBe(0);
    expect(room.peds.shove(ped.x + 2, ped.y, ped.z, -SPRINT_SPEED, 0, room.tick)).toBe(0);
    const post = room.peds.post(20, 20, 0, 1);
    expect(room.peds.shove(20.5, 0, 20, -SPRINT_SPEED, 0, room.tick)).toBe(0);
    expect(room.peds.peds.get(post)!.downUntil).toBe(0);
    expect(ped.downUntil).toBe(0);
  });

  it('a sprinting player in the room knocks down the person they run into', () => {
    const { room, ped } = oneWalker();
    room.addPlayer();
    // Sprinting west into them; no input this tick, so the sim keeps the velocity it has.
    room.sim.setPlayer(1, { x: ped.x + 0.6, y: 0, z: ped.z, vx: -SPRINT_SPEED, vz: 0, yaw: Math.PI / 2, vehicle: 0, health: 100 });
    room.step();
    expect(ped.downUntil).toBeGreaterThan(0);
  });
});
