import { WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * The bay's bridges: elevated bascule bridges on every `bridge` land (the causeway and the Lantern Bridge run north to
 * south; the military island's bridge, in rooms that have the island, runs east to west). The road climbs from street level at each end, eased in and out of an even grade, to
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

/**
 * A bridge's measurements are in its own frame, where it runs north to south: `x` across it, `z` along it. A
 * north-south bridge's frame is the world's. An east-west bridge's frame is the world turned a quarter (`toLocal`):
 * local x is world z, local z is world -x, so its "south" end is the west end and its "north" end the east end. Every
 * function here that takes a world position converts it; the axial ones (deckAt, gateLines, leafOf, nearestTip,
 * deckStations, bentPositions, deckSlabs) work in the bridge's frame.
 */
export interface Bridge {
  name: string;
  /** Which way it runs in the world. */
  axis: 'ns' | 'ew';
  /** Centre line and full width (local x), and the south and north ends (local z, south > north). */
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

/** A bascule bridge on a bridge land, with its 18 m opening at mid-span. It runs along the land's longer side. */
export function bridgeOn(land: Land): Bridge {
  const ew = land.east - land.west > land.south - land.north;
  // In the bridge's frame (see Bridge): an east-west land's z range is its width, and -x runs along it.
  const [x0, x1, south, north] = ew ? [land.north, land.south, -land.west, -land.east] : [land.west, land.east, land.south, land.north];
  const mid = (south + north) / 2;
  return {
    name: land.name,
    axis: ew ? 'ew' : 'ns',
    x: (x0 + x1) / 2,
    width: x1 - x0,
    south,
    north,
    openSouth: mid + LEAF_LENGTH,
    openNorth: mid - LEAF_LENGTH,
    pierLength: 8,
    pierWidth: 25,
    bentSpacing: 12,
    columnOffset: 6,
    column: 1.4,
  };
}

/** A world position in the bridge's own frame: [across, along]. */
export const toLocal = (b: Bridge, x: number, z: number): [number, number] => (b.axis === 'ew' ? [z, -x] : [x, z]);
/** toLocal's z alone. */
const localZ = (b: Bridge, x: number, z: number): number => (b.axis === 'ew' ? -x : z);
/** A position in the bridge's frame back in the world: [x, z]. */
export const toWorld = (b: Bridge, lx: number, lz: number): [number, number] => (b.axis === 'ew' ? [-lz, lx] : [lx, lz]);
/** A world heading (yaw) in the bridge's frame. */
export const localYaw = (b: Bridge, yaw: number): number => (b.axis === 'ew' ? yaw + Math.PI / 2 : yaw);
/** The turn about +y (rad) that carries the bridge's frame onto the world: 0, or -90 degrees for an east-west bridge. */
export const frameTurn = (b: Bridge): number => (b.axis === 'ew' ? -Math.PI / 2 : 0);
/**
 * How far a world move (dx, dz) goes in the direction the bridge's grade climbs (its local north, -z): world -z on a
 * north-south bridge, world +x on an east-west one.
 */
export const alongGrade = (b: Bridge, dx: number, dz: number): number => (b.axis === 'ew' ? dx : -dz);

/** A bridge's footprint in the world (its land). */
export function bridgeBounds(b: Bridge): { west: number; east: number; north: number; south: number } {
  const [ax, az] = toWorld(b, b.x - b.width / 2, b.south);
  const [bx, bz] = toWorld(b, b.x + b.width / 2, b.north);
  return { west: Math.min(ax, bx), east: Math.max(ax, bx), north: Math.min(az, bz), south: Math.max(az, bz) };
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

/** Whether world (x, z) is over a bridge's footprint (its full width, end to end). */
export function overBridge(b: Bridge, x: number, z: number): boolean {
  // toLocal without its pair: this runs for every ground lookup (each pedestrian and car, every tick).
  const lx = b.axis === 'ew' ? z : x;
  const lz = localZ(b, x, z);
  return Math.abs(lx - b.x) <= b.width / 2 && lz <= b.south && lz >= b.north;
}

/**
 * The road under world (x, z) on any of `bridges` (angles by index, 0 or missing closed): `undefined` off every
 * bridge, null over the gap between raised leaves, else the road's height, its grade along the bridge's local north
 * (alongGrade), and the bridge.
 */
export function bridgeSurface(bridges: readonly Bridge[], x: number, z: number, angles?: readonly number[]): { h: number; grade: number; bridge: Bridge } | null | undefined {
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i]!;
    if (!overBridge(b, x, z)) continue;
    const d = deckAt(b, localZ(b, x, z), angles?.[i] ?? 0);
    return d && { h: d.h, grade: d.grade, bridge: b };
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

/** Everything a bridge stands in the water on, in the world: each bent's two columns and the two leaf piers. */
export function bridgeFootprints(b: Bridge): WaterRect[] {
  return localFootprints(b).map((f) => (b.axis === 'ew' ? { x0: -f.z1, x1: -f.z0, z0: f.x0, z1: f.x1 } : f));
}

/** bridgeFootprints in the bridge's own frame. */
export function localFootprints(b: Bridge): WaterRect[] {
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
 * interval, each a flat chord of the profile, at street-relative height. In the bridge's own frame.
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
  // The grade climbs along local -z: forward is (-sin, -cos), right is (cos, -sin), in the bridge's frame.
  const y = localYaw(s.bridge, yaw);
  return { pitch: Math.atan(s.grade * Math.cos(y)), roll: Math.atan(s.grade * Math.sin(y)) };
}

/**
 * The leaves' cycle. Gates come down and the lights flash (Warning), the leaves lift to LEAF_OPEN (Raising), hold
 * (Open), come down (Lowering), and the gates lift (Clearing). The room's controller (stepBridge) moves a bridge
 * from phase to phase; everything else follows from the phase and the ticks since it began, so prediction knows
 * the leaves' angle at any tick.
 */
export const LeafPhase = { Closed: 0, Warning: 1, Raising: 2, Open: 3, Lowering: 4, Clearing: 5 } as const;
export type LeafPhase = (typeof LeafPhase)[keyof typeof LeafPhase];

/** One bridge's place in the cycle: its phase and the tick it began. */
export interface BridgeState {
  phase: LeafPhase;
  since: number;
}

const TICKS = 30;
/** How long each phase lasts (ticks). Open is the least it holds: a tall boat still in the opening keeps it up. */
export const PHASE_TICKS: Record<LeafPhase, number> = {
  [LeafPhase.Closed]: 150 * TICKS,
  [LeafPhase.Warning]: 5 * TICKS,
  [LeafPhase.Raising]: 8 * TICKS,
  [LeafPhase.Open]: 14 * TICKS,
  [LeafPhase.Lowering]: 8 * TICKS,
  [LeafPhase.Clearing]: 3 * TICKS,
};
/** A tall boat waiting opens a bridge early, but only once it has been closed this long (ticks). */
export const MIN_CLOSED_TICKS = 30 * TICKS;
/** The bridges' openings are staggered by this much (ticks), so they don't open together. */
export const BRIDGE_STAGGER = 75 * TICKS;
/** The gates stand this far back from each hinge (m), on the level crest's approach. */
export const GATE_BACK = 7;

/** Each bridge's state when a room starts: closed, staggered so the first opens a minute or so in. */
export const initialBridgeStates = (count: number): BridgeState[] =>
  Array.from({ length: count }, (_, i) => ({ phase: LeafPhase.Closed, since: -PHASE_TICKS[LeafPhase.Closed] + 60 * TICKS + i * BRIDGE_STAGGER }));

const ease = (t: number) => t * t * (3 - 2 * t);

/** The leaves' angle (rad, 0 closed) in `state` at `tick`: eased up and down over Raising and Lowering. */
export function leafAngle(state: BridgeState, tick: number): number {
  const t = Math.min(1, Math.max(0, (tick - state.since) / PHASE_TICKS[state.phase]));
  if (state.phase === LeafPhase.Raising) return LEAF_OPEN * ease(t);
  if (state.phase === LeafPhase.Open) return LEAF_OPEN;
  if (state.phase === LeafPhase.Lowering) return LEAF_OPEN * (1 - ease(t));
  return 0;
}

/** Whether the gates are down (anything but Closed): traffic and people wait behind them. */
export const gatesDown = (state: BridgeState): boolean => state.phase !== LeafPhase.Closed;

/**
 * The room's controller, once a tick: moves the bridge on when its phase is up. `tallBoat` says a boat too tall
 * for the closed deck is waiting at or passing through the opening: it opens the bridge early and holds it open.
 */
export function stepBridge(state: BridgeState, tick: number, tallBoat: boolean): void {
  const age = tick - state.since;
  const next = (phase: LeafPhase) => {
    state.phase = phase;
    state.since = tick;
  };
  switch (state.phase) {
    case LeafPhase.Closed:
      if (age >= PHASE_TICKS[LeafPhase.Closed] || (tallBoat && age >= MIN_CLOSED_TICKS)) next(LeafPhase.Warning);
      break;
    case LeafPhase.Open:
      if (age >= PHASE_TICKS[LeafPhase.Open] && !tallBoat) next(LeafPhase.Lowering);
      break;
    default:
      if (age >= PHASE_TICKS[state.phase]) next(state.phase === LeafPhase.Clearing ? LeafPhase.Closed : ((state.phase + 1) as LeafPhase));
  }
}

/** The gate lines (local z): traffic heading local north stops at `south`, heading local south at `north`. */
export const gateLines = (b: Bridge): { south: number; north: number } => ({ south: b.openSouth + GATE_BACK, north: b.openNorth - GATE_BACK });

/** Whether world (x, z) is on a bridge's deck between its gates (where nobody new goes while they're down). */
export function behindGates(b: Bridge, x: number, z: number): boolean {
  const [lx, lz] = toLocal(b, x, z);
  return Math.abs(lx - b.x) <= b.width / 2 && lz < b.openSouth + GATE_BACK && lz > b.openNorth - GATE_BACK;
}

/**
 * Whether stepping from (x0, z0) to (x1, z1) is barred: onto a bridge's gated span from outside it while the gates
 * are down, or off a leaf into the gap between raised ones. `states` by bridge index.
 */
export function barred(bridges: readonly Bridge[], states: readonly BridgeState[], angles: readonly number[], x0: number, z0: number, x1: number, z1: number): boolean {
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i]!;
    const s = states[i];
    if (!s || !gatesDown(s) || !behindGates(b, x1, z1)) continue;
    if (!behindGates(b, x0, z0)) return true;
    if (deckAt(b, toLocal(b, x1, z1)[1], angles[i] ?? 0) === null) return true;
  }
  return false;
}

/**
 * The leaves as the colliders need them: for each station interval on a leaf, the hinge it turns about (z) and
 * which way it lifts (+1 the south leaf, rising northward; -1 the north leaf).
 */
export function leafOf(b: Bridge, za: number, zb: number): { hinge: number; sense: 1 | -1 } | null {
  const mid = (za + zb) / 2;
  if (mid < b.openSouth && mid > (b.openSouth + b.openNorth) / 2) return { hinge: b.openSouth, sense: 1 };
  if (mid > b.openNorth && mid < (b.openSouth + b.openNorth) / 2) return { hinge: b.openNorth, sense: -1 };
  return null;
}

/** Where someone left standing in the gap as the leaves lift goes: onto the nearer leaf's tip (local z in and out). */
export function nearestTip(b: Bridge, z: number, angle: number): number {
  const reach = LEAF_LENGTH * Math.cos(angle) - 0.02;
  return z >= (b.openSouth + b.openNorth) / 2 ? b.openSouth - reach : b.openNorth + reach;
}

/** A tall boat this close to a bridge's opening (m off its centre line, and along it from mid-span) has the leaves lifted for her. */
const BOAT_CALL_REACH = 60;

/** Whether a boat with `airDraft` at world (x, z) is too tall for the closed deck and at the bridge's opening, waiting or passing. */
export function tallBoatAt(b: Bridge, x: number, z: number, airDraft: number): boolean {
  if (airDraft <= BRIDGE_RISE - DECK_DEPTH - WATER_LEVEL) return false;
  const [lx, lz] = toLocal(b, x, z);
  return Math.abs(lx - b.x) < BOAT_CALL_REACH && Math.abs(lz - (b.openSouth + b.openNorth) / 2) < LEAF_LENGTH + 4;
}
