/**
 * Fabric tiles (ticket map v2, #1362, with the 2026-12-11 amendment): the street-band work units the fabric tickets
 * (SB-*, SP-*, BR-*, DT-*, OUT-*, ISL-*) split Miami's ordinary buildings into. TOOLS AND TICKETS ONLY: never a runtime
 * partition (docs/miami/ARCHITECTURE.md section 4). The game's partition is grid.ts (cells, tiles, districts).
 *
 * The rule, as the tickets state it: a footprint goes to the tile its centroid (the plain mean of its outline points)
 * falls in, by its `district` and the real street bands. A street's centreline x at depth z is the median x of the
 * points of every streets.json item with that exact name (classes other than footway and service) within 40 m of z,
 * else the x of the point nearest in z. Every number here is packet-local metres (Ocean Drive and 5th Street), so a
 * move of MIAMI_ORIGIN changes nothing; buildings and streets are read in world metres and moved back by it.
 *
 * (The tile's centroid is the mean vertex the tickets' literal id lists were made with, not grid.ts's owner point:
 * the lists are the contract. The two disagree only where a work unit's edge runs through a building.)
 */
import type { Pt } from './data';

export interface FabricBuilding {
  id: string;
  district: string;
  place?: string | null;
  island?: string;
  footprintSource?: string;
  outline: Pt[];
}

/** #1337's LiDAR traces carry `island`, not MI0's coarser `place`: the island ticket's tile is that of the island's MI0
 * place (Terminal Island goes with Fisher, Monument with Palm; Brickell Key's traces are `brickell` like its towers). */
const TRACE_PLACE: Record<string, string> = {
  'biscayne-island': 'venetian-islands', 'san-marco': 'venetian-islands', 'san-marino': 'venetian-islands',
  'di-lido': 'venetian-islands', 'rivo-alto': 'venetian-islands', 'belle-isle': 'venetian-islands',
  'star-island': 'star-island', 'palm-island': 'palm-island', 'hibiscus-island': 'hibiscus-island',
  'monument-island': 'palm-island', 'fisher-island': 'fisher-island', 'terminal-island': 'fisher-island',
  portmiami: 'dodge-island', 'virginia-key': 'virginia-key', 'watson-causeway': 'watson-island',
};
export interface FabricStreet {
  name?: string | null;
  class: string;
  points: Pt[];
}

const STREETS = ['Collins Avenue', 'Washington Avenue', 'Meridian Avenue', 'Alton Road', 'Brickell Avenue', 'South Miami Avenue', 'Southwest 2nd Avenue', 'Biscayne Boulevard', 'Northwest 2nd Avenue', 'Northeast 2nd Avenue'] as const;
type Street = (typeof STREETS)[number];

