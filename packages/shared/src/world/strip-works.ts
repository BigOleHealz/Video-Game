import { STRIP_ACCESS, STRIP_BEACHWALK, STRIP_NORTH, STRIP_SOUTH, STRIP_X } from './the-strip';

/**
 * The Strip's boardwalk (docs/PLAN.md, "Isla Larga barrier island": the timber boardwalk along the dune line mid-beach,
 * as Miami Beach's runs from 23rd to 46th Street). A straight timber deck 4 m wide on posts, 0.9 m over the sand,
 * from one end of the Strip's beach to the other, with ramps down at each end and, every couple of hundred metres
 * between the towers, a pair of access ramps: west down onto the beachwalk at the towers' feet, east down onto the
 * beach. Sea oats grow in the dune strip it crosses (client strip-beach-view.ts).
 *
 * Pure data and pure functions: the physics stands walkers on it through `stripWorksStand` (the controller doesn't snap
 * downhill) and builds the solids from `stripWorksStatics`; the client (strip-works-view.ts) draws the same decks, posts
 * and rails. It stands on the boardwalk's band of made sand (the-strip.ts STRIP_BEACH), flat at street level (y 0), so
 * the deck's height over the ground is its top; the isle's dunes rise east of the band.
 */

/** How high a walker steps up without a jump (as on the other decks). */
const STEP_UP = 0.4;

export const STRIP_BOARDWALK = {
  /** Its centre line (x), 19 m out from the beachwalk's edge over the dune strip. */
  x: STRIP_X.dune + 19,
  width: 4,
  /** The deck's top over the sand, the boards' thickness, the rail's height. */
  top: 0.9,
  deck: 0.1,
  rail: 1.07,
  /** The ramps down off each end (along z), and the access ramps' width. */
  endRamp: 12,
  rampWidth: 2.4,
  /** Where the access ramps come down: the beachwalk's edge (west) and out on the beach (east), x. */
  rampWest: STRIP_X.dune - 1,
  rampEast: STRIP_X.dune + 39,
} as const;

/** The level deck's ends (z): an end ramp's run in from each end of the beach. */
export const BOARDWALK_SOUTH = STRIP_SOUTH - 6 - STRIP_BOARDWALK.endRamp;
export const BOARDWALK_NORTH = STRIP_NORTH + 6 + STRIP_BOARDWALK.endRamp;

/**
 * Where the access ramps meet the boardwalk (z), south to north: in the gaps between the towers (the-strip.ts
 * STRIP_TOWERS), every 150 to 250 m.
 */
export const BOARDWALK_ACCESS: readonly number[] = STRIP_ACCESS;

const half = STRIP_BOARDWALK.width / 2;
const west = STRIP_BOARDWALK.x - half;
const east = STRIP_BOARDWALK.x + half;

/** The deck's top over (x, z), or undefined off it. */
export function stripWorksDeck(x: number, z: number): number | undefined {
  const b = STRIP_BOARDWALK;
  if (x < b.rampWest - 0.01 || x > b.rampEast + 0.01 || z > BOARDWALK_SOUTH + b.endRamp + 0.01 || z < BOARDWALK_NORTH - b.endRamp - 0.01) return undefined;
  if (x >= west && x <= east) {
    if (z <= BOARDWALK_SOUTH && z >= BOARDWALK_NORTH) return b.top;
    // The end ramps, down to the sand an end ramp's run beyond each end.
    if (z > BOARDWALK_SOUTH) return b.top * Math.max(0, 1 - (z - BOARDWALK_SOUTH) / b.endRamp);
    return b.top * Math.max(0, 1 - (BOARDWALK_NORTH - z) / b.endRamp);
  }
  for (const za of BOARDWALK_ACCESS) {
    if (Math.abs(z - za) > b.rampWidth / 2) continue;
    if (x < west) return (b.top * (x - b.rampWest)) / (west - b.rampWest);
    return (b.top * (b.rampEast - x)) / (b.rampEast - east);
  }
  return undefined;
}

/**
 * What a walker at (x, z) with their feet at `ref` stands on: the boardwalk's deck under them, where it is within a step
 * up of their feet (or `ref` isn't known); undefined off it.
 */
export function stripWorksStand(x: number, z: number, ref: number | undefined): number | undefined {
  const top = stripWorksDeck(x, z);
  if (top === undefined || top < 0.02) return undefined;
  return ref === undefined || ref >= top - STEP_UP ? top : undefined;
}

/** A solid: a box centred at (x, y, z) with half sizes, tilted `tilt` radians about its own x or z axis; `ground` when stood on. */
export interface StripBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** About x: a ramp running along z, its -z end up for a positive angle. About z: a ramp along x, its +x end up. */
  tilt?: { axis: 'x' | 'z'; angle: number };
  ground?: boolean;
}

