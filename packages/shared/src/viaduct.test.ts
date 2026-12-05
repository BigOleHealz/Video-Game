import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { carGround as landsCarGround, CITY, LANDS_GROUND_TOP } from './index';
import { initPhysics, PhysicsWorld } from './physics';
import { createVehicle, stepVehicle } from './vehicle';
import { buildViaduct, LEVEL_STEP, planPath, verticalProfile, ViaductIndex, viaductRuns, VIADUCT_BARRIER, type Viaduct } from './viaduct';
import { runQuat, viaductColliders } from './viaduct-physics';
import type { BlockLayout } from './world/block';

beforeAll(() => initPhysics());

/** An east-west viaduct along z 0 from x -400 to 400: up from the ground at 4.5 %, level at +12 over x -100..100. */
const flyover = (): Viaduct =>
  buildViaduct({
    id: 'flyover',
    path: planPath(-400, 0, 0, [{ line: 800 }]),
    height: verticalProfile([[0, 0], [400 - 100 - 12 / 0.045, 0], [300, 12], [500, 12], [500 + 12 / 0.045, 0], [800, 0]], 2000),
    width: 12,
    depth: 1.5,
  });

/** Open ground (x -500..500, z -500..500) with the flyover over it. */
const world = (viaducts: Viaduct[] = [flyover()]): BlockLayout => ({
  bounds: { west: -500, east: 500, north: -500, south: 500 },
  lands: [{ name: 'test ground', kind: 'land', west: -500, east: 500, north: -500, south: 500 }],
  roads: [],
  sidewalk: 3,
  buildings: [],
  spawn: { x: 0, z: 0, yaw: 0 },
  vehicles: [],
  lamps: [],
  viaducts,
});

describe('vertical profiles', () => {
  it('runs through its points on the tangents and eases every change of grade over a curve of at least the radius', () => {
    const h = verticalProfile([[0, 0], [1000, 30], [2000, 84.5], [2600, 84.5], [4300, 0]], 8000);
    expect(h(0)).toBe(0);
    expect(h(4300)).toBe(0);
    expect(h(2300)).toBeCloseTo(84.5, 6);
    // Continuous, and the second difference (curvature) never past 1/8000.
    let worst = 0;
    for (let s = 1; s < 4299; s += 1) {
      const c = Math.abs(h(s + 1) - 2 * h(s) + h(s - 1));
      worst = Math.max(worst, c);
      expect(Math.abs(h(s + 0.01) - h(s))).toBeLessThan(0.01);
    }
    expect(worst).toBeLessThanOrEqual(1 / 8000 + 1e-9);
  });
});

describe('plan paths', () => {
  it('turns a 270 degree loop of 60 m radius onto the heading it was asked for, the samples a step or less apart', () => {
    const p = planPath(0, 0, Math.PI, [{ radius: 60, turn: (3 * Math.PI) / 2 }]);
    const end = p[p.length - 1]!;
    // Heading west (pi), turning right three quarters ends heading south (+z, pi/2 + 2 pi).
    expect(Math.cos(end.heading)).toBeCloseTo(0, 6);
    expect(Math.sin(end.heading)).toBeCloseTo(1, 6);
    // Its centre sits 60 m to the right of the start heading: north of a westbound start, (0, -60).
    for (const q of p) expect(Math.hypot(q.x, q.z + 60)).toBeCloseTo(60, 6);
    for (let i = 1; i < p.length; i++) expect(Math.hypot(p[i]!.x - p[i - 1]!.x, p[i]!.z - p[i - 1]!.z)).toBeLessThanOrEqual(4 + 1e-9);
  });
});

