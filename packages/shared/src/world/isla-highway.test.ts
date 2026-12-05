import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { CHEETAH, createVehicle } from '../vehicle';
import { WATER_LEVEL } from '../water';
import { viaductColliders } from '../viaduct-physics';
import { buildLanes, routableLanes } from './lanes';
import { SEAWALL_OPENINGS, shoreEdges } from './block';
import { CITY } from './city';
import { CROSSING_Z, ISLA_ROADS, ISLA_WEST_SHORE } from './isla-larga';
import {
  CHANNEL, CREST, EB_Z, girderDepth, HIGHWAY_EAST, HIGHWAY_EB, HIGHWAY_WB, HIGHWAY_LANE_OFFSET, HIGHWAY_PROFILE, HIGHWAY_SPEED, HIGHWAY_ROAD, HIGHWAY_WEST, HIGHWAY_WIDTH, WB_Z,
} from './isla-highway';

beforeAll(() => initPhysics());

const G = 9.81;
const TOP = 89.4;

describe('the Isla Larga highway profile', () => {
  it('climbs and falls at real high-bridge grades, with no hump a car at 200 mph would feel', () => {
    let worstGrade = 0;
    let worstBend = 0;
    let worstLanding = 0;
    for (let x = HIGHWAY_WEST; x < HIGHWAY_EAST; x += 1) {
      const [a, b, c] = [HIGHWAY_PROFILE(x - 1), HIGHWAY_PROFILE(x), HIGHWAY_PROFILE(x + 1)];
      worstGrade = Math.max(worstGrade, Math.abs(c - a) / 2);
      // Between the airport exit's climb and the island's landing, where cars are flat out: under 0.1 g at top speed.
      if (x > 1300 && x < 4540) worstBend = Math.max(worstBend, Math.abs(a - 2 * b + c) * TOP * TOP);
      // The landing's sag, where they're braking for the island's streets: under 0.3 g even flat out.
      else if (x >= 4540) worstLanding = Math.max(worstLanding, Math.abs(a - 2 * b + c) * TOP * TOP);
    }
    expect(worstGrade).toBeLessThanOrEqual(0.046);
    expect(worstBend).toBeLessThan(0.1 * G);
    expect(worstLanding).toBeLessThan(0.3 * G);
  });

  it('crests over +84 across the cruise channel, with 80 m of air under the girder at reserved high water', () => {
    for (let x = CHANNEL.west; x <= CHANNEL.east; x += 5) {
      expect(HIGHWAY_PROFILE(x)).toBeGreaterThanOrEqual(84);
      expect(HIGHWAY_PROFILE(x) - girderDepth(x) - (WATER_LEVEL + 1)).toBeGreaterThanOrEqual(80);
    }
    expect(Math.max(...Array.from({ length: 400 }, (_, i) => HIGHWAY_PROFILE(2300 + i)))).toBeCloseTo(CREST, 3);
  });

  it('leaves the mainland and lands on Isla Larga at street level, and clears the airport spur under it', () => {
    expect(HIGHWAY_PROFILE(HIGHWAY_WEST)).toBeCloseTo(0.02, 3);
    expect(HIGHWAY_PROFILE(HIGHWAY_EAST)).toBeLessThan(0.1);
    // The spur passes under at +6 with its own 1.5 m deck: at least 5.1 m clear (the US interstate standard) over x 640..730.
    for (let x = 640; x <= 730; x += 5) expect(HIGHWAY_PROFILE(x) - girderDepth(x) - 6).toBeGreaterThan(5.1);
  });
});

describe('the highway in the city', () => {
  it('is two carriageways, 24.2 m over all, and the Isla boulevard carries its lanes on', () => {
    expect(HIGHWAY_WIDTH).toBeCloseTo(24.2, 6);
    expect(EB_Z).toBeGreaterThan(WB_Z);
    const boulevard = ISLA_ROADS[0]!;
    expect(boulevard.width).toBeCloseTo(HIGHWAY_WIDTH, 6);
    expect(boulevard.laneOffset).toBeCloseTo(HIGHWAY_LANE_OFFSET, 6);
    expect(CITY.viaducts).toContain(HIGHWAY_EB);
    expect(CITY.viaducts).toContain(HIGHWAY_WB);
    expect(CITY.highways).toContain(HIGHWAY_ROAD);
  });

  it('opens the mainland seawall for its mouth, the full width of both carriageways', () => {
    const mouth = SEAWALL_OPENINGS.find((o) => o.axis === 'z' && o.at === HIGHWAY_WEST)!;
    expect(mouth.from).toBeCloseTo(-9 - HIGHWAY_WIDTH / 2, 6);
    expect(mouth.to).toBeCloseTo(-9 + HIGHWAY_WIDTH / 2, 6);
    const wall = shoreEdges(CITY.lands).filter((e) => e.axis === 'z' && e.at === HIGHWAY_WEST);
    for (const e of wall) expect(e.to <= -9 - HIGHWAY_WIDTH / 2 + 1e-6 || e.from >= -9 + HIGHWAY_WIDTH / 2 - 1e-6).toBe(true);
  });

  it('gives traffic a lane each way from the mainland to Isla Larga, joined to the streets at both ends', () => {
    const lanes = buildLanes(CITY);
    const routable = routableLanes(lanes);
    const highway = lanes.filter((l) => l.highway && l.ya === undefined && l.length > 3000);
    expect(highway.length).toBe(2);
    for (const l of highway) {
      expect(routable[l.id], `lane ${l.id}`).toBe(true);
      expect(l.speed).toBe(HIGHWAY_SPEED);
      // Something routable turns into it, so traffic can get on as well as off.
      expect(lanes.some((o) => routable[o.id] && o.turns.some((t) => t.to === l.id))).toBe(true);
    }
    const eb = highway.find((l) => l.dx > 0)!;
    expect(eb.az).toBeCloseTo(-9 + HIGHWAY_LANE_OFFSET, 6);
  });
});

