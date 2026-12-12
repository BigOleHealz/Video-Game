import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../../constants';
import { initPhysics, PhysicsWorld, zonePieces } from '../../physics';
import { crossingPieces, zoneCrossings } from './crossings-physics';
import { Simulation } from '../../sim';
import { CHEETAH, createVehicle } from '../../vehicle';
import { coastGrid } from '../coast-grid';
import { coastWalls, SEAWALL_TOP } from '../../water';
import { CITY_WITH_BASE } from '../military';
import { SUPERCAR_SPOT_PLACES } from '../supercar-spots';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { decodeBlockout } from './index';
import { BlockoutColliders } from './blockout-physics';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { controlError, crossingBoxes, crossingPose, decodeCrossings, lanesAt, measuredY, miamiCrossings, ON_STREET, PIER, piersOf, roadY, sectionAt, type CarriagewayData, type CrossingBox, type CrossingsData, type MiamiCrossing } from './crossings';
import { miamiPlaceExact, navd88ToGameY } from './frame';
import { MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK } from './residency';
import CROSSINGS_JSON from '../../../../../assets/miami/crossings.json';
import { MIAMI_LANDS } from './lands';
import { provideMiamiCoast } from './coast-provide';

/** The shipped data with everything (crossings.json: the controls the runtime copy leaves out). */
// crossings.json is packet-local (#1644); the runtime copy is placed through the frame (crossings_bake.py).
const FULL = placeCrossings(CROSSINGS_JSON as unknown as CrossingsData);
const FULL_CW = new Map(FULL.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, cw] as const)));
/** The low bridges' carriageways (F7 #1575): the river's and the canals' street bridges. */
const isLow = (m: MiamiCrossing): boolean => (m.data.deckProfile ?? m.crossing.deckProfile) === 'low';
const DATA = decodeCrossings(MIAMI_CROSSINGS_DATA);

/** crossings.json's carriageway centrelines placed in the world, as crossings_bake.py places them (miamiPlaceExact). */
function placeCrossings(d: CrossingsData): CrossingsData {
  return { ...d, crossings: d.crossings.map((c) => ({ ...c, carriageways: c.carriageways.map((cw) => ({ ...cw, points: cw.points.map(([x, z]) => miamiPlaceExact(x, z)) })) })) };
}
const layout = CITY_WITH_BASE;

/** Every height and box the crossings make (what server and client must agree on). */
const fingerprint = (cs: readonly MiamiCrossing[]): string =>
  JSON.stringify(cs.map((m) => [m.data.id, m.viaduct.points.map((p) => [p.x, p.z, p.h]), m.viaduct.gaps, m.sections, crossingBoxes(m)]));

beforeAll(async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
});

const crossings = (): readonly MiamiCrossing[] => miamiCrossings(DATA);
const byId = (id: string): MiamiCrossing => crossings().find((c) => c.data.id === id)!;

