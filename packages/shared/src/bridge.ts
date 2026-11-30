import { WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * The bay's bridges: elevated bascule bridges on every north-south `bridge` land (the causeway and the
 * Lantern Bridge). The road climbs from street level at each end, eased in and out of an even grade, to
 * BRIDGE_RISE over the water, and runs level across the leaf piers and the 18 m opening at mid-span.
 * Closed, the deck's underside clears small boats; the opening's two leaves lift to LEAF_OPEN at most, low
 * enough that a fast car can launch off one and land on the other.
 *
 * Everything here is pure, so the server, the client's prediction and the renderer share one deck: road
 * height, grade and clearance at any point, and where the piers and columns stand in the water. A bridge's
 * opening angle (0 closed) comes from the room's bridge state.
 */

/** Road height over street level at the crest (m): 3.45 m over the water. */
export const BRIDGE_RISE = 2.55;
/** The ramps ease in and out of their grade over this much road at the foot and the crest (m). */
export const RAMP_EASE = 4;
/** Deck structure under the road (m): its underside is the clearance a boat must pass under. */
export const DECK_DEPTH = 0.7;
/** Each leaf's length (m); the two meet at mid-span. */
export const LEAF_LENGTH = 9;
/** The most a leaf lifts (rad): about 20 degrees, so the tips rise 3 m and part by about a metre. */
export const LEAF_OPEN = (20 * Math.PI) / 180;
/** Level road over each hinge before the opening (m): the ramps' crests ease in over the leaf piers. */
export const CREST_FLAT = 2;
/** Parapet height over the road (m), and its thickness at each side of the deck. */
export const PARAPET_HEIGHT = 1.05;
export const BRIDGE_PARAPET = 0.4;

export interface Bridge {
  name: string;
  /** Centre line and full width (x), and the south and north ends (z, south > north). */
  x: number;
  width: number;
  south: number;
  north: number;
  /** The opening between the two leaf piers: the south leaf hinges at openSouth, the north at openNorth. */
  openSouth: number;
  openNorth: number;
  /** Leaf piers run this far back from the opening, and stand this wide across the bridge. */
  pierLength: number;
  pierWidth: number;
  /** Pier bents along the ramps: their spacing, the half-spacing of each bent's two columns, the column size. */
  bentSpacing: number;
  columnOffset: number;
  column: number;
}

/** A bascule bridge on a north-south bridge land, with its 18 m opening at mid-span. */
export function bridgeOn(land: Land): Bridge {
  const mid = (land.south + land.north) / 2;
  return {
    name: land.name,
    x: (land.west + land.east) / 2,
    width: land.east - land.west,
    south: land.south,
    north: land.north,
    openSouth: mid + LEAF_LENGTH,
    openNorth: mid - LEAF_LENGTH,
    pierLength: 8,
    pierWidth: 25,
    bentSpacing: 12,
    columnOffset: 6,
    column: 1.4,
  };
}

/** Every bridge in a layout's lands. */
export const bridgesOf = (lands: readonly Land[]): Bridge[] => lands.filter((l) => l.kind === 'bridge').map(bridgeOn);

/** Horizontal length of each ramp, from an end to the level crest CREST_FLAT short of the opening. */
export const rampLength = (b: Bridge): number => b.south - (b.openSouth + CREST_FLAT);

/** The ramps' even grade between the eased ends (rise over run). */
export const rampGrade = (b: Bridge): number => BRIDGE_RISE / (rampLength(b) - RAMP_EASE);

/** Road height over street level `u` metres up a ramp from its foot, and its grade there (dh/du). */
function ramp(b: Bridge, u: number): { h: number; grade: number } {
  const r = rampLength(b);
  const g = rampGrade(b);
  const e = RAMP_EASE;
  if (u <= 0) return { h: 0, grade: 0 };
  if (u >= r) return { h: BRIDGE_RISE, grade: 0 };
  if (u < e) return { h: (g * u * u) / (2 * e), grade: (g * u) / e };
  if (u <= r - e) return { h: g * (u - e / 2), grade: g };
  const w = r - u;
  return { h: BRIDGE_RISE - (g * w * w) / (2 * e), grade: (g * w) / e };
}

/**
 * The road at axial position `z` with the leaves at `angle` (0 closed): its height over street level and
 * its grade along -z (positive climbing northward), or null in the gap between raised leaves.
 */
export function deckAt(b: Bridge, z: number, angle = 0): { h: number; grade: number } | null {
  if (z >= b.openSouth + CREST_FLAT) {
    const r = ramp(b, b.south - z);
    return { h: r.h, grade: r.grade };
  }
  if (z <= b.openNorth - CREST_FLAT) {
    const r = ramp(b, z - b.north);
    return { h: r.h, grade: -r.grade };
  }
  if (z >= b.openSouth || z <= b.openNorth || angle <= 0) return { h: BRIDGE_RISE, grade: 0 };
  const tan = Math.tan(angle);
  const reach = LEAF_LENGTH * Math.cos(angle);
  // The south leaf rises northward from its hinge; the north leaf rises southward from its own.
  if (z >= b.openSouth - reach) return { h: BRIDGE_RISE + (b.openSouth - z) * tan, grade: tan };
  if (z <= b.openNorth + reach) return { h: BRIDGE_RISE + (z - b.openNorth) * tan, grade: -tan };
  return null;
}

/** Whether (x, z) is over a bridge's footprint (its full width, end to end). */
export const overBridge = (b: Bridge, x: number, z: number): boolean => Math.abs(x - b.x) <= b.width / 2 && z <= b.south && z >= b.north;

/**
 * The road under (x, z) on any of `bridges` (angles by index, 0 or missing closed): `undefined` off every
 * bridge, null over the gap between raised leaves, else the road's height and grade.
 */
