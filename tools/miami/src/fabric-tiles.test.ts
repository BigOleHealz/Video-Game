/**
 * The fabric-tile rule (fabric-tiles.ts: ticket map v2 with the 2026-12-11 amendment), ported as a tools-only check
 * (F1 #1569): every building lands in exactly one work unit, the units hold the counts the ticket map gave them (but
 * for the amendment's moves: BR-KEY's mainland strip to BR-1/2/4/5, three Miami Beach `outer` pockets to SP-1/2 and
 * SB-E2/3), and pilot SB-C2 holds exactly its ticket's 87 ids (#1362). Fabric tiles are never a runtime partition.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN } from './data';
import { fabricTiles, type FabricBuilding, type FabricStreet } from './fabric-tiles';

const buildings = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'buildings.json'), 'utf8')) as { items: FabricBuilding[] }).items;
const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: FabricStreet[] }).items;

/** Footprints per tile (ticket map v2 /mnt/project-files/miami-island/tickets-v2/tiles.json, then the amendment). */
const COUNTS: Record<string, number> = { 'BR-1': 51, 'BR-2': 55, 'BR-3': 63, 'BR-4': 71, 'BR-5': 37, 'BR-6': 92, 'BR-7a': 209, 'BR-7b': 97, 'BR-8': 132, 'BR-9': 46, 'BR-KEY': 24, 'BR-W1': 235, 'BR-W2': 273, 'BR-W3': 27, 'BR-W4': 143, 'BR-W5': 184, 'BR-W6': 188, 'BR-W7': 78, 'BR-W8': 216, 'BR-W9': 109, 'DT-1': 103, 'DT-2': 105, 'DT-3a': 95, 'DT-3b': 42, 'DT-4a': 87, 'DT-4b': 90, 'DT-5': 117, 'DT-6': 143, 'DT-7': 34, 'DT-8': 146, 'DT-9': 132, 'ISL-dodge-island': 108, 'ISL-fisher-island': 135, 'ISL-hibiscus-island': 209, 'ISL-palm-island': 221, 'ISL-star-island': 101, 'ISL-venetian-islands': 584, 'ISL-virginia-key': 93, 'ISL-watson-island': 45, 'OUT-1': 451, 'OUT-2': 707, 'OUT-3': 632, 'OUT-4': 334, 'OUT-5': 70, 'SB-A1': 80, 'SB-A2': 93, 'SB-B1': 57, 'SB-B2': 59, 'SB-B3': 71, 'SB-C1': 109, 'SB-C2': 87, 'SB-C3': 73, 'SB-C4': 134, 'SB-C5': 137, 'SB-C6': 36, 'SB-D1': 97, 'SB-D2': 122, 'SB-D3': 115, 'SB-D4': 168, 'SB-D5': 135, 'SB-D6': 127, 'SB-E1': 29, 'SB-E2': 91, 'SB-E3': 151, 'SP-1': 153, 'SP-2': 174 };

/** #1362's literal list. */
const SB_C2 = 'sb-r6457673,sb-r6464108,sb-r6467622,sb-w255394270,sb-w255394341,sb-w255394381,sb-w255394431,sb-w255394447,sb-w255394450,sb-w255401996,sb-w255401997,sb-w255402004,sb-w255402006,sb-w255402016,sb-w255402045,sb-w255402046,sb-w255402052,sb-w255402057,sb-w255402114,sb-w255402121,sb-w255402125,sb-w255402137,sb-w255402138,sb-w255402139,sb-w255402156,sb-w255402172,sb-w255402176,sb-w255402183,sb-w255402184,sb-w255402228,sb-w255402231,sb-w255402240,sb-w255402247,sb-w255402249,sb-w255402256,sb-w255402262,sb-w255402263,sb-w435237864,sb-w435237876,sb-w435238484,sb-w435386744,sb-w435387605,sb-w435389076,sb-w435389140,sb-w435390832,sb-w435513193,sb-w435519835,sb-w435531825,sb-w435537557,sb-w435539181,sb-w435539229,sb-w435539395,sb-w435540348,sb-w435541303,sb-w435565735,sb-w435568987,sb-w435574591,sb-w435578113,sb-w435578688,sb-w435586889,sb-w435587551,sb-w435737769,sb-w435739611,sb-w435739780,sb-w435805491,sb-w435806896,sb-w435848926,sb-w435883748,sb-w435883804,sb-w436032944,sb-w436035094,sb-w436037142,sb-w436040544,sb-w436041157,sb-w436121623,sb-w436125906,sb-w481296586,sb-w481296587,sb-w481296588,sb-w481296591,sb-w481296595,sb-w481296596,sb-w481296597,sb-w481296598,sb-w481296600,sb-w481296601,sb-w481296602'.split(',');

describe('fabric tiles (tools and tickets only; F1 #1569)', () => {
  const { tileOf } = fabricTiles(streets, MIAMI_ORIGIN);
  const by = new Map<string, string[]>();
  for (const b of buildings) {
    const t = tileOf(b);
    (by.get(t) ?? by.set(t, []).get(t)!).push(b.id);
  }

  it('puts every footprint in exactly one tile, with the counts the ticket map (and its amendment) gave', () => {
    expect([...by.values()].reduce((n, ids) => n + ids.length, 0)).toBe(buildings.length);
    // The ticket map counted the OSM footprints; #1337's LiDAR traces (ot-lt-*) came later and go to island tiles.
    const osm = [...by].map(([t, ids]) => [t, ids.filter((id) => !id.startsWith('ot-lt-')).length] as const);
    expect(Object.fromEntries(osm.filter(([, n]) => n > 0))).toEqual(COUNTS);
    for (const [t, ids] of by) for (const id of ids) if (id.startsWith('ot-lt-')) expect(t, id).toMatch(/^(ISL-|BR-KEY$)/);
  });

  it("gives pilot SB-C2 exactly its ticket's 87 footprints", () => {
    expect(by.get('SB-C2')!.sort()).toEqual(SB_C2);
  });
});