/** The level deck's runs between the access ramps' openings (z ranges, north to south): where its rails stand unbroken. */
export function boardwalkRuns(): [number, number][] {
  const cuts = [...BOARDWALK_ACCESS].sort((p, q) => p - q);
  const out: [number, number][] = [];
  let from = BOARDWALK_NORTH - STRIP_BOARDWALK.endRamp;
  for (const za of cuts) {
    out.push([from, za - STRIP_BOARDWALK.rampWidth / 2]);
    from = za + STRIP_BOARDWALK.rampWidth / 2;
  }
  out.push([from, BOARDWALK_SOUTH + STRIP_BOARDWALK.endRamp]);
  return out;
}

/** Every solid of the boardwalk, for the physics: the decks (ground), the closed space under them, and the rails. */
export function stripWorksStatics(): StripBox[] {
  const b = STRIP_BOARDWALK;
  const out: StripBox[] = [];
  const x = b.x;
  // The level deck, in one length, and the skirt boards closing the space under it (0.8 m: nobody crawls under).
  const [n, s] = [BOARDWALK_NORTH, BOARDWALK_SOUTH];
  out.push({ x, y: b.top - b.deck / 2, z: (n + s) / 2, hx: half, hy: b.deck / 2, hz: (s - n) / 2, ground: true });
  out.push({ x, y: (b.top - b.deck - 1) / 2, z: (n + s) / 2, hx: half, hy: (b.top - b.deck + 1) / 2, hz: (s - n) / 2 });
  // The end ramps: a pitched deck each, over a wedge of skirt (a box pitched the same, sunk under the sand at its foot).
  const angle = Math.atan2(b.top, b.endRamp);
  const len = Math.hypot(b.top, b.endRamp) / 2;
  for (const [mid, sign] of [[s + b.endRamp / 2, 1], [n - b.endRamp / 2, -1]] as const) {
    // A ramp south of the deck goes down to +z: about x that's a negative angle (its -z end up is positive).
    const a = sign > 0 ? angle : -angle;
    out.push({ x, y: b.top / 2 - b.deck / 2, z: mid, hx: half, hy: b.deck / 2, hz: len, tilt: { axis: 'x', angle: a }, ground: true });
    out.push({ x, y: b.top / 2 - b.deck - 0.5, z: mid, hx: half, hy: 0.5, hz: len, tilt: { axis: 'x', angle: a } });
    for (const side of [-1, 1]) out.push({ x: x + side * (half - 0.05), y: b.top / 2 + b.rail / 2, z: mid, hx: 0.05, hy: b.rail / 2, hz: len, tilt: { axis: 'x', angle: a } });
  }
  // The deck's rails, both sides, broken at each access ramp's opening.
  for (const [r0, r1] of boardwalkRuns()) {
    const [from, to] = [Math.max(r0, n), Math.min(r1, s)];
    if (to - from < 0.1) continue;
    for (const side of [-1, 1]) out.push({ x: x + side * (half - 0.05), y: b.top + b.rail / 2, z: (from + to) / 2, hx: 0.05, hy: b.rail / 2, hz: (to - from) / 2 });
  }
  // The access ramps, west and east, each a pitched deck over its wedge, with a rail each side.
  const rw = b.rampWidth / 2;
  for (const za of BOARDWALK_ACCESS) {
    for (const [x0, x1] of [[b.rampWest, west], [b.rampEast, east]] as const) {
      // From its foot x0 (on the sand) up to the deck's edge x1: about z, +x end up is a positive angle.
      const run = Math.abs(x1 - x0);
      const a = Math.atan2(b.top, run) * Math.sign(x1 - x0);
      const l = Math.hypot(b.top, run) / 2;
      const cx = (x0 + x1) / 2;
      out.push({ x: cx, y: b.top / 2 - b.deck / 2, z: za, hx: l, hy: b.deck / 2, hz: rw, tilt: { axis: 'z', angle: a }, ground: true });
      out.push({ x: cx, y: b.top / 2 - b.deck - 0.5, z: za, hx: l, hy: 0.5, hz: rw, tilt: { axis: 'z', angle: a } });
      for (const side of [-1, 1]) out.push({ x: cx, y: b.top / 2 + b.rail / 2, z: za + side * (rw - 0.05), hx: l, hy: b.rail / 2, hz: 0.05, tilt: { axis: 'z', angle: a } });
    }
  }
  return out;
}

/** The beachwalk's band (x), paved along the towers' feet, where the west ramps come down. */
export const BEACHWALK = { west: STRIP_X.dune - STRIP_BEACHWALK, east: STRIP_X.dune } as const;
