import { describe, expect, it } from 'vitest';
import { hasBarrier, ViaductIndex, viaductPose, type Viaduct } from '../viaduct';
import { WATER_LEVEL } from '../water';
import { INTERCHANGE_RAMPS, INTERCHANGE_RAMP_VIADUCTS, AUX_OFFSET, BARRIER_NOSES, HIGHWAY_EB, HIGHWAY_VIADUCTS, HIGHWAY_WB, PILAR_RAMP_ROADS, RAMP_JOINS, RAMP_JUNCTIONS, RAMP_NORTH_Z, RAMP_SOUTH_Z, SLIP_SPEED, SLIP_WIDTH } from './airport-interchange';
import { insideLand } from './block';
import { CITY } from './city';
import { tunnelUnder } from './mudshark-tunnel';
import { HIGHWAY_PROFILE, EB_Z } from './isla-highway';
import { AIRPORT_ISLAND } from './isla-larga';
import { CAYO_PILAR, CAYO_PILAR_ROADS, PILAR_END_EAST, PILAR_END_WEST, PILAR_MIDDLE } from './cayo-pilar';
import { buildLanes, routableLanes, type Lane } from './lanes';

const ALL: readonly Viaduct[] = [...HIGHWAY_VIADUCTS, ...INTERCHANGE_RAMP_VIADUCTS];
/** Clear height under a road over another (m): 16 ft, the usual minimum over a highway. */
const CLEARANCE = 4.9;

