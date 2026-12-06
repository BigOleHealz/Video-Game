import { beforeAll, describe, expect, it } from 'vitest';
import { BRIDGE_RISE, bridgeFootprints, bridgeSurface, bridgesOf, deckAt, LEAF_LENGTH, LEAF_OPEN, LeafPhase, overBridge, rampGrade, roadTilt, toLocal } from '../bridge';
import { TICK_DT } from '../constants';
import { Buttons } from '../movement';
import { initPhysics } from '../physics';
import { Predictor } from '../prediction';
import { Simulation } from '../sim';
import { createVehicle } from '../vehicle';
import { createBoat, VehicleModel } from '../boat';
import { BAY_BOUNDS, WATER_LEVEL } from '../water';
import { buildLanes, routableLanes } from './lanes';
import { onLand } from './block';
import { CITY, HARBOR_KEY } from './city';
import { PhysicsWorld } from '../physics';
import { archY, BASE_BUILDINGS, CHECKPOINT, CONTROL_TOWER_SCALE, HANGAR_EAVE, RADOME_SHAPE, BASE_LANDS, BASE_ROAD_Z, BASE_STATICS, BUND_STAIRS, RUNWAY, RUNWAY_X, THRESHOLDS, CITY_WITH_BASE, FUEL_BUND, FUEL_TANKS, hasBase, MILITARY_BRIDGE, MILITARY_ISLAND, SPINE_X, CONTAINERS, CONTAINER_SIZE, HESCO_RUNS, HESCO_SIZE } from './military';

const bridges = bridgesOf(CITY_WITH_BASE.lands);
const span = bridges.find((b) => b.name === MILITARY_BRIDGE.name)!;
/** World x along the military bridge's centre line at its local z. */
const xAt = (lz: number) => -lz;

