import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { WATER_LEVEL } from '../water';
import { CITY } from './city';
import { cayHeight, cayInland, PALM_TRUNK, TURTLE_ROCKS } from './cays';
import { STONE_SIZE, turtleReefStones, turtleStoneBoxes, turtleStones } from './turtle-rocks';

const segDist = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const [ex, ez] = [b[0]! - a[0]!, b[1]! - a[1]!];
  const t = Math.max(0, Math.min(1, ((x - a[0]!) * ex + (z - a[1]!) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(x - (a[0]! + ex * t), z - (a[1]! + ez * t));
};
const trailDist = (x: number, z: number): number => {
  let d = Infinity;
  for (const t of TURTLE_ROCKS.trails) for (let i = 1; i < t.points.length; i++) d = Math.min(d, segDist(x, z, t.points[i - 1]!, t.points[i]!));
  return d;
};

describe("Turtle Rocks' stone", () => {
  const stones = turtleStones();
  const boxes = turtleStoneBoxes();

  it('lines the rocky shore with outcrops and leaves loose boulders on the flats, the same every time', () => {
    const shore = stones.filter((s) => s.shore);
    expect(shore.length).toBeGreaterThan(40);
    expect(stones.length - shore.length).toBeGreaterThan(20);
    // Within a few metres of the waterline, on the rock and not the beach.
    for (const s of shore) expect(Math.abs(cayInland(TURTLE_ROCKS, s.x, s.z))).toBeLessThan(4);
    expect(turtleStones()).toBe(stones);
    // Not so many it costs more than a ground's worth of triangles (about 1,000 a stone).
    expect(stones.length + turtleReefStones().length).toBeLessThan(160);
  });

  it("keeps every collider off the trails, the landing and the jetty's root, so every walk stays open", () => {
    expect(boxes.length).toBeGreaterThan(20);
    const l = TURTLE_ROCKS.landing;
    for (const b of boxes) {
      const r = Math.hypot(b.hx, b.hz);
      expect(trailDist(b.x, b.z) - r, `${b.x},${b.z}`).toBeGreaterThan(1.2);
      expect(Math.hypot(b.x - l.x, b.z - l.z) - r).toBeGreaterThan(14);
    }
  });

  it('stands each collider inside its rock, from its sunk base to under its top', () => {
    for (const b of boxes) {
      const s = stones.find((t) => t.x === b.x && t.z === b.z)!;
      const size = STONE_SIZE[s.kind]!;
      expect(b.y - b.hy).toBeCloseTo(s.y, 6);
      expect(b.y + b.hy).toBeLessThan(s.y + size.h * s.scale);
      expect(b.hx).toBeLessThan(size.hx * s.scale);
      expect(b.hz).toBeLessThan(size.hz * s.scale);
    }
  });

  it("lays the reef's spurs on the sand well under the surface, for a snorkeller to swim over", () => {
    const reef = turtleReefStones();
    expect(reef.length).toBeGreaterThan(30);
    for (const s of reef) expect(s.y + STONE_SIZE[s.kind]!.h * s.scale).toBeLessThan(WATER_LEVEL - 1.2);
  });
});

describe("Turtle Rocks' palms", () => {
  it('stand on the key, clear of the trails, few and bowed away from the trade wind (west)', () => {
    expect(TURTLE_ROCKS.palms!.length).toBeLessThanOrEqual(8);
    for (const p of TURTLE_ROCKS.palms!) {
      expect(cayHeight(TURTLE_ROCKS, p.x, p.z)).toBeGreaterThan(WATER_LEVEL + 1);
      expect(trailDist(p.x, p.z)).toBeGreaterThan(2.4);
      // Leaning toward (sin leanYaw, cos leanYaw): westward.
      expect(Math.sin(p.leanYaw)).toBeLessThan(-0.6);
    }
  });
});

describe("Turtle Rocks' colliders in the physics", () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(CITY);
  });

  it('stops a walker at a boulder and at a palm trunk, but not on open rock', () => {
    const boulder = turtleStoneBoxes().find((b) => b.hy > 0.4 && cayInland(TURTLE_ROCKS, b.x, b.z) > 6)!;
    expect(boulder).toBeDefined();
    let id = 1;
    // From well above, a drop lands on the boulder's top, over the ground.
    physics.addCharacter(id, boulder.x, 8, boulder.z);
    const onRock = 8 - physics.groundBelow(id, 20)!;
    physics.removeCharacter(id++);
    expect(onRock).toBeGreaterThan(cayHeight(TURTLE_ROCKS, boulder.x, boulder.z) + 0.3);
    const palm = TURTLE_ROCKS.palms![0]!;
    physics.addCharacter(id, palm.x, 8, palm.z);
    const onTrunk = 8 - physics.groundBelow(id, 20)!;
    physics.removeCharacter(id);
    expect(onTrunk).toBeGreaterThan(cayHeight(TURTLE_ROCKS, palm.x, palm.z) + PALM_TRUNK.h * 0.5);
  });
});