describe('Miami crossings data (MI4, baked F2 #1570)', () => {
  it('has every crossing the phase lists', () => {
    const ids = DATA.crossings.map((c) => c.id);
    for (const id of ['macarthur', 'brickell-ave-bridge', 'south-miami-ave-bridge', 'brickell-key-bridge', 'venetian', 'rickenbacker-stub', 'i-395', 'i-95']) expect(ids).toContain(id);
  });

  it('ships the runtime copy of crossings.json unchanged but for the record-only fields', () => {
    const RECORD = new Set(['controls', 'osmWays', 'widthSource', 'deckOffsetM', 'deckSamples', 'junctions', 'junctionsDropped']);
    const strip = (d: CrossingsData) => d.crossings.map((c) => ({ ...c, carriageways: c.carriageways.map((cw) => Object.fromEntries(Object.entries(cw).filter(([k]) => !RECORD.has(k)))) }));
    expect(strip(DATA)).toEqual(strip(FULL));
  });

  it('holds every deck within 0.3 m of the independent LiDAR deck samples (the MI4 gate)', () => {
    let checked = 0;
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        expect(controlError(cw), cw.id).toBeLessThan(0.3);
        checked += cw.controls?.length ?? 0;
      }
    expect(checked).toBeGreaterThan(200);
  });

  it("peaks the MacArthur's west bridge where the LiDAR has it (22.3 m NAVD88, the packet's highest sample)", () => {
    const top = Math.max(...byId('macarthur-eb').viaduct.points.map((p) => p.h));
    expect(Math.abs(top - navd88ToGameY(22.2))).toBeLessThan(0.4);
  });

  it('ships no county-derived geometry: plan from OSM, heights from NOAA, controls only as distance along our line', () => {
    const text = JSON.stringify(FULL);
    expect(text).not.toMatch(/"x_m"|"z_m"|objectid|county_axis/i);
    for (const c of FULL.crossings) for (const cw of c.carriageways) for (const [s] of cw.controls ?? []) expect(s).toBeGreaterThanOrEqual(0);
    expect(String((FULL.meta!['sources'] as Record<string, unknown>)['plan'])).toMatch(/OpenStreetMap/);
  });

  /**
   * The ramp cap an open end, or a low bridge's street junction on land (F7 #1575, crossings.json `junctions`), puts on
   * the road at s (crossings_bake.py END_GRADE), or Infinity.
   */
  const rampCap = (ends: CarriagewayData['ends'], joined: readonly boolean[], len: number, s: number, junctions: readonly number[] = []): number =>
    Math.min(...ends.map((e, k) => (e === 'open' && !joined[k] ? 0.03 + 0.079 * (k ? len - s : s) : Infinity)), ...junctions.map((j) => 0.03 + 0.079 * Math.abs(s - j)));
  /** Whether each end of c meets another carriageway's end (one road, end to end). */
  const joinedEnds = (c: MiamiCrossing): boolean[] =>
    [0, c.viaduct.points.length - 1].map((i) => {
      const p = c.viaduct.points[i]!;
      return crossings().some((o) => o !== c && [o.viaduct.points[0]!, o.viaduct.points[o.viaduct.points.length - 1]!].some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1));
    });

  const RAMPED = new Set(['brickell-ave-bridge', 's-miami-ave-nb', 's-miami-ave-sb']);

  it('follows the measured profile off the land within the design pass\'s reach, and every control within 0.3 m', () => {
    for (const c of crossings()) {
      const v = c.viaduct;
      const len = v.s[v.s.length - 1]!;
      const joined = joinedEnds(c);
      v.points.forEach((p, i) => {
        const s = v.s[i]!;
        expect(Math.abs(p.h - roadY(c.data, s))).toBeLessThan(1e-9);
        // I-395's stack is estimated where the 2021 LiDAR caught it without a deck (profile E): what the design makes of
        // it is checked by the grade tests below.
        // The river's drawbridges: their ends come down to MI3's flat streets (y 0 until #1571) steeper than the measured
        // decks allow, so the ramps and the curves into them lower the decks (docs/miami/approximations.md).
        // The low bridges (F7 #1575): their own test below bounds what the flat streets lower each by.
        if (c.crossing.kind === 'scenery' || RAMPED.has(c.data.id) || isLow(c)) return;
        // (A station on a land section's end belongs to it: the bake eases it.)
        if (c.data.sections.some(([a, b, k]) => k === 'land' && s >= a - 0.02 && s <= b + 0.02)) return;
        // Within half a metre of the measured deck (vertical curves through it), but where an open end's ramp brings it
        // down to the street (docs/miami/approximations.md), or a LiDAR pit is bridged (above it).
        if (measuredY(c.data, s) > rampCap(c.data.ends, joined, len, s, FULL_CW.get(c.data.id)!.junctions) - 0.01) return;
        expect(p.h - measuredY(c.data, s), `${c.data.id} at ${s.toFixed(0)}`).toBeGreaterThan(-0.5);
      });
    }
    // The decks as built against the independent samples (the MI4 gate, on what's driven, not only the profile), but
    // where an open end's ramp brings a deck down to the street (docs/miami/approximations.md: the land is flat at y 0
    // until #1571, a metre or two under the real streets those bridges land on).
    let held = 0;
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        const len = cw.profile[cw.profile.length - 1]![0];
        const m = byId(cw.id);
        for (const [s, navd] of cw.controls ?? []) {
          if (RAMPED.has(cw.id) || navd88ToGameY(navd) > rampCap(cw.ends, joinedEnds(m), len, s, cw.junctions) - 0.01) continue;
          expect(Math.abs(roadY(cw, s) - navd88ToGameY(navd)), `${cw.id} control at ${s}`).toBeLessThan(0.3);
          held++;
        }
      }
    expect(held).toBeGreaterThan(600);
  });

  it('never steps: the road rises and falls smoothly, the ease onto the street included', () => {
    for (const c of crossings()) {
      const v = c.viaduct;
      for (let i = 1; i < v.points.length; i++) {
        const run = v.s[i]! - v.s[i - 1]!;
        if (run < 0.5) continue;
        // What's driven stays under a steep ramp's 8 %.
        expect(Math.abs(v.points[i]!.h - v.points[i - 1]!.h) / run, `${c.data.id} at ${v.s[i]!.toFixed(0)}`).toBeLessThan(0.08);
      }
    }
  });

  it('lays every grade change on a vertical curve: no dip and rise, no hump, no kink (F2 #1570, the owner\'s drive)', () => {
    // AASHTO K (m per % of grade change): 45 mph away from the street (crest 18.6, sag 24.1), 30 mph near it and on the
    // city's bridges (crest 5.8, sag 5.0 by the comfort rule). Over 20 m, with slack for the solver and the centimetre
    // the road keeps its measured height within.
    const CITY = new Set(['drawbridge']);
    for (const c of crossings()) {
      const v = c.viaduct;
      const city = CITY.has(c.crossing.kind) || c.crossing.id === 'venetian' || c.crossing.id === 'brickell-key-bridge';
      const street = v.points.map((p, i) => i).filter((i) => v.points[i]!.h <= 0.041);
      const grade = (s: number) => {
        const [a, b] = [crossingPose(v, Math.max(0, s - 4)), crossingPose(v, Math.min(v.s[v.s.length - 1]!, s + 4))];
        return (b.h - a.h) / 8;
      };
      const len = v.s[v.s.length - 1]!;
      for (let s = 12; s < len - 12; s += 4) {
        const change = (grade(s + 10) - grade(s - 10)) * 100;
        const nearStreet = street.some((i) => Math.abs(v.s[i]! - s) <= 210);
        const [crest, sag] = city || nearStreet ? [5.8, 5.0] : [18.6, 24.1];
        const k = 20 / Math.abs(change || 1e-9);
        expect(k, `${c.data.id} at ${s} (${change.toFixed(2)} %)`).toBeGreaterThan((change < 0 ? crest : sag) * 0.75);
      }
    }
  });

  it('meets at one height where two carriageways join end to end, and every open end comes down to its street', () => {
    let joints = 0;
    for (const c of crossings()) {
      const v = c.viaduct;
      const joined = joinedEnds(c);
      [0, v.points.length - 1].forEach((i, k) => {
        const p = v.points[i]!;
        if (joined[k]) {
          joints++;
          for (const o of crossings()) {
            if (o === c) continue;
            for (const q of [o.viaduct.points[0]!, o.viaduct.points[o.viaduct.points.length - 1]!])
              if (Math.hypot(q.x - p.x, q.z - p.z) < 1) expect(Math.abs(q.h - p.h), `${c.data.id} meets ${o.data.id}`).toBeLessThan(0.05);
          }
        } else if (c.data.ends[k] === 'open') expect(p.h, `${c.data.id} end ${k}`).toBeLessThan(0.05);
      });
    }
    // MacArthur runs on into I-395 both ways (regression: westbound dropped 5.5 m onto it).
    expect(joints).toBe(4);
  });

  it("carries the lane counts the bridges' records publish (assets/miami/water/bridges.json)", () => {
    // MacArthur's west (ICW) bridge was widened to 4 each way in 2013; its east bridge has 3; Port Boulevard 3 each way.
    const crest = (id: string) => byId(id).viaduct.s[byId(id).viaduct.points.reduce((a, p, i, ps) => (p.h > ps[a]!.h ? i : a), 0)]!;
    expect(lanesAt(byId('macarthur-eb').data, crest('macarthur-eb'))).toBe(4);
    expect(lanesAt(byId('macarthur-wb').data, crest('macarthur-wb'))).toBe(4);
    expect(lanesAt(byId('macarthur-eb').data, 5400)).toBe(3);
    expect(lanesAt(byId('macarthur-wb').data, 300)).toBe(3);
    expect(byId('port-blvd-eb').data.lanes).toBe(3);
    expect(byId('port-blvd-wb').data.lanes).toBe(3);
    // Every lane at least 2.9 m wide between the barriers.
    for (const c of crossings()) {
      const most = Math.max(c.data.lanes, ...(c.data.laneRuns ?? []).map((r) => r[2]));
      expect((c.viaduct.width - 1) / most, c.data.id).toBeGreaterThan(2.9);
    }
  });

  it('keeps twin carriageways barrier to barrier on their divider, never one deck over the other\'s lanes', () => {
    const cs = crossings();
    // Plan boxes, so pairs (and segments) further apart than any twin could be are skipped: same checks, a fraction of
    // the work (the full pairwise sweep ran past the 20 s timeout on CI with F7's 15 low bridges).
    const box = (pts: readonly { x: number; z: number }[]) => {
      let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of pts) [x0, z0, x1, z1] = [Math.min(x0, p.x), Math.min(z0, p.z), Math.max(x1, p.x), Math.max(z1, p.z)];
      return { x0, z0, x1, z1 };
    };
    const boxes = new Map(cs.map((c) => [c, box(c.viaduct.points)]));
    let close = 0;
    for (const a of cs)
      for (const b of cs) {
        if (a === b) continue;
        const need = (a.data.widthM + b.data.widthM) / 2;
        const [ba, bb] = [boxes.get(a)!, boxes.get(b)!];
        const lim = need + 1;
        if (ba.x0 > bb.x1 + lim || bb.x0 > ba.x1 + lim || ba.z0 > bb.z1 + lim || bb.z0 > ba.z1 + lim) continue;
        const ends = [b.viaduct.points[0]!, b.viaduct.points[b.viaduct.points.length - 1]!];
        for (let i = 0; i < a.viaduct.points.length; i += 2) {
          const p = a.viaduct.points[i]!;
          // Joined end to end: one road.
          if (ends.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 45)) continue;
          const n = a.viaduct.points[Math.min(i + 1, a.viaduct.points.length - 1)]!;
          const o = a.viaduct.points[Math.max(0, Math.min(i + 1, a.viaduct.points.length - 1) - 1)]!;
          for (let j = 0; j < b.viaduct.points.length - 1; j++) {
            const [q, r] = [b.viaduct.points[j]!, b.viaduct.points[j + 1]!];
            // Further than `lim` in plan: the distance check below would skip it anyway.
            if (p.x < Math.min(q.x, r.x) - lim || p.x > Math.max(q.x, r.x) + lim || p.z < Math.min(q.z, r.z) - lim || p.z > Math.max(q.z, r.z) + lim) continue;
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            // A low bridge crossing another road over or under it, at an angle (NW 14th St and I-95), isn't its twin
            // (crossings_bake.py TWIN_HEADING); the clearance test below holds those apart in height.
            if ((isLow(a) || isLow(b)) && Math.abs((n.x - o.x) * vx + (n.z - o.z) * vz) < 0.866 * Math.hypot(n.x - o.x, n.z - o.z) * Math.hypot(vx, vz)) continue;
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            const d = Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t);
            if (d > lim || Math.abs(p.h - (q.h + (r.h - q.h) * t)) >= 6) continue;
            close++;
            expect(d, `${a.data.id} at ${a.viaduct.s[i]!.toFixed(0)} by ${b.data.id}`).toBeGreaterThan(need - 0.15);
          }
        }
      }
    // MacArthur, Rickenbacker, Port Blvd and I-95 all run as twins somewhere.
    expect(close).toBeGreaterThan(500);
  });

  /**
   * How far below its LiDAR samples each low bridge is built (m, F7 #1575), where MI3's flat streets (y 0 until #1571)
   * bring its ends and junctions down and the vertical curves into them lower the deck: docs/miami/approximations.md
   * lists each. The rest are held within 0.3 m. A regression guard: raise one only with the doc.
   */
  const LOWERED: Readonly<Record<string, number>> = {
    // One deck with sb (oneDeck): each half held level with the other, so lowered as much; both halves' street junctions
    // (North River Drive, a slip and two service roads, 15 to 40 m off the river) are held at street level.
    'nw-7th-ave-nb': 3.1,
    'nw-7th-ave-sb': 3.1,
    'alton-flyover': 2.5,
    'nw-7th-st': 2.2,
    'sw-2nd-ave-sb': 1.85,
    'sw-2nd-ave-nb': 1.85,
    // The Collins Canal bridges: Dade Boulevard's junction 11 to 13 m off the canal held at street level.
    'alton-rd-sb': 1.55,
    'west-ave': 1.55,
    'alton-rd-nb': 1.45,
    'brickell-ave-bridge-sb': 1.35,
    'w-flagler': 0.5,
    'nw-11th-st': 0.4,
  };

  it('holds each low bridge within 0.3 m of its own LiDAR deck samples, and flags every deck the LiDAR misses (F7 #1575)', () => {
    let held = 0;
    let bridges = 0;
    const low = new Set<string>();
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        if ((cw.deckProfile ?? c.deckProfile) !== 'low') continue;
        low.add(cw.id);
        let worst = 0;
        for (const [s, navd] of cw.deckSamples ?? []) {
          const y = navd88ToGameY(navd);
          // The measured profile reads them...
          expect(Math.abs(measuredY(cw, s) - y), `${cw.id} profile at ${s}`).toBeLessThan(0.3);
          // ...and what's driven keeps to them, never above by 0.3 m and below by no more than LOWERED says (NW 7th
          // Street's hump: the city curve over it lifts its shoulders 0.5 m).
          expect(roadY(cw, s) - y, `${cw.id} deck at ${s}`).toBeLessThan(cw.id === 'nw-7th-st' ? 0.6 : 0.3);
          worst = Math.max(worst, y - roadY(cw, s));
          held++;
        }
        expect(worst, cw.id).toBeLessThan(LOWERED[cw.id] ?? 0.3);
        // Every bridge has LiDAR samples on it or its stations are flagged L (flat at its approaches: an estimate).
        for (const [a, b] of cw.bridges) {
          const read = (cw.deckSamples ?? []).some(([s]) => s >= a && s <= b);
          const flagged = cw.profile.some(([s, , code]) => s >= a && s <= b && code === 'L');
          expect(read || flagged, `${cw.id} bridge ${a}-${b}`).toBe(true);
          bridges++;
        }
      }
    for (const id of Object.keys(LOWERED)) expect(low.has(id), id).toBe(true);
    expect(low.size).toBe(15);
    expect(bridges).toBeGreaterThanOrEqual(15);
    expect(held).toBeGreaterThan(250);
  });

  it('keeps a one-deck low bridge\'s halves level across its median: no step between them on the bridge (F7 #1575)', () => {
    const decks = DATA.crossings.filter((c) => c.oneDeck);
    expect(decks.map((c) => c.id).sort()).toEqual(['nw-5th-st-bridge', 'sw-2nd-ave-bridge']);
    let side = 0;
    for (const c of decks) {
      const [a, b] = c.carriageways.map((cw) => byId(cw.id));
      for (const [m, o] of [[a!, b!], [b!, a!]] as const)
        m.viaduct.points.forEach((p, i) => {
          if (sectionAt(m.data, m.viaduct.s[i]!) !== 'bridge') return;
          let best = Infinity;
          let h = 0;
          for (let j = 0; j + 1 < o.viaduct.points.length; j++) {
            const [q, r] = [o.viaduct.points[j]!, o.viaduct.points[j + 1]!];
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            const d = Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t);
            if (d < best) [best, h] = [d, q.h + (r.h - q.h) * t];
          }
          // Side by side (barrier to barrier on the median): level within the bake's tolerance.
          if (best > (m.data.widthM + o.data.widthM) / 2 + 1) return;
          expect(Math.abs(p.h - h), `${m.data.id} at ${m.viaduct.s[i]!.toFixed(0)}`).toBeLessThan(0.1);
          side++;
        });
    }
    expect(side).toBeGreaterThan(80);
  });

  it("keeps the low bridges' piers out of every road under them, and every pier out of a low bridge's road (F7 #1575)", () => {
    const strips = mi3Strips();
    // A column's footprint (PIER 1.6 x 1.8) reaches about 1.2 m from its centre.
    const REACH = 1.2;
    let piers = 0;
    for (const m of crossings())
      for (const b of crossingBoxes(m)) {
        if (b.kind !== 'pier') continue;
        const top = b.y + b.sy / 2;
        for (const o of crossings()) {
          if (o === m || !(isLow(m) || isLow(o))) continue;
          const v = o.viaduct;
          for (let j = 0; j + 1 < v.points.length; j++) {
            const [p, q] = [v.points[j]!, v.points[j + 1]!];
            const lim = v.width / 2 + REACH;
            if (b.x < Math.min(p.x, q.x) - lim || b.x > Math.max(p.x, q.x) + lim || b.z < Math.min(p.z, q.z) - lim || b.z > Math.max(p.z, q.z) + lim) continue;
            if (toSeg(b.x, b.z, p.x, p.z, q.x, q.z) >= lim) continue;
            expect(Math.min(p.h, q.h), `${m.data.id} pier at ${b.x.toFixed(0)},${b.z.toFixed(0)} in ${o.data.id}`).toBeGreaterThan(top);
          }
        }
        if (!isLow(m)) continue;
        piers++;
        // The bake's rule (crossings_bake.py pier_clear, PIER_HEADROOM): wherever the deck's soffit is half a metre or more
        // over the street, a car could pass under it there, so no column stands in it.
        if (top <= PIER_HEADROOM) continue;
        for (const [ax, az, bx, bz, half] of strips) {
          const lim = half + REACH;
          // Further than `lim` in plan on either axis: not in this strip (a cheap reject; the strips are thousands).
          if (b.x < Math.min(ax, bx) - lim || b.x > Math.max(ax, bx) + lim || b.z < Math.min(az, bz) - lim || b.z > Math.max(az, bz) + lim) continue;
          if (toSeg(b.x, b.z, ax, az, bx, bz) < lim) expect.fail(`${m.data.id} pier at ${b.x.toFixed(0)},${b.z.toFixed(0)} on a street`);
        }
      }
    expect(piers).toBeGreaterThan(10);
  });

  it('stands one pier where two move out of a clear stretch to its same end (F7 #1575)', () => {
    // Piers every 10 m; 20 and 30 are both nearer the clear stretch's start (15) than its end (50).
    const piers = piersOf([{ s0: 0, s1: 100, kind: 'bridge' }], 10, [[15, 50]]);
    expect(piers.filter((s) => s === 15).length).toBe(1);
    expect(piers.some((s) => s > 15 && s < 50)).toBe(false);
    // And no two piers of any carriageway within a pier's length of each other.
    for (const m of crossings()) {
      const at = [...m.piers].sort((a, b) => a - b);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!, m.data.id).toBeGreaterThanOrEqual(PIER.along);
    }
  });

  it("clears every road a low bridge crosses over or under by a car's headroom (F7 #1575)", () => {
    // (MI3's streets under the low bridges are tools/miami/src/crossings-junctions.test.ts's.)
    const HEADROOM = 2.9;
    let crossed = 0;
    for (const a of crossings())
      for (const b of crossings()) {
        if (a === b || !(isLow(a) || isLow(b))) continue;
        const va = a.viaduct;
        const vb = b.viaduct;
        for (let i = 0; i < va.points.length; i++) {
          const p = va.points[i]!;
          for (let j = 0; j + 1 < vb.points.length; j++) {
            const [q, r] = [vb.points[j]!, vb.points[j + 1]!];
            const lim = (va.width + vb.width) / 2;
            if (p.x < Math.min(q.x, r.x) - lim || p.x > Math.max(q.x, r.x) + lim || p.z < Math.min(q.z, r.z) - lim || p.z > Math.max(q.z, r.z) + lim) continue;
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            if (Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t) > lim) continue;
            const h = q.h + (r.h - q.h) * t;
            // a over b: its underside over b's road; level with it, they're one road (a junction or a twin, tested above).
            if (p.h - va.depth > h) {
              expect(p.h - va.depth - h, `${a.data.id} at ${va.s[i]!.toFixed(0)} over ${b.data.id}`).toBeGreaterThan(HEADROOM);
              crossed++;
            }
          }
        }
      }
    expect(crossed).toBeGreaterThan(10);
  });

  it('bakes its sections against the shipped coast: land on land, fill over water', () => {
    // Away from a section's ends (a station either side, and the bake's 30 m join rule), each kind is what the coast says.
    let checked = 0;
    for (const c of crossings()) {
      for (const r of c.sections) {
        if (r.kind === 'bridge' || r.s1 - r.s0 < 20) continue;
        for (let s = r.s0 + 8; s < r.s1 - 8; s += 25) {
          const p = crossingPose(c.viaduct, s);
          const on = MIAMI_LANDS.some((l) => insideRing(l.outline!, p.x, p.z));
          expect(on, `${c.data.id} ${r.kind} at ${s.toFixed(0)}`).toBe(r.kind === 'land');
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('brings every open end on land down to its street (MI3\'s streets run on from it at y 0)', () => {
    let ends = 0;
    for (const c of crossings()) {
      const len = c.viaduct.s[c.viaduct.s.length - 1]!;
      c.data.ends.forEach((e, k) => {
        const s = k ? len : 0;
        if (e !== 'open' || sectionAt(c.data, s) !== 'land') return;
        expect(roadY(c.data, s), `${c.data.id} end ${k}`).toBeLessThan(0.1);
        ends++;
      });
    }
    expect(ends).toBeGreaterThan(15);
  });

  it('puts piers under the bridges and fill under the Rickenbacker causeway', () => {
    const eb = byId('macarthur-eb');
    expect(eb.piers.length).toBeGreaterThan(10);
    expect(crossingBoxes(eb).filter((b) => b.kind === 'pier').length).toBeGreaterThan(10);
    expect(crossingBoxes(byId('rickenbacker-eb')).filter((b) => b.kind === 'fill').length).toBeGreaterThan(5);
    for (const c of crossings()) for (const b of crossingBoxes(c)) expect(Number.isFinite(b.y) && b.sy > 0).toBe(true);
  });

  it('stands a solid box behind every retaining wall and fill face, from the street up to the deck', () => {
    // Inside a (pitched) box: the point in its own frame (+x along at its grade, +y square to that, +z across).
    const inside = (b: CrossingBox, x: number, y: number, z: number): boolean => {
      const [dx, dz, g] = [Math.cos(b.yaw), Math.sin(b.yaw), b.grade ?? 0];
      const k = Math.hypot(1, g);
      const [px, py, pz] = [x - b.x, y - b.y, z - b.z];
      const lx = (px * dx + py * g + pz * dz) / k;
      const ly = (-px * dx * g + py - pz * dz * g) / k;
      const lz = -px * dz + pz * dx;
      return Math.abs(lx) <= b.sx / 2 && Math.abs(ly) <= b.sy / 2 && Math.abs(lz) <= b.sz / 2 + 1e-6;
    };
    let walls = 0;
    for (const m of crossings()) {
      const v = m.viaduct;
      const boxes = crossingBoxes(m).filter((b) => b.kind === 'fill');
      for (let i = 0; i + 1 < v.points.length; i++) {
        const [p, q] = [v.points[i]!, v.points[i + 1]!];
        const mid = (v.s[i]! + v.s[i + 1]!) / 2;
        const kind = sectionAt(m.data, mid);
        // The view walls a road on land ON_STREET or more up (crossings-dress raised) and banks causeway fill.
        if (!((kind === 'land' && Math.min(p.h, q.h) > ON_STREET + 1.2) || (kind === 'fill' && Math.min(p.h, q.h) > 2))) continue;
        const pose = crossingPose(v, mid);
        // Just inside each side's wall, a car's height over the street (or the water), and just under the slab.
        for (const side of [-1, 1]) {
          const [x, z] = [pose.x - pose.dz * side * (v.width / 2 - 0.3), pose.z + pose.dx * side * (v.width / 2 - 0.3)];
          for (const y of [0.6, pose.h - v.depth - 0.1]) {
            // (the deck's own slab, v.depth deep, is the wall above its underside)
        if (y < (kind === 'fill' ? 1 : 0.3) || y > pose.h - v.depth - 0.05) continue;
            expect(boxes.some((b) => inside(b, x, y, z)), `${m.data.id} at ${mid.toFixed(0)} side ${side} y ${y.toFixed(1)}`).toBe(true);
            walls++;
          }
        }
      }
    }
    expect(walls).toBeGreaterThan(500);
  });
});

/** crossings_bake.py PIER_HEADROOM: a deck's soffit this far over a street has room for a road under it. */
const PIER_HEADROOM = 0.5;
/** MI3's asphalt strips (y 0) as segments [ax, az, bx, bz, half width]. */
function mi3Strips(): [number, number, number, number, number][] {
  const blockout = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const strips: [number, number, number, number, number][] = [];
  for (let i = 0; i + 1 < blockout.streetStart.length; i++) {
    if (blockout.streetKind[i] !== 0) continue;
    for (let k = blockout.streetStart[i]!; k + 1 < blockout.streetStart[i + 1]!; k++)
      strips.push([blockout.streetXz[2 * k]!, blockout.streetXz[2 * k + 1]!, blockout.streetXz[2 * k + 2]!, blockout.streetXz[2 * k + 3]!, blockout.streetWidth[i]! / 2]);
  }
  return strips;
}

/** Distance in plan from (x, z) to the segment a-b. */
function toSeg(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [vx, vz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
}

/** Even-odd point in ring. */
function insideRing(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

describe('Miami crossings: the same on server and client, in any load order (AC4)', () => {
  // crossings.ts reads the data alone, never a land (Miami's lands are read-only since F10 #1651, so the old test that
  // swapped their rings for the hulls can't run; nothing here could see the swap anyway).
  it('makes the same decks, gaps, sections and boxes from a fresh parse of the same data', () => {
    // A fresh parse of the same text each time (the caches are per data object), so nothing is shared between the two.
    const fresh = () => fingerprint(miamiCrossings(decodeCrossings({ json: MIAMI_CROSSINGS_DATA.json })));
    const first = fresh();
    expect(first.length).toBeGreaterThan(1000);
    expect(fresh()).toBe(first);
  });

  it('works the data out once a process: parse, viaducts, boxes and collider pieces are shared (AC3)', () => {
    expect(decodeCrossings(MIAMI_CROSSINGS_DATA)).toBe(DATA);
    expect(miamiCrossings(DATA)).toBe(crossings());
    const m = crossings()[0]!;
    expect(crossingBoxes(m)).toBe(crossingBoxes(m));
    expect(crossingPieces(crossings())).toBe(crossingPieces(crossings()));
    // Two rooms opening their zones share the pieces and the combined road index.
    const [a, b] = [new PhysicsWorld(layout), new PhysicsWorld(layout)];
    a.openZone('miami', zoneCrossings(crossings()));
    b.openZone('miami', zoneCrossings(crossings()));
    expect(a.viaducts).toBe(b.viaducts);
    expect(a.viaducts.viaducts.length).toBe((layout.viaducts?.length ?? 0) + crossings().length);
    a.freeZone('miami');
    b.freeZone('miami');
    expect(a.viaducts.viaducts.length).toBe(layout.viaducts?.length ?? 0);
    a.dispose();
    b.dispose();
  });
});

describe('Miami crossings in the zone (sliced fill)', () => {
  it('rides the MacArthur only while the zone is open, builds it in budgeted pieces, and frees every collider', () => {
    const physics = new PhysicsWorld(layout);
    const eb = byId('macarthur-eb');
    const crest = eb.viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    const before = physics.colliderCount;
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    physics.openZone('miami', zoneCrossings(crossings()));
    // The road is in the index at once (cars ride its profile through carGround) though nothing is built yet.
    expect(physics.colliderCount).toBe(before);
    const v = physics.viaductUnder(crest.x, crest.z);
    expect(v && Math.abs(v.h - crest.h)).toBeLessThan(0.05);
    // Every piece small enough that a frame's fill stays near its budget (AC1/AC2: never all ~5,600 at once).
    const pieces = crossingPieces(crossings());
    const most = Math.max(...pieces.map((p) => p.cost));
    expect(most).toBeLessThanOrEqual(60);
    expect(pieces.reduce((t, p) => t + p.cost, 0)).toBeGreaterThan(3000);
    // The client's per-frame fill (80, nothing forced): each call makes at most its budget plus one piece (MI3's ground
    // pieces are in the same queue).
    const biggest = Math.max(most, ...zonePieces(layout.lands, 'miami').map((p) => p.cost));
    let calls = 0;
    do {
      const n0 = physics.colliderCount;
      physics.fillZone('miami', [{ x: crest.x, z: crest.z }], 80, 0);
      expect(physics.colliderCount - n0).toBeLessThanOrEqual(80 + biggest);
      calls++;
    } while (physics.zonePending('miami') > 0);
    expect(calls).toBeGreaterThan(50);
    expect(Math.abs(physics.carGround(crest.x, crest.z, crest.h + 0.5).y - crest.h)).toBeLessThan(0.05);
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(before);
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    expect(physics.carGround(crest.x, crest.z, crest.h + 0.5).y).toBeLessThan(0);
    physics.dispose();
  });

  it('the zone without crossings has the same ground pieces (the crossings add, never change, MI3\'s)', () => {
    const ground = zonePieces(layout.lands, 'miami');
    const physics = new PhysicsWorld(layout);
    physics.openZone('miami', zoneCrossings(crossings()));
    // Take every tile, make nothing (a zero budget): all of them wait.
    physics.fillZone('miami', [], 0);
    expect(physics.zonePending('miami')).toBe(ground.length + crossingPieces(crossings()).length);
    physics.freeZone('miami');
    physics.dispose();
  });

  it('loads and frees the crossings per tile with the rest (F4 #1572): only near a player, all gone once they leave', () => {
    const physics = new PhysicsWorld(layout);
    const eb = byId('macarthur-eb');
    const crest = eb.viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    const before = physics.colliderCount;
    physics.openZone('miami', zoneCrossings(crossings()));
    const at = [{ x: crest.x, z: crest.z }];
    while (physics.fillZone('miami', at, 400, 0, MIAMI_PREDICT_REACH) > 0);
    const { loaded, total } = physics.zoneTiles('miami');
    expect(loaded).toBeGreaterThan(0);
    expect(loaded).toBeLessThan(total);
    // The crest's deck is solid (a car rests on it) though far crossings aren't made.
    expect(Math.abs(physics.carGround(crest.x, crest.z, crest.h + 0.5).y - crest.h)).toBeLessThan(0.05);
    const all = crossingPieces(crossings()).reduce((t, p) => t + p.cost, 0);
    expect(physics.zoneBuilt('miami')).toBeLessThan(all);
    // The player leaves for the far west of Miami: the MacArthur's tiles are freed.
    const away = [{ x: crest.x - 6000, z: crest.z }];
    while (physics.trimZone('miami', away, MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK) > 0);
    expect(physics.zoneBuilt('miami')).toBe(0);
    expect(physics.colliderCount).toBe(before);
    physics.freeZone('miami');
    physics.dispose();
  });
});

describe("Miami's seawall at the crossings' landings (F2 #1570)", () => {
  /** The road's centreline as segments with their height, for every carriageway. */
  const segments = () =>
    crossings().flatMap((c) =>
      c.viaduct.points.slice(1).map((b, i) => ({ c, a: c.viaduct.points[i]!, b, depth: c.viaduct.depth })),
    );

  it('leaves no invisible rail across any road: wherever a deck passes a walled edge, it clears the rail or the edge has none', () => {
    // The segments by the 50 m squares their box (grown by the reach) touches, so each wall checks only its own.
    const CELL = 50;
    const bins = new Map<string, ReturnType<typeof segments>>();
    for (const s of segments()) {
      const r = s.c.viaduct.width / 2 + 0.5;
      for (let cx = Math.floor((Math.min(s.a.x, s.b.x) - r) / CELL); cx <= Math.floor((Math.max(s.a.x, s.b.x) + r) / CELL); cx++)
        for (let cz = Math.floor((Math.min(s.a.z, s.b.z) - r) / CELL); cz <= Math.floor((Math.max(s.a.z, s.b.z) + r) / CELL); cz++) {
          const k = `${cx},${cz}`;
          (bins.get(k) ?? bins.set(k, []).get(k)!).push(s);
        }
    }
    let gaps = 0;
    for (const l of MIAMI_LANDS) {
      if (!l.outline || l.kind === 'sand') continue;
      const walls = coastWalls(layout.lands, l);
      const g = coastGrid(l.outline);
      for (let i = 0; i < walls.length; i++) {
        if (l.seawallGaps?.has(i)) gaps++;
        if (walls[i] !== 1) continue;
        const near = new Set<ReturnType<typeof segments>[number]>();
        for (let cx = Math.floor(Math.min(g.ax[i]!, g.bx[i]!) / CELL); cx <= Math.floor(Math.max(g.ax[i]!, g.bx[i]!) / CELL); cx++)
          for (let cz = Math.floor(Math.min(g.az[i]!, g.bz[i]!) / CELL); cz <= Math.floor(Math.max(g.az[i]!, g.bz[i]!) / CELL); cz++)
            for (const s of bins.get(`${cx},${cz}`) ?? []) near.add(s);
        for (const s of near) {
          const reach = s.c.viaduct.width / 2 + 0.5;
          if (segDistance(s.a.x, s.a.z, s.b.x, s.b.z, g.bx[i]!, g.bz[i]!, g.ax[i]!, g.az[i]!) > reach) continue;
          // The rail stands 20 m over the parapet: the deck's underside must be over it.
          expect(Math.min(s.a.h, s.b.h) - s.depth, `${l.name} edge ${i} across ${s.c.data.id}`).toBeGreaterThan(SEAWALL_TOP + 20);
        }
      }
    }
    expect(gaps).toBeGreaterThan(20);
  });

  it('opens the wall where a road comes down onto a land: no parapet under a low deck', () => {
    for (const l of MIAMI_LANDS) {
      if (!l.outline || !l.seawallGaps) continue;
      const walls = coastWalls(layout.lands, l);
      for (const [i, mode] of l.seawallGaps) expect(walls[i], `${l.name} edge ${i}`).toBe(mode === 0 ? 0 : walls[i] === 0 ? 0 : 2);
    }
  });
});

/** Least distance between segments ab and cd. */
function segDistance(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) => (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
  const [d1, d2, d3, d4] = [cross(ax, az, bx, bz, cx, cz), cross(ax, az, bx, bz, dx, dz), cross(cx, cz, dx, dz, ax, az), cross(cx, cz, dx, dz, bx, bz)];
  if (d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0) return 0;
  const pt = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => {
    const [vx, vz] = [rx - qx, rz - qz];
    const l2 = vx * vx + vz * vz;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - qx) * vx + (pz - qz) * vz) / l2));
    return Math.hypot(px - (qx + vx * t), pz - (qz + vz * t));
  };
  return Math.min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz));
}

