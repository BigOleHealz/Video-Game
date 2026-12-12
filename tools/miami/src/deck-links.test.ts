/**
 * F7 (#1575): every bridged range of assets/miami/streets.json has the deck that carries it, or says why none does
 * (assets/miami/deck-links.json, written by tools/miami/py/deck_links.py after crossings_bake.py bakes the decks).
 * The road graph (#1450) reads it so no car is routed off the end of a street into the river.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';
import { BRICKELL_AREA, SOUTH_BEACH_AREA } from '../../../packages/shared/src/world/miami/frame';
import type { Bounds } from '../../../packages/shared/src/world/block';
import { carriagewayPath, type CrossingsData } from '../../../packages/shared/src/world/miami/crossings';

interface Item { id: string; osm: string; class: string; oneway?: string; points: [number, number][]; bridge?: boolean; bridgeAt?: [number, number][] }
interface Range { street: string; at: [number, number]; osmWays: string[]; class: string; name?: string; lengthM: number; cw?: string; s?: [number, number]; offM?: number; offDeck?: number; nonRoutable?: boolean; reason?: string; scenery?: string }
interface Links { meta: { inputs: Record<string, string>; rules: { linkSlackM: number; drivable: string[] } }; ranges: Range[] }

const MANIFEST = resolve(MIAMI_DATA_DIR, '../../tools/miami/py/crossings-manifest.json');
const read = (p: string): string => readFileSync(p, 'utf8');
const links = JSON.parse(read(join(MIAMI_DATA_DIR, 'deck-links.json'))) as Links;
const items = (JSON.parse(read(join(MIAMI_DATA_DIR, 'streets.json'))) as { items: Item[] }).items;
const crossings = JSON.parse(read(join(MIAMI_DATA_DIR, 'crossings.json'))) as CrossingsData;
const drivable = new Set(links.meta.rules.drivable);
const byStreet = new Map(items.map((it) => [it.id, it]));
const cws = new Map(crossings.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, { c, cw }] as const)));
const key = (street: string, at: readonly number[]): string => `${street} ${at.join('-')}`;

/** Points every ~2 m along an item between fractions f0 and f1 of its length, each with the item's direction there. */
function alongDir(it: Item, f0: number, f1: number): [number, number, number, number][] {
  const cum = [0];
  for (let i = 1; i < it.points.length; i++) cum.push(cum[i - 1]! + Math.hypot(it.points[i]![0] - it.points[i - 1]![0], it.points[i]![1] - it.points[i - 1]![1]));
  const len = cum[cum.length - 1]!;
  const n = Math.max(2, Math.ceil(((f1 - f0) * len) / 2) + 1);
  const out: [number, number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const s = (f0 + ((f1 - f0) * k) / (n - 1)) * len;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1]! < s) i++;
    const seg = cum[i + 1]! - cum[i]! || 1;
    const t = Math.max(0, Math.min(1, (s - cum[i]!) / seg));
    const [a, b] = [it.points[i]!, it.points[i + 1]!];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / seg, (b[1] - a[1]) / seg]);
  }
  return out;
}
const along = (it: Item, f0: number, f1: number): [number, number][] => alongDir(it, f0, f1).map(([x, z]) => [x, z]);
const inside = (b: Bounds, [x, z]: [number, number]): boolean => x >= b.west && x <= b.east && z >= b.north && z <= b.south;
const inDetail = (r: Range): boolean => along(byStreet.get(r.street)!, r.at[0], r.at[1]).some((p) => inside(SOUTH_BEACH_AREA, p) || inside(BRICKELL_AREA, p));

