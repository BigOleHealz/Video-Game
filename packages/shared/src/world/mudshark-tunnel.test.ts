import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics, PhysicsWorld } from '../physics';
import { Simulation } from '../sim';
import { carSubmerged, createVehicle } from '../vehicle';
import { viaductPose } from '../viaduct';
import { seabedY, WATER_LEVEL } from '../water';
import { onLand, shoreEdges, type BlockLayout } from './block';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { lawnRects } from './ground-zones';
import { palmTrees } from './trees';
import { AIRPORT_ISLAND, AIRPORT_RUNWAY } from './isla-larga';
import {
  hasTunnel, nearTunnelTaper, TUNNEL_BORE_WIDTH, TUNNEL_SPEED, TUNNEL_TAPER, TUNNEL_WALL, TUNNEL_BORE_OFFSET, TUNNEL_BORES, TUNNEL_CURVE, TUNNEL_LENGTH, tunnelRoadHeight, TUNNEL_COVER, TUNNEL_CUTS, TUNNEL_GRADE, TUNNEL_HALF, TUNNEL_HEADROOM, TUNNEL_LOW, TUNNEL_PORTAL_LANDS, TUNNEL_RUN_X, TUNNEL_SHORE_END,
  TUNNEL_SHORE_Z, TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND, tunnelCutAt, tunnelDryAt, tunnelRoadAt, tunnelSeawallGaps, tunnelStatics, tunnelUnder,
} from './mudshark-tunnel';

beforeAll(() => initPhysics());

const WITH_TUNNEL: BlockLayout = CITY;
const lands = WITH_TUNNEL.lands;

