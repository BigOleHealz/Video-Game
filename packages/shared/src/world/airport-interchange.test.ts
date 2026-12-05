import { describe, expect, it } from 'vitest';
import { ViaductIndex, viaductPose, type Viaduct } from '../viaduct';
import { WATER_LEVEL } from '../water';
import { AIRPORT_RAMPS, AIRPORT_RAMP_VIADUCTS, LOOP, SPUR_LEVEL, SPUR_NB_X, SPUR_SB_X } from './airport-interchange';
import { insideLand } from './block';
import { CITY } from './city';
import { HIGHWAY_PROFILE, HIGHWAY_VIADUCTS, RAMP_JOINS, WB_Z, EB_Z } from './isla-highway';
import { AIRPORT_LANDING, AIRPORT_BRIDGE, AIRPORT_ISLAND } from './isla-larga';
import { buildLanes, routableLanes, type Lane } from './lanes';

const ALL: readonly Viaduct[] = [...HIGHWAY_VIADUCTS, ...AIRPORT_RAMP_VIADUCTS];
/** Clear height under a road over another (m): 16 ft, the usual minimum over a highway. */
const CLEARANCE = 4.9;

describe('the airport interchange', () => {
  it('is in the world: its ramps are viaducts for the cars and ramps for the traffic', () => {
    for (const v of AIRPORT_RAMP_VIADUCTS) expect(CITY.viaducts).toContain(v);
    expect(CITY.ramps?.length).toBe(4);
  });

  it('climbs no ramp steeper than 6 %, with no step anywhere along it', () => {
    for (const v of AIRPORT_RAMP_VIADUCTS) {
      for (let i = 1; i < v.points.length; i++) {
        const grade = Math.abs(v.points[i]!.h - v.points[i - 1]!.h) / (v.s[i]! - v.s[i - 1]!);
        expect(grade, `${v.id} at ${v.s[i]!.toFixed(0)} m`).toBeLessThanOrEqual(0.06);
      }
    }
  });

  it('meets the highway at its own height where it runs beside it, and the landing at street level', () => {
    for (const v of AIRPORT_RAMP_VIADUCTS) {
      for (const p of [v.points[0]!, v.points.at(-1)!]) {
        if (insideLand(AIRPORT_LANDING, p.x, p.z)) expect(p.h).toBeCloseTo(0.02, 2);
        else expect(Math.abs(p.h - HIGHWAY_PROFILE(p.x)), `${v.id} at x ${p.x.toFixed(0)}`).toBeLessThan(0.05);
      }
    }
    // Along each join, the ramp's road and the carriageway's agree across the open edge.
    const joins = [
      { v: 'ramp-eb-airport', ...RAMP_JOINS.ebExit },
      { v: 'ramp-airport-eb', ...RAMP_JOINS.ebEntry },
      { v: 'ramp-wb-airport', ...RAMP_JOINS.wbExit },
      { v: 'ramp-airport-wb', ...RAMP_JOINS.wbEntry },
    ];
    for (const j of joins) {
      const v = AIRPORT_RAMP_VIADUCTS.find((r) => r.id === j.v)!;
      for (const p of v.points.filter((q) => q.x > j.from + 2 && q.x < j.to - 2 && Math.abs(Math.abs(q.z - (EB_Z + WB_Z) / 2) - 18.6) < 0.5)) {
        expect(Math.abs(p.h - HIGHWAY_PROFILE(p.x)), `${j.v} at x ${p.x.toFixed(0)}`).toBeLessThan(0.15);
      }
    }
  });

  it('passes every road over another with a full 16 ft under its girder, and never meets one at a slightly different height', () => {
    const idx = new ViaductIndex(ALL);
    let crossings = 0;
    ALL.forEach((v, vi) => {
      for (let s = 0; s <= v.s.at(-1)!; s += 2) {
        const p = viaductPose(v, s);
        for (const o of idx.surfacesAt(p.x, p.z)) {
          if (o.viaduct === vi) continue;
          const dh = o.h - p.h;
          // Side by side at one height (a join) is fine; anything else is one over the other.
          if (Math.abs(dh) < 0.3) continue;
          const upper = dh > 0 ? ALL[o.viaduct]! : v;
          expect(Math.abs(dh) - upper.depth, `${v.id} at ${s} m under/over ${ALL[o.viaduct]!.id}`).toBeGreaterThanOrEqual(CLEARANCE);
          crossings++;
        }
      }
    });
    // The spur's two carriageways under the highway and under the loop's way in.
    expect(crossings).toBeGreaterThan(0);
  });

  it('takes the spur under the highway at +6 m', () => {
    const idx = new ViaductIndex(ALL);
    for (const x of [SPUR_SB_X, SPUR_NB_X]) {
      const s = idx.surfaceAt(x, -9, SPUR_LEVEL + 0.2)!;
      expect(s.h).toBeCloseTo(SPUR_LEVEL, 1);
      expect(AIRPORT_RAMP_VIADUCTS[s.viaduct - HIGHWAY_VIADUCTS.length]).toBeDefined();
      // And from up on the highway the highway stays under the wheels.
      expect(idx.surfaceAt(x, EB_Z, HIGHWAY_PROFILE(x))!.h).toBeCloseTo(HIGHWAY_PROFILE(x), 1);
    }
  });

  it('keeps a car on its own ramp the whole way: no jump to another level and nothing under a wheel missing', () => {
    const idx = new ViaductIndex(ALL);
    for (const v of AIRPORT_RAMP_VIADUCTS) {
      let h = v.points[0]!.h;
      for (let s = 0; s <= v.s.at(-1)!; s += 1) {
        const p = viaductPose(v, s);
        // A metre either side of the centreline, as the wheels are.
        for (const off of [-1, 1]) {
          const q = viaductPose(v, s, off);
          const g = idx.surfaceAt(q.x, q.z, h + 0.2);
          expect(g, `${v.id} at ${s} m`).toBeDefined();
          expect(Math.abs(g!.h - p.h), `${v.id} at ${s} m`).toBeLessThan(0.3);
        }
        h = p.h;
      }
    }
  });

  it('stands clear of every land but the landing, and of the water at every pier', () => {
    const lands = CITY.lands.filter((l) => l !== AIRPORT_LANDING && l !== AIRPORT_BRIDGE && l !== AIRPORT_ISLAND);
    for (const v of AIRPORT_RAMP_VIADUCTS) {
      for (const p of v.points) {
        for (const l of lands) expect(insideLand(l, p.x, p.z), `${v.id} over ${l.name}`).toBe(false);
        expect(p.h).toBeGreaterThan(WATER_LEVEL);
      }
    }
  });

  it('turns the loop at 60 m round its centre', () => {
    const v = AIRPORT_RAMP_VIADUCTS.find((r) => r.id === 'ramp-wb-airport')!;
    const onLoop = v.points.filter((p) => Math.abs(Math.hypot(p.x - LOOP.x, p.z - LOOP.z) - LOOP.radius) < 0.01);
    expect(onLoop.length * 4).toBeGreaterThan(260);
  });
});

