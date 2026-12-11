/**
 * Route search at Miami scale (#1576, docs/miami/ARCHITECTURE.md F8): the real Traffic, Pursuit, Police and
 * Pedestrians search code on a synthetic network the size of Miami's drivable graph (src/scale-net.ts), timed query by
 * query. Prints one JSON line per measure.
 *
 *   node --expose-gc --import tsx perf/route-scale.ts
 */
import { performance } from 'node:perf_hooks';
import { createRng, initPhysics, MAINLAND, csrBytes } from '@game/shared';
import { Room } from '../src/room';
import { Traffic } from '../src/traffic';
import { Pursuit } from '../src/pursuit';
import { Police } from '../src/police';
import { Pedestrians, shortestWalks } from '../src/pedestrians';
import { scaleNet } from '../src/scale-net';

await initPhysics();
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const heap = () => {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
};
const mb = (b: number) => Math.round((b / 2 ** 20) * 100) / 100;
const stats = (name: string, us: number[], extra: Record<string, unknown> = {}) => {
  const s = [...us].sort((a, b) => a - b);
  const q = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]! * 10) / 10;
  console.log(JSON.stringify({ measure: name, n: s.length, p50us: q(0.5), p99us: q(0.99), maxus: q(1), ...extra }));
};
const time = (f: () => void): number => {
  const t = performance.now();
  f();
  return (performance.now() - t) * 1000;
};

const room = new Room(MAINLAND, {});
const before = heap();
const t0 = performance.now();
const net = scaleNet();
const buildMs = performance.now() - t0;
const laneObjects = heap() - before;
const turns = net.lanes.reduce((n, l) => n + l.turns.length, 0);

const beforeIdx = heap();
const tc = performance.now();
const traffic = new Traffic(room.sim, new Map(), 1, 0, undefined, 0, { lanes: net.lanes, ids: [0x8000, 0x9000] });
const pursuit = new Pursuit(room.sim, room.police, net.lanes, 3);
const police = new Police(room.sim, net.walk, createRng(5));
const peds = new Pedestrians(room.sim, 7, 0, 0, { nodes: net.walk, ids: [0x9000, 0xa000] });
const constructMs = performance.now() - tc;
const indexes = heap() - beforeIdx;
type Bytes = { bytes: number };
const t = traffic as unknown as { laneGrid: Bytes; isleGrid: Bytes; landmarks: Bytes };
const pu = pursuit as unknown as { grid: Bytes; next: Parameters<typeof csrBytes>[0]; dist: Float64Array; landmarks: Bytes };
const searchBytes = t.laneGrid.bytes + pu.grid.bytes + csrBytes(pu.next) + pu.dist.byteLength * 6;
const landmarkBytes = t.landmarks.bytes + pu.landmarks.bytes;
console.log(JSON.stringify({
  measure: 'network', nodes: net.nodes, junctions: net.junctions, lanes: net.lanes.length, turns, walkNodes: net.walk.length,
  buildMs: Math.round(buildMs), laneObjectsMB: mb(laneObjects), searchIndexesMB: mb(searchBytes), landmarksMB: mb(landmarkBytes), allIndexesHeapMB: mb(indexes), constructMs: Math.round(constructMs),
}));

const rng = createRng(42);
const W = net.x1 - net.x0;
const D = net.z1 - net.z0;
const point = () => ({ x: net.x0 + rng.next() * W, z: net.z0 + rng.next() * D });

// Nearest lane (traffic.laneNear, pursuit's nearestLane with a heading).
const pn = pursuit as unknown as { nearestLane(x: number, z: number, yaw: number | null): number };
for (let i = 0; i < 2000; i++) traffic.laneNear(point().x, point().z);
stats('traffic.laneNear', Array.from({ length: 20000 }, () => { const p = point(); return time(() => traffic.laneNear(p.x, p.z)); }));
stats('pursuit.nearestLane', Array.from({ length: 20000 }, () => { const p = point(); return time(() => pn.nearestLane(p.x, p.z, rng.next() * 6.28)); }));

// Pursuit routes: from a car to a target `reach` metres away (each a full plan: search plus the path points).
const pp = pursuit as unknown as { plan(c: object, v: object, x: number, z: number, tick: number): void };
const route = (reach: number, n: number) => {
  const out: number[] = [];
  let lanes = 0;
  for (let i = 0; i < n; i++) {
    let a = point();
    let b = point();
    for (let k = 0; k < 100 && Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - reach) > reach * 0.1; k++) {
      a = point();
      const ang = rng.next() * Math.PI * 2;
      b = { x: a.x + Math.cos(ang) * reach, z: a.z + Math.sin(ang) * reach };
    }
    const c = { nextRoute: 0, path: [] as { x: number; z: number }[], pathAt: 0 };
    const v = { x: a.x, z: a.z, yaw: rng.next() * 6.28, speed: 10, siren: false };
    out.push(time(() => pp.plan(c, v, b.x, b.z, 0)));
    lanes += c.path.length;
  }
  return { out, points: Math.round(lanes / n) };
};
route(1000, 200);
for (const reach of [300, 1000, 2500, 5000]) {
  const r = route(reach, 1000);
  stats(`pursuit.plan ${reach} m`, r.out, { meanPathPoints: r.points });
}

// Traffic goal fields: the first turn toward a fresh goal `reach` away (settles only what that needs), and a whole field.
const tg = traffic as unknown as { dropFields(): void };
traffic.goalCost(0, 1);
for (const reach of [300, 1000, 5000]) {
  const out: number[] = [];
  const alloc: number[] = [];
  for (let i = 0; i < 300; i++) {
    const a = traffic.laneNear(point().x, point().z)!;
    const ang = rng.next() * Math.PI * 2;
    const g = traffic.laneNear(a.ax + Math.cos(ang) * reach, a.az + Math.sin(ang) * reach)!;
    tg.dropFields();
    // The field's arrays first (a lane's worth of numbers per goal, once per goal), then the search alone.
    alloc.push(time(() => traffic.goalCost(g.id, g.id)));
    out.push(time(() => traffic.goalCost(g.id, a.id)));
  }
  stats(`traffic.goalCost fresh goal ${reach} m`, out);
  stats(`traffic goal field allocation`, alloc);
}
stats('traffic.costTo whole field', Array.from({ length: 50 }, () => { tg.dropFields(); const g = traffic.laneNear(point().x, point().z)!; return time(() => traffic.costTo(g.id)); }));

// Police A* over the sidewalk graph (the line-of-sight shortcut off, so every query searches).
const po = police as unknown as { clear(): boolean; routeTo(o: object, x: number, z: number): number[] };
po.clear = () => false;
for (const reach of [300, 1000]) {
  const out: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const a = point();
    const ang = rng.next() * Math.PI * 2;
    out.push(time(() => po.routeTo({ x: a.x, z: a.z }, a.x + Math.cos(ang) * reach, a.z + Math.sin(ang) * reach)));
  }
  stats(`police.routeTo ${reach} m`, out);
}

// A pedestrian's errand search (out to ERRAND_RANGE), with the instance's reused arrays.
const ws = (peds as unknown as { walks: Parameters<typeof shortestWalks>[3] }).walks;
stats('pedestrians.shortestWalks', Array.from({ length: 2000 }, () => { const s = rng.int(0, net.walk.length); return time(() => shortestWalks(net.walk, s, undefined, ws)); }));

traffic.dispose();
peds.dispose();
room.dispose();
