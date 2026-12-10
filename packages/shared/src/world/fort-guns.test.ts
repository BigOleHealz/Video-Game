import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { polygonDistance, type BlockLayout } from '../index';
import { ballisticAt, MORTAR_GRAVITY } from '../mortar';
import { CANNONBALL_SPEED, isBallistic, RocketKind, rocketSpeed } from '../rockets';
import { CAYO_PILAR as FORT_ISLAND } from './cayo-pilar';
import { FORT_CENTRE, FORT_PARAPET, FORT_HEIGHT, FORT_SIDES, FORT_WALKWAY, fortTrace, fortPolygon, FORT_APOTHEM, FORT_WALL } from './fort-boomer';
import { FORT_GUN_REACH, FORT_GUNS, fortGunAim, fortGunAt, fortGunMuzzle, fortGunRest, fortGunStand } from './fort-guns';

beforeAll(() => initPhysics());

const C = FORT_CENTRE;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const island = (): BlockLayout => ({
  bounds: { west: FORT_ISLAND.west, east: FORT_ISLAND.east, north: FORT_ISLAND.north, south: FORT_ISLAND.south },
  lands: [FORT_ISLAND],
  roads: [],
  sidewalk: 3,
  buildings: [],
  spawn: { x: C.x, z: C.z, yaw: 0 },
  vehicles: [],
  lamps: [],
});

/** Each gun's arc: its corners and middle. */
const aims = (g: (typeof FORT_GUNS)[number]) => {
  const rest = fortGunRest(g);
  return [-1, 0, 1].flatMap((t) => [g.low, 0.2, g.high].map((pitch) => fortGunAim(g, rest.yaw + t * g.traverse, pitch)));
};

describe('Fort Boomer guns', () => {
  it('stands two guns on every curtain and one on each bastion face, each facing out', () => {
    expect(FORT_GUNS).toHaveLength(2 * FORT_SIDES + 2 * FORT_SIDES);
    for (const g of FORT_GUNS) {
      // Out along its heading is away from the fort's middle.
      expect(Math.sin(g.heading) * (g.x - C.x) - Math.cos(g.heading) * (g.z - C.z)).toBeGreaterThan(5);
    }
  });

  it('turns only within its arc: the view swings on past the stops', () => {
    for (const g of FORT_GUNS) {
      const rest = fortGunRest(g);
      const up = fortGunAim(g, rest.yaw + 2, 1);
      expect(wrap(up.yaw - rest.yaw)).toBeCloseTo(g.traverse, 6);
      expect(up.pitch).toBe(g.high);
      const down = fortGunAim(g, rest.yaw - 2, -1);
      expect(wrap(down.yaw - rest.yaw)).toBeCloseTo(-g.traverse, 6);
      expect(down.pitch).toBe(g.low);
      const inside = fortGunAim(g, rest.yaw + 0.1, 0.2);
      expect(wrap(inside.yaw - rest.yaw)).toBeCloseTo(0.1, 6);
      expect(inside.pitch).toBe(0.2);
    }
  });

  it('fires every round from outside the walls, and its first metres of flight clear the fort whatever the aim', () => {
    const physics = new PhysicsWorld(island());
    const trace = fortTrace();
    for (const [i, g] of FORT_GUNS.entries()) {
      for (const aim of aims(g)) {
        const m = fortGunMuzzle(g, aim);
        // Outside the trace (the walls' outer faces), over the parapet's height or out through the embrasure.
        expect(polygonDistance(trace, m.x, m.z), `gun ${i}`).toBeGreaterThan(0.2);
        // The first 20 m of the arc meet nothing.
        let from = { x: m.x, y: m.y, z: m.z };
        for (let t = 0.02; t <= 20 / CANNONBALL_SPEED; t += 0.02) {
          const to = ballisticAt(m.x, m.y, m.z, m.dx, m.dy, m.dz, CANNONBALL_SPEED, t, { x: 0, y: 0, z: 0 });
          const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
          const len = Math.hypot(dx, dy, dz);
          expect(physics.raycast(from.x, from.y, from.z, dx / len, dy / len, dz / len, len), `gun ${i} at ${aim.yaw.toFixed(2)},${aim.pitch.toFixed(2)}, ${t.toFixed(2)} s, from ${from.x.toFixed(1)},${from.y.toFixed(1)},${from.z.toFixed(1)}`).toBeNull();
          from = to;
        }
      }
    }
  });

  it('reaches about 600 m at the highest elevation, on the shells\' arc', () => {
    const g = FORT_GUNS[0]!;
    const m = fortGunMuzzle(g, { ...fortGunRest(g), pitch: g.high });
    const t = (m.dy * CANNONBALL_SPEED + Math.sqrt((m.dy * CANNONBALL_SPEED) ** 2 + 2 * MORTAR_GRAVITY * m.y)) / MORTAR_GRAVITY;
    const range = Math.hypot(m.dx, m.dz) * CANNONBALL_SPEED * t;
    expect(range).toBeGreaterThan(540);
    expect(range).toBeLessThan(680);
    expect(isBallistic(RocketKind.Cannonball)).toBe(true);
    expect(rocketSpeed({ kind: RocketKind.Cannonball })).toBe(CANNONBALL_SPEED);
  });

  it('has a spot behind every gun on the deck, which mans that gun and no other', () => {
    const physics = new PhysicsWorld(island());
    const inside = fortPolygon(FORT_APOTHEM - FORT_WALL);
    for (const [i, g] of FORT_GUNS.entries()) {
      const s = fortGunStand(g);
      expect(s.y).toBe(FORT_WALKWAY);
      expect(fortGunAt(s.x, s.y, s.z)).toBe(i);
      // On the deck, not over the parade ground or the stair's well: a walker set down there stands at the deck's height.
      expect(-polygonDistance(inside, s.x, s.z), `gun ${i}`).toBeLessThan(0);
      physics.addCharacter(900 + i, s.x, s.y + 0.5, s.z);
      expect(physics.groundBelow(900 + i, 2), `gun ${i}`).toBeLessThan(0.6);
      physics.removeCharacter(900 + i);
      // From the parade ground under it, or off on the deck, nothing.
      expect(fortGunAt(s.x, 0, s.z)).toBe(-1);
      expect(fortGunAt(s.x + FORT_GUN_REACH + 0.5, s.y, s.z)).not.toBe(i);
    }
    expect(FORT_HEIGHT - FORT_WALKWAY).toBeGreaterThan(FORT_PARAPET);
  });
});