describe('the Mudshark Tunnel route', () => {
  it('leaves street 61 at street level and comes up on the airport\'s south shore at street level, each bore one way', () => {
    const out = TUNNEL_TO_AIRPORT.points;
    const back = TUNNEL_TO_MAINLAND.points;
    expect(out[0]!.h).toBeCloseTo(0.02, 6);
    expect(out.at(-1)!.h).toBeCloseTo(0.02, 6);
    // Out from the mainland heading east, in at the shore road heading east too (right-hand traffic: south side out).
    expect(out[0]!.x).toBeLessThan(out[1]!.x);
    expect(out[0]!.z).toBeGreaterThan(61);
    expect(back[0]!.x).toBeGreaterThan(back[1]!.x);
    expect(back.at(-1)!.z).toBeLessThan(61);
    expect(out.at(-1)!.z).toBeGreaterThan(TUNNEL_SHORE_Z);
    expect(out.at(-1)!.x).toBeCloseTo(TUNNEL_SHORE_END, 6);
    expect(onLand(WITH_TUNNEL, out.at(-1)!.x, out.at(-1)!.z)).toBe(true);
  });

  it('climbs and falls at 7 % at most with no step, and is 15 m under the water along the seabed', () => {
    // (The Mudshark Tunnel's own bores: TUNNEL_BORES also holds the apron road's underpass, apron-underpass.test.ts.)
    for (const v of [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND]) {
      let low = Infinity;
      for (let i = 1; i < v.points.length; i++) {
        const [a, b] = [v.points[i - 1]!, v.points[i]!];
        const run = Math.hypot(b.x - a.x, b.z - a.z);
        // 7 % along the centreline; the inside bore of a curve is shorter, so a little steeper there.
        expect(Math.abs(b.h - a.h) / run, `${v.id} at ${i}`).toBeLessThanOrEqual((TUNNEL_GRADE * TUNNEL_CURVE) / (TUNNEL_CURVE - TUNNEL_BORE_OFFSET) + 1e-6);
        expect(run).toBeLessThan(4.5);
        low = Math.min(low, b.h);
      }
      expect(low).toBeCloseTo(TUNNEL_LOW, 6);
    }
    // The two bores stand level across the tunnel.
    for (let d = 0; d < TUNNEL_LENGTH - 1; d += 1) expect(Math.abs(tunnelRoadHeight(d + 1) - tunnelRoadHeight(d))).toBeLessThanOrEqual(TUNNEL_GRADE + 1e-6);
    const n = TUNNEL_TO_AIRPORT.points.length;
    for (let i = 0; i < n; i += 7) expect(TUNNEL_TO_AIRPORT.points[i]!.h).toBeCloseTo(TUNNEL_TO_MAINLAND.points[n - 1 - i]!.h, 9);
  });

  it('goes under its roof 6 m down at each portal, so the open cuts end where the roof starts', () => {
    for (const c of TUNNEL_CUTS) {
      for (const x of [c.west, c.east]) {
        const h = tunnelUnder(x, (c.north + c.south) / 2)!;
        expect(h).toBeDefined();
        // One end of each cut is street level, the other the portal.
        expect(Math.min(Math.abs(h - 0.02), Math.abs(h + TUNNEL_COVER))).toBeLessThan(0.1);
      }
    }
  });

  it('lies on the plateau, its roof under every keel and never far off the seabed, clear of the drop-off', () => {
    for (const v of TUNNEL_BORES) {
      for (const p of v.points) {
        if (onLand(WITH_TUNNEL, p.x, p.z, -TUNNEL_HALF)) continue;
        const roof = p.h + TUNNEL_COVER;
        const bed = seabedY(lands, p.x, p.z);
        expect(roof, `roof at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeLessThan(WATER_LEVEL - 2.9);
        expect(bed, `seabed at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeGreaterThan(-12);
        expect(roof - bed).toBeLessThan(7);
      }
    }
  });

  it('stays under the airport island\'s grass, short of the runway, and clear of the mainland\'s moored cruisers', () => {
    expect(TUNNEL_RUN_X + TUNNEL_HALF).toBeLessThan(AIRPORT_RUNWAY.west + 10);
    expect(TUNNEL_RUN_X - TUNNEL_HALF).toBeGreaterThan(AIRPORT_ISLAND.west);
    expect(TUNNEL_SHORE_Z + TUNNEL_HALF).toBeLessThan(AIRPORT_ISLAND.south);
    expect(CITY.viaducts).toEqual(expect.arrayContaining([...TUNNEL_BORES]));
    for (const l of TUNNEL_PORTAL_LANDS) expect(CITY.lands).toContain(l);
    for (const b of CITY.boats ?? []) {
      for (const l of TUNNEL_PORTAL_LANDS) {
        const dx = Math.max(l.west - b.x, 0, b.x - l.east);
        const dz = Math.max(l.north - b.z, 0, b.z - l.south);
        expect(Math.hypot(dx, dz), `boat at ${b.x}, ${b.z}`).toBeGreaterThan(1);
      }
    }
    // The portal island joins the mainland, so street 61 runs straight onto it.
    expect(onLand(WITH_TUNNEL, 44, 61, 2)).toBe(true);
    expect(hasTunnel(WITH_TUNNEL.lands)).toBe(true);
  });

  it('keeps every lamp, road and building of the city out of its trough and off its mainland end', () => {
    const inside = (x: number, z: number, pad: number) => tunnelUnder(x, z) !== undefined || tunnelUnder(x + pad, z) !== undefined || tunnelUnder(x - pad, z) !== undefined || tunnelUnder(x, z + pad) !== undefined || tunnelUnder(x, z - pad) !== undefined;
    for (const l of CITY.lamps) expect(inside(l.x, l.z, 0.5), `lamp at ${l.x}, ${l.z}`).toBe(false);
    for (const b of CITY.buildings) expect(inside(b.x, b.z, Math.max(b.w, b.d) / 2), b.id).toBe(false);
  });
});

describe('the Mudshark Tunnel in the world', () => {
  it('is dry inside its bores and nowhere else: not over its roof, not in the sea beside it', () => {
    const mid = viaductPose(TUNNEL_TO_AIRPORT, 300);
    expect(tunnelDryAt(mid.x, mid.h + 1, mid.z)).toBe(true);
    expect(tunnelDryAt(mid.x, mid.h + TUNNEL_HEADROOM + 0.5, mid.z)).toBe(false);
    expect(tunnelDryAt(mid.x + 30, mid.h + 1, mid.z)).toBe(false);
    expect(tunnelRoadAt(mid.x, mid.z, mid.h + 0.5)).toBeCloseTo(mid.h, 6);
    expect(tunnelRoadAt(mid.x, mid.z, WATER_LEVEL)).toBeUndefined();
  });

  it('gives a car its road inside, and the ground over the roof to one outside', () => {
    const physics = new PhysicsWorld(WITH_TUNNEL);
    expect(physics.tunnel).toBe(true);
    // Under the airport island's west edge: the road 15 m down, the grass over it.
    const z = 320;
    const x = TUNNEL_RUN_X - 4.6;
    expect(physics.carGround(x, z, -14.9).y).toBeCloseTo(TUNNEL_LOW, 1);
    expect(physics.carGround(x, z, 0).y).toBeCloseTo(0, 6);
    expect(physics.carGround(x, z).y).toBeCloseTo(0, 6);
    // Out in the bay over the tube: the sea, not the road under it.
    expect(physics.carGround(x, 200).y).toBeCloseTo(seabedY(lands, x, 200), 6);
    // In an open cut the road is the ground, even from above.
    const cut = TUNNEL_CUTS[1]!;
    const cx = (cut.west + cut.east) / 2;
    expect(physics.carGround(cx, TUNNEL_SHORE_Z + 4.6, 5).y).toBeCloseTo(tunnelUnder(cx, TUNNEL_SHORE_Z + 4.6)!, 6);
    physics.dispose();
  });

  it('cuts the seawalls only where the tube passes, and keeps them standing over its roof', () => {
    const gaps = tunnelSeawallGaps();
    expect(gaps.length).toBe(2);
    for (const g of gaps) {
      expect(g.to - g.from).toBeGreaterThan(2 * TUNNEL_HALF - 0.5);
      expect(g.to - g.from).toBeLessThan(3 * TUNNEL_HALF);
      expect(g.top).toBeLessThan(WATER_LEVEL - 2.9);
      expect(shoreEdges(lands).some((e) => e.axis === 'x' && Math.abs(e.at - g.at) < 1e-6 && e.from <= g.from && e.to >= g.to)).toBe(true);
    }
    expect(tunnelStatics().length).toBeGreaterThan(40);
  });

  it('lets a walker stand on its road deep under the water, held in by its walls and roof', () => {
    const physics = new PhysicsWorld(WITH_TUNNEL);
    const p = viaductPose(TUNNEL_TO_AIRPORT, 300);
    physics.addCharacter(1, p.x, p.h + 0.05, p.z);
    expect(physics.floorAt(p.x, p.z, p.h + 0.05)).toBeCloseTo(p.h, 1);
    expect(physics.groundBelow(1, 2)).not.toBeNull();
    // Walk sideways (east, across the run): the wall stops them inside the tunnel.
    let at = { x: p.x, y: p.h, z: p.z };
    for (let i = 0; i < 80; i++) at = physics.moveCharacter(1, 0.1, 0);
    expect(at.x).toBeLessThan(TUNNEL_RUN_X + TUNNEL_HALF);
    expect(at.y).toBeLessThan(p.h + 1.5);
    physics.removeCharacter(1);
    // From above, a body falling onto the tube lands on its roof.
    physics.addCharacter(2, p.x, -2, p.z);
    expect(-2 - physics.groundBelow(2, 20)!).toBeCloseTo(p.h + TUNNEL_COVER, 0);
    physics.dispose();
  });
});

describe('driving the Mudshark Tunnel', () => {
  /** Drives a bore from end to end, steering for a point ahead on its line, and records the car each tick. */
  function drive(v: typeof TUNNEL_TO_AIRPORT, throttle: number) {
    const s = new Simulation(WITH_TUNNEL);
    const start = viaductPose(v, 4);
    const yaw = Math.atan2(-start.dx, -start.dz);
    s.setVehicle({ ...createVehicle(1, start.x, start.z, yaw), y: start.h, driver: 1 });
    s.setPlayer(1, { x: start.x, y: start.h, z: start.z, vx: 0, vz: 0, yaw, vehicle: 1 });
    const end = v.s.at(-1)!;
    const run: { x: number; y: number; z: number; along: number; road: number; dry: boolean }[] = [];
    let along = 4;
    for (let i = 0; i < 30 * 120 && along < end - 6; i++) {
      const car = s.vehicles.get(1)!;
      // Where the car is along the bore: the nearest point.
      let best = Infinity;
      for (let k = 0; k < v.points.length; k++) {
        const d = Math.hypot(v.points[k]!.x - car.x, v.points[k]!.z - car.z);
        if (d < best) {
          best = d;
          along = v.s[k]!;
        }
      }
      const aim = viaductPose(v, Math.min(end, along + 14));
      const want = Math.atan2(-(aim.x - car.x), -(aim.z - car.z));
      let turn = want - car.yaw;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      s.applyInput(1, { seq: i + 1, moveX: Math.max(-1, Math.min(1, -turn * 3)), moveZ: -throttle, yaw: car.yaw, buttons: 0 }, TICK_DT);
      const c = s.vehicles.get(1)!;
      run.push({ x: c.x, y: c.y, z: c.z, along, road: viaductPose(v, along).h, dry: !carSubmerged(c) });
    }
    const player = s.players.get(1)!;
    s.dispose();
    return { run, along, end, inCar: player.vehicle === 1 };
  }

  for (const v of [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND]) {
    it(`drives the ${v.id} bore end to end on its road, dry the whole way, with the driver still at the wheel`, () => {
      const { run, along, end, inCar } = drive(v, 0.6);
      expect(along).toBeGreaterThan(end - 20);
      expect(inCar).toBe(true);
      for (const r of run) {
        expect(Math.abs(r.y - r.road), `at ${r.along.toFixed(0)} m`).toBeLessThan(0.6);
        expect(r.dry).toBe(true);
      }
    });
  }
});

describe('the Mudshark Tunnel\'s joints and ends', () => {
  /** A bore's right at point k, mitred between its two segments (as tunnel-view.ts draws the road). */
  const mitre = (v: typeof TUNNEL_TO_AIRPORT, k: number): [number, number] => {
    const seg = (j: number): [number, number] => {
      const [a, b] = [v.points[j]!, v.points[j + 1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      return [-(b.z - a.z) / len, (b.x - a.x) / len];
    };
    const last = v.points.length - 2;
    const [r0, r1] = [seg(Math.max(0, Math.min(last, k - 1))), seg(Math.max(0, Math.min(last, k)))];
    const m = Math.hypot(r0[0] + r1[0], r0[1] + r1[1]);
    const cos = ((r0[0] + r1[0]) * r1[0] + (r0[1] + r1[1]) * r1[1]) / m;
    return [(r0[0] + r1[0]) / m / cos, (r0[1] + r1[1]) / m / cos];
  };
  const inside = (b: ReturnType<typeof tunnelStatics>[number], x: number, y: number, z: number): boolean => {
    // Into the box's frame: the inverse of its turn applied to the offset from its centre.
    const [qx, qy, qz, qw] = [-b.q.x, -b.q.y, -b.q.z, b.q.w];
    const [vx, vy, vz] = [x - b.x, y - b.y, z - b.z];
    const [tx, ty, tz] = [2 * (qy * vz - qz * vy), 2 * (qz * vx - qx * vz), 2 * (qx * vy - qy * vx)];
    const [lx, ly, lz] = [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
    return Math.abs(lx) <= b.hx + 1e-6 && Math.abs(ly) <= b.hy + 1e-6 && Math.abs(lz) <= b.hz + 1e-6;
  };

  // Regression: round the curves the wall, median and roof pieces met at a wedge open on the outside of the bend, and
  // the sea (and the seabed) showed through the slits.
  it('closes every joint of its walls, median and roof round the curves, out to their outer faces', () => {
    const boxes = tunnelStatics();
    for (const v of [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND]) {
      for (let k = 1; k + 1 < v.points.length; k++) {
        const p = v.points[k]!;
        if (tunnelCutAt(p.x, p.z) >= 0 || p.h > -1) continue;
        const [rx, rz] = mitre(v, k);
        // Just inside each piece's far face: the outer wall's outside, the median's middle, the roof over the centreline.
        const probes: [number, number][] = [
          [TUNNEL_BORE_WIDTH / 2 + TUNNEL_WALL - 0.05, TUNNEL_HEADROOM / 2],
          [-TUNNEL_BORE_OFFSET + 0.05, TUNNEL_HEADROOM / 2],
          [-TUNNEL_BORE_OFFSET + 0.05, TUNNEL_HEADROOM + 0.5],
          [TUNNEL_BORE_WIDTH / 2 + TUNNEL_WALL - 0.05, TUNNEL_HEADROOM + 0.5],
        ];
        for (const [l, up] of probes) {
          const [x, y, z] = [p.x + rx * l, p.h + up, p.z + rz * l];
          expect(boxes.some((b) => inside(b, x, y, z)), `${v.id} point ${k}, ${l.toFixed(2)} across, ${up} up`).toBe(true);
        }
      }
    }
  });

  // Regression: the street ran into a sidewalk and a strip of lawn before the mouth, and the bores came up onto the
  // airport's kerb road half off it, into the kerb's lamp posts and palms.
  it('leaves no lawn across its mouth, and no lamp or palm by the tapers onto the airport\'s kerb road', () => {
    for (const [x0, z0, x1, z1] of lawnRects(CITY_WITH_BASE)) {
      for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) expect(tunnelUnder(x, z), `lawn at ${x}, ${z}`).toBeUndefined();
    }
    for (const l of CITY_WITH_BASE.lamps) expect(nearTunnelTaper(l.x, l.z), `lamp at ${l.x}, ${l.z}`).toBe(false);
    for (const p of palmTrees(CITY_WITH_BASE)) expect(nearTunnelTaper(p.x, p.z), `palm at ${p.x}, ${p.z}`).toBe(false);
    // The tapers run from the bores' outer edges at the cut's end into the kerb road's edges.
    expect(nearTunnelTaper(TUNNEL_SHORE_END + 1, TUNNEL_SHORE_Z + TUNNEL_BORE_OFFSET + TUNNEL_BORE_WIDTH / 2 - 0.5)).toBe(true);
    expect(nearTunnelTaper(TUNNEL_SHORE_END + TUNNEL_TAPER + 1, TUNNEL_SHORE_Z + 5.5)).toBe(false);
  });

  /**
   * Drives from street 61's eastbound lane west of avenue 32, through the bore and out along the middle of it for a few
   * metres past the cut, down the taper into the kerb road's lane, and on (or the same way back), at the tunnel's speed.
   */
  function drive(out: boolean) {
    const v = out ? TUNNEL_TO_AIRPORT : TUNNEL_TO_MAINLAND;
    const path: { x: number; z: number }[] = [];
    if (out) {
      for (let x = -20; x < 28; x += 4) path.push({ x, z: 63.5 });
      path.push(...v.points, { x: TUNNEL_SHORE_END + 8, z: v.points.at(-1)!.z }, { x: TUNNEL_SHORE_END + 16, z: v.points.at(-1)!.z });
      for (let x = TUNNEL_SHORE_END + TUNNEL_TAPER; x < TUNNEL_SHORE_END + 150; x += 4) path.push({ x, z: TUNNEL_SHORE_Z + 2.5 });
    } else {
      for (let x = TUNNEL_SHORE_END + 120; x > TUNNEL_SHORE_END + 10; x -= 4) path.push({ x, z: TUNNEL_SHORE_Z - 2.5 });
      path.push(...v.points);
      for (let x = 24; x > -40; x -= 4) path.push({ x, z: 58.5 });
    }
    const s = new Simulation(CITY_WITH_BASE);
    const [a, b] = [path[0]!, path[1]!];
    const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    s.setVehicle({ ...createVehicle(1, a.x, a.z, yaw), y: 0.02, driver: 1 });
    s.setPlayer(1, { x: a.x, y: 0.02, z: a.z, vx: 0, vz: 0, yaw, vehicle: 1 });
    let k = 0;
    let prev = { ...s.vehicles.get(1)! };
    const knocks: string[] = [];
    for (let i = 0; i < 30 * 120 && k < path.length - 3; i++) {
      const car = s.vehicles.get(1)!;
      while (k < path.length - 1 && Math.hypot(path[k]!.x - car.x, path[k]!.z - car.z) < 8) k++;
      const aim = path[Math.min(path.length - 1, k + 1)]!;
      let turn = Math.atan2(-(aim.x - car.x), -(aim.z - car.z)) - car.yaw;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      const moveZ = car.speed < TUNNEL_SPEED ? -1 : car.speed > TUNNEL_SPEED + 2 ? 0.5 : 0;
      s.applyInput(1, { seq: i + 1, moveX: Math.max(-1, Math.min(1, -turn * 3)), moveZ, yaw: car.yaw, buttons: 0 }, TICK_DT);
      const c = s.vehicles.get(1)!;
      const at = `${c.x.toFixed(1)}, ${c.y.toFixed(2)}, ${c.z.toFixed(1)}`;
      // A knock against anything (a wall, a kerb's lamp) takes speed in one tick; a step in the road jolts it up or down.
      if (c.speed - prev.speed < -1.5) knocks.push(`lost ${(prev.speed - c.speed).toFixed(1)} m/s at ${at}`);
      if (Math.abs(c.y - prev.y) > 0.25) knocks.push(`jolted ${(c.y - prev.y).toFixed(2)} m at ${at}`);
      if (Math.abs(c.pitchRate) > 1.5 || Math.abs(c.rollRate) > 1.5) knocks.push(`pitched or rolled at ${at}`);
      if (carSubmerged(c)) knocks.push(`under water at ${at}`);
      prev = { ...c };
    }
    const end = { ...s.vehicles.get(1)! };
    const inCar = s.players.get(1)!.vehicle === 1;
    s.dispose();
    return { reached: k >= path.length - 3, end, knocks, inCar };
  }

  for (const out of [true, false]) {
    it(`drives ${out ? 'from street 61 to the airport\'s kerb road' : 'from the airport\'s kerb road to street 61'} at its speed without a knock or a jolt`, () => {
      const { reached, end, knocks, inCar } = drive(out);
      expect(knocks).toEqual([]);
      expect(inCar).toBe(true);
      expect(reached, `stopped at ${end.x.toFixed(1)}, ${end.z.toFixed(1)}`).toBe(true);
    }, 60_000);
  }
});
