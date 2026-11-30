import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { Buttons, MoveMode } from '../movement';
import { onLand, shoreEdges, type Footprint } from './block';
import { CAUSEWAY, CITY, HARBOR_BEACH, HARBOR_KEY } from './city';
import { MAINLAND_LAND } from './mainland';
import { buildSidewalks } from './sidewalks';

beforeAll(() => initPhysics());

describe('city layout', () => {
  const { lands, roads, sidewalk, buildings, lamps } = CITY;
  const onRoadSpan = (b: Footprint, r: (typeof roads)[number]) => {
    // Only roads that run past the building count (a Harbor Key street doesn't reach mainland blocks).
    const [lo, hi] = r.axis === 'ns' ? [b.z - b.d / 2, b.z + b.d / 2] : [b.x - b.w / 2, b.x + b.w / 2];
    return hi > r.from && lo < r.to;
  };

  it('keeps every building on one land, off the roads and sidewalks that pass it, and apart from the others', () => {
    for (const b of buildings) {
      const land = lands.find((l) => b.x - b.w / 2 >= l.west && b.x + b.w / 2 <= l.east && b.z - b.d / 2 >= l.north && b.z + b.d / 2 <= l.south);
      expect(land, b.id).toBeDefined();
      for (const r of roads) {
        if (!onRoadSpan(b, r)) continue;
        const gap = r.axis === 'ns' ? Math.abs(b.x - r.at) - b.w / 2 : Math.abs(b.z - r.at) - b.d / 2;
        expect(gap, `${b.id} on road ${r.axis} ${r.at}`).toBeGreaterThanOrEqual(r.width / 2 + sidewalk - 1e-9);
      }
      for (const o of buildings) {
        if (o === b) continue;
        const overlap = Math.abs(b.x - o.x) < (b.w + o.w) / 2 && Math.abs(b.z - o.z) < (b.d + o.d) / 2;
        expect(overlap, `${b.id} overlaps ${o.id}`).toBe(false);
      }
    }
  });

  it('runs every road and lamp over land, with avenue 0 unbroken from Harbor Key to the mainland', () => {
    for (const r of roads) {
      for (let t = r.from; t <= r.to; t += 2) {
        for (const side of [-1, 1]) {
          const off = side * (r.width / 2 + sidewalk - 0.01);
          const [x, z] = r.axis === 'ns' ? [r.at + off, t] : [t, r.at + off];
          expect(onLand(CITY, x, z), `${r.axis} ${r.at} at ${t}`).toBe(true);
        }
      }
    }
    for (const lamp of lamps) expect(onLand(CITY, lamp.x, lamp.z)).toBe(true);
    const avenue = roads.filter((r) => r.axis === 'ns' && r.at === 0);
    expect(avenue).toHaveLength(1);
    expect(avenue[0]!.from).toBe(HARBOR_KEY.north);
    expect(avenue[0]!.to).toBe(MAINLAND_LAND.south);
  });

  it('has a shore everywhere except where the causeway and the beach join', () => {
    const edges = shoreEdges(lands);
    const covers = (axis: 'x' | 'z', at: number, p: number) => edges.some((e) => e.axis === axis && Math.abs(e.at - at) < 1e-9 && p > e.from && p < e.to);
    // The mainland's north shore, either side of the causeway but not across it.
    expect(covers('x', MAINLAND_LAND.north, -30)).toBe(true);
    expect(covers('x', MAINLAND_LAND.north, 0)).toBe(false);
    expect(covers('x', HARBOR_KEY.south, 0)).toBe(false);
    expect(covers('x', HARBOR_KEY.south, -30)).toBe(true);
    // The causeway's sides are shore; its ends are not.
    expect(covers('z', CAUSEWAY.west, -100)).toBe(true);
    expect(covers('z', CAUSEWAY.east, -100)).toBe(true);
    expect(covers('x', CAUSEWAY.north, 0)).toBe(false);
    // Harbor Key runs straight onto its beach.
    expect(covers('z', HARBOR_KEY.east, -200)).toBe(false);
    expect(covers('z', HARBOR_BEACH.east, -200)).toBe(true);
    expect(onLand(CITY, 0, -100)).toBe(true);
    expect(onLand(CITY, 20, -100)).toBe(false);
  });

  it('joins the mainland and Harbor Key sidewalks into one network over the causeway', () => {
    const nodes = buildSidewalks(CITY);
    const start = nodes.findIndex((n) => n.z > 0);
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      for (const e of nodes[queue.pop()!]!.edges) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        queue.push(e.to);
      }
    }
    expect(nodes.some((n, i) => n.z < HARBOR_KEY.south && seen.has(i))).toBe(true);
    expect(seen.size).toBe(nodes.length);
  });

  it('lets a player walk from the mainland over the causeway to Harbor Key, but not walk off its side', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 0, y: 0, z: -40, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    // North (yaw 0 faces -Z) at a sprint for 30 s: 120+ m, from the mainland onto Harbor Key.
    for (let i = 0; i < 30 * 30; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
    const p = sim.players.get(1)!;
    expect(p.z).toBeLessThan(HARBOR_KEY.south - 5);
    // East off the causeway's side: the parapet stops them, and pressing on vaults it into the water
    // (swim.ts). Nobody ever walks out over the bay.
    sim.setPlayer(1, { x: 7, y: 0, z: -100, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.physics.placeCharacter(1, 7, 0, -100);
    for (let i = 0; i < 5 * 30; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 1, moveZ: 0, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      const q = sim.players.get(1)!;
      if (!q.mode) expect(q.x).toBeLessThan(CAUSEWAY.east);
    }
    expect(sim.players.get(1)!.mode).toBe(MoveMode.Swim);
    sim.dispose();
  });
});
