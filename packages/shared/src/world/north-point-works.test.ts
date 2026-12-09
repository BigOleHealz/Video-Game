import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { WATER_LEVEL } from '../water';
import { CITY } from './city';
import { NORTH_POINT } from './north-point';
import { NP_PIER, NP_WALK, northPointGround, northPointPier, northPointStand, northPointStatics, northPointWalks, pierBents, walkHalf, walkTop } from './north-point-works';

beforeAll(() => initPhysics());

/** Walks a character toward each point in turn; returns where it got to. */
function walk(physics: PhysicsWorld, id: number, pts: readonly (readonly [number, number])[]): { x: number; y: number; z: number } {
  let p = { x: pts[0]![0], y: 0, z: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [tx, tz] = pts[i]!;
    for (let step = 0; step < 8000 && Math.hypot(tx - p.x, tz - p.z) > 0.3; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.15, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
    }
  }
  return p;
}

describe('North Point walkovers and fishing pier', () => {
  it('rides every deck over the dune a clear 0.8 m and lands its ramps and stairs on the sand', () => {
    for (const w of northPointWalks()) {
      const half = walkHalf(w);
      for (let x = w.west + 0.5; x < Math.min(w.east, 4990) - 0.5; x += 0.5) {
        // Never buried, nor (but at the ends) sitting on the sand.
        const sand = Math.max(northPointGround(x, w.z - half), northPointGround(x, w.z), northPointGround(x, w.z + half));
        expect(walkTop(w, x)).toBeGreaterThan(sand - 0.05);
      }
      for (let x = NP_WALK.crestWest; x <= NP_WALK.crestEast; x += 1) expect(walkTop(w, x) - northPointGround(x, w.z)).toBeGreaterThanOrEqual(NP_WALK.clear - 1e-6);
      // Both ends come down to the sand within a step.
      expect(Math.abs(walkTop(w, w.west) - northPointGround(w.west, w.z))).toBeLessThan(0.4);
      if (!w.pier) expect(walkTop(w, w.east) - northPointGround(w.east + 0.3, w.z)).toBeLessThan(0.4);
      // The ramps: never steeper than 1 in 10.
      for (let i = 1; i < w.knots.length; i++) {
        const [[x0, y0], [x1, y1]] = [w.knots[i - 1]!, w.knots[i]!];
        if (x1 > x0) expect(Math.abs(y1 - y0) / (x1 - x0)).toBeLessThanOrEqual(NP_WALK.slope + 1e-6);
      }
    }
  });

  it('runs the pier out past the surf to a T-head in deep water', () => {
    const pier = northPointPier();
    const h = NP_PIER.head;
    const under = WATER_LEVEL - northPointGround((h.west + h.east) / 2, pier.z);
    expect(under).toBeGreaterThan(5);
    expect(pier.top - WATER_LEVEL).toBeGreaterThan(4);
    // Its bents march out from the beach to the head, never in the way under the low end.
    const bents = pierBents();
    expect(bents.length).toBeGreaterThan(30);
    for (let i = 1; i < bents.length; i++) expect(bents[i]! - bents[i - 1]!).toBeCloseTo(NP_PIER.bent, 6);
    // The whole pier is on the island's side of the sea's east wall.
    expect(h.east).toBeLessThan(5360 - 60);
  });

  it('carries a walker from the park walk over the dune and out to the end of the pier', () => {
    const physics = new PhysicsWorld(CITY);
    const pier = northPointPier();
    const [sx, sz] = [pier.west - 4, pier.z];
    physics.addCharacter(1, sx, northPointGround(sx, sz), sz);
    const end = walk(physics, 1, [[sx, sz], [NP_PIER.head.east - 2, pier.z + 4]]);
    expect(end.x).toBeGreaterThan(NP_PIER.head.east - 2.5);
    expect(Math.abs(end.y - pier.top)).toBeLessThan(0.05);
    physics.removeCharacter(1);
  });

  it('takes a walker over each walkover and down its stair onto the beach', () => {
    const physics = new PhysicsWorld(CITY);
    for (const w of northPointWalks().filter((v) => !v.pier)) {
      const [sx, sz] = [w.west - 4, w.z];
      physics.addCharacter(2, sx, northPointGround(sx, sz) + 0.05, sz);
      const top = walk(physics, 2, [[sx, sz], [NP_WALK.crestEast - 2, sz]]);
      expect(Math.abs(top.y - w.top)).toBeLessThan(0.05);
      const beach = walk(physics, 2, [[top.x, top.z], [w.east + 6, sz]]);
      expect(beach.x).toBeGreaterThan(w.east + 5.5);
      expect(Math.abs(beach.y - northPointGround(beach.x, beach.z))).toBeLessThan(0.3);
      physics.removeCharacter(2);
    }
  });

  it('lets a beachgoer walk along the sand under the pier, and not stand on its deck from below', () => {
    const physics = new PhysicsWorld(CITY);
    const pier = northPointPier();
    const x = 5004;
    const [z0, z1] = [pier.z - 12, pier.z + 12];
    physics.addCharacter(3, x, northPointGround(x, z0), z0);
    const p = walk(physics, 3, [[x, z0], [x, z1]]);
    expect(p.z).toBeGreaterThan(z1 - 0.5);
    expect(p.y).toBeLessThan(pier.top - 1.5);
    expect(northPointStand(x, pier.z, northPointGround(x, pier.z))).toBeUndefined();
    expect(northPointStand(x, pier.z, pier.top)).toBe(pier.top);
    physics.removeCharacter(3);
  });

  it('stops a walker at the pier rail', () => {
    const physics = new PhysicsWorld(CITY);
    const pier = northPointPier();
    const x = 5100;
    physics.addCharacter(4, x, pier.top, pier.z);
    const p = walk(physics, 4, [[x, pier.z], [x, pier.z + 6]]);
    expect(p.z).toBeLessThan(pier.z + NP_PIER.width / 2);
    expect(Math.abs(p.y - pier.top)).toBeLessThan(0.05);
    physics.removeCharacter(4);
  });

  it('keeps clear of the landing and the trails it shares the dune with, and builds the same solids every time', () => {
    expect(northPointStatics()).toEqual(northPointStatics());
    for (const w of northPointWalks()) expect(Math.abs(w.west - NORTH_POINT.landing.x)).toBeGreaterThan(200);
  });
});
