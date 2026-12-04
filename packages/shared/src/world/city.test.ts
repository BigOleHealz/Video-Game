import { AIRPORT_ISLAND, AIRPORT_LANDING } from './isla-larga';
import { insideLand } from './block';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { Buttons, MoveMode } from '../movement';
import { BRIDGE_PARAPET } from '../bridge';
import { CUL_DE_SAC_RADIUS, onLand, shoreEdges, type Footprint } from './block';
import { CAUSEWAY, CITY, EAST_QUAY, HARBOR_BEACH, HARBOR_KEY, LANTERN_BRIDGE, LANTERN_POINT, LANTERN_STREETS_Z } from './city';
import { MAINLAND_LAND, STREETS_Z } from './mainland';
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

  it('runs every road and lamp over land, with avenue 0 unbroken from Lantern Point to the mainland', () => {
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
    expect(avenue[0]!.from).toBe(LANTERN_STREETS_Z[0]! - avenue[0]!.width / 2);
    expect(avenue[0]!.to).toBe(STREETS_Z[STREETS_Z.length - 1]! + avenue[0]!.width / 2);
  });

  it("leaves Lantern Point's south-west and north-east corners free of roads, for the waterfront estates", () => {
    const crosses = (x0: number, x1: number, z0: number, z1: number) =>
      roads.some((r) => {
        const [lo, hi] = r.axis === 'ns' ? [x0, x1] : [z0, z1];
        const [a, b] = r.axis === 'ns' ? [z0, z1] : [x0, x1];
        return r.at + r.width / 2 > lo && r.at - r.width / 2 < hi && r.to > a && r.from < b;
      });
    // Casa Luma's lot (to the west and south shores) and Palazzo Mare's (to the north and east shores).
    expect(crosses(LANTERN_POINT.west, -8, -429, LANTERN_POINT.south)).toBe(false);
    expect(crosses(8, LANTERN_POINT.east, LANTERN_POINT.north, -445)).toBe(false);
  });

  it('runs no road into the bay or onto the beach: each end meets a crossing, carries on over land, or turns in a cul-de-sac', () => {
    const solid = (x: number, z: number) => lands.some((l) => l.kind !== 'sand' && x > l.west && x < l.east && z > l.north && z < l.south && (!l.outline || insideLand(l, x, z)));
    for (const r of roads) {
      for (const [end, dir] of [[r.from, -1], [r.to, 1]] as const) {
        const label = `${r.axis} ${r.at} end ${end}`;
        // Ends at a crossing road's far kerb (a T-junction or a corner).
        const atCrossing = roads.some((o) => o.axis !== r.axis && Math.abs(o.at + dir * (o.width / 2) - end) < 1e-9 && r.at >= o.from && r.at <= o.to);
        if (atCrossing) continue;
        if (r.culDeSac === (dir < 0 ? 'from' : 'to')) {
          // The turning circle and a strip of pavement round it stand on land.
          const c = end - dir * CUL_DE_SAC_RADIUS;
          for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
            const along = c + Math.cos(a) * (CUL_DE_SAC_RADIUS + 1.5);
            const across = r.at + Math.sin(a) * (CUL_DE_SAC_RADIUS + 1.5);
            expect(r.axis === 'ns' ? solid(across, along) : solid(along, across), label).toBe(true);
          }
          continue;
        }
        // Otherwise the road carries on onto land (a bridge, the quay): its whole width just past the end is ground.
        for (const off of [-r.width / 2 + 0.5, 0, r.width / 2 - 0.5]) {
          const t = end + dir * 1;
          expect(r.axis === 'ns' ? solid(r.at + off, t) : solid(t, r.at + off), label).toBe(true);
        }
      }
    }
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
    // Every sidewalk west of the crossing is in one network (the airport's and Isla Larga's are their own: nobody walks
    // the highway).
    const core = nodes.filter((n) => n.x < AIRPORT_ISLAND.west - 50 && n.z < AIRPORT_LANDING.north - 30);
    expect(core.length).toBeGreaterThan(100);
    expect(nodes.filter((n, i) => seen.has(i) && n.x < AIRPORT_ISLAND.west - 50 && n.z < AIRPORT_LANDING.north - 30).length).toBe(core.length);
  });

  it('puts the two estates the safe heists hook into on Lantern Point, by their exact ids', () => {
    for (const id of ['estate-palazzo-mare', 'estate-casa-luma']) {
      const b = buildings.find((o) => o.id === id);
      expect(b, id).toBeDefined();
      expect(b!.kind).toBe('hero');
      expect(b!.x - b!.w / 2).toBeGreaterThanOrEqual(LANTERN_POINT.west);
      expect(b!.x + b!.w / 2).toBeLessThanOrEqual(LANTERN_POINT.east);
      expect(b!.z - b!.d / 2).toBeGreaterThanOrEqual(LANTERN_POINT.north);
      expect(b!.z + b!.d / 2).toBeLessThanOrEqual(LANTERN_POINT.south);
    }
  });

  it('joins Harbor Key to Lantern Point over the Lantern Bridge, and East Quay to the island', () => {
    const edges = shoreEdges(lands);
    const covers = (axis: 'x' | 'z', at: number, p: number) => edges.some((e) => e.axis === axis && Math.abs(e.at - at) < 1e-9 && p > e.from && p < e.to);
    expect(covers('x', HARBOR_KEY.north, 0)).toBe(false);
    expect(covers('x', HARBOR_KEY.north, -30)).toBe(true);
    expect(covers('z', LANTERN_BRIDGE.east, -316)).toBe(true);
    expect(onLand(CITY, 0, -316)).toBe(true);
    expect(onLand(CITY, 25, -316)).toBe(false);
    // Every quay piece touches the island or another piece, and the water runs between the jetty and the marina.
    const touches = (a: (typeof lands)[number], b: (typeof lands)[number]) => a !== b && a.west <= b.east && b.west <= a.east && a.north <= b.south && b.north <= a.south;
    for (const q of EAST_QUAY) expect(lands.some((l) => touches(q, l)), q.name).toBe(true);
    expect(onLand(CITY, 80, -429)).toBe(false);
    expect(onLand(CITY, 88, -425.5)).toBe(true);
  });

  it('lets a player walk from Harbor Key over the Lantern Bridge onto Lantern Point and out to the end of the jetty', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 0, y: 0, z: -260, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    for (let i = 0; i < 25 * 30; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
    expect(sim.players.get(1)!.z).toBeLessThan(LANTERN_POINT.south - 20);
    // East along the jetty (yaw -pi/2 faces +X) from the quay's edge to its head.
    sim.setPlayer(1, { x: 60, y: 0, z: -426, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.physics.placeCharacter(1, 60, 0, -426);
    // Sprint until past x 87, near the head's end (x 90): pressing on would vault its parapet into the bay.
    for (let i = 0; i < 8 * 30 && sim.players.get(1)!.x < 87; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: -Math.PI / 2, buttons: Buttons.Sprint }, TICK_DT);
      expect(sim.players.get(1)!.mode ?? 0).toBe(0);
    }
    const p = sim.players.get(1)!;
    expect(p.x).toBeGreaterThan(87);
    expect(onLand(CITY, p.x, p.z)).toBe(true);
    sim.dispose();
  });

  it('lets a player walk from the mainland over the causeway to Harbor Key, but not walk off its side', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 0, y: 0, z: -40, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    // North (yaw 0 faces -Z) at a sprint for 30 s: 120+ m, from the mainland onto Harbor Key.
    for (let i = 0; i < 30 * 30; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
    const p = sim.players.get(1)!;
    expect(p.z).toBeLessThan(HARBOR_KEY.south - 5);
    // East off the causeway's side: the parapet stops a walker pressing on. The deck is raised over the bay, so nobody
    // walks out over the water.
    const y = sim.physics.slopeAt(7, -100)!;
    sim.setPlayer(1, { x: 7, y, z: -100, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.physics.placeCharacter(1, 7, y, -100);
    for (let i = 0; i < 5 * 30; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 1, moveZ: 0, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      const q = sim.players.get(1)!;
      expect(q.x).toBeLessThan(CAUSEWAY.east - BRIDGE_PARAPET);
      expect(q.mode ?? 0).not.toBe(MoveMode.Vault);
    }
    const q = sim.players.get(1)!;
    expect(q.mode ?? 0).not.toBe(MoveMode.Swim);
    expect(q.y).toBeCloseTo(sim.physics.slopeAt(q.x, q.z)!, 4);
    // Jumping at it climbs the parapet (ledge.ts) and drops them over the side into the bay, out past the causeway.
    sim.applyInput(1, { seq: ++seq, moveX: 1, moveZ: 0, yaw: 0, buttons: Buttons.Jump }, TICK_DT);
    expect(q.mode).toBe(MoveMode.Ledge);
    for (let i = 0; i < 4 * 30; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    expect(q.mode).toBe(MoveMode.Swim);
    expect(q.x).toBeGreaterThan(CAUSEWAY.east + 0.5);
    sim.dispose();
  });
});
