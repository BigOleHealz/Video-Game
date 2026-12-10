import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

describe('broad phase built in spatial order', () => {
  it('re-inserts the constructor-made colliders sorted, keeping every one enabled and solid where it stands', () => {
    const physics = new PhysicsWorld(CITY);
    let disabled = 0;
    physics.world.colliders.forEach((c) => { if (!c.isEnabled()) disabled++; });
    expect(disabled).toBe(0);
    // The ground under the spawn, a seawall's parapet and the highway deck still answer queries after the re-insert.
    const down = (x: number, z: number) => physics.raycast(x, 50, z, 0, -1, 0, 100);
    expect(down(0, 30)?.t).toBeCloseTo(50, 0);
    expect(down(646, -9)).not.toBeNull();
    physics.dispose();
  });
});
