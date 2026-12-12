import { CROSSING_BOX, type ZonePiece } from '../../physics';
import { miamiToWorld } from './frame';
import { tileAt, tileKey } from './grid';
import { miamiGroundY } from './ground';

/**
 * South Beach's lifeguard stations (#1447, docs/MIAMI-ISLAND.md "Slice 3": "lifeguard towers you can climb") and the
 * Ocean Rescue headquarters behind the 10th Street station. Every station is the one reused stand
 * (props/beach/lifeguard-tower, client/src/miami/stations-view.ts) in its own paint, at its real beach access, the hut
 * looking out to sea and the stair down the landward side; the owner's rule (reuse before you build, 2026-12-11): the
 * real towers differ mostly in colour (and are artworks we don't copy), so the variety is paint. Its own module, kept
 * out of the shared barrel: the server reads it through the crossings' lazy module (crossings-physics.ts), the client
 * through the lazy Miami chunk.
 *
 * Positions are packet-local (metres from Ocean Drive and 5th), each the centroid of the station's OSM stand way
 * (assets/miami/buildings.json; landmarks.json's `site` for the same key, a test ties them). `yaw` turns the stand (as
 * three's rotation.y) so its hut front (the model's -z) faces the sea: the seaward normal of the beach's waterline
 * (the coast's sand land) smoothed over 120 m of shore, a test checks it within 10°.
 */

export interface MiamiStationPaint {
  /** The hut's walls and roof (the model's `base3`). */
  hut: number;
  /** The handrails (`base2`). */
  rail: number;
  /** The deck, stair and stilts (`base1`). */
  frame: number;
  /** Six colours striped across the hut's walls instead of `hut` (the 12th Street rainbow, its identifying cue). */
  stripes?: readonly number[];
}

export interface MiamiStation {
  /** landmarks.json key. */
  key: string;
  /** Real and game name (a public place: the real name is kept). */
  name: string;
  /** The OSM stand way it stands on (assets/miami/buildings.json id): the blockout draws no massing for it. */
  buildingId: string;
  /** Packet-local centre. */
  x: number;
  z: number;
  /** rotation.y of the stand: its hut front (-z) to the sea. */
  yaw: number;
  /** Scale of the stand (1 as built: a 4.1 by 4.3 m stand, deck 2.27 m up; 1.15 at 10th Street, whose OSM hut is twice the others' area). */
  scale: number;
  paint: MiamiStationPaint;
  /** Where the paint comes from: the facade record's colours, or our own pick (no colours in the record). */
  paintSource: 'record' | 'ours';
}

const WHITE = 0xf2efe6;

/**
 * North to south along the beach, 5th Street to 17th. Colours from the facade records where they give any (8th, 10th,
 * 12th, 15th: landmark-facades-v3.csv, via landmarks.json `colors`), otherwise our own bright picks (docs/miami/
 * approximations.md); no two stations share a scheme (a test).
 */