describe("the crossings' place-link cars (F2 #1570)", () => {
  // Regression: MacArthur's Cheetah stood 24 degrees across its deck, 3 m off centre, and ran into the parapet 24 m on
  // (found driving it in game); Brickell Avenue's 12 degrees. Each now sits on its deck, square to it, so a tester who
  // gets in and holds the throttle drives along the crossing.
  it('parks each one on its carriageway, square to the road', () => {
    const near: Record<string, string> = { macarthur: 'macarthur-eb', venetian: 'venetian', 'brickell-bridge': 'brickell-ave-bridge', rickenbacker: 'rickenbacker-eb' };
    for (const [place, id] of Object.entries(near)) {
      const at = SUPERCAR_SPOT_PLACES.find((e) => e.place === place)!.at!;
      const m = crossings().find((c) => c.data.id === id)!;
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      let best = { d: Infinity, dx: 0, dz: 0 };
      for (let s = 0; s <= len; s += 0.5) {
        const p = crossingPose(m.viaduct, s);
        const d = Math.hypot(p.x - at.x, p.z - at.z);
        if (d < best.d) best = { d, dx: p.dx, dz: p.dz };
      }
      expect(best.d, place).toBeLessThan(m.viaduct.width / 2 - 2);
      const along = Math.abs(-Math.sin(at.yaw) * best.dx - Math.cos(at.yaw) * best.dz);
      expect(along, place).toBeGreaterThan(Math.cos((3 * Math.PI) / 180));
    }
  });
});

