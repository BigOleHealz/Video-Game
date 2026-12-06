import { beforeAll, describe, expect, it } from 'vitest';
import { endThrow, isThrown, startThrow, stepFall } from './fall';
import { initPhysics, PhysicsWorld } from './physics';
import { MoveMode, type PlayerState } from './movement';
import { CITY } from './world/city';
import { TICK_DT } from './constants';

beforeAll(() => initPhysics());

describe('a throw (a body out through a windscreen)', () => {
  it('rises on its vertical speed, comes down on the ground, and lands as a drop from the top of its arc', () => {
    const physics = new PhysicsWorld(CITY);
    // Over the middle of the avenue north of the spawn, thrown north.
    const p: PlayerState = { x: 2.5, y: 1, z: -40, vx: 0, vz: -15, yaw: 0 };
    physics.addCharacter(1, p.x, p.y, p.z);
    startThrow(p, 5);
    expect(isThrown(p)).toBe(true);
    let top = p.y;
    let landing = null;
    let ticks = 0;
    while (!landing && ticks < 120) {
      landing = stepFall(1, p, physics, TICK_DT);
      top = Math.max(top, p.y);
      ticks++;
    }
    // Up about 1.27 m (5^2 / 2g), then down to the road: about 1.4 s in the air.
    expect(top).toBeGreaterThan(2.1);
    expect(top).toBeLessThan(2.4);
    expect(ticks).toBeGreaterThan(35);
    expect(ticks).toBeLessThan(50);
    expect(landing!.drop).toBeCloseTo(top - p.y, 0);
    expect(p.mode).toBeUndefined();
    expect(p.vy).toBeUndefined();
    // It went a good way up the road.
    expect(p.z).toBeLessThan(-55);
  });

  it('becomes a plain fall at the same downward speed when control comes back', () => {
    const p: PlayerState = { x: 0, y: 5, z: 0, vx: 0, vz: 0, yaw: 0, mode: MoveMode.Fall, side: 0, move: 3, vy: -9.81 };
    endThrow(p);
    expect(p.vy).toBeUndefined();
    expect(p.move).toBe(30);
    expect(isThrown(p)).toBe(false);
  });
});