describe('the military island layout', () => {
  it('leaves the default city alone and adds the island only to its own layout', () => {
    expect(hasBase(CITY)).toBe(false);
    expect(hasBase(CITY_WITH_BASE)).toBe(true);
    // Everything the city has keeps its index, so per-index ids (glass panes, boats) match the default rooms'.
    CITY.buildings.forEach((b, i) => expect(CITY_WITH_BASE.buildings[i]).toBe(b));
    CITY.lands.forEach((l, i) => expect(CITY_WITH_BASE.lands[i]).toBe(l));
    expect(CITY_WITH_BASE.boats).toBe(CITY.boats);
    expect(bridgesOf(CITY.lands).map((b) => b.name)).toEqual(['Causeway', 'Lantern Bridge', 'Airport bridge']);
  });

  it('joins Harbor Key to the island with an east-west drawbridge no steeper than the others', () => {
    expect(span.axis).toBe('ew');
    expect(MILITARY_BRIDGE.east).toBe(HARBOR_KEY.west);
    expect(MILITARY_BRIDGE.west).toBe(MILITARY_ISLAND.east);
    expect(rampGrade(span)).toBeLessThan(0.086);
    expect(span.width).toBe(20);
    // Centred on the street it carries.
    expect(span.x).toBe(BASE_ROAD_Z);
    // Street level at both ends, the crest at mid-span.
    expect(bridgeSurface(bridges, MILITARY_BRIDGE.east - 0.01, BASE_ROAD_Z)!.h).toBeCloseTo(0, 3);
    expect(bridgeSurface(bridges, MILITARY_BRIDGE.west + 0.01, BASE_ROAD_Z)!.h).toBeCloseTo(0, 3);
    expect(bridgeSurface(bridges, (MILITARY_BRIDGE.east + MILITARY_BRIDGE.west) / 2, BASE_ROAD_Z)!.h).toBe(BRIDGE_RISE);
    // Its piers stand in the water off both shores, under the bridge.
    for (const f of bridgeFootprints(span)) {
      expect(f.x0).toBeGreaterThan(MILITARY_BRIDGE.west);
      expect(f.x1).toBeLessThan(MILITARY_BRIDGE.east);
    }
  });

  it('tilts a car nose-up climbing the ramp westward, and level crossing it', () => {
    const x = MILITARY_BRIDGE.east - 20;
    // Heading west (yaw +90 degrees) from Harbor Key: climbing.
    expect(roadTilt(bridges, x, BASE_ROAD_Z, Math.PI / 2).pitch).toBeGreaterThan(0.05);
    expect(roadTilt(bridges, x, BASE_ROAD_Z, -Math.PI / 2).pitch).toBeLessThan(-0.05);
    expect(Math.abs(roadTilt(bridges, x, BASE_ROAD_Z, 0).pitch)).toBeLessThan(1e-9);
    // Crossing it northward, the west (left) side is higher: rolled left side up.
    expect(roadTilt(bridges, x, BASE_ROAD_Z, 0).roll).toBeLessThan(-0.05);
  });

  it('puts every building on the island, clear of the roads and of each other', () => {
    const roads = CITY_WITH_BASE.roads;
    for (const b of BASE_BUILDINGS) {
      expect(b.x - b.w / 2).toBeGreaterThan(MILITARY_ISLAND.west + 3);
      expect(b.x + b.w / 2).toBeLessThan(MILITARY_ISLAND.east - 3);
      expect(b.z - b.d / 2).toBeGreaterThan(MILITARY_ISLAND.north + 3);
      expect(b.z + b.d / 2).toBeLessThan(MILITARY_ISLAND.south - 3);
      for (const r of roads) {
        const [lo, hi, a0, a1] = r.axis === 'ns' ? [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2] : [b.z - b.d / 2, b.z + b.d / 2, b.x - b.w / 2, b.x + b.w / 2];
        const crosses = hi > r.at - r.width / 2 - CITY_WITH_BASE.sidewalk && lo < r.at + r.width / 2 + CITY_WITH_BASE.sidewalk && a1 > r.from && a0 < r.to;
        expect(crosses, `${b.id} on a road`).toBe(false);
      }
      for (const o of BASE_BUILDINGS) {
        if (o === b) continue;
        expect(Math.abs(o.x - b.x) >= (o.w + b.w) / 2 || Math.abs(o.z - b.z) >= (o.d + b.d) / 2).toBe(true);
      }
    }
  });

  it('keeps every fence post, barrier and tower off the base roads and the gate lane', () => {
    const roads = CITY_WITH_BASE.roads.filter((r) => (r.axis === 'ns' ? r.at : r.from) < HARBOR_KEY.west);
    expect(roads.length).toBeGreaterThan(2);
    // (The gate canopy's fascia spans the lanes overhead, 5.6 m up: only what stands at road height counts.)
    for (const s of BASE_STATICS.filter((o) => o.y - o.hy < 4)) {
      for (const r of roads) {
        const [across, along] = r.axis === 'ns' ? [[s.x - s.hx, s.x + s.hx], [s.z - s.hz, s.z + s.hz]] : [[s.z - s.hz, s.z + s.hz], [s.x - s.hx, s.x + s.hx]];
        const hit = across[1]! > r.at - r.width / 2 && across[0]! < r.at + r.width / 2 && along[1]! > r.from && along[0]! < r.to;
        expect(hit, `static at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} on a road`).toBe(false);
      }
    }
  });

  it('stands the containers and blast walls on the island, clear of every other solid (stacks sit on their base)', () => {
    const boxes: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }[] = [
      ...CONTAINERS.map((c) => ({ x0: c.x - CONTAINER_SIZE.length / 2, x1: c.x + CONTAINER_SIZE.length / 2, y0: c.tier * CONTAINER_SIZE.height, y1: (c.tier + 1) * CONTAINER_SIZE.height, z0: c.z - CONTAINER_SIZE.width / 2, z1: c.z + CONTAINER_SIZE.width / 2 })),
      ...HESCO_RUNS.map(([ax, az, bx, bz]) => ({ x0: Math.min(ax, bx) - HESCO_SIZE.width / 2, x1: Math.max(ax, bx) + HESCO_SIZE.width / 2, y0: 0, y1: HESCO_SIZE.height, z0: Math.min(az, bz) - HESCO_SIZE.width / 2, z1: Math.max(az, bz) + HESCO_SIZE.width / 2 })),
    ];
    const same = (s: (typeof BASE_STATICS)[number], b: (typeof boxes)[number]) => Math.abs(s.x - (b.x0 + b.x1) / 2) < 1e-6 && Math.abs(s.z - (b.z0 + b.z1) / 2) < 1e-6 && Math.abs(s.y - (b.y0 + b.y1) / 2) < 1e-6;
    for (const b of boxes) {
      expect(b.x0 > MILITARY_ISLAND.west && b.x1 < MILITARY_ISLAND.east && b.z0 > MILITARY_ISLAND.north && b.z1 < MILITARY_ISLAND.south).toBe(true);
      expect(BASE_STATICS.some((s) => same(s, b)), 'collided').toBe(true);
      for (const s of BASE_STATICS) {
        if (boxes.some((o) => same(s, o))) continue;
        const hit = b.x1 > s.x - s.hx && b.x0 < s.x + s.hx && b.z1 > s.z - s.hz && b.z0 < s.z + s.hz && b.y1 > s.y - s.hy && b.y0 < s.y + s.hy;
        expect(hit, `store at ${b.x0.toFixed(1)}, ${b.z0.toFixed(1)} inside a static at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`).toBe(false);
      }
    }
    // The fuel tanks are round (not statics): the walls stay outside the bund.
    for (const [ax, az, bx, bz] of HESCO_RUNS) for (const [x, z] of [[ax, az], [bx, bz]] as const) expect(x > FUEL_BUND.east || z < FUEL_BUND.north).toBe(true);
    // A stacked container sits on one below it.
    for (const c of CONTAINERS.filter((k) => k.tier > 0)) expect(CONTAINERS.some((k) => k.tier === c.tier - 1 && Math.abs(k.x - c.x) < 0.01 && Math.abs(k.z - c.z) < 0.01)).toBe(true);
  });

  it('has a 300 m runway for jets, on the base, inside the bay and clear of everything', () => {
    expect(RUNWAY.south - RUNWAY.north).toBeGreaterThanOrEqual(300);
    expect(THRESHOLDS.south - THRESHOLDS.north).toBeGreaterThanOrEqual(275);
    expect(RUNWAY.east - RUNWAY.west).toBeGreaterThanOrEqual(30);
    expect(hasBase(CITY)).toBe(false);
    // Every metre of it (and its 2 m shoulders) is on the base's land.
    for (let z = RUNWAY.north; z <= RUNWAY.south; z += 2) for (const x of [RUNWAY.west - 2, RUNWAY_X, RUNWAY.east + 2]) expect(onLand({ lands: [...BASE_LANDS] }, x, z), `${x}, ${z}`).toBe(true);
    for (const l of BASE_LANDS) {
      expect(l.west).toBeGreaterThan(BAY_BOUNDS.west);
      expect(l.north).toBeGreaterThan(BAY_BOUNDS.north);
      expect(l.south).toBeLessThan(BAY_BOUNDS.south);
    }
    // Nothing stands on it or within 2 m of its edges: no building, fence, tower, light mast or tank.
    const clear = { west: RUNWAY.west - 2, east: RUNWAY.east + 2, north: RUNWAY.north, south: RUNWAY.south };
    for (const b of CITY_WITH_BASE.buildings) expect(b.x + b.w / 2 <= clear.west || b.x - b.w / 2 >= clear.east || b.z + b.d / 2 <= clear.north || b.z - b.d / 2 >= clear.south, b.id).toBe(true);
    for (const s of BASE_STATICS) expect(s.x + s.hx <= clear.west || s.x - s.hx >= clear.east || s.z + s.hz <= clear.north || s.z - s.hz >= clear.south, `static at ${s.x}, ${s.z}`).toBe(true);
    // And the land it runs on doesn't reach any other land of the city.
    for (const l of CITY.lands) for (const b of BASE_LANDS.slice(1)) expect(l.east < b.west || l.west > b.east || l.south < b.north || l.north > b.south, l.name).toBe(true);
  });

  it('keeps traffic out: no turn from the city leads onto the island or its bridge', () => {
    const lanes = buildLanes(CITY_WITH_BASE);
    const ok = routableLanes(lanes);
    const west = new Set(lanes.filter((l) => Math.min(l.ax, l.bx) < HARBOR_KEY.west - 1).map((l) => l.id));
    expect(west.size).toBeGreaterThan(0);
    for (const l of lanes) {
      if (!ok[l.id] || west.has(l.id)) continue;
      for (const t of l.turns) if (ok[t.to]) expect(west.has(t.to)).toBe(false);
    }
    // Westbound lanes on the island dead-end, so they're never routable.
    for (const l of lanes) if (west.has(l.id) && l.dx < 0) expect(ok[l.id]).toBe(false);
  });
});