/** The rule over a set of streets (world metres) and MIAMI_ORIGIN: tileOf(building) gives its fabric tile id. */
export function fabricTiles(streets: readonly FabricStreet[], origin: readonly [number, number]): { tileOf: (b: FabricBuilding) => string } {
  const local = ([x, z]: Pt): Pt => [x - origin[0], z - origin[1]];
  const lines = new Map<Street, Pt[]>();
  for (const name of STREETS) {
    const pts: Pt[] = [];
    for (const s of streets) if (s.name === name && s.class !== 'footway' && s.class !== 'service') for (const p of s.points) pts.push(local(p));
    if (!pts.length) throw new Error(`fabric tiles: no street "${name}"`);
    lines.set(name, pts);
  }
  const xat = (name: Street, z: number): number => {
    const pts = lines.get(name)!;
    const xs = pts.filter((p) => Math.abs(p[1] - z) < 40).map((p) => p[0]);
    if (!xs.length) return pts.reduce((a, p) => (Math.abs(p[1] - z) < Math.abs(a[1] - z) ? p : a))[0];
    xs.sort((a, b) => a - b);
    return xs[Math.floor(xs.length / 2)]!;
  };

  const southBeach = (x: number, z: number): string => {
    const row = z > 13 ? 'S5' : z > -258 ? '05-07' : z > -519 ? '07-09' : z > -792 ? '09-11' : z > -1041 ? '11-13' : z > -1425 ? '13-15' : z > -1760 ? '15-LR' : z > -1933 ? 'LR-17' : '17-Dade';
    const col = x > xat('Collins Avenue', z) ? 'A' : x > xat('Washington Avenue', z) ? 'B' : x > xat('Meridian Avenue', z) ? 'C' : x > xat('Alton Road', z) ? 'D' : 'E';
    if (row === 'S5') return col === 'A' || col === 'B' ? 'SP-1' : 'SP-2';
    const bands: Record<string, Record<string, string>> = {
      A: { '05-07': 'SB-A1', '07-09': 'SB-A1', '09-11': 'SB-A1' },
      B: { '05-07': 'SB-B1', '07-09': 'SB-B1', '09-11': 'SB-B1', '11-13': 'SB-B2', '13-15': 'SB-B2' },
      C: { '05-07': 'SB-C1', '07-09': 'SB-C1', '09-11': 'SB-C2', '11-13': 'SB-C3', '13-15': 'SB-C4', '15-LR': 'SB-C5' },
      D: { '05-07': 'SB-D1', '07-09': 'SB-D2', '09-11': 'SB-D3', '11-13': 'SB-D4', '13-15': 'SB-D4', '15-LR': 'SB-D5' },
      E: { '05-07': 'SB-E1', '07-09': 'SB-E1', '09-11': 'SB-E1', '11-13': 'SB-E2', '13-15': 'SB-E2' },
    };
    const rest: Record<string, string> = { A: 'SB-A2', B: 'SB-B3', C: 'SB-C6', D: 'SB-D6', E: 'SB-E3' };
    return bands[col]![row] ?? rest[col]!;
  };

  const brickell = (x: number, z: number): string => {
    const row = z < 990 ? 1 : z < 1530 ? 2 : z < 1900 ? 3 : z < 2740 ? 4 : 5;
    if (x > -5800) {
      // Amendment 2026-12-11: the mainland Brickell Bay Drive strip west of x -5600 is Brickell, not Brickell Key.
      if (x < -5600) return z < 990 ? 'BR-1' : z < 1530 ? 'BR-2' : z < 1900 ? 'BR-4' : 'BR-5';
      return 'BR-KEY';
    }
    const col = x > xat('Brickell Avenue', z) ? 'A' : x > xat('South Miami Avenue', z) ? 'B' : x > xat('Southwest 2nd Avenue', z) ? 'C' : 'D';
    if (row === 5) return 'BR-9';
    if (col === 'D') {
      if (row === 1) return x < -7100 ? (z < 400 ? 'BR-W1' : 'BR-W2') : z < 400 ? 'BR-W3' : 'BR-W4';
      if (row === 2) return x < -7280 ? 'BR-W5' : x < -6930 ? 'BR-W6' : 'BR-W7';
      if (row === 3) return x < -7100 ? 'BR-W8' : 'BR-W9';
      return 'BR-8';
    }
    if (row === 1) return 'BR-1';
    if (row === 2) return col === 'C' ? 'BR-3' : 'BR-2';
    if (row === 3) return 'BR-4';
    return col === 'A' ? 'BR-5' : col === 'B' ? 'BR-6' : z < 2300 ? 'BR-7a' : 'BR-7b';
  };

  const downtown = (x: number, z: number): string => {
    const row = z > 80 ? 1 : z > -760 ? 2 : z > -1473 ? 3 : 4;
    const col = x > xat('Biscayne Boulevard', z) + 20 ? 'A' : x > xat('Northeast 2nd Avenue', z) ? 'B' : x > xat('Northwest 2nd Avenue', z) ? 'C' : 'D';
    const east = col === 'A' || col === 'B';
    if (row <= 2 && east) return 'DT-1';
    if (row === 1) return 'DT-2';
    if (row === 2) return col === 'C' ? (z > -350 ? 'DT-3a' : 'DT-3b') : x > -7100 ? 'DT-4a' : 'DT-4b';
    if (row === 3) return col === 'D' ? 'DT-6' : 'DT-5';
    return east ? 'DT-7' : col === 'C' ? 'DT-8' : 'DT-9';
  };

  const tileOf = (b: FabricBuilding): string => {
    const n = b.outline.length;
    const [x, z] = local([b.outline.reduce((s, p) => s + p[0], 0) / n, b.outline.reduce((s, p) => s + p[1], 0) / n]);
    if (b.district === 'south-beach' || b.district === 'south-pointe') return southBeach(x, z);
    if (b.district === 'brickell') return brickell(x, z);
    if (b.district === 'downtown') return downtown(x, z);
    if (b.footprintSource === 'lidar-trace' && b.island && TRACE_PLACE[b.island]) return `ISL-${TRACE_PLACE[b.island]}`;
    const place = b.place ?? null;
    if (place === 'mainland') return z < -600 ? 'OUT-1' : z < 900 ? 'OUT-2' : z < 2100 ? 'OUT-3' : 'OUT-4';
    if (place === null || place === 'miami-beach') {
      // Amendment 2026-12-11: three pockets of Miami Beach `outer` buildings join their neighbours' tiles.
      if (x >= -250 && x <= 200 && z >= 780 && z <= 1020) return x > xat('Washington Avenue', z) ? 'SP-1' : 'SP-2';
      if (x >= -950 && x <= -880 && z >= 50 && z <= 160) return 'SP-2';
      if (x >= -1400 && x <= -1290 && z >= -2100 && z <= -1380) return z > -1425 ? 'SB-E2' : 'SB-E3';
      return 'OUT-5';
    }
    return `ISL-${place}`;
  };
  return { tileOf };
}
