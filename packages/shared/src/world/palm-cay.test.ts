import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY } from './city';
import { cayHeight, cayNaturalHeight, PALM_CAY, PALM_TRUNK } from './cays';
import { PALM_CAY_PALMS } from './palm-cay-palms';
import { sunbreakPropBoxes, sunbreakProps, WALK_HEAD } from './sunbreak-props';
import { SUNBREAK_EDGES, SUNBREAK_NODES, sunbreakColumn } from './sunbreak';

beforeAll(() => initPhysics());

const ground = (x: number, z: number) => cayNaturalHeight(PALM_CAY, x, z);

/**
 * Walks a character from (x0, z0) toward (x1, z1) (the controller slides it round anything in the way); returns how
 * close it ever came to (cx, cz).
 */
function closest(physics: PhysicsWorld, x0: number, z0: number, x1: number, z1: number, y: number, cx: number, cz: number): number {
  physics.addCharacter(99, x0, y, z0);
  let p = { x: x0, y, z: z0 };
  let best = Infinity;
  for (let i = 0; i < 80; i++) {
    const d = Math.hypot(x1 - p.x, z1 - p.z);
    if (d < 0.05) break;
    const v = Math.min(0.15, d) / d;
    p = physics.moveCharacter(99, (x1 - p.x) * v, (z1 - p.z) * v);
    best = Math.min(best, Math.hypot(p.x - cx, p.z - cz));
  }
  physics.removeCharacter(99);
  return best;
}

describe('Palm Cay', () => {
  it("palms' trunks are solid: a walker can't pass through one", () => {
    const physics = new PhysicsWorld(CITY);
    // A palm on open ground well inland, walked at straight through its trunk.
    const palm = PALM_CAY_PALMS.find((p) => cayHeight(PALM_CAY, p.x, p.z) > 0.8)!;
    const y = cayHeight(PALM_CAY, palm.x - 3, palm.z) + 0.1;
    // Walked straight at it, the walker goes round the trunk, never through it.
    expect(closest(physics, palm.x - 3, palm.z, palm.x + 3, palm.z, y, palm.x, palm.z)).toBeGreaterThan(PALM_TRUNK.r + 0.15);
  });

  it('the caves keep their stalactites over head height on the ways through, and their fallen blocks are solid', () => {
    const props = sunbreakProps(ground);
    expect(props.filter((p) => p.kind === 'stalactite').length).toBeGreaterThan(30);
    expect(props.filter((p) => p.kind === 'block').length).toBeGreaterThan(4);
    // Along every passage's centre line, no stalactite tip within a metre comes lower than WALK_HEAD over the floor.
    for (const [an, bn] of SUNBREAK_EDGES) {
      const a = SUNBREAK_NODES[an];
      const b = SUNBREAK_NODES[bn];
      for (let t = 0; t <= 1; t += 0.05) {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const floor = sunbreakColumn(x, z, ground(x, z)).floor;
        for (const p of props) {
          if (p.kind !== 'stalactite' || Math.hypot(p.x - x, p.z - z) > 1) continue;
          const tip = p.y - p.scale * p.stretch;
          expect(tip - floor, `stalactite at ${p.x.toFixed(1)} ${p.z.toFixed(1)} over ${an}-${bn}`).toBeGreaterThan(WALK_HEAD - 0.05);
        }
      }
    }
    // A walker heading into a fallen block stops at it.
    const physics = new PhysicsWorld(CITY);
    const box = sunbreakPropBoxes(ground).find((b) => b.hx > 0.5)!;
    const floor = sunbreakColumn(box.x, box.z, ground(box.x, box.z)).floor;
    // Approach from the cave's side: try the four sides and keep the one that starts in open cave.
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const reach = Math.max(box.hx, box.hz) + 1.4;
    const [dx, dz] = sides.find(([sx, sz]) => {
      const c = sunbreakColumn(box.x + sx * reach, box.z + sz * reach, ground(box.x + sx * reach, box.z + sz * reach));
      return c.inside && !c.open && c.wall < -0.6;
    })!;
    expect(closest(physics, box.x + dx * reach, box.z + dz * reach, box.x, box.z, floor + 0.1, box.x, box.z)).toBeGreaterThan(Math.min(box.hx, box.hz) * 0.8);
  });
});
