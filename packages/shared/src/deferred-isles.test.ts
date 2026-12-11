import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { CAY_ISLES } from './world/cays';
import { CITY_WITH_BASE } from './world/military';

beforeAll(() => initPhysics());

describe('deferred isles (the client prediction world)', () => {
  it("leaves the far isles' ground out until something comes near, then stands it exactly as the server's", () => {
    const server = new PhysicsWorld(CITY_WITH_BASE);
    const client = new PhysicsWorld(CITY_WITH_BASE, { deferIsles: true });
    expect(server.islesPending).toBe(0);
    const pending = client.islesPending;
    // Every outlined isle (the keys, Sawgrass Island's hammocks, Isla Larga), and what stands on the keys. (Real Miami's
    // outlined lands are its zone's, built with the zone.)
    expect(pending).toBeGreaterThanOrEqual(CITY_WITH_BASE.lands.filter((l) => l.outline && !l.zone).length);
    // From the spawn only Cayo Pilar, in plain sight of it across the water, is in reach.
    expect(client.buildIslesNear(6.5, 36, 900)).toBe(1);
    const left = client.islesPending;
    expect(left).toBe(pending - 1);
    const palm = CAY_ISLES[0]!;
    const [x, z] = [(palm.west + palm.east) / 2, (palm.north + palm.south) / 2];
    const down = (w: PhysicsWorld) => w.raycast(x, 60, z, 0, -1, 0, 100)?.t ?? null;
    expect(down(server)).not.toBeNull();
    expect(down(client)).toBeNull();
    // Palm Cay's ground, its palms and its hammock trees come in at once; nothing else does.
    const built = client.buildIslesNear(x, z, 10);
    expect(built).toBeGreaterThanOrEqual(2);
    expect(client.islesPending).toBe(left - built);
    expect(down(client)).toBe(down(server));
    // A palm trunk stops a ray across the key as it does on the server.
    for (let k = -20; k <= 20; k += 4) {
      const across = (w: PhysicsWorld) => w.raycast(palm.west - 5, 2.5, z + k, 1, 0, 0, palm.east - palm.west + 10)?.t ?? null;
      expect(across(client)).toBe(across(server));
    }
  });
});
