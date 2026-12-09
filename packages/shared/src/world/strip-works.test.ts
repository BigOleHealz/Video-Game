import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY } from './city';
import { BOARDWALK_ACCESS, BOARDWALK_NORTH, BOARDWALK_SOUTH, STRIP_BOARDWALK, stripWorksDeck, stripWorksStand, stripWorksStatics } from './strip-works';
import { STRIP_TOWERS } from './the-strip';

beforeAll(() => initPhysics());

/** Walks a character toward each point in turn; returns where it got to. */
function walk(physics: PhysicsWorld, id: number, pts: readonly (readonly [number, number])[]): { x: number; y: number; z: number } {
  let p = { x: pts[0]![0], y: 0, z: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [tx, tz] = pts[i]!;
    for (let step = 0; step < 12000 && Math.hypot(tx - p.x, tz - p.z) > 0.3; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.15, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
    }
  }
  return p;
}

const b = STRIP_BOARDWALK;

describe('the Strip boardwalk', () => {
  it('stands its deck 0.9 m over the sand, its ramps down to the sand at their feet, and its access ramps between the towers', () => {
    expect(stripWorksDeck(b.x, (BOARDWALK_NORTH + BOARDWALK_SOUTH) / 2)).toBe(b.top);
    expect(stripWorksDeck(b.x, BOARDWALK_SOUTH + b.endRamp)).toBeCloseTo(0, 6);
    expect(stripWorksDeck(b.x, BOARDWALK_NORTH - b.endRamp)).toBeCloseTo(0, 6);
    for (const z of BOARDWALK_ACCESS) {
      expect(stripWorksDeck(b.rampWest, z)).toBeCloseTo(0, 6);
      expect(stripWorksDeck(b.rampEast, z)).toBeCloseTo(0, 6);
      // Never off the end of a tower: each opens in a gap.
      for (const t of STRIP_TOWERS) expect(Math.abs(z - t.z)).toBeGreaterThan(t.d / 2 + 4);
    }
    // Gentle: no ramp steeper than 1 in 12.
    expect(b.top / b.endRamp).toBeLessThanOrEqual(1 / 12 + 1e-9);
    expect(b.top / (b.x - b.width / 2 - b.rampWest)).toBeLessThanOrEqual(1 / 12);
    expect(b.top / (b.rampEast - b.x - b.width / 2)).toBeLessThanOrEqual(1 / 12);
  });

  it('carries a walker up a west ramp from the beachwalk, along the deck, and down an east ramp onto the beach', () => {
    const physics = new PhysicsWorld(CITY);
    const [za, zb] = [BOARDWALK_ACCESS[1]!, BOARDWALK_ACCESS[2]!];
    physics.addCharacter(1, b.rampWest - 3, 0, za);
    const on = walk(physics, 1, [[b.rampWest - 3, za], [b.x, za]]);
    expect(Math.abs(on.y - b.top)).toBeLessThan(0.05);
    const along = walk(physics, 1, [[on.x, on.z], [b.x, zb]]);
    expect(Math.abs(along.z - zb)).toBeLessThan(0.5);
    expect(Math.abs(along.y - b.top)).toBeLessThan(0.05);
    const off = walk(physics, 1, [[along.x, along.z], [b.rampEast + 4, zb]]);
    expect(off.x).toBeGreaterThan(b.rampEast + 3.5);
    expect(off.y).toBeLessThan(0.1);
    physics.removeCharacter(1);
  });

  it('walks a walker off the north end and back on at the south end', () => {
    const physics = new PhysicsWorld(CITY);
    physics.addCharacter(2, b.x, b.top, BOARDWALK_NORTH + 5);
    const off = walk(physics, 2, [[b.x, BOARDWALK_NORTH + 5], [b.x, BOARDWALK_NORTH - b.endRamp - 3]]);
    expect(off.z).toBeLessThan(BOARDWALK_NORTH - b.endRamp - 2.5);
    expect(off.y).toBeLessThan(0.15);
    physics.removeCharacter(2);
    physics.addCharacter(3, b.x, 0, BOARDWALK_SOUTH + b.endRamp + 2);
    const on = walk(physics, 3, [[b.x, BOARDWALK_SOUTH + b.endRamp + 2], [b.x, BOARDWALK_SOUTH - 5]]);
    expect(Math.abs(on.y - b.top)).toBeLessThan(0.05);
    physics.removeCharacter(3);
  });

  it('stops a walker at the rail between openings, and keeps a beachgoer below off the deck', () => {
    const physics = new PhysicsWorld(CITY);
    const z = (BOARDWALK_ACCESS[0]! + BOARDWALK_ACCESS[1]!) / 2;
    physics.addCharacter(4, b.x, b.top, z);
    const p = walk(physics, 4, [[b.x, z], [b.x + 6, z]]);
    expect(p.x).toBeLessThan(b.x + b.width / 2);
    expect(stripWorksStand(b.x + b.width / 2 + 1, z, 0)).toBeUndefined();
    expect(stripWorksStand(b.x, z, 0)).toBeUndefined();
    expect(stripWorksStand(b.x, z, b.top)).toBe(b.top);
    physics.removeCharacter(4);
    expect(stripWorksStatics()).toEqual(stripWorksStatics());
  });
});