describe('crossing the military bridge', () => {
  beforeAll(() => initPhysics());
  const y = BASE_ROAD_Z - 2.5;

  it('carries a walker over the crest and onto the island', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.setPlayer(1, { x: HARBOR_KEY.west + 4, y: 0, z: BASE_ROAD_Z - 7.5, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 });
    let top = 0;
    for (let i = 1; i < 30 * 25; i++) {
      sim.applyInput(1, { seq: i, moveX: -1, moveZ: 0, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      const p = sim.players.get(1)!;
      if (overBridge(span, p.x, p.z)) expect(p.y).toBeCloseTo(deckAt(span, toLocal(span, p.x, p.z)[1])!.h, 3);
      top = Math.max(top, p.y);
    }
    expect(top).toBeCloseTo(BRIDGE_RISE, 3);
    expect(sim.players.get(1)!.x).toBeLessThan(MILITARY_ISLAND.east);
    sim.dispose();
  });

  it('drives a car over it on the deck, and the client predicts it exactly', () => {
    const server = new Simulation(CITY_WITH_BASE);
    const x0 = HARBOR_KEY.west + 20;
    server.setVehicle({ ...createVehicle(900, x0, y, Math.PI / 2), driver: 1 });
    server.setPlayer(1, { x: x0, y: 0, z: y, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 900 });
    const client = new Simulation(CITY_WITH_BASE);
    client.setVehicle({ ...server.vehicles.get(900)! });
    client.setPlayer(1, { ...server.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let top = 0;
    for (let i = 0; i < 30 * 8; i++) {
      const input = { seq: i + 1, moveX: 0, moveZ: -0.7, yaw: 0, buttons: 0 };
      predictor.apply(input);
      server.applyInput(1, input, TICK_DT);
      const v = server.vehicles.get(900)!;
      if (overBridge(span, v.x, v.z)) expect(v.y).toBeCloseTo(deckAt(span, toLocal(span, v.x, v.z)[1])!.h, 3);
      expect(v.vy).toBeUndefined();
      top = Math.max(top, v.y);
      if (i % 30 === 29) {
        const before = { ...client.vehicles.get(900)! };
        predictor.reconcile({ ...server.players.get(1)! }, [{ ...v }], input.seq);
        expect(client.vehicles.get(900)).toEqual(before);
      }
    }
    expect(top).toBeCloseTo(BRIDGE_RISE, 3);
    expect(server.vehicles.get(900)!.x).toBeLessThan(MILITARY_ISLAND.east);
    server.dispose();
    client.dispose();
  });

  it('drives a car from Harbor Key through the gate to the spine road without hitting anything', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const x0 = HARBOR_KEY.west + 20;
    sim.setVehicle({ ...createVehicle(900, x0, y, Math.PI / 2), driver: 1 });
    sim.setPlayer(1, { x: x0, y: 0, z: y, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 900 });
    let slowest = Infinity;
    let reached = false;
    for (let i = 0; i < 30 * 20 && !reached; i++) {
      sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -0.6, yaw: 0, buttons: 0 }, TICK_DT);
      const v = sim.vehicles.get(900)!;
      if (i > 30 * 3) slowest = Math.min(slowest, Math.abs(v.speed));
      reached = v.x < SPINE_X + 8;
    }
    expect(reached).toBe(true);
    // Never brought up short by a fence post, barrier or the booth.
    expect(slowest).toBeGreaterThan(5);
    expect(Math.abs(sim.vehicles.get(900)!.z - y)).toBeLessThan(1);
    sim.dispose();
  });

  it('launches a fast car off the raised east leaf over the gap', () => {
    const s = new Simulation(CITY_WITH_BASE);
    const index = bridges.indexOf(span);
    s.bridgeStates[index] = { phase: LeafPhase.Open, since: 0 };
    s.setBridgeTick(1000);
    // Local z grows westward: the leaf on the Harbor Key side hinges at openNorth.
    const x0 = xAt(span.openNorth) + 4;
    s.setVehicle({ ...createVehicle(900, x0, y, Math.PI / 2), y: BRIDGE_RISE, speed: 22, driver: 1 });
    s.setPlayer(1, { x: x0, y: 0, z: y, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 900 });
    let flew = 0;
    let top = 0;
    for (let i = 0; i < 30 * 5; i++) {
      s.setBridgeTick(1001 + i);
      s.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      const v = s.vehicles.get(900)!;
      if (v.vy !== undefined) flew++;
      top = Math.max(top, v.y);
    }
    const v = s.vehicles.get(900)!;
    expect(flew).toBeGreaterThan(5);
    expect(top).toBeGreaterThan(BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN));
    // Over the gap and down beyond it, on the island side.
    expect(v.x).toBeLessThan(xAt(span.openSouth));
    expect(v.vy).toBeUndefined();
    s.dispose();
  });

  it('drives a car the whole length of the runway, across the joins between the island and the strips, without a bump', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const z0 = RUNWAY.south - 5;
    sim.setVehicle({ ...createVehicle(900, RUNWAY_X, z0, 0), driver: 1 });
    sim.setPlayer(1, { x: RUNWAY_X, y: 0, z: z0, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
    let maxY = 0;
    let slowest = Infinity;
    for (let i = 0; i < 30 * 40 && sim.vehicles.get(900)!.z > RUNWAY.north + 20; i++) {
      sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -0.8, yaw: 0, buttons: 0 }, TICK_DT);
      const v = sim.vehicles.get(900)!;
      maxY = Math.max(maxY, v.y);
      if (i > 30 * 4) slowest = Math.min(slowest, Math.abs(v.speed));
    }
    const v = sim.vehicles.get(900)!;
    expect(v.z).toBeLessThanOrEqual(RUNWAY.north + 20);
    expect(Math.abs(v.x - RUNWAY_X)).toBeLessThan(2);
    expect(maxY).toBeLessThan(0.2);
    expect(slowest).toBeGreaterThan(10);
    sim.dispose();
  });

  it('lets a walker out of the fuel farm over every step-over in the bund wall', () => {
    const inBund = (x: number, z: number) => x > FUEL_BUND.west && x < FUEL_BUND.east && z > FUEL_BUND.north && z < FUEL_BUND.south;
    for (const st of BUND_STAIRS) {
      const sim = new Simulation(CITY_WITH_BASE);
      // Start inside, 1.1 m in from the wall, and walk straight out.
      const [x, z] = [st.x - st.out[0] * 1.1, st.z - st.out[1] * 1.1];
      expect(inBund(x, z)).toBe(true);
      sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      for (let i = 1; i < 30 * 3; i++) sim.applyInput(1, { seq: i, moveX: st.out[0], moveZ: st.out[1], yaw: 0, buttons: 0 }, TICK_DT);
      const p = sim.players.get(1)!;
      expect(inBund(p.x, p.z), `out over the steps at ${st.x}, ${st.z}`).toBe(false);
      expect(p.y).toBeCloseTo(0, 1);
      // And back in the same way.
      for (let i = 90; i < 30 * 6; i++) sim.applyInput(1, { seq: i, moveX: -st.out[0], moveZ: -st.out[1], yaw: 0, buttons: 0 }, TICK_DT);
      const q = sim.players.get(1)!;
      expect(inBund(q.x, q.z), `back in at ${st.x}, ${st.z}`).toBe(true);
      sim.dispose();
    }
  });

  it('collides with the fuel tanks as round, so a walker brushes past right at the steel', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const t = FUEL_TANKS[0]!;
    // On the diagonal from the tank's centre, just outside its radius: a box collider's corner would be here.
    const d = (t.r + 0.45) / Math.SQRT2;
    sim.setPlayer(1, { x: t.x - d, y: 0, z: t.z + d, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 1; i < 10; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    const p = sim.players.get(1)!;
    expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeCloseTo(t.r + 0.45, 1);
    sim.dispose();
  });

  it('takes a small boat under the closed deck north to south', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const x = (MILITARY_BRIDGE.east + MILITARY_BRIDGE.west) / 2;
    sim.setVehicle({ ...createBoat(900, x, BASE_ROAD_Z - 40, Math.PI, VehicleModel.JetSki), driver: 1 });
    sim.setPlayer(1, { x, y: WATER_LEVEL, z: BASE_ROAD_Z - 40, vx: 0, vz: 0, yaw: Math.PI, vehicle: 900 });
    for (let i = 1; i < 30 * 12; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -0.5, yaw: 0, buttons: 0 }, TICK_DT);
    expect(sim.vehicles.get(900)!.z).toBeGreaterThan(BASE_ROAD_Z + 20);
    sim.dispose();
  });
});