describe('the Cayo Pilar diamond', () => {
  it('is in the world: its ramps are viaducts for the cars and ramps for the traffic', () => {
    for (const v of INTERCHANGE_RAMP_VIADUCTS) expect(CITY.viaducts).toContain(v);
    // (The Mudshark Tunnel's two bores are ramps for the traffic too: mudshark-tunnel.ts.)
    expect(CITY.ramps?.filter((r) => !r.viaduct.tunnel).length).toBe(4);
  });

  it('climbs no ramp steeper than 6 %, with no step anywhere along it', () => {
    for (const v of INTERCHANGE_RAMP_VIADUCTS) {
      for (let i = 1; i < v.points.length; i++) {
        const grade = Math.abs(v.points[i]!.h - v.points[i - 1]!.h) / (v.s[i]! - v.s[i - 1]!);
        expect(grade, `${v.id} at ${v.s[i]!.toFixed(0)} m`).toBeLessThanOrEqual(0.06);
      }
    }
  });

  it('meets the highway at its own height where it runs beside it, and its ramp street at street level', () => {
    for (const v of INTERCHANGE_RAMP_VIADUCTS) {
      for (const p of [v.points[0]!, v.points.at(-1)!]) {
        if (insideLand(CAYO_PILAR, p.x, p.z)) {
          expect(p.h).toBeCloseTo(0.02, 2);
          // On the end of a ramp street, in line with the lane it runs on in.
          expect(PILAR_RAMP_ROADS.some((r) => (r.from === p.x || r.to === p.x) && Math.abs(r.at + (p.z > r.at ? 2.5 : -2.5) - p.z) < 0.01), `${v.id} foot`).toBe(true);
        } else expect(Math.abs(p.h - HIGHWAY_PROFILE(p.x)), `${v.id} at x ${p.x.toFixed(0)}`).toBeLessThan(0.05);
      }
    }
    // Along each join, the ramp's road is the carriageway's: one surface across the open edge, tip to nose.
    for (const j of RAMP_JUNCTIONS) {
      const v = INTERCHANGE_RAMP_VIADUCTS.find((r) => r.id === j.ramp)!;
      const [a, b] = [Math.min(j.tipS, j.noseS), Math.max(j.tipS, j.noseS)];
      for (let d = a; d <= b; d += 2) {
        for (const off of [-3.7, 0, 3.7]) {
          const p = viaductPose(v, d, off);
          expect(Math.abs(p.h - HIGHWAY_PROFILE(p.x)), `${j.ramp} at ${d.toFixed(0)} m`).toBeLessThan(0.03);
        }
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
    // A diamond's ramps run beside the deck: none crosses another road on structure.
    expect(crossings).toBe(0);
  });

  it('gives every Cayo Pilar street that passes under the deck or a ramp a full 16 ft under its girder', () => {
    const idx = new ViaductIndex(ALL);
    let checked = 0;
    for (const r of CAYO_PILAR_ROADS.filter((q) => q.underpass)) {
      for (let z = r.from; z <= r.to; z += 1) {
        for (const x of [r.at - r.width / 2, r.at, r.at + r.width / 2]) {
          for (const o of idx.surfacesAt(x, z)) {
            expect(o.h - ALL[o.viaduct]!.depth, `${ALL[o.viaduct]!.id} over x ${x}, z ${z}`).toBeGreaterThanOrEqual(CLEARANCE);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect([PILAR_END_WEST, PILAR_MIDDLE, PILAR_END_EAST].every((x) => CAYO_PILAR_ROADS.some((r) => r.underpass && r.at === x))).toBe(true);
    void HIGHWAY_VIADUCTS;
    void EB_Z;
  });

  it('keeps a car on its own ramp the whole way: no jump to another level and nothing under a wheel missing', () => {
    const idx = new ViaductIndex(ALL);
    for (const v of INTERCHANGE_RAMP_VIADUCTS) {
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

  it('stands clear of every land but Cayo Pilar, and of the water at every pier', () => {
    const lands = CITY.lands.filter((l) => l !== CAYO_PILAR);
    for (const v of INTERCHANGE_RAMP_VIADUCTS) {
      for (const p of v.points) {
        for (const l of lands) expect(insideLand(l, p.x, p.z), `${v.id} over ${l.name}`).toBe(false);
        expect(p.h).toBeGreaterThan(WATER_LEVEL);
      }
    }
  });

  it('runs each ramp straight beside the deck, a metre off its edge, down to the ground either side of the middle avenue', () => {
    for (const v of INTERCHANGE_RAMP_VIADUCTS) {
      const foot = v.points[0]!.h < 1 ? v.points[0]! : v.points.at(-1)!;
      expect([PILAR_MIDDLE - 30, PILAR_MIDDLE + 30]).toContain(foot.x);
      const line = foot.z > -9 ? RAMP_SOUTH_Z : RAMP_NORTH_Z;
      // The last 150 m to the foot lie on that line.
      for (const p of v.points.filter((q) => Math.abs(q.x - foot.x) < 150)) expect(p.z, v.id).toBeCloseTo(line, 3);
    }
  });
});

// The user's screenshot (2026-12-05): the exits were flat slabs that started beside the highway with open water
// between, barriers that just stopped, no taper, no gore. Each junction is now a taper, an auxiliary lane, a painted
// gore and a nose where the two decks part, the ramp's deck over the carriageway's shoulder the whole way.
describe('where the ramps meet the highway', () => {
  const index = new ViaductIndex(ALL);
  const carriageway = (j: (typeof RAMP_JUNCTIONS)[number]) => (j.carriageway === HIGHWAY_EB.id ? HIGHWAY_EB : HIGHWAY_WB);

  it('runs tip, taper, gore, nose along an exit and nose, gore, taper, tip along an entry, with a real taper and gore', () => {
    expect(RAMP_JUNCTIONS.length).toBe(4);
    for (const j of RAMP_JUNCTIONS) {
      const order = j.kind === 'exit' ? [j.tipS, j.taperS, j.goreS, j.noseS] : [j.noseS, j.goreS, j.taperS, j.tipS];
      for (let i = 1; i < order.length; i++) expect(order[i]!, j.ramp).toBeGreaterThan(order[i - 1]!);
      expect(Math.abs(j.taperS - j.tipS), `${j.ramp} taper`).toBeGreaterThan(60);
      expect(Math.abs(j.noseS - j.goreS), `${j.ramp} gore`).toBeGreaterThan(30);
    }
  });

  it('runs the auxiliary lane right beside the through lane, and leaves no hole anywhere from the median to the ramp\'s barrier', () => {
    for (const j of RAMP_JUNCTIONS) {
      const v = INTERCHANGE_RAMP_VIADUCTS.find((r) => r.id === j.ramp)!;
      const aux = viaductPose(v, (j.taperS + j.goreS) / 2);
      expect((aux.z - j.throughZ) * j.out, j.ramp).toBeCloseTo(AUX_OFFSET, 1);
      const c = carriageway(j);
      const centre = c.points[0]!.z;
      const [a, b] = [Math.min(j.tipS, j.noseS), Math.max(j.tipS, j.noseS)];
      for (let d = a + 0.5; d < b; d += 3) {
        const p = viaductPose(v, d);
        // Across from the carriageway's middle out to just inside the ramp's outer edge.
        const reach = (p.z - centre) * j.out + SLIP_WIDTH / 2 - 0.3;
        for (let u = 0; u <= reach; u += 0.5) {
          const z = centre + j.out * u;
          const s = index.surfaceAt(p.x, z, p.h + 0.5);
          expect(s, `${j.ramp} at ${d.toFixed(0)} m, ${u} m out`).toBeDefined();
          expect(Math.abs(s!.h - p.h), `${j.ramp} at ${d.toFixed(0)} m, ${u} m out`).toBeLessThan(0.05);
        }
      }
    }
  });

  it('opens the carriageway from the tip to the nose only, and closes both barriers at the nose', () => {
    for (const j of RAMP_JUNCTIONS) {
      const c = carriageway(j);
      const side = j.out;
      const x0 = c.points[0]!.x;
      const [from, to] = [Math.min(j.tipX, j.noseX), Math.max(j.tipX, j.noseX)];
      expect(hasBarrier(c, side, from - x0 + 1)).toBe(false);
      expect(hasBarrier(c, side, to - x0 - 1)).toBe(false);
      expect(hasBarrier(c, side, j.kind === 'exit' === (c === HIGHWAY_EB) ? to - x0 + 1 : from - x0 - 1), `${j.ramp}: carriageway barrier past the nose`).toBe(true);
      const v = INTERCHANGE_RAMP_VIADUCTS.find((r) => r.id === j.ramp)!;
      const past = j.kind === 'exit' ? j.noseS + 1 : j.noseS - 1;
      expect(hasBarrier(v, -1, past), `${j.ramp}: ramp barrier past the nose`).toBe(true);
      expect(hasBarrier(v, -1, (j.tipS + j.noseS) / 2)).toBe(false);
      // The outer barrier is unbroken from the tip on.
      for (let d = Math.min(j.tipS, j.noseS); d < Math.max(j.tipS, j.noseS); d += 5) expect(hasBarrier(v, 1, d), `${j.ramp} outer at ${d}`).toBe(true);
    }
    // The west tips stand out over the water, past the mainland's level mouth (x 43..83).
    expect(Math.min(RAMP_JOINS.ebExit.from, RAMP_JOINS.wbEntry.from)).toBeGreaterThan(150);
  });

  it('leaves the highway at its grade: no kink in the road where the ramp parts at the nose', () => {
    for (const j of RAMP_JUNCTIONS) {
      const v = INTERCHANGE_RAMP_VIADUCTS.find((r) => r.id === j.ramp)!;
      // The grades of the 4 m segments either side (on a 640 m vertical curve they differ by 0.006; a kink, by 0.05+).
      const g = (d: number) => (viaductPose(v, d + 0.5).h - viaductPose(v, d - 0.5).h);
      expect(Math.abs(g(j.noseS + 3) - g(j.noseS - 3)), j.ramp).toBeLessThan(0.012);
    }
  });

  it('puts a crash cushion in front of every nose traffic can drive at, and none where it only runs past', () => {
    const exits = RAMP_JUNCTIONS.filter((j) => j.kind === 'exit');
    for (const j of exits) {
      const n = BARRIER_NOSES.find((b) => b.owner === j.ramp)!;
      expect(n.cushion).toBe(true);
      expect(n.z).toBeCloseTo(j.edgeZ, 3);
      // Faces back up the highway, towards the traffic.
      expect(Math.sign(n.dx)).toBe(j.carriageway === HIGHWAY_EB.id ? -1 : 1);
    }
    for (const j of RAMP_JUNCTIONS.filter((q) => q.kind === 'entry')) expect(BARRIER_NOSES.find((b) => b.owner === j.ramp)!.cushion).toBe(false);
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
  /** The airport spur's lanes, south over the drawbridge or north off it. */
  const islandLane = (north: boolean) => lanes.find((l) => l.ya === undefined && Math.abs(l.ax - (680 + (north ? 2.5 : -2.5))) < 0.01 && l.dz === (north ? -1 : 1) && Math.min(l.az, l.bz) > 130 && Math.min(l.az, l.bz) < 200)!;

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
    expect(reach(north).has(highwayLane(false, 120).id), 'the airport to westbound').toBe(true);
  });

  it('keeps the airport island off the city streets: its roads carry only the highway\'s traffic', () => {
    for (const l of lanes.filter((q) => insideLand(AIRPORT_ISLAND, (q.ax + q.bx) / 2, (q.az + q.bz) / 2))) expect(l.highway).toBe(true);
  });

  it('drives the ramps no faster than a ramp is signed, braked for in time', () => {
    for (const l of lanes.filter((q) => q.ya !== undefined && tunnelUnder(q.ax, q.az) === undefined)) expect(l.speed!).toBeLessThanOrEqual(SLIP_SPEED + 1e-6);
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
    // (Not the Mudshark Tunnel's: its bores are ramps for the traffic too, joined to street 61 and the kerb road.)
    const ours = joins.filter(({ l, to }) => tunnelUnder(l.ax, l.az) === undefined && tunnelUnder(to.ax, to.az) === undefined);
    expect(ours.length).toBe(2 * INTERCHANGE_RAMPS.length);
    for (const { t } of ours) {
      expect(t.kind).toBe('straight');
      expect(t.length).toBeLessThan(45);
    }
  });
});
