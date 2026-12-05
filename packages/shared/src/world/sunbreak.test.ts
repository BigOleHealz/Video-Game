import { beforeAll, describe, expect, it } from 'vitest';
import { checkFall } from '../fall';
import { initPhysics, PhysicsWorld } from '../physics';
import { WATER_LEVEL } from '../water';
import { CITY } from './city';
import { cayHeight, cayNaturalHeight, PALM_CAY } from './cays';
import {
  inSunbreak, ROOF_MIN, SUNBREAK_CACHE, SUNBREAK_EDGES, SUNBREAK_NODES, SUNBREAK_POOLS, SUNBREAK_SKYLIGHT, sunbreakColumn,
  sunbreakDark, sunbreakMesh, sunbreakPlan, type SunbreakNodeName,
} from './sunbreak';
import type { PlayerState } from '../movement';

beforeAll(() => initPhysics());

const ground = (x: number, z: number) => cayNaturalHeight(PALM_CAY, x, z);
const node = (n: SunbreakNodeName) => SUNBREAK_NODES[n];

/** Points every half metre along a chain of nodes. */
function route(names: SunbreakNodeName[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < names.length; i++) {
    const a = node(names[i - 1]!);
    const b = node(names[i]!);
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n]);
  }
  return out;
}

/** Walks a character along `pts` (each a waypoint) from their first, returning every position the walk stood at. */
function walk(physics: PhysicsWorld, id: number, pts: [number, number][], startY: number): { x: number; y: number; z: number }[] {
  const [sx, sz] = pts[0]!;
  physics.addCharacter(id, sx, startY, sz);
  let p = { x: sx, y: startY, z: sz };
  const seen = [p];
  for (let i = 1; i < pts.length; i++) {
    const [tx, tz] = pts[i]!;
    for (let step = 0; step < 200 && Math.hypot(tx - p.x, tz - p.z) > 0.15; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.2, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
      seen.push(p);
    }
    expect(Math.hypot(tx - p.x, tz - p.z), `stopped short of ${tx} ${tz} at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`).toBeLessThan(0.3);
  }
  physics.removeCharacter(id);
  return seen;
}

