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
import { crossingBoxes, decodeCrossings, miamiCrossings, roadY, type CarriagewayData, type CrossingBox, type CrossingsData } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';

interface Item { id: string; widthM: number; points: [number, number][] }

const read = (p: string): string => readFileSync(p, 'utf8');
const items = new Map((JSON.parse(read(join(MIAMI_DATA_DIR, 'streets.json'))) as { items: Item[] }).items.map((it) => [it.id, it]));
const FULL = JSON.parse(read(join(MIAMI_DATA_DIR, 'crossings.json'))) as CrossingsData;
type Full = CarriagewayData & { junctionsDropped?: [number, string][] };
const low = FULL.crossings.flatMap((c) => c.carriageways.filter((cw) => (cw.deckProfile ?? c.deckProfile) === 'low')) as Full[];
const built = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));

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
});