export const MIAMI_STATIONS: readonly MiamiStation[] = [
  { key: 'lifeguard-5th', name: '5th Street Lifeguard Tower', buildingId: 'sb-w567439892', x: 207.75, z: 13.79, yaw: -1.739, scale: 1, paint: { hut: 0x2fb5ad, rail: 0xf26b5b, frame: WHITE }, paintSource: 'ours' },
  { key: 'lifeguard-6th', name: '6th Street Lifeguard Tower', buildingId: 'sb-w567439894', x: 259.65, z: -161.3, yaw: -1.867, scale: 1, paint: { hut: 0xf2d24b, rail: 0x3f9fdc, frame: WHITE }, paintSource: 'ours' },
  { key: 'lifeguard-8th', name: '8th Street Lifeguard Tower', buildingId: 'sb-w567439897', x: 316.5, z: -369.39, yaw: -1.793, scale: 1, paint: { hut: 0x204578, rail: 0xbd2934, frame: 0xf2efe6 }, paintSource: 'record' },
  { key: 'lifeguard-10th', name: '10th Street Lifeguard Tower', buildingId: 'sb-w795003997', x: 356.21, z: -610.78, yaw: -1.686, scale: 1.15, paint: { hut: 0xe85d9f, rail: 0x75c45d, frame: 0xf29f34 }, paintSource: 'record' },
  {
    key: 'lifeguard-12th',
    name: '12th Street Lifeguard Tower',
    buildingId: 'sb-w567439899',
    x: 378.46,
    z: -843.41,
    yaw: -1.595,
    scale: 1,
    paint: { hut: 0xe8d43d, rail: 0x4481c0, frame: WHITE, stripes: [0xdb3145, 0xed8c31, 0xe8d43d, 0x5ead5a, 0x4481c0, 0x8a53a0] },
    paintSource: 'record',
  },
  { key: 'lifeguard-13th', name: '13th Street Lifeguard Tower', buildingId: 'sb-w567439901', x: 398.81, z: -1018.35, yaw: -1.692, scale: 1, paint: { hut: 0xf59ac0, rail: 0x7fdcc0, frame: WHITE }, paintSource: 'ours' },
  { key: 'lifeguard-14th', name: '14th Street Lifeguard Tower', buildingId: 'sb-w567439904', x: 429.14, z: -1215.01, yaw: -1.645, scale: 1, paint: { hut: 0xf28a30, rail: 0x1f8a8a, frame: WHITE }, paintSource: 'ours' },
  { key: 'lifeguard-15th', name: '15th Street Lifeguard Tower', buildingId: 'sb-w567439906', x: 447.62, z: -1445.97, yaw: -1.691, scale: 1, paint: { hut: 0x3c9ad6, rail: WHITE, frame: 0xbed34d }, paintSource: 'record' },
  { key: 'lifeguard-lincoln', name: 'Lincoln Road Lifeguard Tower', buildingId: 'sb-w567439907', x: 505.68, z: -1785.98, yaw: -1.739, scale: 1, paint: { hut: 0xa68bd6, rail: 0xf2c84b, frame: WHITE }, paintSource: 'ours' },
  { key: 'lifeguard-17th', name: '17th Street Lifeguard Tower', buildingId: 'sb-w567439910', x: 527.32, z: -1967.61, yaw: -1.731, scale: 1, paint: { hut: 0x49c2a2, rail: 0xd9447a, frame: WHITE }, paintSource: 'ours' },
];

/** The stands' OSM way ids: the blockout draws no massing and makes no collider for them (the stations do). */
export const MIAMI_STATION_BUILDINGS: ReadonlySet<string> = new Set(MIAMI_STATIONS.map((s) => s.buildingId));

/**
 * The stand as built (props/beach/lifeguard-tower, measured off its mesh; metres, the model's own axes, feet at y 0):
 * the deck and the hut on it, the stair down the +z side running along +x from a landing at the deck's -x end.
 */
export const STATION_STAND = {
  /** The deck's plan (x west..east, z front..back) and its top. */
  deck: { x0: -2.05, x1: 1.87, z0: -1.96, z1: 1.16, top: 2.27 },
  /** The hut's walls (to the eaves) and its roof slab. */
  hut: { x0: -1.0, x1: 0.86, z0: -1.92, z1: 0.31, top: 4.3 },
  roof: { x0: -1.37, x1: 1.35, z0: -2.37, z1: 1.55, y0: 4.3, y1: 4.58 },
  /** The rail's top over the deck. */
  rail: 3.03,
  /** The stair's strip (z), its top (x, y: at the landing) and foot (x, on the sand). */
  stair: { z0: 1.28, z1: 2.37, topX: -1.2, topY: 2.1, footX: 2.1 },
} as const;

/**
 * The Ocean Rescue headquarters (#1447 AC6): a pale rounded Streamline pavilion between the Beachwalk and the sand at
 * the 10th Street access. No footprint in our data: centred on the NOAA 2021 LiDAR roof no OSM footprint holds
 * (landmarks.json `ocean-rescue-hq` site, 215 m², ±5 m), its long side along the shore; its size and the upper lookout
 * are estimates (docs/miami/approximations.md). The roof's 6.19 m is the LiDAR's.
 */
