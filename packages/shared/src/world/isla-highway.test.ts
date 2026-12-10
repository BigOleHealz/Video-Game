import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { CHEETAH, createVehicle } from '../vehicle';
import { offWheels } from '../tumble';
import { WATER_LEVEL } from '../water';
import { viaductColliders } from '../viaduct-physics';
import { buildLanes, routableLanes } from './lanes';
import { SEAWALL_OPENINGS, shoreEdges } from './block';
import { CITY } from './city';
import { CROSSING_Z, ISLA_ROADS, ISLA_WEST_SHORE } from './isla-larga';
import {
  ANCHOR_PIERS, CHANNEL, CUSHION_LENGTH, highwayTerminalHulls, MEDIAN_BARRIER_HALF, MEDIAN_ENDS, PARAPET_END, CREST, EB_Z, girderDepth, highwayStructureColliders, legCollider, PIER_XS, PYLONS, pylonFrame, PYLON_LEG, HIGHWAY_EAST, HIGHWAY_LANE_OFFSET, HIGHWAY_PROFILE, HIGHWAY_SPEED, HIGHWAY_WEST, HIGHWAY_WIDTH, WB_Z,
} from './isla-highway';
import { HIGHWAY_EB, HIGHWAY_ROAD, HIGHWAY_WB } from './airport-interchange';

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
      // Between Cayo Pilar's entry and the island's landing, where cars are flat out: under 0.1 g at top speed.
      if (x > 1300 && x < 4540) worstBend = Math.max(worstBend, Math.abs(a - 2 * b + c) * TOP * TOP);
      // The landing's sag, where they're braking for the island's streets: under 0.3 g even flat out.
      else if (x >= 4540) worstLanding = Math.max(worstLanding, Math.abs(a - 2 * b + c) * TOP * TOP);
    }
    // The climb to the crest is 4.8 % since the deck holds low over Cayo Pilar (the owner's choice B2), the climb off the mainland under that.
    expect(worstGrade).toBeLessThanOrEqual(0.0485);
    expect(worstBend).toBeLessThan(0.1 * G);
    expect(worstLanding).toBeLessThan(0.3 * G);
  });

  // The crest came down from +85 to +75 with the deck held low over Cayo Pilar (the owner's choice B2): still over
  // nearly every cruise ship's air draft.
  it('crests over +74 across the cruise channel, with 70 m of air under the girder at reserved high water', () => {
    for (let x = CHANNEL.west; x <= CHANNEL.east; x += 5) {
      expect(HIGHWAY_PROFILE(x)).toBeGreaterThanOrEqual(74);
      expect(HIGHWAY_PROFILE(x) - girderDepth(x) - (WATER_LEVEL + 1)).toBeGreaterThanOrEqual(70);
    }
    expect(Math.max(...Array.from({ length: 400 }, (_, i) => HIGHWAY_PROFILE(2300 + i)))).toBeCloseTo(CREST, 3);
  });

  it('leaves the mainland and lands on Isla Larga at street level, and clears Cayo Pilar\'s streets under it', () => {
    expect(HIGHWAY_PROFILE(HIGHWAY_WEST)).toBeCloseTo(0.02, 3);
    expect(HIGHWAY_PROFILE(HIGHWAY_EAST)).toBeLessThan(0.1);
    // Over the island's ground (street level) from its west end street to its east one: at least 5.1 m clear (the US interstate standard).
    for (let x = 355; x <= 940; x += 5) expect(HIGHWAY_PROFILE(x) - girderDepth(x)).toBeGreaterThan(5.1);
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
    // The long stretches: past the last ramp each way, out over the high bridge to the island (and back).
    const highway = lanes.filter((l) => l.highway && l.ya === undefined && l.length > 2500);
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

// The user's report (2026-12-05): at the mainland end the median barrier started as an open, blunt box over a hole to
// the sea, and their Cheetah ended up stuck nose-down beside it. Under the 1.2 m gap between the decks there was no
// road (a tumbling car's corner there found the seabed 3 m down, so it tipped in and never settled).
describe('the median\'s ends', () => {
  type Ground = { carGround(x: number, z: number): { y: number } };
  const groundOf = (s: Simulation) => (s as unknown as { physics: Ground }).physics;

  it('has road under every point across both carriageways and the median, end to end', () => {
    const s = new Simulation(CITY);
    const p = groundOf(s);
    const holes: string[] = [];
    for (let x = HIGHWAY_WEST + 0.5; x < HIGHWAY_EAST; x += 4)
      for (let u = -HIGHWAY_WIDTH / 2 + 0.05; u < HIGHWAY_WIDTH / 2; u += 0.3) {
        const y = p.carGround(x, CROSSING_Z + u).y;
        if (y < HIGHWAY_PROFILE(x) - 0.01) holes.push(`${x.toFixed(1)},${u.toFixed(2)}: ${y.toFixed(2)}`);
      }
    s.dispose();
    expect(holes.slice(0, 5)).toEqual([]);
  });

  it('puts a crash cushion the barrier\'s full width in front of both ends, and a car driven at it stops at its nose', () => {
    const hulls = highwayTerminalHulls();
    for (const { x, dir } of MEDIAN_ENDS) {
      const cushion = hulls.find((h) => h.some((v, i) => i % 3 === 0 && Math.abs(v - (x + dir * CUSHION_LENGTH)) < 1e-6))!;
      const zs = cushion.filter((_, i) => i % 3 === 2);
      expect(Math.min(...zs)).toBeCloseTo(CROSSING_Z - MEDIAN_BARRIER_HALF, 6);
      expect(Math.max(...zs)).toBeCloseTo(CROSSING_Z + MEDIAN_BARRIER_HALF, 6);
    }
    // The parapets' sloped ends on Isla Larga.
    expect(hulls.filter((h) => h.some((v, i) => i % 3 === 0 && v > PARAPET_END + 1)).length).toBe(3);
    const run = floorIt(0, CROSSING_Z, -Math.PI / 2, 30 * 6);
    // Half the Cheetah's length short of the nose: it hit the cushion, not the barrier behind it.
    expect(Math.max(...run.map((r) => r.x))).toBeLessThan(HIGHWAY_WEST - CUSHION_LENGTH - 1);
  });

  it('a car tumbling onto the median at the mainland end comes to rest on its wheels or a side, not wedged nose-down', () => {
    const s = new Simulation(CITY);
    const p = groundOf(s);
    // Poses that stuck before the fix: tipped up on its nose or side over the gap, just past the barrier's end.
    const cases: [number, number, number, number, number][] = [[44, 0, 1.57, 0.9, 0], [44, 0, 0.7, 0, 1.2], [44, -1.2, 0.7, 0, 1.2], [44, 0, 0, -0.8, 0.5]];
    for (const [x, dz, yaw, pitch, roll] of cases) {
      const z = CROSSING_Z + dz;
      s.setVehicle({ ...createVehicle(1, x, z, yaw), pitch, roll, vy: 0, pitchRate: pitch * 2, rollRate: roll * 2 });
      // Dropped from a little over the deck (setVehicle sets a car down on the road).
      s.vehicles.get(1)!.y = p.carGround(x, z).y + 1.5;
      for (let i = 0; i < 30 * 12; i++) s.stepUnoccupied(TICK_DT);
      const v = s.vehicles.get(1)!;
      const settled = v.vy === undefined && (!offWheels(v) || (v.pitchRate === 0 && v.rollRate === 0));
      expect(settled, `from ${[x, dz, yaw, pitch, roll]}: pitch ${v.pitch} roll ${v.roll}`).toBe(true);
      expect(v.y).toBeGreaterThan(HIGHWAY_PROFILE(v.x) - 1.5);
    }
    s.dispose();
  }, 60_000);
});

type Solid = ReturnType<typeof highwayStructureColliders>[number];

/** Points through a collider's volume (n per edge, corners included) in world space. */
function pointsIn(c: Solid, n = 2): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  const { x: qx, y: qy, z: qz, w: qw } = c.q;
  const f = (i: number) => (n === 1 ? 0 : (2 * i) / (n - 1) - 1);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const [vx, vy, vz] = [f(i) * c.hx, f(j) * c.hy, f(k) * c.hz];
    // v' = v + w t + q x t, with t = 2 (q x v)
    const [tx, ty, tz] = [2 * (qy * vz - qz * vy), 2 * (qz * vx - qx * vz), 2 * (qx * vy - qy * vx)];
    out.push({ x: c.x + vx + qw * tx + (qy * tz - qz * ty), y: c.y + vy + qw * ty + (qz * tx - qx * tz), z: c.z + vz + qw * tz + (qx * ty - qy * tx) });
  }
  return out;
}