export function bridgeSurface(bridges: readonly Bridge[], x: number, z: number, angles?: readonly number[]): { h: number; grade: number } | null | undefined {
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i]!;
    if (overBridge(b, x, z)) return deckAt(b, z, angles?.[i] ?? 0);
  }
  return undefined;
}

/**
 * Air under a bridge at (x, z), from the water up to the deck's underside (m), or Infinity where nothing
 * is overhead (off the bridge, or in the gap between raised leaves).
 */
export function clearanceAt(bridges: readonly Bridge[], x: number, z: number, angles?: readonly number[]): number {
  const s = bridgeSurface(bridges, x, z, angles);
  if (!s) return Infinity;
  return s.h - DECK_DEPTH - WATER_LEVEL;
}

/** Z of each pier bent along both ramps (not under the leaf piers). */
export function bentPositions(b: Bridge): number[] {
  const out: number[] = [];
  for (let z = b.south - b.bentSpacing; z > b.openSouth + b.pierLength + 2; z -= b.bentSpacing) out.push(z);
  for (let z = b.north + b.bentSpacing; z < b.openNorth - b.pierLength - 2; z += b.bentSpacing) out.push(z);
  return out;
}

/** An axis-aligned footprint in the water: x0..x1, z0..z1. */
export interface WaterRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Everything a bridge stands in the water on: each bent's two columns and the two leaf piers. */
export function bridgeFootprints(b: Bridge): WaterRect[] {
  const out: WaterRect[] = [];
  const h = b.column / 2;
  for (const z of bentPositions(b)) {
    for (const side of [-1, 1]) out.push({ x0: b.x + side * b.columnOffset - h, x1: b.x + side * b.columnOffset + h, z0: z - h, z1: z + h });
  }
  out.push({ x0: b.x - b.pierWidth / 2, x1: b.x + b.pierWidth / 2, z0: b.openSouth, z1: b.openSouth + b.pierLength });
  out.push({ x0: b.x - b.pierWidth / 2, x1: b.x + b.pierWidth / 2, z0: b.openNorth - b.pierLength, z1: b.openNorth });
  return out;
}

/** A box tilted about x only (a length of deck along a north-south bridge), for colliders. */
export interface DeckSlab {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** Rotation about x: the quaternion's x and w (y and z are 0). */
  qx: number;
  qw: number;
}

/** The deck is cut into lengths this long (m) for colliders and drawing, so shots meet the road where it's drawn. */
export const DECK_STEP = 2;

/** Stations along a bridge from its south end to its north end, DECK_STEP apart, with the crest's ends and the leaves' hinges and tips among them. */
export function deckStations(b: Bridge): number[] {
  const keep = [b.south, b.openSouth + CREST_FLAT, b.openSouth, (b.openSouth + b.openNorth) / 2, b.openNorth, b.openNorth - CREST_FLAT, b.north];
  const out: number[] = [];
  for (let i = 0; i < keep.length - 1; i++) {
    const [a, c] = [keep[i]!, keep[i + 1]!];
    const n = Math.max(1, Math.ceil((a - c) / DECK_STEP));
    for (let k = 0; k < n; k++) out.push(a + ((c - a) * k) / n);
  }
  out.push(b.north);
  return out;
}

/**
 * The closed deck as slabs `thickness` deep under a band of the road (x from `x0` to `x1`), one per station
 * interval, each a flat chord of the profile, at street-relative height.
 */
export function deckSlabs(b: Bridge, x0 = b.x - b.width / 2, x1 = b.x + b.width / 2, thickness = 0.5, raise = 0): DeckSlab[] {
  const out: DeckSlab[] = [];
  const st = deckStations(b);
  const hy = thickness / 2;
  for (let i = 0; i < st.length - 1; i++) {
    const [za, zb] = [st[i]!, st[i + 1]!];
    const [ha, hb] = [deckAt(b, za)!.h + raise, deckAt(b, zb)!.h + raise];
    // Rising northward (towards -z) is a positive turn about x.
    const phi = Math.atan2(hb - ha, za - zb);
    const [c, s] = [Math.cos(phi), Math.sin(phi)];
    // Down from the chord's midpoint along the slab's normal (0, cos, sin) by half its thickness.
    out.push({
      x: (x0 + x1) / 2,
      y: (ha + hb) / 2 - hy * c,
      z: (za + zb) / 2 - hy * s,
      hx: (x1 - x0) / 2,
      hy,
      hz: Math.hypot(za - zb, hb - ha) / 2,
      qx: Math.sin(phi / 2),
      qw: Math.cos(phi / 2),
    });
  }
  return out;
}

/**
 * Where people and cars stand at (x, z): the road over a bridge (the gap between raised leaves is null),
 * else undefined, for the caller's own ground (the street, or a beach's slope).
 */
export function deckHeight(bridges: readonly Bridge[], x: number, z: number, angles?: readonly number[]): number | null | undefined {
  const s = bridgeSurface(bridges, x, z, angles);
  return s === undefined ? undefined : s && s.h;
}

/** The road's tilt under a car at (x, z) heading `yaw`: its nose-up pitch and right-side-up roll (rad). 0, 0 off the bridges. */
export function roadTilt(bridges: readonly Bridge[], x: number, z: number, yaw: number, angles?: readonly number[]): { pitch: number; roll: number } {
  const s = bridgeSurface(bridges, x, z, angles);
  if (!s) return { pitch: 0, roll: 0 };
  // The grade climbs along -z: forward is (-sin, -cos), right is (cos, -sin).
  return { pitch: Math.atan(s.grade * Math.cos(yaw)), roll: Math.atan(s.grade * Math.sin(yaw)) };
}
