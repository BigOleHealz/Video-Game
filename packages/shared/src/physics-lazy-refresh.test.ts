import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

const CAR = { halfWidth: 0.9, halfLength: 2.2, halfHeight: 0.7 };

/** Counts the world's refreshes from here on. */
function counted(physics: PhysicsWorld): { readonly n: number } {
  const count = { n: 0 };
  const refresh = physics.refresh.bind(physics);
  physics.refresh = () => {
    count.n++;
    refresh();
  };
  return count;
}

/** Straight down onto (x, z) from 30 m up: how far the first thing is (a car's roof comes before the street). */
const down = (physics: PhysicsWorld, x: number, z: number): number | undefined => physics.raycast(x, 30, z, 0, -1, 0, 60)?.t;

describe('refreshes a query cannot see (flushNear)', () => {
  let physics: PhysicsWorld;
  afterEach(() => physics.dispose());

  it('a moved car is where it went for any query that reaches it, and gone from where it was', () => {
    physics = new PhysicsWorld(CITY);
    const [a, b] = [CITY.vehicles[0]!, CITY.vehicles.find((v) => Math.hypot(v.x - CITY.vehicles[0]!.x, v.z - CITY.vehicles[0]!.z) > 30)!];
    const street = { a: down(physics, a.x, a.z)!, b: down(physics, b.x, b.z)! };
    physics.addBox(1, CAR, a.x, a.z, 0);
    expect(down(physics, a.x, a.z)!).toBeLessThan(street.a - 1);
    physics.placeBox(1, b.x, b.z, 0);
    expect(down(physics, b.x, b.z)!).toBeLessThan(street.b - 1);
    expect(down(physics, a.x, a.z)).toBe(street.a);
    // And back, with a query far from both in between (which needn't refresh first).
    physics.placeBox(1, a.x, a.z, 0);
    expect(down(physics, a.x + 200, a.z + 200)).toBeDefined();
    expect(down(physics, a.x, a.z)!).toBeLessThan(street.a - 1);
    expect(down(physics, b.x, b.z)).toBe(street.b);
    // Another car's overlap test meets it too.
    physics.addBox(2, CAR, b.x, b.z, 0);
    physics.placeBox(1, b.x + 1, b.z, 0);
    expect(physics.boxBlocked(2, b.x, b.z, 0)).toBe(true);
  });

  it('skips the refresh for a query nowhere near what moved, and not for one that is', () => {
    physics = new PhysicsWorld(CITY);
    const a = CITY.vehicles[0]!;
    physics.addBox(1, CAR, a.x, a.z, 0);
    down(physics, a.x, a.z);
    const refreshes = counted(physics);
    physics.placeBox(1, a.x + 3, a.z, 0);
    down(physics, a.x + 300, a.z + 300);
    expect(refreshes.n).toBe(0);
    down(physics, a.x + 3, a.z);
    expect(refreshes.n).toBe(1);
  });

  it('leaves a car out of the check for its own sweeps and overlap tests', () => {
    physics = new PhysicsWorld(CITY);
    const a = CITY.vehicles[0]!;
    physics.addBox(1, CAR, a.x, a.z, 0);
    down(physics, a.x, a.z);
    const refreshes = counted(physics);
    physics.placeBox(1, a.x + 0.5, a.z, 0);
    physics.boxBlocked(1, a.x + 0.5, a.z, 0);
    expect(refreshes.n).toBe(0);
  });
});

describe("carGround's cache", () => {
  it('answers as an uncached world does, through a drawbridge rising under the spot', () => {
    // A spot on a leaf: its ground changes as the bridge opens.
    const probeShut = new PhysicsWorld(CITY);
    // (Read off the world rather than imported: bridge.ts and water.ts import each other.)
    const bridges = (probeShut as unknown as { bridges: { x: number; north: number; south: number; axis: string }[] }).bridges;
    expect(bridges.length).toBeGreaterThan(0);
    const open = bridges.map(() => 0.6);
    const shut = bridges.map(() => 0);
    const probeOpen = new PhysicsWorld(CITY);
    probeOpen.setBridgeAngles(open);
    let spot: { x: number; z: number } | undefined;
    for (const b of bridges) {
      if (b.axis === 'ew') continue;
      for (let t = 0; t <= 1 && !spot; t += 0.01) {
        const x = b.x;
        const z = b.north + (b.south - b.north) * t;
        if (probeShut.carGround(x, z).y !== probeOpen.carGround(x, z).y) spot = { x, z };
      }
    }
    expect(spot).toBeDefined();
    const { x, z } = spot!;
    const cached = new PhysicsWorld(CITY);
    for (const angles of [shut, open, shut]) {
      cached.carGround(x, z);
      cached.setBridgeAngles(angles);
      const fresh = new PhysicsWorld(CITY);
      fresh.setBridgeAngles(angles);
      expect(cached.carGround(x, z)).toEqual(fresh.carGround(x, z));
      expect(cached.roadAt(x, z)).toBe(fresh.roadAt(x, z));
      fresh.dispose();
    }
    for (const w of [probeShut, probeOpen, cached]) w.dispose();
  });

  it('gives each caller its own object', () => {
    const physics = new PhysicsWorld(CITY);
    const a = physics.carGround(10, 10);
    const b = physics.carGround(10, 10);
    expect(b).toEqual(a);
    expect(b).not.toBe(a);
    physics.dispose();
  });
});