describe('roads over roads', () => {
  it('answers the road at the asker\'s height where two cross: the topmost for Infinity, the lower one from below', () => {
    const over = flyover();
    const under = buildViaduct({ id: 'under', path: planPath(0, -200, Math.PI / 2, [{ line: 400 }]), height: () => 3, width: 10, depth: 1 });
    const index = new ViaductIndex([over, under]);
    expect(index.surfaceAt(0, 0)!.h).toBeCloseTo(12, 6);
    expect(index.surfaceAt(0, 0, 3)!.h).toBe(3);
    expect(index.surfaceAt(0, 0, 3 + LEVEL_STEP + 0.01)!.h).toBe(3);
    expect(index.surfaceAt(0, 0, 12)!.h).toBeCloseTo(12, 6);
    // Off both roads: nothing.
    expect(index.surfaceAt(20, 20)).toBeUndefined();
    // On a curve the segments tile it: every point inside the width of a loop is on exactly one segment.
    const loop = buildViaduct({ id: 'loop', path: planPath(0, 0, Math.PI, [{ radius: 60, turn: (3 * Math.PI) / 2 }]), height: (s) => s * 0.03, width: 8, depth: 1 });
    const li = new ViaductIndex([loop]);
    for (let a = 0.1; a < 4.6; a += 0.05)
      for (const r of [56.5, 60, 63.5]) {
        const [x, z] = [Math.cos(Math.PI / 2 + a) * r, -60 + Math.sin(Math.PI / 2 + a) * r];
        expect(li.surfacesAt(x, z).length, `${a} ${r}`).toBe(1);
      }
  });

  it('lays colliders on straight runs: a straight grade is a few pieces, a loop many', () => {
    const over = flyover();
    expect(viaductRuns(over).length).toBeLessThan(40);
    const loop = buildViaduct({ id: 'loop', path: planPath(0, 0, Math.PI, [{ radius: 60, turn: (3 * Math.PI) / 2 }]), height: () => 5, width: 8, depth: 1 });
    expect(viaductRuns(loop).length).toBeGreaterThan(50);
    // A run's box turned by runQuat lies along the run: +x of the box maps onto the run's direction.
    const q = runQuat(0.6, 0.8, 0.05);
    const rot = (v: [number, number, number]): [number, number, number] => {
      // v' = v + 2w (u x v) + 2 u x (u x v)
      const { x: ux, y: uy, z: uz, w } = q;
      const [vx, vy, vz] = v;
      const [cx, cy, cz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const [dx, dy, dz] = [uy * cz - uz * cy, uz * cx - ux * cz, ux * cy - uy * cx];
      return [vx + 2 * (w * cx + dx), vy + 2 * (w * cy + dy), vz + 2 * (w * cz + dz)];
    };
    const [x, y, z] = rot([1, 0, 0]);
    const norm = Math.hypot(1, 0.05);
    expect(x).toBeCloseTo(0.6 / norm, 6);
    expect(z).toBeCloseTo(0.8 / norm, 6);
    expect(y).toBeCloseTo(0.05 / norm, 6);
    const barriers = viaductColliders([over]).filter((c) => c.kind === 'barrier');
    expect(barriers.length).toBeGreaterThan(0);
    for (const b of barriers) expect(b.hy * 2).toBeCloseTo(VIADUCT_BARRIER, 6);
  });

  it('keeps a car driving under the flyover on the ground, and one driving over it up on the deck', () => {
    const physics = new PhysicsWorld(world());
    // North to south across z 0 at x 0, on the ground under the deck.
    const low = createVehicle(1, 0, 0, Math.PI);
    low.z = -60;
    physics.addBox(1, { halfWidth: 1, halfLength: 2.3, halfHeight: 0.6 }, low.x, low.z, low.yaw);
    for (let i = 0; i < 30 * 6; i++) {
      stepVehicle(low, { throttle: 1, steer: 0 }, TICK_DT, physics);
      expect(low.y, `tick ${i} z ${low.z}`).toBe(0);
    }
    expect(low.z).toBeGreaterThan(20);
    // West to east along the whole flyover: up the ramp, over the top, down the far side, never off the road.
    const high = createVehicle(2, -390, 0, -Math.PI / 2);
    physics.addBox(2, { halfWidth: 1, halfLength: 2.3, halfHeight: 0.6 }, high.x, high.z, high.yaw);
    let top = 0;
    for (let i = 0; i < 30 * 30 && high.x < 390; i++) {
      stepVehicle(high, { throttle: 1, steer: 0 }, TICK_DT, physics);
      const road = physics.carGround(high.x, high.z, high.y).y;
      expect(Math.abs(high.y - road), `tick ${i} x ${high.x}`).toBeLessThan(0.05);
      expect(high.vy, `tick ${i} x ${high.x}`).toBeUndefined();
      top = Math.max(top, high.y);
    }
    expect(high.x).toBeGreaterThan(390);
    expect(top).toBeCloseTo(12, 1);
  });

  it('slows a car rolling up the grade and speeds one rolling down it', () => {
    const physics = new PhysicsWorld(world());
    // On the climb (x -200), rolling east (up) and west (down) at 20 m/s with no throttle.
    const up = createVehicle(1, -200, 0, -Math.PI / 2);
    const down = createVehicle(2, -200, 0, Math.PI / 2);
    for (const v of [up, down]) {
      v.y = physics.carGround(v.x, v.z).y;
      v.speed = 20;
      physics.addBox(v.id, { halfWidth: 1, halfLength: 2.3, halfHeight: 0.6 }, v.x, v.z, v.yaw);
      physics.setBoxLevel(v.id, v.y);
    }
    const flat = createVehicle(3, 0, -300, -Math.PI / 2);
    flat.speed = 20;
    physics.addBox(3, { halfWidth: 1, halfLength: 2.3, halfHeight: 0.6 }, flat.x, flat.z, flat.yaw);
    for (let i = 0; i < 30; i++) for (const v of [up, down, flat]) stepVehicle(v, { throttle: 0, steer: 0 }, TICK_DT, physics);
    expect(up.speed).toBeLessThan(flat.speed - 0.3);
    expect(down.speed).toBeGreaterThan(flat.speed + 0.3);
  });

  it('stops a car steered into the barrier, and lets someone stand on the deck', () => {
    const physics = new PhysicsWorld(world());
    const v = createVehicle(1, 0, 0, -Math.PI / 2);
    v.y = physics.carGround(0, 0).y;
    physics.addBox(1, { halfWidth: 1, halfLength: 2.3, halfHeight: 0.6 }, v.x, v.z, v.yaw);
    physics.setBoxLevel(1, v.y);
    for (let i = 0; i < 30 * 4; i++) stepVehicle(v, { throttle: 1, steer: 1 }, TICK_DT, physics);
    // Turned hard right (south, +z) it meets the barrier before the deck's edge at z 6.
    expect(v.z).toBeLessThan(6);
    expect(v.y).toBeCloseTo(12, 1);
    // A person dropped onto the deck stands on it.
    physics.addCharacter(9, 0, 14, -2);
    expect(physics.groundBelow(9, 5)).toBeCloseTo(14 - 12, 1);
  });
});

describe('the ground under the city\'s viaducts', () => {
  it('never stands above LANDS_GROUND_TOP, so a deck higher than that wins without the lands being asked (physics carGround)', () => {
    let worst = -Infinity;
    let where = '';
    const at = (x: number, z: number) => {
      const y = landsCarGround(CITY.lands, x, z).y;
      if (y > worst) [worst, where] = [y, `${x.toFixed(1)}, ${z.toFixed(1)}`];
    };
    // Along and across every viaduct of the world, and on a 25 m grid over all of it.
    for (const v of CITY.viaducts ?? []) {
      v.points.forEach((p, i) => {
        const q = v.points[Math.min(i + 1, v.points.length - 1)]!;
        const r = v.points[Math.max(i - 1, 0)]!;
        const len = Math.hypot(q.x - r.x, q.z - r.z) || 1;
        // Across the road, out to a road's width either side of it.
        for (let o = -v.width; o <= v.width; o += v.width / 4) at(p.x - ((q.z - r.z) / len) * o, p.z + ((q.x - r.x) / len) * o);
      });
    }
    const b = CITY.bounds;
    for (let x = b.west; x <= b.east; x += 25) for (let z = b.north; z <= b.south; z += 25) at(x, z);
    expect(worst, `highest at ${where}`).toBeLessThanOrEqual(LANDS_GROUND_TOP);
  });
});