describe('driving the crossings end to end (AC5)', () => {
  /** Every carriageway with a street at one end at least (I-395 and I-95 are scenery, seen and not driven). */
  const open = () => crossings().filter((c) => c.crossing.kind !== 'scenery' && c.data.ends.includes('open'));
  /** Cruising speed (m/s): ~110 km/h, the speed someone takes a causeway at. */
  const CRUISE = 30;

  let sim: Simulation;
  beforeAll(() => {
    sim = new Simulation(layout);
    // The zone whole, as a player's arrival makes it: ground, seawalls, crossings and every building.
    sim.physics.buildZone('miami', zoneCrossings(crossings()));
    new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA)).build(sim.physics, [], Infinity, Infinity);
  }, 120_000);

  /**
   * Drives a Cheetah along the carriageway from `s0` to `s1`, steering for a point ahead on its centreline (or `aim`
   * metres right of it: past a barrier, it keeps pressing into it).
   */
  function drive(m: MiamiCrossing, s0: number, s1: number, aim = 0) {
    const v0 = m.viaduct;
    const p = crossingPose(v0, s0);
    const yaw = Math.atan2(-p.dx, -p.dz);
    // Pressing into a barrier, it starts at cruising speed (a scrape at speed is the test).
    const car = { ...createVehicle(900, p.x, p.z, yaw), y: p.h, ...(aim ? { speed: CRUISE } : {}) };
    sim.setVehicle(car);
    const v = sim.vehicles.get(900)!;
    const trace: { s: number; y: number; road: number; lateral: number; speed: number }[] = [];
    let s = s0;
    const limit = Math.ceil((s1 - s0) / 8 / TICK_DT) + 600;
    for (let t = 0; t < limit && s < s1; t++) {
      // Where along the line the car is: the nearest point, searched forward from the last.
      let best = Infinity;
      for (let q = s; q <= s + 12; q += 0.5) {
        const r = crossingPose(v0, q);
        const d = Math.hypot(r.x - v.x, r.z - v.z);
        if (d < best) [best, s] = [d, q];
      }
      const here = crossingPose(v0, s);
      const lateral = (v.x - here.x) * -here.dz + (v.z - here.z) * here.dx;
      trace.push({ s, y: v.y, road: here.h, lateral, speed: v.speed });
      const ahead = crossingPose(v0, Math.min(s1 + 20, s + 10 + Math.abs(v.speed) * 0.6));
      const want = Math.atan2(-(ahead.x - ahead.dz * aim - v.x), -(ahead.z + ahead.dx * aim - v.z));
      let err = want - v.yaw;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      sim.driveAI(v, { throttle: v.speed < CRUISE ? 1 : 0, steer: Math.max(-1, Math.min(1, -err * 3)) }, TICK_DT);
    }
    sim.removeVehicle(900);
    return { trace, reached: s };
  }

  it('the Cheetah drives every open carriageway from end to end: never stopped by a wall, on the deck all the way', () => {
    expect(CHEETAH.maxSpeed).toBeGreaterThan(CRUISE);
    const report: string[] = [];
    for (const m of open()) {
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      // From a street end; a closed end (the Rickenbacker's at the sea's wall) is stopped short of.
      const [s0, s1] = [m.data.ends[0] === 'open' ? 2 : 30, m.data.ends[1] === 'open' ? len - 2 : len - 40];
      const { trace, reached } = drive(m, s0, s1);
      report.push(`${m.data.id} ${reached.toFixed(0)}/${s1.toFixed(0)}`);
      expect(reached, `${m.data.id} reached`).toBeGreaterThanOrEqual(s1 - 1);
      // Up to speed after the start, it stays there (a wall or a lip would stop it).
      const moving = trace.filter((r) => r.s > s0 + 120);
      for (const r of moving) expect(r.speed, `${m.data.id} at ${r.s.toFixed(0)}`).toBeGreaterThan(CRUISE * 0.6);
      for (const r of trace) {
        expect(Math.abs(r.y - r.road), `${m.data.id} height at ${r.s.toFixed(0)}`).toBeLessThan(0.3);
        // Between its barriers wherever it has them (down on a street a driver may cut a corner).
        if (sectionAt(m.data, r.s) !== 'land' || r.road > 0.6) expect(Math.abs(r.lateral), `${m.data.id} lateral at ${r.s.toFixed(0)}`).toBeLessThan(m.viaduct.width / 2);
      }
    }
    // MI4's 12 and the 15 low bridges' carriageways (F7 #1575).
    expect(report.length).toBe(27);
    expect(open().filter(isLow).length).toBe(15);
  }, 300_000);

  it('slides a car pressed into the barrier round the bends without catching on a joint', () => {
    // The bends: Port Boulevard westbound's S at the port bridge, the MacArthur's curve down to the Venetian, I-395's
    // bend; each side.
    for (const [id, s0, s1] of [['port-blvd-wb', 620, 860], ['macarthur-wb', 4200, 4480], ['macarthur-eb', 500, 700]] as const) {
      const m = byId(id);
      for (const side of [-1, 1]) {
        const { trace, reached } = drive(m, s0, s1, side * (m.viaduct.width / 2 + 0.5));
        expect(reached, `${id} side ${side} reached`).toBeGreaterThanOrEqual(s1 - 1);
        // Against the barrier from early on, it keeps most of its speed: a scrape slows it, a joint would stop it.
        for (const r of trace.filter((q) => q.s > s0 + 30)) {
          expect(r.speed, `${id} side ${side} at ${r.s.toFixed(0)}`).toBeGreaterThan(CRUISE * 0.5);
          expect(Math.abs(r.lateral), `${id} side ${side} at ${r.s.toFixed(0)}`).toBeLessThan(m.viaduct.width / 2);
        }
        expect(Math.max(...trace.map((q) => Math.abs(q.lateral))), `${id} side ${side} touched`).toBeGreaterThan(m.viaduct.width / 2 - 1.6);
      }
    }
  }, 300_000);

  it('stops a car driven at an embankment\'s retaining wall from the street beside it', () => {
    let walls = 0;
    for (const m of crossings()) {
      const v0 = m.viaduct;
      for (let s = 20; s < v0.s[v0.s.length - 1]! - 20; s += 150) {
        const p = crossingPose(v0, s);
        if (sectionAt(m.data, s) !== 'land' || p.h < 3.5) continue;
        for (const side of [-1, 1]) {
          // 12 m out on the street, square to the wall, driving at it.
          const [rx, rz] = [-p.dz * side, p.dx * side];
          const [x, z] = [p.x + rx * (v0.width / 2 + 12), p.z + rz * (v0.width / 2 + 12)];
          const car = { ...createVehicle(901, x, z, Math.atan2(rx, rz)), y: 0 };
          sim.setVehicle(car);
          const v = sim.vehicles.get(901)!;
          if (Math.abs(v.y) > 0.3) {
            sim.removeVehicle(901);
            continue;
          }
          let closest = Infinity;
          for (let t = 0; t < 90; t++) {
            sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
            closest = Math.min(closest, (v.x - p.x) * rx + (v.z - p.z) * rz);
          }
          sim.removeVehicle(901);
          // Something else in the way first (a building, another road's embankment): not this wall's test.
          if (closest > v0.width / 2 + 5) continue;
          // Its nose (2.3 m ahead of its centre) never gets past the wall's face.
          expect(closest, `${m.data.id} at ${s} side ${side}`).toBeGreaterThan(v0.width / 2 + 1.5);
          walls++;
        }
      }
    }
    expect(walls).toBeGreaterThan(10);
  }, 300_000);
});