export const OCEAN_RESCUE_HQ = {
  key: 'ocean-rescue-hq',
  name: 'Miami Beach Ocean Rescue Headquarters',
  x: 183.53,
  z: -622.95,
  /** rotation.y: its seaward face (local -z) to the sea, as the stations' yaw. */
  yaw: -1.575,
  /** Plan (m): along the shore (local x) and deep (local z), the ends rounded with `radius`. */
  length: 20,
  depth: 10.8,
  radius: 5.4,
  /** The pavilion's roof and its parapet, and the lookout's (the LiDAR roof). */
  storey: 4.2,
  parapet: 4.8,
  lookout: { length: 7.2, depth: 5.4, top: 6.19, offsetZ: -1.2 },
  wall: 0xf2ece0,
  trim: 0x343e43,
} as const;

/** A station's world centre. */
export function stationWorld(s: { x: number; z: number }): { x: number; z: number } {
  return miamiToWorld(s.x, s.z);
}

/** A point in a stand's own frame (scaled, turned by yaw as three's rotation.y) in the world. */
export function standPoint(s: { x: number; z: number; yaw: number; scale?: number }, lx: number, lz: number): { x: number; z: number } {
  const w = stationWorld(s);
  const k = s.scale ?? 1;
  const [c, n] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  return { x: w.x + (lx * c + lz * n) * k, z: w.z + (-lx * n + lz * c) * k };
}

/**
 * A station's colliders as zone boxes (CROSSING_BOX numbers each: centre, half sizes, quaternion, flags 1 = ground):
 * the deck, the stair and its landing (ground: stood on and walked up; 32° at most, under the walker's 45°), the hut
 * and its roof, the rail round the deck's open sides, and the corner stilts. Feet on Miami's ground at its centre.
 */
export function stationBoxes(s: MiamiStation, ground = miamiGroundY): number[] {
  const out: number[] = [];
  const k = s.scale;
  const w = stationWorld(s);
  const base = ground(w.x, w.z);
  const D = STATION_STAND.deck;
  const H = STATION_STAND.hut;
  const R = STATION_STAND.roof;
  const S = STATION_STAND.stair;
  // A box from its local min/max corners (metres as built), pitched about its own z by `pitch` (rad).
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, isGround: boolean, pitch = 0): void => {
    const c = standPoint(s, (x0 + x1) / 2, (z0 + z1) / 2);
    // q = qy(yaw) * qz(pitch).
    const [hy, hp] = [s.yaw / 2, pitch / 2];
    const [cy, sy, cp, sp] = [Math.cos(hy), Math.sin(hy), Math.cos(hp), Math.sin(hp)];
    out.push(c.x, base + ((y0 + y1) / 2) * k, c.z, ((x1 - x0) / 2) * k, ((y1 - y0) / 2) * k, ((z1 - z0) / 2) * k, sy * sp, sy * cp, cy * sp, cy * cp, isGround ? 1 : 0);
  };
  box(D.x0, D.x1, D.top - 0.25, D.top, D.z0, D.z1, true);
  // The landing at the stair's head, and the stair as one tilted slab: its top on the treads' nosing line.
  box(D.x0, S.topX, S.topY - 0.2, S.topY, D.z1 - 0.05, S.z1, true);
  const run = S.footX - S.topX;
  const pitch = -Math.atan2(S.topY, run);
  const len = Math.hypot(run, S.topY);
  const t = 0.16;
  // The slab's middle sits t/2 under the line's middle, square to it.
  const [mx, my] = [(S.topX + S.footX) / 2 + (t / 2) * Math.sin(pitch), S.topY / 2 - (t / 2) * Math.cos(pitch)];
  box(mx - len / 2, mx + len / 2, my - t / 2, my + t / 2, S.z0, S.z1, true, pitch);
  box(H.x0, H.x1, D.top, H.top, H.z0, H.z1, false);
  box(R.x0, R.x1, R.y0, R.y1, R.z0, R.z1, false);
  // The rail: the front, both ends, and the back but for the stair's opening at the landing.
  const r = 0.04;
  box(D.x0, D.x1, D.top, STATION_STAND.rail, D.z0 - r, D.z0 + r, false);
  box(D.x0 - r, D.x0 + r, D.top, STATION_STAND.rail, D.z0, D.z1, false);
  box(D.x1 - r, D.x1 + r, D.top, STATION_STAND.rail, D.z0, D.z1, false);
  box(S.topX + 0.3, D.x1, D.top, STATION_STAND.rail, D.z1 - r, D.z1 + r, false);
  // The stilts at the deck's corners (people walk under the deck between them).
  const p = 0.11;
  for (const [x, z] of [[D.x0 + p, D.z0 + p], [D.x1 - p, D.z0 + p], [D.x0 + p, D.z1 - p], [D.x1 - p, D.z1 - p]] as const) box(x - p, x + p, 0, D.top - 0.25, z - p, z + p, false);
  return out;
}

