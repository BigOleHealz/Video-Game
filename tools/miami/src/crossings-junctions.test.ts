/**
 * F7 (#1575): where a street meets a low bridge's road on land (crossings.json `junctions`, found by
 * tools/miami/py/crossings_bake.py), the road comes down to the street, so no step or embankment wall stands across it.
 * A junction too near the water to be held there with the deck still over it gives way (`junctionsDropped`): the street
 * meets the road as a T on its ramp, and no embankment collider stands on that street (`noFill`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';
import { crossingBoxes, crossingPose, decodeCrossings, miamiCrossings, roadY, sectionAt, type CarriagewayData, type CrossingBox, type CrossingsData } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';

interface Item { id: string; osm: string; class: string; name?: string; widthM: number; points: [number, number][]; bridge?: boolean; bridgeAt?: [number, number][] }

const read = (p: string): string => readFileSync(p, 'utf8');
const MANIFEST = JSON.parse(read(join(MIAMI_DATA_DIR, '../../tools/miami/py/crossings-manifest.json'))) as { crossings: { carriageways: { id: string; names?: string[] }[] }[] };
const NAMES = new Map(MANIFEST.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, new Set(cw.names ?? [])] as const)));
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street']);
const ALL = (JSON.parse(read(join(MIAMI_DATA_DIR, 'streets.json'))) as { items: Item[] }).items;
const items = new Map(ALL.map((it) => [it.id, it]));
const FULL = JSON.parse(read(join(MIAMI_DATA_DIR, 'crossings.json'))) as CrossingsData;
type Full = CarriagewayData & { junctionsDropped?: [number, string][]; osmWays?: string[] };
const low = FULL.crossings.flatMap((c) => c.carriageways.filter((cw) => (cw.deckProfile ?? c.deckProfile) === 'low')) as Full[];
const built = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));


/** The stretches of an item MI3 lays as street (y 0): all of it but its bridged ranges, as segments [ax, az, bx, bz]. */
function laid(it: Item): [number, number, number, number][] {
  const cum = [0];
  for (let i = 1; i < it.points.length; i++) cum.push(cum[i - 1]! + Math.hypot(it.points[i]![0] - it.points[i - 1]![0], it.points[i]![1] - it.points[i - 1]![1]));
  const len = cum[cum.length - 1]! || 1;
  const bridged = it.bridgeAt ?? (it.bridge ? [[0, 1] as [number, number]] : []);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < it.points.length; i++) {
    const mid = (cum[i]! + cum[i + 1]!) / 2 / len;
    if (bridged.some(([a, b]) => mid > a && mid < b)) continue;
    out.push([it.points[i]![0], it.points[i]![1], it.points[i + 1]![0], it.points[i + 1]![1]]);
  }
  return out;
}

