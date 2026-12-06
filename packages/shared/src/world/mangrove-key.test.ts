import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { seabedY, WATER_LEVEL } from '../water';
import { CITY } from './city';
import { MANGROVE_KEY } from './cays';
import { MANGROVE_OVERLOOK, mangroveCores, mangroveStands, mangroveUndergrowth, overlookLevels, overlookStatics, wadeMarkers } from './mangrove-key';

beforeAll(() => initPhysics());

const lands = CITY.lands;
const depth = (x: number, z: number) => WATER_LEVEL - seabedY(lands, x, z);
function polylineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** Walks a character toward each point in turn; returns where it got to. */
function walk(physics: PhysicsWorld, id: number, pts: readonly (readonly [number, number])[]): { x: number; y: number; z: number } {
  let p = { x: pts[0]![0], y: 0, z: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [tx, tz] = pts[i]!;
    for (let step = 0; step < 3000 && Math.hypot(tx - p.x, tz - p.z) > 0.3; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.15, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
    }
  }
  return p;
}

describe('Mangrove Key', () => {
  const stands = mangroveStands();

  it('grows breathing roots and seedlings on the mud, off the trails and the landing', () => {
    const u = mangroveUndergrowth();
    expect(mangroveUndergrowth()).toBe(u);
    expect(u.pneumatophores.length).toBeGreaterThan(80);
    expect(u.seedlings.length).toBeGreaterThan(20);
    for (const p of [...u.pneumatophores, ...u.seedlings]) {
      expect(depth(p.x, p.z), `${p.x} ${p.z}`).toBeLessThan(0.5);
      expect(Math.hypot(p.x - MANGROVE_KEY.landing.x, p.z - MANGROVE_KEY.landing.z)).toBeGreaterThan(28);
      for (const trail of MANGROVE_KEY.trails) expect(polylineDistance(trail.points, p.x, p.z), `${trail.id} ${p.x} ${p.z}`).toBeGreaterThan(1.9);
    }
  });

  it('is fringed with red mangroves that keep off the trails, the landing and water a boat floats in', () => {
    expect(stands.length).toBeGreaterThan(250);
    expect(mangroveStands()).toBe(stands);
    for (const t of stands) {
      expect(depth(t.x, t.z), `${t.x} ${t.z}`).toBeLessThan(0.8);
      expect(Math.hypot(t.x - MANGROVE_KEY.landing.x, t.z - MANGROVE_KEY.landing.z)).toBeGreaterThan(28);
      for (const trail of MANGROVE_KEY.trails) expect(polylineDistance(trail.points, t.x, t.z), `${trail.id} ${t.x} ${t.z}`).toBeGreaterThan(3);
      expect(t.scale).toBeGreaterThan(0.3);
      expect(t.scale).toBeLessThan(1.1);
    }
  });

  it('leaves the east creek open for a boat to nose in and back out', () => {
    const cores = mangroveCores();
    // Up the creek's middle from its mouth to where it shoals.
    for (const [x, z] of [[1846, -372], [1832, -370], [1820, -369], [1810, -366]] as const) {
      expect(depth(x, z), `${x} ${z}`).toBeGreaterThan(1.2);
      for (const c of cores) expect(Math.hypot(c.x - x, c.z - z) - c.radius, `${x} ${z}`).toBeGreaterThan(4);
    }
  });

  it('marks the wade with posts across knee-deep water', () => {
    const posts = wadeMarkers();
    expect(posts.length).toBeGreaterThanOrEqual(10);
    for (const p of posts) expect(depth(p.x, p.z)).toBeLessThan(0.8);
  });

  it('has an overlook a walker climbs by its stair and can\'t walk off', () => {
    const physics = new PhysicsWorld(CITY);
    const o = MANGROVE_OVERLOOK;
    const { foot, floor } = overlookLevels();
    expect(floor - overlookLevels().ground).toBeCloseTo(o.steps * o.rise, 6);
    expect(overlookStatics().filter((b) => b.ground).length).toBe(o.steps + 1);
    // Coming up the path a little off the stair's middle, the way a player does.
    const off = o.stairX - 0.4;
    physics.addCharacter(1, off, overlookLevels().ground + 0.1, foot + 2.5);
    // Up the stair to the middle of the deck.
    const top = walk(physics, 1, [[off, foot + 2.5], [off, (o.north + o.south) / 2]]);
    expect(Math.abs(top.z - (o.north + o.south) / 2)).toBeLessThan(0.4);
    expect(Math.abs(top.y - floor)).toBeLessThan(0.15);
    // On to the north rail: stopped at it, still on the deck.
    const rail = walk(physics, 1, [[top.x, top.z], [top.x, o.north - 3]]);
    expect(rail.z).toBeGreaterThan(o.north);
    expect(Math.abs(rail.y - floor)).toBeLessThan(0.15);
    // And back down the stair to the path.
    const down = walk(physics, 1, [[rail.x, rail.z], [o.stairX, o.south - 0.5], [o.stairX, foot + 2]]);
    expect(Math.abs(down.z - (foot + 2))).toBeLessThan(0.4);
    physics.removeCharacter(1);
  });
});