describe('the base\'s colliders match what is drawn', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(CITY_WITH_BASE);
  });
  const b = (id: string) => BASE_BUILDINGS.find((o) => o.id === id)!;
  /** How far a ray from `from` metres west of the building's centre, at height y and offset dz, goes before it hits (null: nothing). */
  const shoot = (o: { x: number; z: number }, from: number, y: number, dz = 0) => {
    const hit = physics.raycast(o.x - from, y, o.z + dz, 1, 0, 0, from);
    return hit ? from - hit.t : null; // the hit's distance in from the building's centre line
  };

  it('stops a car at the control tower\'s operations block, not inside it (the clip that started this)', () => {
    const t = b('base-tower');
    // The block's wall is at 4.4 m from the centre (its drawn size), at every height up to its roof.
    for (const y of [0.4, 1.2, 2.5, 3.8]) expect(shoot(t, 20, y)).toBeCloseTo(4.4, 1);
    for (const dz of [-3.5, 0, 3.5]) expect(shoot(t, 20, 1, dz)).toBeCloseTo(4.4, 1);
    // The footprint is the block, not the 26 m tower: the map and the collider agree.
    expect(t.w).toBeCloseTo(8.8);
    expect(t.h).toBeCloseTo(4.1);
  });

  it('collides the tower\'s shaft and cab where the model is, and leaves the air above and beside it', () => {
    const t = b('base-tower');
    // The shaft: a 3.8 x 2.9 m section turned 45 degrees, so a ray along x meets it between 1.4 and 2.4 m from the axis.
    for (const y of [6, 11, 16]) {
      const d = shoot(t, 20, y)!;
      expect(d, `shaft at ${y}`).toBeLessThan(2.4);
      expect(d, `shaft at ${y}`).toBeGreaterThan(1.4);
    }
    // The cab flares to 6.6 m across (turned 45 degrees: 2.6 to 4.7 m along x), then it ends at 23 m.
    const cab = shoot(t, 20, 19)!;
    expect(cab).toBeGreaterThan(2.6);
    expect(cab).toBeLessThan(4.8);
    expect(shoot(t, 20, 22)!).toBeGreaterThan(1.8);
    expect(shoot(t, 20, 24)).toBeNull();
    // Beside the shaft, over the block's roof, nothing.
    expect(shoot(t, 20, 8, 4)).toBeNull();
    expect(CONTROL_TOWER_SCALE * 90.17).toBeCloseTo(26);
  });

  it('follows each hangar\'s barrel roof: solid under the arch, open air above its shoulders', () => {
    for (const id of ['base-hangar-1', 'base-hangar-2']) {
      const h = b(id);
      const half = h.w / 2;
      // Walls up to the eave, along the whole length.
      for (const dz of [-15, -8, 0, 8, 15]) expect(shoot(h, 30, 4, dz), `${id} wall ${dz}`).toBeCloseTo(half, 0);
      // Along the crown the roof reaches the full height; at the shoulder just over the eave it is open above it.
      expect(shoot(h, 30, h.h - 0.3, 0)).not.toBeNull();
      expect(shoot(h, 30, h.h + 0.3, 0)).toBeNull();
      const shoulder = 15.5;
      const top = archY(HANGAR_EAVE, h.h, shoulder / (h.d / 2));
      expect(shoot(h, 30, top - 0.3, shoulder), `${id} under the shoulder`).not.toBeNull();
      expect(shoot(h, 30, top + 0.8, shoulder), `${id} over the shoulder`).toBeNull();
    }
  });

  it('collides the radome as its drum and ball, with no box corner standing out past them', () => {
    const r = b('base-radome');
    expect(shoot(r, 20, 1.5)).toBeCloseTo(RADOME_SHAPE.drumR, 1);
    expect(shoot(r, 20, RADOME_SHAPE.ballY)).toBeCloseTo(RADOME_SHAPE.ballR, 1);
    expect(shoot(r, 20, 0.5, 4.2)).toBeNull(); // where the old 9 m box's corner was
    expect(shoot(r, 20, RADOME_SHAPE.ballY + RADOME_SHAPE.ballR + 0.5)).toBeNull();
  });

  it('collides the barracks and HQ at their drawn walls, with canopy and portico over the doors', () => {
    for (const id of ['base-barracks-a', 'base-barracks-b', 'base-hq']) {
      const o = b(id);
      // From the west, at a height clear of the canopy, in line with the wall away from the door.
      const away = o.d / 2 - 2;
      expect(shoot(o, 14, 1, away), id).toBeCloseTo(o.w / 2, 1);
      expect(shoot(o, 14, o.h - 0.5, away), id).toBeCloseTo(o.w / 2, 1);
      expect(shoot(o, 14, o.h + 0.5, away), `${id} above its roof`).toBeNull();
    }
    // The barracks' canopy (3.0-3.3 m) and HQ's portico slab (6.6-7.1 m) reach out past the wall over the doorway.
    expect(shoot(b('base-barracks-a'), 14, 3.15)).toBeCloseTo(7 + 2.4, 1);
    expect(shoot(b('base-hq'), 14, 6.85)).toBeCloseTo(7 + 2.6, 1);
    expect(shoot(b('base-barracks-a'), 14, 1.5)).toBeCloseTo(7, 1);
  });

  it('collides the gate canopy\'s columns and roof, and the road under it stays open', () => {
    const mid = (CHECKPOINT.north + CHECKPOINT.south) / 2;
    // Between the columns, in the lane, at car height: nothing in the way for 12 m. Up at the fascia: solid.
    expect(physics.raycast(CHECKPOINT.east + 1, 1, BASE_ROAD_Z, -1, 0, 0, 10)).toBeNull();
    expect(physics.raycast(CHECKPOINT.east + 1, 6.4, BASE_ROAD_Z, -1, 0, 0, 10)).not.toBeNull();
    expect(physics.raycast(CHECKPOINT.east + 1, 1, CHECKPOINT.north + 0.4, -1, 0, 0, 10)).not.toBeNull();
    expect(mid).toBeCloseTo(BASE_ROAD_Z);
  });
});