/**
 * The headquarters' colliders: the pavilion as a box between its rounded ends and the ends as a ring of boxes, the
 * lookout on its roof. None of it is ground: cars and shots meet its walls.
 */
export function hqBoxes(ground = miamiGroundY): number[] {
  const out: number[] = [];
  const Q = OCEAN_RESCUE_HQ;
  const w = stationWorld(Q);
  const base = ground(w.x, w.z);
  const at = { x: Q.x, z: Q.z, yaw: Q.yaw };
  const [cy, sy] = [Math.cos(Q.yaw / 2), Math.sin(Q.yaw / 2)];
  const box = (lx: number, lz: number, hx: number, y0: number, y1: number, hz: number, isGround: boolean, turn = 0): void => {
    const c = standPoint(at, lx, lz);
    // q = qy(yaw) * qy(turn).
    const [ct, st] = [Math.cos(turn / 2), Math.sin(turn / 2)];
    out.push(c.x, base + (y0 + y1) / 2, c.z, hx, (y1 - y0) / 2, hz, 0, sy * ct + cy * st, 0, cy * ct - sy * st, isGround ? 1 : 0);
  };
  const straight = Q.length / 2 - Q.radius;
  box(0, 0, straight, 0, Q.storey, Q.depth / 2, false);
  // Each rounded end as boxes fanned round its centre (8 a half circle), roofed.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI - Math.PI / 2;
      const [dx, dz] = [Math.cos(a) * side, Math.sin(a)];
      const rr = Q.radius * 0.5;
      box(side * straight + dx * rr, dz * rr, rr, 0, Q.storey, Q.radius * Math.sin(Math.PI / 16) * 1.05, false, -Math.atan2(dz, dx));
    }
  }
  const L = Q.lookout;
  box(0, L.offsetZ, L.length / 2, Q.storey, L.top, L.depth / 2, false);
  return out;
}

/** Grouped by Miami tile, so they load and free with the tile they stand in (residency.ts). */
function piecesOf(groups: readonly { x: number; z: number; boxes: number[] }[]): ZonePiece[] {
  const byTile = new Map<number, { nums: number[]; west: number; east: number; north: number; south: number }>();
  for (const g of groups) {
    const w = stationWorld(g);
    const { tx, tz } = tileAt(w.x, w.z);
    const key = tileKey(tx, tz);
    let t = byTile.get(key);
    if (!t) byTile.set(key, (t = { nums: [], west: Infinity, east: -Infinity, north: Infinity, south: -Infinity }));
    t.nums.push(...g.boxes);
    for (let k = 0; k < g.boxes.length; k += CROSSING_BOX) {
      const [x, z, r] = [g.boxes[k]!, g.boxes[k + 2]!, Math.hypot(g.boxes[k + 3]!, g.boxes[k + 5]!)];
      t.west = Math.min(t.west, x - r);
      t.east = Math.max(t.east, x + r);
      t.north = Math.min(t.north, z - r);
      t.south = Math.max(t.south, z + r);
    }
  }
  return [...byTile].map(([tile, t]) => ({ west: t.west, east: t.east, north: t.north, south: t.south, cost: t.nums.length / CROSSING_BOX, boxes: Float32Array.from(t.nums), tile }));
}

const PIECES = new WeakMap<readonly MiamiStation[], readonly ZonePiece[]>();

/** Every station's and the headquarters' collider pieces (a derived table of constant data, worked out once a process; Rapier copies what it's given). */
export function stationPieces(stations: readonly MiamiStation[] = MIAMI_STATIONS): readonly ZonePiece[] {
  let pieces = PIECES.get(stations);
  if (!pieces) PIECES.set(stations, (pieces = piecesOf([...stations.map((s) => ({ x: s.x, z: s.z, boxes: stationBoxes(s) })), { x: OCEAN_RESCUE_HQ.x, z: OCEAN_RESCUE_HQ.z, boxes: hqBoxes() }])));
  return pieces;
}
