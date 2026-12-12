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
import type { CrossingsData } from '../../../packages/shared/src/world/miami/crossings';

interface Item { id: string; osm: string; class: string; points: [number, number][]; bridge?: boolean; bridgeAt?: [number, number][] }
interface Range { street: string; at: [number, number]; osmWays: string[]; class: string; name?: string; lengthM: number; cw?: string; s?: [number, number]; offM?: number; offDeck?: number; nonRoutable?: boolean; reason?: string }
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

/** Points every ~2 m along an item between fractions f0 and f1 of its length. */
function along(it: Item, f0: number, f1: number): [number, number][] {
  const cum = [0];
  for (let i = 1; i < it.points.length; i++) cum.push(cum[i - 1]! + Math.hypot(it.points[i]![0] - it.points[i - 1]![0], it.points[i]![1] - it.points[i - 1]![1]));
  const len = cum[cum.length - 1]!;
  const n = Math.max(2, Math.ceil(((f1 - f0) * len) / 2) + 1);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const s = (f0 + ((f1 - f0) * k) / (n - 1)) * len;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1]! < s) i++;
    const t = Math.max(0, Math.min(1, (s - cum[i]!) / (cum[i + 1]! - cum[i]! || 1)));
    const [a, b] = [it.points[i]!, it.points[i + 1]!];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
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
    expect(linked).toBeGreaterThanOrEqual(69);
    for (const [why] of waiting) expect(why, why).toMatch(/^expressway|^waits on #(1495|1232)/);
  });

  it('gives every range outside the areas a deck or a reason naming its ticket', () => {
    for (const r of links.ranges) {
      if (!drivable.has(r.class) || r.cw || inDetail(r)) continue;
      expect(r.reason, key(r.street, r.at)).toMatch(/^expressway|waits on #\d+/);
    }
  });

  it('puts every link on its deck: its line within the deck, on the stretch of it it names', () => {
    for (const r of links.ranges) {
      if (!r.cw) continue;
      const found = cws.get(r.cw);
      expect(found, r.cw).toBeDefined();
      const { cw } = found!;
      let len = 0;
      for (let i = 1; i < cw.points.length; i++) len += Math.hypot(cw.points[i]![0] - cw.points[i - 1]![0], cw.points[i]![1] - cw.points[i - 1]![1]);
      expect(r.s![0]).toBeGreaterThanOrEqual(-0.1);
      expect(r.s![1]).toBeLessThanOrEqual(len + 0.1);
      expect(r.s![0]).toBeLessThanOrEqual(r.s![1]);
      // Within the deck's half width and the lane slack, but a branch the manifest links that leaves the deck's side
      // (offDeck: the share of it off the deck, the 5th Street Bridge's flare and an Alton Road slip).
      if (r.offDeck === undefined) expect(r.offM!, key(r.street, r.at)).toBeLessThanOrEqual(cw.widthM / 2 + links.meta.rules.linkSlackM + 0.05);
      else expect(r.offDeck).toBeLessThan(0.6);
    }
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

  it('counts what F7 settled: 194 drivable ranges, 104 on a deck', () => {
    const drive = links.ranges.filter((r) => drivable.has(r.class));
    expect(drive.length).toBe(194);
    expect(drive.filter((r) => r.cw).length).toBe(104);
  });
});
