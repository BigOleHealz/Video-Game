import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { CITY } from './world/city';
import { STRIP_LANDS } from './world/the-strip';

beforeAll(() => initPhysics());

describe('ground slab order (issue #1129)', () => {
  it("makes the far lands' slabs before the city's, so their long boxes keep out of the city's broad-phase branches", () => {
    const physics = new PhysicsWorld(CITY);
    // A slab's top is the ground (y 0): find each land's slab pieces by the point at their centre, half a metre down.
    const slabHandles = (inLand: (x: number, z: number) => boolean): number[] => {
      // The collider set walks its colliders in the order they were made (nothing has been removed yet).
      const out: number[] = [];
      let made = 0;
      physics.world.colliders.forEach((c) => {
        const t = c.translation();
        if (Math.abs(t.y + 0.5) < 1e-6 && c.shape.type === 1 && inLand(t.x, t.z)) out.push(made);
        made++;
      });
      return out;
    };
    const far = slabHandles((x, z) => STRIP_LANDS.some((l) => x > l.west && x < l.east && z > l.north && z < l.south));
    const near = slabHandles((x, z) => CITY.lands.some((l) => !l.far && !l.outline && x > l.west && x < l.east && z > l.north && z < l.south));
    expect(far.length).toBeGreaterThan(0);
    expect(near.length).toBeGreaterThan(0);
    expect(Math.max(...far)).toBeLessThan(Math.min(...near));
    physics.dispose();
  });
});