describe('the Sunbreak Caves', () => {
  it('run under the rock with room to walk upright, the rock over them never thinner than ROOF_MIN', () => {
    for (const [an, bn] of SUNBREAK_EDGES) {
      for (const [x, z] of route([an, bn])) {
        const g = ground(x, z);
        const c = sunbreakColumn(x, z, g);
        expect(c.inside, `${an}-${bn} at ${x} ${z}`).toBe(true);
        // Dry underfoot but in the pools, and above the sea.
        if (!SUNBREAK_POOLS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r)) expect(c.floor).toBeGreaterThan(WATER_LEVEL + 0.4);
        if (c.open) continue;
        expect(c.roof - c.floor, `headroom ${an}-${bn} at ${x} ${z}`).toBeGreaterThan(2.1);
        expect(g - c.roof).toBeGreaterThanOrEqual(ROOF_MIN);
      }
    }
  });

  it('open to the sky at the sea notch, the skylight and the tops of both dry exits, and nowhere else along the way', () => {
    const open = (n: SunbreakNodeName) => sunbreakColumn(node(n).x, node(n).z, ground(node(n).x, node(n).z)).open;
    expect(['mouth', 'notch', 'sky', 'aTop', 'bTop'].every((n) => open(n as SunbreakNodeName))).toBe(true);
    expect(['grotto', 'g2', 'c1', 'cache', 'a1', 'b1'].some((n) => open(n as SunbreakNodeName))).toBe(false);
    // The sea notch meets the coast at its height, and the exits come out level with the key's top.
    expect(Math.abs(node('mouth').floor - cayHeight(PALM_CAY, node('mouth').x, node('mouth').z))).toBeLessThan(0.15);
    for (const n of ['aTop', 'bTop'] as const) expect(Math.abs(node(n).floor - ground(node(n).x, node(n).z))).toBeLessThan(0.4);
    // The skylit chamber's pool is sea water lying on its floor, a dry ledge round it.
    const sky = SUNBREAK_SKYLIGHT;
    expect(sunbreakPlan(sky.x, sky.z).floor).toBeLessThan(WATER_LEVEL - 0.2);
    expect(sunbreakPlan(sky.x - 5.5, sky.z).floor).toBeGreaterThan(WATER_LEVEL + 0.3);
  });

  it('carve the key down to the floor only where they lie open, and are dark deep in and light at the openings', () => {
    for (const n of ['grotto', 'cache', 'b1'] as const) {
      const p = node(n);
      expect(cayHeight(PALM_CAY, p.x, p.z)).toBeCloseTo(ground(p.x, p.z), 6);
      expect(inSunbreak(p.x, p.floor + 1, p.z, ground)).toBe(true);
    }
    expect(cayHeight(PALM_CAY, node('notch').x, node('notch').z)).toBeLessThan(0);
    expect(sunbreakDark(node('cache').x, node('cache').z, ground)).toBeGreaterThan(0.5);
    expect(sunbreakDark(node('notch').x, node('notch').z, ground)).toBe(0);
    // The cache stands in its room.
    const c = sunbreakColumn(SUNBREAK_CACHE.x, SUNBREAK_CACHE.z, ground(SUNBREAK_CACHE.x, SUNBREAK_CACHE.z));
    expect(c.inside && !c.open).toBe(true);
  });

  it('build a closed rock mesh: walls and roof for walkers, a floor for falls, and a rim round the openings', () => {
    const m = sunbreakMesh(0.6, ground);
    expect(m.walls.indices.length / 3).toBeGreaterThan(2000);
    expect(m.floor.indices.length / 3).toBeGreaterThan(2000);
    expect(m.drawn.indices.length).toBeGreaterThanOrEqual(m.walls.indices.length + m.floor.indices.length);
    for (let i = 0; i < m.drawn.positions.length; i += 3) expect(Number.isFinite(m.drawn.positions[i + 1]!)).toBe(true);
  });

  it('can be walked through both ways: from the sea notch to the west exit, and from the west exit by the cache to the south exit', () => {
    const physics = new PhysicsWorld(CITY);
    const check = (seen: { x: number; y: number; z: number }[]) => {
      for (const p of seen) {
        const c = sunbreakColumn(p.x, p.z, ground(p.x, p.z));
        if (!c.inside) continue;
        // On the cave's floor all the way (never popped up onto the roof's top).
        expect(Math.abs(p.y - c.floor), `at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`).toBeLessThan(0.35);
      }
    };
    const sea = route(['mouth', 'notch', 'grotto', 'g2', 'sky', 'a1', 'aTop']);
    check(walk(physics, 1, sea, 0));
    check(walk(physics, 2, [...sea].reverse(), node('aTop').floor));
    const across = route(['aTop', 'a1', 'sky', 'c1', 'cache', 'c1', 'sky', 'b1', 'b2', 'bTop']);
    check(walk(physics, 3, across, node('aTop').floor));
    check(walk(physics, 4, [...across].reverse(), node('bTop').floor));
  });

  it('keep a walker on the key over the roof on its top, and drop one who steps into the skylight', () => {
    const physics = new PhysicsWorld(CITY);
    // Across the top of the head, over the grotto's and the cache room's roofs.
    const pts: [number, number][] = [];
    for (let x = 1246; x <= 1292; x += 0.5) pts.push([x, -398]);
    const seen = walk(physics, 5, pts, ground(1246, -398));
    for (const p of seen) {
      const c = sunbreakColumn(p.x, p.z, ground(p.x, p.z));
      if (c.inside && !c.open) expect(Math.abs(p.y - ground(p.x, p.z)), `at ${p.x.toFixed(1)}`).toBeLessThan(0.35);
    }
    // Up to the skylight's edge from the north, and on over it: a fall.
    const sky = SUNBREAK_SKYLIGHT;
    const sz = sky.z - 9;
    physics.addCharacter(6, sky.x, ground(sky.x, sz), sz);
    let p: { x: number; y: number; z: number } = { x: sky.x, y: ground(sky.x, sz), z: sz };
    let fell = false;
    for (let i = 0; i < 80 && !fell; i++) {
      p = physics.moveCharacter(6, 0, 0.2);
      const state = { x: p.x, y: p.y, z: p.z, mode: 0 } as unknown as PlayerState;
      fell = checkFall(6, state, physics);
    }
    expect(fell).toBe(true);
    expect(Math.hypot(p.x - sky.x, p.z - sky.z)).toBeLessThan(sky.r + 1);
  });
});