// The user's report (2026-12-05): on the cable-stayed span the pylons' legs came up through the driving lanes. They
// now stand outside the deck, and lean in to meet only well over a truck's roof.
describe('the crossing\'s supports', () => {
  it('keeps every pylon leg, joint and column out of the deck and the space over its lanes', () => {
    const edge = HIGHWAY_WIDTH / 2;
    for (const x of PYLONS) {
      const f = pylonFrame(x);
      const h = HIGHWAY_PROFILE(x);
      const solids = [...f.legs.map(legCollider), ...f.joints.map((b) => ({ x: b.x, y: b.y, z: b.z, hx: b.sx / 2, hy: b.sy / 2, hz: b.sz / 2, q: { x: 0, y: 0, z: 0, w: 1 } }))];
      for (const c of solids) {
        // Inside the deck's plan (barrier to barrier), nothing from the girder's soffit to 6 m over the road.
        for (const p of pointsIn(c, 9)) {
          if (p.y > h - girderDepth(x) && p.y < h + 6) expect(Math.abs(p.z - CROSSING_Z), `pylon ${x} at y ${p.y.toFixed(1)}`).toBeGreaterThan(edge + 1.5);
        }
      }
      // The legs meet over the median, and the column stands on that join, clear above the road.
      expect(f.column.y - f.column.sy / 2).toBeGreaterThan(h + 30);
      expect(f.legs.length).toBe(4);
      expect(PYLON_LEG).toBeGreaterThan(3);
    }
  });

  it('gives every pier and pylon a collider, none of them reaching up into the deck', () => {
    const cs = highwayStructureColliders();
    // Each pylon: cap, column, beam, three joints, four legs.
    expect(cs.length).toBeGreaterThanOrEqual(PYLONS.length * 10 + (PIER_XS.length + ANCHOR_PIERS.length));
    for (const c of cs) {
      for (const p of pointsIn(c)) {
        if (Math.abs(p.z - CROSSING_Z) > HIGHWAY_WIDTH / 2 + 0.5) continue;
        const top = HIGHWAY_PROFILE(p.x) - girderDepth(p.x);
        // Under the median only the column above the join, over the lanes nothing above the soffit.
        if (p.y > top + 0.1) expect(p.y, `collider at ${c.x.toFixed(0)},${c.y.toFixed(0)},${c.z.toFixed(0)}`).toBeGreaterThan(HIGHWAY_PROFILE(c.x) + 30);
      }
    }
  });

  it('stops a ray across the deck at a pylon only at its legs, outside the barriers', () => {
    const s = new Simulation(CITY);
    for (const x of PYLONS) {
      const y = HIGHWAY_PROFILE(x) + 1.5;
      // From the median out each way: the barrier first (1.1 m tall, so aim over it), then the leg, clear of the deck.
      for (const side of [-1, 1]) {
        const hit = s.physics.raycast(x, y + 1, CROSSING_Z, 0, 0, side, 40);
        expect(hit, `pylon ${x} side ${side}`).not.toBeNull();
        expect(hit!.t).toBeGreaterThan(HIGHWAY_WIDTH / 2 + 1.5);
        expect(hit!.t).toBeLessThan(HIGHWAY_WIDTH / 2 + 6);
      }
      // And from the sea, a boat's height: the pile cap.
      expect(s.physics.raycast(x, 0.5, CROSSING_Z + 60, 0, 0, -1, 60)).not.toBeNull();
    }
    // An approach pier's column, from the sea.
    const pier = PIER_XS.find((x) => x > 1500)!;
    expect(s.physics.raycast(pier, 2, CROSSING_Z + 30, 0, 0, -1, 40)).not.toBeNull();
    s.dispose();
  });
});