const toSeg = (x: number, z: number, ax: number, az: number, bx: number, bz: number): number => {
  const [vx, vz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
};

/** crossings_bake.py PIER_HEADROOM: a deck's soffit this far over a street has room for a road under it. */
const PIER_HEADROOM = 0.5;
/** What a vehicle on an MI3 street needs under a deck that passes over it (m): the bus is 2.72 m to its roof (bus.ts). */
const STREET_HEADROOM = 2.9;
/**
 * The one exception (docs/miami/approximations.md): the Alton Road flyover leaves 5th Street over its south lanes at a
 * shallow angle, climbing from its MacArthur end at MI3's flat street at the steepest ramp the bake lays (7.9 %), so it
 * can't be higher there; its soffit over them, at least (cars pass under it; the bus doesn't).
 */
const LOW_HEADROOM: Readonly<Record<string, number>> = { 'alton-flyover': 1.7 };

/** Whether (x, z) is inside a box's footprint in plan (its length along its pitched top, over-estimated a little). */
const overBox = (b: CrossingBox, x: number, z: number): boolean => {
  const [dx, dz] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const [px, pz] = [x - b.x, z - b.z];
  return Math.abs(px * dx + pz * dz) <= b.sx / 2 && Math.abs(-px * dz + pz * dx) <= b.sz / 2;
};

/** Points over a street's strip: every half metre along its line, and across its width. */
function strip(it: Item): [number, number][] {
  const out: [number, number][] = [];
  const half = it.widthM / 2;
  for (let i = 0; i + 1 < it.points.length; i++) {
    const [a, b] = [it.points[i]!, it.points[i + 1]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (let s = 0; s <= len; s += 0.5)
      for (let o = -half; o <= half + 1e-9; o += half / 4) out.push([a[0] + ux * s - uz * o, a[1] + uz * s + ux * o]);
  }
  return out;
}

describe('low bridges meet their streets (F7 #1575)', () => {
  it('holds every junction it keeps at street level', () => {
    let kept = 0;
    for (const cw of low)
      for (const s of cw.junctions ?? []) {
        expect(Math.abs(roadY(cw, s)), `${cw.id} junction at ${s}`).toBeLessThan(0.1);
        kept++;
      }
    expect(kept).toBe(23);
  });

  it('stands no embankment on the street of a junction it lets go, and lets go only the two too near the water', () => {
    const dropped: string[] = [];
    for (const cw of low)
      for (const [s, street] of cw.junctionsDropped ?? []) {
        dropped.push(`${cw.id} ${Math.round(s)}`);
        const it = items.get(street);
        expect(it, street).toBeDefined();
        const m = built.find((b) => b.data.id === cw.id)!;
        const fills = crossingBoxes(m).filter((b) => b.kind === 'fill');
        // The strip near the junction (the street may run on along the road elsewhere).
        let i = 0;
        while (i < m.viaduct.s.length - 2 && m.viaduct.s[i + 1]! < s) i++;
        const p = m.viaduct.points[i]!;
        for (const [x, z] of strip(it!)) {
          if (Math.hypot(x - p.x, z - p.z) > 25) continue;
          for (const b of fills) expect(overBox(b, x, z), `${cw.id}: embankment on ${street} at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
        }
      }
    // NW 11th Street's NW 9th Court (the deck's road is 0.4 m over the street there, under an embankment's height) and
    // a service road 7 m off the Collins Canal at Alton Road northbound (crossings_bake.py MIN_WATER_CLEAR).
    expect(dropped.sort()).toEqual(['alton-rd-nb 55', 'nw-11th-st 89']);
  });
  it("passes over every MI3 street a vehicle's headroom up, or meets it at grade", () => {
    let over = 0;
    const least = new Map<string, number>();
    for (const cw of low) {
      const m = built.find((b) => b.data.id === cw.id)!;
      const v = m.viaduct;
      const w = v.width / 2;
      // MI3's drivable streets near it but its own (its OSM ways, the street it is routed along: crossings_bake.py
      // street_strips), which run on under its deck as its approaches.
      const own = new Set(cw.osmWays ?? []);
      const names = NAMES.get(cw.id) ?? new Set<string>();
      const xs = v.points.map((p) => p.x);
      const zs = v.points.map((p) => p.z);
      const [x0, x1, z0, z1] = [Math.min(...xs) - 40, Math.max(...xs) + 40, Math.min(...zs) - 40, Math.max(...zs) + 40];
      const strips = ALL.filter((it) => DRIVABLE.has(it.class) && !own.has(it.osm) && !(it.name && names.has(it.name)) && it.points.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)).flatMap((it) =>
        laid(it).map((s) => [...s, it.widthM / 2] as const),
      );
      for (let i = 0; i < v.points.length; i++) {
        const s = v.s[i]!;
        if (sectionAt(m.data, s) !== 'bridge') continue;
        const p = crossingPose(v, s);
        const soffit = p.h - v.depth;
        // At grade (a slab landing on its bank by a street): a car on that street meets the road, it doesn't pass under.
        if (soffit <= PIER_HEADROOM) continue;
        for (const o of [-w, -w / 2, 0, w / 2, w]) {
          const [x, z] = [p.x - p.dz * o, p.z + p.dx * o];
          if (!strips.some(([ax, az, bx, bz, half]) => toSeg(x, z, ax, az, bx, bz) < half)) continue;
          least.set(cw.id, Math.min(least.get(cw.id) ?? Infinity, soffit));
          over++;
        }
      }
    }
    for (const [id, h] of least) expect(h, id).toBeGreaterThan(LOW_HEADROOM[id] ?? STREET_HEADROOM);
    // The exception is still one (raise it to STREET_HEADROOM when it is fixed).
    expect(least.get('alton-flyover')).toBeLessThan(STREET_HEADROOM);
    expect(over).toBeGreaterThan(10);
  });
});
