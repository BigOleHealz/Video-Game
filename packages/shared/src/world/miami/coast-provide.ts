import type { CoastPiece } from './coast-data';
import { MIAMI_LANDS, miamiCoastReady, setMiamiCoast } from './lands';
import { mooringGaps } from './harbour';

/**
 * Bringing in Miami's coast: the rings (coast-data.ts) and the seawall gaps where the crossings land (crossings-data.ts
 * COAST_LANDINGS). Lazy, like the data it decodes (`@game/shared/miami-crossings-code`): only lands.ts's small table and
 * its hulls sit in the client's entry chunk.
 */

/** A piece's ring, decoded from decimetre steps (coast-data.ts) to world metres. */
function decode(piece: CoastPiece): [number, number][] {
  const d = piece.d.split(',').map(Number);
  const ring: [number, number][] = [];
  let x = d[0]!;
  let z = d[1]!;
  ring.push([x / 10, z / 10]);
  for (let k = 2; k + 1 < d.length; k += 2) {
    x += d[k]!;
    z += d[k + 1]!;
    ring.push([x / 10, z / 10]);
  }
  return ring;
}

/**
 * The coast's seawall edges at the crossings' landings (crossings-data.ts COAST_LANDINGS, baked against the same coast):
 * per land name, edge index to mode, 0 no seawall, 2 the parapet without its rail.
 */
export function decodeLandings(rows: readonly (readonly [string, string])[]): Map<string, ReadonlyMap<number, 0 | 2>> {
  const out = new Map<string, ReadonlyMap<number, 0 | 2>>();
  for (const [land, edges] of rows) {
    const m = new Map<number, 0 | 2>();
    for (const e of edges.split(',')) {
      const [i, mode] = e.split(':').map(Number);
      m.set(i!, mode === 2 ? 2 : 0);
    }
    out.set(land, m);
  }
  return out;
}

/**
 * Gives every Miami land its real ring, from coast-data.ts (`import { COAST_PIECES } from '@game/shared/miami-coast'`), and
 * its seawall's gaps where the crossings land (`import { COAST_LANDINGS } from '@game/shared/miami-crossings'`).
 * Idempotent; call it before anything builds Miami's ground, walls or colliders. The boxes don't move (the table's box is
 * the ring's), only the outline does, and every cache of a ring's grid or triangles is keyed by the ring itself. The gaps
 * are set with the rings, so nothing ever sees a ring without its gaps.
 */
export function provideMiamiCoast(pieces: readonly CoastPiece[], landings: readonly (readonly [string, string])[]): void {
  if (miamiCoastReady()) return;
  if (pieces.length !== MIAMI_LANDS.length) throw new Error('Miami coast data does not match its lands table');
  const gaps = decodeLandings(landings);
  for (const name of gaps.keys()) if (!MIAMI_LANDS.some((l) => l.name === name)) throw new Error(`Miami landings name no land ${name}`);
  const rings = pieces.map((p, i) => {
    if (p.name !== MIAMI_LANDS[i]!.name) throw new Error(`Miami coast data out of order at ${p.name}`);
    return Object.freeze(decode(p));
  });
  // Docks meet the walls (Miami Beach Marina's, marina.ts; Miamarina's and the river's, harbour.ts): the rail opens
  // over those edges, the parapet stands, and a gangway climbs over it. A crossing's own gap on the same edge wins.
  const byName = (name: string) => {
    const i = MIAMI_LANDS.findIndex((l) => l.name === name);
    return i >= 0 ? rings[i] : undefined;
  };
  for (const [name, docks] of mooringGaps(byName)) {
    const merged = new Map<number, 0 | 2>(docks);
    for (const [edge, mode] of gaps.get(name) ?? []) merged.set(edge, mode);
    gaps.set(name, merged);
  }
  setMiamiCoast(Object.freeze(rings), Object.freeze(MIAMI_LANDS.map((l) => gaps.get(l.name))));
}
