import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { SIDEWALK } from './mainland';
import { CITY } from './city';
import { buildSidewalks } from './sidewalks';
import { OVERLOOK, OVERLOOK_APPROACH, PARK, PARK_STATICS, PARK_WALKS, PATH_WIDTH, PLAZA_RADIUS, PARK_CENTRE, PARK_PALMS, RING_RADIUS, VENDOR, parkWalks, walkPoint } from './lantern-park';
import type { StaticBox } from '../casino/geometry';
import { PALM_TREE } from '../props';

beforeAll(() => initPhysics());

/** Everything solid in the park: its furniture and its palms' trunks (palms are props with colliders). */
const SOLIDS: Pick<StaticBox, 'x' | 'z' | 'hx' | 'hz'>[] = [...PARK_STATICS, ...PARK_PALMS.map((p) => ({ x: p.x, z: p.z, hx: PALM_TREE.radius, hz: PALM_TREE.radius }))];

/** Walks player 1 from (x, z) towards (tx, tz) for up to `seconds`, re-aiming each tick; returns where they stopped. */
function walk(sim: Simulation, x: number, z: number, tx: number, tz: number, seconds: number): { x: number; z: number } {
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.physics.placeCharacter(1, x, 0, z);
  let seq = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const p = sim.players.get(1)!;
    if (Math.hypot(tx - p.x, tz - p.z) < 0.5) break;
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(tx - p.x), -(tz - p.z)), buttons: 0 }, TICK_DT);
  }
  const p = sim.players.get(1)!;
  return { x: p.x, z: p.z };
}

/** Distance from (x, z) to a box's footprint (0 inside). */
const gap = (b: Pick<StaticBox, 'x' | 'z' | 'hx' | 'hz'>, x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.hx), Math.max(0, Math.abs(z - b.z) - b.hz));
const inside = (r: readonly number[], b: StaticBox): boolean => b.x - b.hx >= r[0]! - 1e-6 && b.x + b.hx <= r[2]! + 1e-6 && b.z - b.hz >= r[1]! - 1e-6 && b.z + b.hz <= r[3]! + 1e-6;

describe('Lantern Park', () => {
  it('keeps everything solid inside the park block or on the overlook, off the roads, sidewalks and buildings', () => {
    const overlook = [OVERLOOK.west, OVERLOOK.north, OVERLOOK.east, OVERLOOK.south];
    for (const b of PARK_STATICS) {
      expect(inside(PARK, b) || inside(overlook, b), JSON.stringify(b)).toBe(true);
      for (const r of CITY.roads) {
        const half = r.width / 2 + SIDEWALK;
        const across = r.axis === 'ns' ? Math.abs(b.x - r.at) - b.hx : Math.abs(b.z - r.at) - b.hz;
        const along = r.axis === 'ns' ? b.z + b.hz > r.from && b.z - b.hz < r.to : b.x + b.hx > r.from && b.x - b.hx < r.to;
        if (along) expect(across, `${JSON.stringify(b)} on the ${r.axis} road at ${r.at}`).toBeGreaterThanOrEqual(half - 1e-6);
      }
      for (const f of CITY.buildings) expect(Math.abs(b.x - f.x) >= b.hx + f.w / 2 || Math.abs(b.z - f.z) >= b.hz + f.d / 2, `${JSON.stringify(b)} in ${f.id}`).toBe(true);
    }
  });

  it('keeps the walks clear from the corner to the plaza', () => {
    for (const w of PARK_WALKS) {
      for (let t = 0; t <= 1; t += 0.05) {
        const p = walkPoint(w, t);
        for (const b of SOLIDS) expect(gap(b, p.x, p.z), `walk ${w.sx},${w.sz} at ${t.toFixed(2)} meets ${JSON.stringify(b)}`).toBeGreaterThan(PATH_WIDTH / 2 - 0.4);
      }
    }
  });

  it('joins the pedestrian graph: every park node reachable, every edge clear of furniture', () => {
    const nodes = buildSidewalks(CITY);
    const before = nodes.length;
    const spots = parkWalks(nodes);
    expect(nodes.length).toBeGreaterThan(before + 15);
    expect(spots.map((s) => s.name).sort()).toEqual(['cart', 'fountain', 'fountain', 'fountain', 'fountain', 'overlook', 'overlook', 'pergola', 'sculpture']);
    // Reachable from a mainland-side node.
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
      for (const e of nodes[queue.shift()!]!.edges) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        queue.push(e.to);
      }
    }
    for (let i = before; i < nodes.length; i++) expect(seen.has(i), `park node ${i}`).toBe(true);
    // Edges are symmetric and pass clear of every collider (people walk them kinematically).
    for (let i = before; i < nodes.length; i++) {
      const a = nodes[i]!;
      for (const e of a.edges) {
        expect(nodes[e.to]!.edges.some((f) => f.to === i)).toBe(true);
        const b = nodes[e.to]!;
        for (let k = 0; k <= 20; k++) {
          const x = a.x + ((b.x - a.x) * k) / 20;
          const z = a.z + ((b.z - a.z) * k) / 20;
          for (const s of SOLIDS) expect(gap(s, x, z), `edge ${i}-${e.to} meets ${JSON.stringify(s)}`).toBeGreaterThan(0.25);
        }
      }
    }
    for (const s of spots) expect(s.s).toBeGreaterThan(0);
  });

  it('leaves the graph alone without Lantern Point', () => {
    const nodes = buildSidewalks({ ...CITY, roads: CITY.roads.filter((r) => r.at > -430 && r.from > -430) });
    const n = nodes.length;
    expect(parkWalks(nodes)).toEqual([]);
    expect(nodes.length).toBe(n);
  });

  it('puts the vendor on open ground', () => {
    for (const b of SOLIDS) expect(gap(b, VENDOR.x, VENDOR.z)).toBeGreaterThan(0.3);
  });

  it('lets a player walk in from a corner to the plaza, and stops them at the fountain', () => {
    const sim = new Simulation(CITY);
    const w = PARK_WALKS[0]!;
    const ring = walk(sim, w.a.x - w.sx * 1.5, w.a.z - w.sz * 1.5, w.b.x, w.b.z, 15);
    expect(Math.hypot(ring.x - w.b.x, ring.z - w.b.z)).toBeLessThan(0.6);
    const stopped = walk(sim, PARK_CENTRE.x + RING_RADIUS, PARK_CENTRE.z, PARK_CENTRE.x, PARK_CENTRE.z, 5);
    expect(Math.hypot(stopped.x - PARK_CENTRE.x, stopped.z - PARK_CENTRE.z)).toBeGreaterThan(3.5);
    expect(Math.hypot(stopped.x - PARK_CENTRE.x, stopped.z - PARK_CENTRE.z)).toBeLessThan(PLAZA_RADIUS);
    sim.dispose();
  });

  it('lets a player walk from the west avenue out to the end of the overlook', () => {
    const sim = new Simulation(CITY);
    const z = (OVERLOOK.north + OVERLOOK.south) / 2 + 2;
    const out = walk(sim, OVERLOOK_APPROACH[2] + 1.5, z, OVERLOOK.west + 0.8, z, 15);
    expect(Math.hypot(out.x - OVERLOOK.west - 0.8, out.z - z)).toBeLessThan(0.6);
    sim.dispose();
  });
});