describe('traffic through the interchange', () => {
  const lanes = buildLanes(CITY);
  const routable = routableLanes(lanes);
  /** Every lane reachable from a lane. */
  const reach = (from: Lane): Set<number> => {
    const seen = new Set([from.id]);
    const todo = [from];
    while (todo.length) for (const t of todo.pop()!.turns) if (!seen.has(t.to)) {
        seen.add(t.to);
        todo.push(lanes[t.to]!);
      }
    return seen;
  };
  const highwayLane = (eastbound: boolean, x: number) => lanes.find((l) => l.highway && l.ya === undefined && Math.sign(l.dx) === (eastbound ? 1 : -1) && Math.abs(l.az - (-9 + (eastbound ? 7.275 : -7.275))) < 0.01 && Math.min(l.ax, l.bx) < x && Math.max(l.ax, l.bx) > x)!;
  const islandLane = (north: boolean) => lanes.find((l) => l.ya === undefined && Math.abs(l.ax - (680 + (north ? 2.5 : -2.5))) < 0.01 && l.dz === (north ? -1 : 1) && Math.min(l.az, l.bz) < 130)!;

  it('drives all four movements, and every ramp lane is one traffic keeps driving from', () => {
    for (const l of lanes.filter((q) => q.ya !== undefined)) {
      expect(routable[l.id]).toBe(true);
      expect(l.free).toBe(true);
      expect(l.highway).toBe(true);
    }
    const south = islandLane(false);
    const north = islandLane(true);
    expect(south && north).toBeTruthy();
    expect(reach(highwayLane(true, 200)).has(south.id), 'eastbound to the airport').toBe(true);
    expect(reach(highwayLane(false, 1500)).has(south.id), 'westbound to the airport').toBe(true);
    expect(reach(north).has(highwayLane(true, 2000).id), 'the airport to eastbound').toBe(true);
    expect(reach(north).has(highwayLane(false, 200).id), 'the airport to westbound').toBe(true);
  });

  it('keeps the airport island off the city streets: its roads carry only the highway\'s traffic', () => {
    for (const l of lanes.filter((q) => insideLand(AIRPORT_ISLAND, (q.ax + q.bx) / 2, (q.az + q.bz) / 2))) expect(l.highway).toBe(true);
  });

  it('takes the loop at about 30 mph, braked for in time', () => {
    const onCircle = (x: number, z: number) => Math.abs(Math.hypot(x - LOOP.x, z - LOOP.z) - LOOP.radius) < 0.5;
    const loop = lanes.filter((l) => l.ya !== undefined && onCircle(l.ax, l.az) && onCircle(l.bx, l.bz) && Math.hypot((l.ax + l.bx) / 2 - LOOP.x, (l.az + l.bz) / 2 - LOOP.z) < LOOP.radius - 0.15);
    expect(loop.length).toBeGreaterThan(10);
    // The pieces at either end take in some of the straight beside them.
    for (const l of loop) expect(l.speed!).toBeLessThan(16);
    expect(loop.filter((l) => l.speed! < 14).length / loop.length).toBeGreaterThan(0.8);
    for (const l of lanes.filter((q) => q.ya !== undefined)) {
      for (const t of l.turns) {
        const next = lanes[t.to]!;
        // Never more than a calm 2 m/s² of braking over a piece to make the next one's speed.
        if (next.speed! < l.speed!) expect(l.speed! ** 2 - next.speed! ** 2).toBeLessThanOrEqual(2 * 2 * l.length + 1e-6);
      }
    }
  });

  it('has a ramp\'s ends joined to its roads by short, gentle joins', () => {
    const joins = lanes.flatMap((l) => l.turns.map((t) => ({ l, t, to: lanes[t.to]! }))).filter(({ l, to }) => (l.ya === undefined) !== (to.ya === undefined));
    expect(joins.length).toBe(2 * AIRPORT_RAMPS.length);
    for (const { t } of joins) {
      expect(t.kind).toBe('straight');
      expect(t.length).toBeLessThan(45);
    }
  });
});
