import { beforeAll, describe, expect, it } from 'vitest';
import { checkFall } from '../fall';
import { initPhysics, PhysicsWorld } from '../physics';
import { WATER_LEVEL } from '../water';
import { CITY } from './city';
import { cayHeight, cayNaturalHeight, PALM_CAY } from './cays';
import { SWIM_REST_Y } from '../swim';
import {
  inSunbreak, ROOF_MIN, SUNBREAK_EDGES, SUNBREAK_FLOOR_LOW, SUNBREAK_NODES, SUNBREAK_POOLS, SUNBREAK_SKYLIGHT, SUNBREAK_TILE_CELLS, sunbreakCache, sunbreakColumn,
  sunbreakDark, sunbreakGrid, sunbreakLayout, sunbreakOpen, sunbreakOpenAt, sunbreakPlan, sunbreakTileMesh, sunbreakTiles, type SunbreakNodeName,
} from './sunbreak';
import { inSunbreakSump } from './sunbreak-flood';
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
    // The cache stands in its alcove deep in the labyrinth, in the dark.
    const cache = sunbreakCache();
    const c = sunbreakColumn(cache.x, cache.z, ground(cache.x, cache.z));
    expect(c.inside && !c.open).toBe(true);
    expect(sunbreakDark(cache.x, cache.z, ground)).toBeGreaterThan(0.5);
  });

  it('build their rock in tiles that meet at the seams: walls and roof for walkers, a floor for falls', () => {
    const cell = 0.6;
    const tiles = sunbreakTiles(cell);
    expect(tiles.length).toBeGreaterThan(40);
    expect(tiles.some((t) => t.opening)).toBe(true);
    // Two neighbouring tiles with a passage running across the seam between them.
    const layout = sunbreakLayout();
    const size = sunbreakGrid(cell).size;
    const tileOf = (x: number, z: number) => ({ ti: Math.floor((x - 1140) / size), tk: Math.floor((z + 472) / size) });
    const crossing = layout.edges.map(([i, j]) => [layout.nodes[i]!, layout.nodes[j]!] as const).find(([p, q]) => {
      const tp = tileOf(p.x, p.z);
      const tq = tileOf(q.x, q.z);
      return tq.ti === tp.ti + 1 && tq.tk === tp.tk && Math.abs(q.z - p.z) < 2 && tiles.some((t) => t.ti === tp.ti && t.tk === tp.tk);
    })!;
    const a = tileOf(crossing[0].x, crossing[0].z);
    const ma = sunbreakTileMesh(cell, a.ti, a.tk, ground);
    const mb = sunbreakTileMesh(cell, a.ti + 1, a.tk, ground);
    expect(ma.walls.indices.length / 3).toBeGreaterThan(1000);
    expect(ma.floor.indices.length / 3).toBeGreaterThan(500);
    expect(ma.drawn.indices.length).toBeGreaterThanOrEqual(ma.walls.indices.length + ma.floor.indices.length);
    for (let i = 0; i < ma.drawn.positions.length; i++) expect(Number.isFinite(ma.drawn.positions[i]!)).toBe(true);
    // Every vertex on the seam is in both tiles, with the same normal (no crack, no shading line).
    const seamX = 1140 + (a.ti + 1) * SUNBREAK_TILE_CELLS * cell;
    const used = (m: typeof ma) => new Set(m.drawn.indices);
    const key = (p: Float32Array, i: number) => `${p[i * 3]!.toFixed(4)},${p[i * 3 + 1]!.toFixed(4)},${p[i * 3 + 2]!.toFixed(4)}`;
    const inB = new Map<string, number>();
    for (const i of used(mb)) inB.set(key(mb.drawn.positions, i), i);
    let seam = 0;
    for (const i of used(ma)) {
      const x = ma.drawn.positions[i * 3]!;
      // (The cells just short of the seam are the ones both tiles' own faces use.)
      if (x < seamX - cell || x >= seamX) continue;
      const j = inB.get(key(ma.drawn.positions, i));
      if (j === undefined) continue;
      seam++;
      for (let e = 0; e < 3; e++) expect(Math.abs(ma.normals[i * 3 + e]! - mb.normals[j * 3 + e]!)).toBeLessThan(1e-3);
    }
    expect(seam).toBeGreaterThan(20);
  });

  it('are a labyrinth: hundreds of passages, dead ends, loops, chambers, many ways in, all joined up', () => {
    const l = sunbreakLayout();
    expect(l.nodes.length).toBeGreaterThan(250);
    expect(l.deadEnds.length).toBeGreaterThan(15);
    expect(l.chambers.length).toBeGreaterThanOrEqual(3);
    expect(l.entrances.length).toBeGreaterThanOrEqual(6);
    expect(l.skylights.length).toBeGreaterThanOrEqual(3);
    // Every node reached from the sea notch.
    const graph = new Map<number, number[]>();
    for (const [a, b] of l.edges) {
      (graph.get(a) ?? graph.set(a, []).get(a)!).push(b);
      (graph.get(b) ?? graph.set(b, []).get(b)!).push(a);
    }
    const seen = new Set([0]);
    const queue = [0];
    for (let q = 0; q < queue.length; q++) {
      for (const m of graph.get(queue[q]!) ?? []) {
        if (seen.has(m)) continue;
        seen.add(m);
        queue.push(m);
      }
    }
    expect(seen.size).toBe(graph.size);
    // Loops: more passages than a tree of these nodes would have.
    expect(l.edges.length).toBeGreaterThan(graph.size + 10);
    // It spreads over the key's east: more than 200 m end to end.
    const zs = l.nodes.map((n) => n.z);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(200);
  });

  it('keep room to walk upright along every passage, never deeper underfoot than a wade, and the rock never too thin', () => {
    const l = sunbreakLayout();
    for (const [a, b] of l.edges) {
      const na = l.nodes[a]!;
      const nb = l.nodes[b]!;
      const n = Math.ceil(Math.hypot(nb.x - na.x, nb.z - na.z) / 0.5);
      for (let s = 0; s <= n; s++) {
        const x = na.x + ((nb.x - na.x) * s) / n;
        const z = na.z + ((nb.z - na.z) * s) / n;
        const g = ground(x, z);
        const c = sunbreakColumn(x, z, g);
        const at = `${a}-${b} at ${x.toFixed(1)} ${z.toFixed(1)}`;
        expect(c.inside, at).toBe(true);
        // (A sump's funnel, in a blind alcove, drops on into the flooded level.)
        if (inSunbreakSump(x, z)) continue;
        expect(c.floor, at).toBeGreaterThan(SUNBREAK_FLOOR_LOW - 0.15);
        // Well clear of swimming (a wader never starts to swim).
        expect(c.floor, at).toBeGreaterThan(SWIM_REST_Y + 0.25);
        if (c.open) continue;
        expect(c.roof - c.floor, `headroom ${at}`).toBeGreaterThan(2.05);
        expect(g - c.roof, at).toBeGreaterThanOrEqual(ROOF_MIN);
      }
    }
    // The ramps come out level with the key's top, open to the sky there; no maze node lies open but under a skylight.
    for (const e of l.entrances) {
      const c = sunbreakColumn(e.x, e.z, ground(e.x, e.z));
      expect(c.open, `entrance ${e.x.toFixed(0)} ${e.z.toFixed(0)}`).toBe(true);
    }
    const front = Object.keys(SUNBREAK_NODES).length;
    for (const [i, n] of l.nodes.entries()) {
      if (i < front || l.entrances.some((e) => Math.hypot(e.x - n.x, e.z - n.z) < e.cut)) continue;
      const lit = l.skylights.some((s) => Math.hypot(s.x - n.x, s.z - n.z) < s.r + 1);
      expect(sunbreakColumn(n.x, n.z, ground(n.x, n.z)).open, `node ${i}`).toBe(lit);
    }
  });

  it('can be walked from the sea notch through the labyrinth to the cache, and from there out of a ramp', () => {
    const l = sunbreakLayout();
    const graph = new Map<number, number[]>();
    for (const [a, b] of l.edges) {
      (graph.get(a) ?? graph.set(a, []).get(a)!).push(b);
      (graph.get(b) ?? graph.set(b, []).get(b)!).push(a);
    }
    const path = (from: number, to: number): number[] => {
      const prev = new Map<number, number>([[from, -1]]);
      const queue = [from];
      for (let q = 0; q < queue.length && !prev.has(to); q++) {
        for (const m of graph.get(queue[q]!) ?? []) {
          if (prev.has(m)) continue;
          prev.set(m, queue[q]!);
          queue.push(m);
        }
      }
      const out = [to];
      while (prev.get(out[0]!)! >= 0) out.unshift(prev.get(out[0]!)!);
      return out;
    };
    const pts = (nodes: number[]) => {
      const out: [number, number][] = [];
      for (let i = 1; i < nodes.length; i++) {
        const a = l.nodes[nodes[i - 1]!]!;
        const b = l.nodes[nodes[i]!]!;
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
        for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n]);
      }
      return out;
    };
    const physics = new PhysicsWorld(CITY);
    const check = (seen: { x: number; y: number; z: number }[]) => {
      for (const p of seen) {
        const c = sunbreakColumn(p.x, p.z, ground(p.x, p.z));
        if (!c.inside) continue;
        expect(Math.abs(p.y - c.floor), `at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`).toBeLessThan(0.35);
      }
    };
    const toCache = pts(path(0, l.cacheNode));
    expect(toCache.length).toBeGreaterThan(300);
    check(walk(physics, 1, toCache, 0));
    // Out from the cache by the nearest of the labyrinth's own ramps.
    const ramp = l.nodes.findIndex((n, i) => i >= Object.keys(SUNBREAK_NODES).length && l.entrances.some((e) => e.x === n.x && e.z === n.z));
    const out = pts(path(l.cacheNode, ramp));
    check(walk(physics, 2, out, l.nodes[l.cacheNode]!.floor));
  }, 60_000);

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

describe('sunbreakOpenAt', () => {
  it('answers as sunbreakOpen with the ground, asking for the ground only near an opening', () => {
    const l = sunbreakLayout();
    let asked = 0;
    let open = 0;
    const ground = (x: number, z: number): number => {
      asked++;
      return cayNaturalHeight(PALM_CAY, x, z);
    };
    const points: [number, number][] = [];
    for (const o of [...l.skylights, ...l.entrances]) for (let dx = -12; dx <= 12; dx += 1.5) for (let dz = -12; dz <= 12; dz += 1.5) points.push([o.x + dx, o.z + dz]);
    for (let k = 0; k < 400; k++) points.push([1100 + ((k * 37) % 300), -460 + ((k * 53) % 200)]);
    for (const [x, z] of points) {
      const at = sunbreakOpenAt(x, z, ground);
      expect(at).toBe(sunbreakOpen(x, z, cayNaturalHeight(PALM_CAY, x, z)));
      if (at) open++;
    }
    expect(open).toBeGreaterThan(0);
    expect(asked).toBeLessThan(points.length);
  });
});