describe('deck-links.json (F7 #1575)', () => {
  it('is written from the shipped streets, decks and manifest', () => {
    const sha = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
    expect(links.meta.inputs).toEqual({ streets: sha(join(MIAMI_DATA_DIR, 'streets.json')), crossings: sha(join(MIAMI_DATA_DIR, 'crossings.json')), manifest: sha(MANIFEST) });
  });

  it('has every bridged range of streets.json once: on a deck, or non-routable with a reason', () => {
    const want = new Set(items.flatMap((it) => (it.bridgeAt ?? (it.bridge ? [[0, 1] as [number, number]] : [])).map((at) => key(it.id, at))));
    const got = links.ranges.map((r) => key(r.street, r.at));
    expect(new Set(got).size).toBe(got.length);
    expect(new Set(got)).toEqual(want);
    for (const r of links.ranges) {
      expect(Boolean(r.cw) !== Boolean(r.nonRoutable), key(r.street, r.at)).toBe(true);
      if (r.nonRoutable) expect(r.reason!.length, key(r.street, r.at)).toBeGreaterThan(20);
      // Footways, cycleways and paths are the walk graph's (#1503), never a deck's.
      if (!drivable.has(r.class)) expect(r.nonRoutable, key(r.street, r.at)).toBe(true);
    }
  });

  it('links every drivable bridged street in the detail areas to its deck, but the expressways and the port, which wait on their tickets', () => {
    let linked = 0;
    const waiting = new Map<string, number>();
    for (const r of links.ranges) {
      if (!drivable.has(r.class) || !inDetail(r)) continue;
      if (r.cw) {
        linked++;
        continue;
      }
      // MI4 builds I-95 and I-395 as closed-ended scenery (#1233) and no ticket builds a drivable interchange yet; the
      // port's ramps wait on #1495/#1232. Nothing else in the areas may be left off a deck.
      expect(r.class === 'motorway' || /^expressway|^waits on #\d+/.test(r.reason!), `${key(r.street, r.at)} ${r.class} ${r.name ?? ''}: ${r.reason}`).toBe(true);
      const why = r.reason!.split(':')[0]!;
      waiting.set(why, (waiting.get(why) ?? 0) + 1);
    }
    expect(linked).toBeGreaterThanOrEqual(35);
    for (const [why] of waiting) expect(why, why).toMatch(/^expressway|^waits on #(1495|1232)/);
  });

  it('gives every range outside the areas a deck or a reason naming its ticket', () => {
    for (const r of links.ranges) {
      if (!drivable.has(r.class) || r.cw || inDetail(r)) continue;
      expect(r.reason, key(r.street, r.at)).toMatch(/^expressway|waits on #\d+/);
    }
  });

  /**
   * The two links only partly on their deck (manifest deckLinks with a lower cover): a branch leaving the 5th Street
   * Bridge's north-east abutment at 40 degrees, and a slip merging onto Alton Road's southbound deck from its side. The
   * share of each off its deck, at most; every other link lies wholly on its deck.
   */
  const PARTIAL: Readonly<Record<string, number>> = { '1ca54579-badb-4302-8cb6-b966dea71b7b': 0.35, '32e805ff-b064-4ea0-9cb8-666e23e9b3d7': 0.47 };
  /** ...and how far off the deck's heading each may turn (the manifest's headingDeg); the rest within 35 degrees. */
  const PARTIAL_HEADING: Readonly<Record<string, number>> = { '1ca54579-badb-4302-8cb6-b966dea71b7b': 45, '32e805ff-b064-4ea0-9cb8-666e23e9b3d7': 50 };

  it("puts every link on its deck, measured: its line within the deck's half width, heading its way, on the stretch it names", () => {
    const paths = new Map([...cws].map(([id, { cw }]) => [id, carriagewayPath(cw)]));
    let partial = 0;
    for (const r of links.ranges) {
      if (!r.cw) continue;
      const found = cws.get(r.cw);
      expect(found, r.cw).toBeDefined();
      const { cw } = found!;
      const path = paths.get(r.cw)!;
      const it = byStreet.get(r.street)!;
      const twoWay = it.oneway !== 'forward';
      const reach = cw.widthM / 2 + links.meta.rules.linkSlackM + 0.05;
      const cos = Math.cos(((PARTIAL_HEADING[r.street] ?? 35) * Math.PI) / 180);
      const samples = alongDir(it, r.at[0], r.at[1]);
      let on = 0;
      let [s0, s1] = [Infinity, -Infinity];
      for (const [x, z, dx, dz] of samples) {
        // The nearest point of the deck's centreline (its baked, shifted path: what the game drives).
        let best = Infinity;
        let at = 0;
        let dir: [number, number] = [1, 0];
        for (let i = 0; i + 1 < path.length; i++) {
          const [a, b] = [path[i]!, path[i + 1]!];
          const [vx, vz] = [b.x - a.x, b.z - a.z];
          const L2 = vx * vx + vz * vz || 1e-12;
          const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L2));
          const d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
          if (d < best) [best, at, dir] = [d, a.s + (b.s - a.s) * t, [vx / Math.sqrt(L2), vz / Math.sqrt(L2)]];
        }
        // On the deck, and running its way: a one-way street linked to the opposite direction's twin fails here.
        const dot = dx * dir[0] + dz * dir[1];
        if (best > reach || (twoWay ? Math.abs(dot) : dot) < cos) continue;
        on++;
        [s0, s1] = [Math.min(s0, at), Math.max(s1, at)];
      }
      const off = 1 - on / samples.length;
      const key_ = key(r.street, r.at);
      if (r.street in PARTIAL) {
        partial++;
        expect(off, key_).toBeLessThanOrEqual(PARTIAL[r.street]!);
        expect(r.offDeck, key_).toBeCloseTo(off, 1);
      } else {
        expect(off, `${key_} on ${r.cw}`).toBe(0);
        expect(r.offDeck, key_).toBeUndefined();
      }
      // The stretch it names is where it measures.
      expect(Math.abs(s0 - r.s![0]), `${key_} s0`).toBeLessThan(0.5);
      expect(Math.abs(s1 - r.s![1]), `${key_} s1`).toBeLessThan(0.5);
    }
    expect(partial).toBe(2);
  });

  it("links nothing to a closed-ended scenery deck (I-95's and I-395's mainlines): those ranges are non-routable, naming the deck", () => {
    const kind = new Map(crossings.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, c.kind] as const)));
    let scenery = 0;
    for (const r of links.ranges) {
      if (r.cw) expect(kind.get(r.cw), key(r.street, r.at)).not.toBe('scenery');
      if (r.scenery) {
        expect(kind.get(r.scenery), key(r.street, r.at)).toBe('scenery');
        expect(r.nonRoutable && /^expressway/.test(r.reason!), key(r.street, r.at)).toBe(true);
        scenery++;
      }
    }
    expect(scenery).toBe(38);
  });

  it('carries a street on every low bridge it builds', () => {
    const carried = new Set(links.ranges.map((r) => r.cw));
    let low = 0;
    for (const c of crossings.crossings)
      for (const cw of c.carriageways) {
        if ((cw.deckProfile ?? c.deckProfile) !== 'low') continue;
        expect(carried.has(cw.id), cw.id).toBe(true);
        low++;
      }
    expect(low).toBe(15);
  });

  it('counts what F7 settled: 194 drivable ranges, 66 on a deck, 128 non-routable (38 on scenery decks)', () => {
    const drive = links.ranges.filter((r) => drivable.has(r.class));
    expect(drive.length).toBe(194);
    expect(drive.filter((r) => r.cw).length).toBe(66);
    expect(drive.filter((r) => r.nonRoutable).length).toBe(128);
    expect(drive.filter((r) => r.scenery).length).toBe(38);
  });
});