/** The Cheetah floored along a carriageway from a standing start, each tick's x and speed. */
function floorIt(x0: number, z: number, yaw: number, ticks: number) {
  const s = new Simulation(CITY);
  s.setVehicle({ ...createVehicle(1, x0, z, yaw), y: 0, driver: 1 });
  s.setPlayer(1, { x: x0, y: 0, z, vx: 0, vz: 0, yaw, vehicle: 1 });
  const run: { x: number; z: number; y: number; speed: number }[] = [];
  for (let i = 0; i < ticks; i++) {
    s.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
    const v = s.vehicles.get(1)!;
    run.push({ x: v.x, z: v.z, y: v.y, speed: v.speed });
  }
  s.dispose();
  return run;
}

/** The longest stretch (s) the car held within 1 % of top speed, all of it on the high bridge. */
function heldOnBridge(run: { x: number; speed: number }[]): number {
  let best = 0;
  let start = -1;
  run.forEach((r, i) => {
    const ok = r.speed >= CHEETAH.maxSpeed * 0.99 && r.x > 1300 && r.x < ISLA_WEST_SHORE;
    if (ok && start < 0) start = i;
    if (!ok) start = -1;
    if (start >= 0) best = Math.max(best, (i - start + 1) * TICK_DT);
  });
  return best;
}

describe('the bridge run', () => {
  it('the Cheetah tops out at 200 mph', () => {
    expect(CHEETAH.maxSpeed).toBeCloseTo(TOP, 1);
  });

  it('eastbound from the mainland: the Cheetah holds 200 mph for 15 s on the bridge, on its carriageway, never leaving the road', () => {
    const run = floorIt(HIGHWAY_WEST + 2, EB_Z + 2, -Math.PI / 2, 30 * 60);
    expect(heldOnBridge(run)).toBeGreaterThanOrEqual(15);
    for (const r of run.filter((p) => p.x > HIGHWAY_WEST + 10 && p.x < ISLA_WEST_SHORE)) {
      expect(Math.abs(r.z - EB_Z)).toBeLessThan(5);
      expect(Math.abs(r.y - HIGHWAY_PROFILE(r.x))).toBeLessThan(0.3);
    }
  });

  it('westbound from Isla Larga: the same, the other way', () => {
    const run = floorIt(4690, WB_Z - 2, Math.PI / 2, 30 * 60);
    expect(heldOnBridge(run)).toBeGreaterThanOrEqual(15);
    for (const r of run.filter((p) => p.x > 1300 && p.x < ISLA_WEST_SHORE - 10)) {
      expect(Math.abs(r.z - WB_Z)).toBeLessThan(5);
      expect(Math.abs(r.y - HIGHWAY_PROFILE(r.x))).toBeLessThan(0.3);
    }
  });
});

describe('the median barrier', () => {
  it('closes the gap between the carriageways: the two median barriers meet, so nobody on top drops through', () => {
    const median = viaductColliders([HIGHWAY_EB, HIGHWAY_WB]).filter((c) => c.kind === 'barrier' && Math.abs(c.z - CROSSING_Z) < 2 && Math.abs(c.x - 1000) < c.hx);
    expect(median.length).toBeGreaterThanOrEqual(2);
    const eb = median.find((c) => c.z > CROSSING_Z)!;
    const wb = median.find((c) => c.z < CROSSING_Z)!;
    // The run is level in z (the highway runs along x), so each box spans z +- hz.
    expect(eb.z - eb.hz).toBeLessThanOrEqual(CROSSING_Z + 1e-6);
    expect(wb.z + wb.hz).toBeGreaterThanOrEqual(CROSSING_Z - 1e-6);
    // Their road faces stay where the carriageways' parapets are drawn.
    expect(eb.z + eb.hz).toBeCloseTo(CROSSING_Z + 0.6 + 0.45, 3);
  });
});
