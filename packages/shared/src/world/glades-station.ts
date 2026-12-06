import { GLADE_BOARDWALK } from './glades-data';
import { polygonDistance } from './block';
import { GLADE_DOCK, GLADE_MOUND_LAND, GLADE_MOUND_OUTLINE, MOUND_TOP, moundHeight } from './glades';

/**
 * Sawgrass Island's visitor works (docs/PLAN.md, phase 3): the ranger station on the shell mound, its dock into the
 * dredged basin at the head of the entry channel, the timber boardwalk loop out over the prairie, and the observation
 * tower at the loop's far end.
 *
 * The dock is a piled land like the keys' jetties. The rest is solid timber the physics builds from boxes here, and
 * the walk stands on through `gladeWorksStand` (the controller doesn't snap downhill: slopeAt hands it the top).
 */

/** The water's surface (water.ts WATER_LEVEL, repeated so this module needs nothing from water.ts). */
const SURFACE = -0.9;
/** How high a walker steps up without a jump (as on Mangrove Key's overlook). */
const STEP_UP = 0.4;

/** A solid: a box centred at (x, y, z) with half sizes, turned `yaw` about y; `ground` when it's stood on. */
export interface WorksBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
  ground?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// The boardwalk

/** The boardwalk's deck: its top a metre over the water, its width, and its boards' thickness. */
export const BOARDWALK = { top: SURFACE + 1.0, width: 2.4, deck: 0.1, rail: 1.0 } as const;

/** The boardwalk's centreline as points. */
export function boardwalkPoints(): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < GLADE_BOARDWALK.length; k += 2) out.push([GLADE_BOARDWALK[k]!, GLADE_BOARDWALK[k + 1]!]);
  return out;
}

function segDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return { d: Math.hypot(x - (ax + ex * t), z - (az + ez * t)), t };
}

/** The mound's ground at (x, z), or -Infinity off it. */
function moundGround(x: number, z: number): number {
  const l = GLADE_MOUND_LAND;
  if (x < l.west - 30 || x > l.east + 30 || z < l.north - 30 || z > l.south + 30) return -Infinity;
  if (polygonDistance(GLADE_MOUND_OUTLINE, x, z) > 0) return -Infinity;
  return moundHeight(x, z);
}

/** Metres from (x, z) to the boardwalk's centreline. */
export function boardwalkDistance(x: number, z: number): number {
  const p = GLADE_BOARDWALK;
  let best = Infinity;
  for (let k = 0; k + 3 < p.length; k += 2) best = Math.min(best, segDistance(x, z, p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!).d);
  return best;
}

/** One leg of the boardwalk: from (ax, az) along (dx, dz) for `len`, its deck running `ext0` back past its start and `ext1` on past its end (out to the bends' outer corners). */
export interface BoardwalkLeg {
  ax: number;
  az: number;
  dx: number;
  dz: number;
  len: number;
  ext0: number;
  ext1: number;
}

/** The boardwalk's legs. */
export function boardwalkLegs(): BoardwalkLeg[] {
  const pts = boardwalkPoints();
  const out: BoardwalkLeg[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k]!;
    const [bx, bz] = pts[k + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const ext0 = Math.max(bendShift(pts, k - 1, k, 1), bendShift(pts, k - 1, k, -1));
    const ext1 = Math.max(bendShift(pts, k, k + 1, 1), bendShift(pts, k, k + 1, -1));
    out.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, ext0, ext1 });
  }
  return out;
}

const LEGS: readonly BoardwalkLeg[] = boardwalkLegs();

/** Whether (x, z) is on the boardwalk's deck (its legs, corners squared off to the rails). */
export function onBoardwalk(x: number, z: number): boolean {
  const half = BOARDWALK.width / 2;
  for (const l of LEGS) {
    const [rx, rz] = [x - l.ax, z - l.az];
    const along = rx * l.dx + rz * l.dz;
    if (along < -l.ext0 || along > l.len + l.ext1) continue;
    if (Math.abs(rx * l.dz - rz * l.dx) <= half) return true;
  }
  return false;
}

/**
 * How far a leg's rail on `side` (+1 left, -1 right) runs past the bend between legs `a` and `b` (indices into the
 * points' legs): out by half the width times tan(half the turn) on the outside, back by as much on the inside. 0 at the
 * loop's open ends.
 */
function bendShift(pts: readonly [number, number][], a: number, b: number, side: number): number {
  if (a < 0 || b + 1 >= pts.length) return 0;
  const [ax, az] = pts[a]!;
  const [bx, bz] = pts[a + 1]!;
  const [cx, cz] = pts[b + 1]!;
  const l1 = Math.hypot(bx - ax, bz - az);
  const l2 = Math.hypot(cx - bx, cz - bz);
  const [d1x, d1z, d2x, d2z] = [(bx - ax) / l1, (bz - az) / l1, (cx - bx) / l2, (cz - bz) / l2];
  const turn = Math.acos(Math.max(-1, Math.min(1, d1x * d2x + d1z * d2z)));
  const cross = d1x * d2z - d1z * d2x;
  // A left turn (cross < 0, x east and z south) has its inside on the left (+1).
  const inner = cross < 0 ? 1 : -1;
  const shift = (BOARDWALK.width / 2) * Math.tan(turn / 2);
  return side === inner ? -shift - 0.1 : shift;
}

/**
 * The boardwalk's solids: per leg, the deck (stood on) where it stands clear of the mound, the rails along both sides
 * (open where the walk comes off the mound and at the tower), and a block under the deck down to the marsh bed, so a
 * wader climbs up onto it instead of walking underneath.
 */
export function boardwalkStatics(): WorksBox[] {
  const out: WorksBox[] = [];
  const pts = boardwalkPoints();
  const half = BOARDWALK.width / 2;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k]!;
    const [bx, bz] = pts[k + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
    // Box yaw: its x half along the leg (x east, z south: yaw turns +x toward -z).
    const yaw = Math.atan2(-dz, dx);
    // Cut the leg into pieces so the bits on the mound (its ground over the deck) are left out.
    const STEP = 4;
    const leg = LEGS[k]!;
    for (let s = -leg.ext0; s < len + leg.ext1 - 0.01; s += STEP) {
      const e = Math.min(len + leg.ext1, s + STEP + 0.05);
      const [cx, cz] = [ax + dx * ((s + e) / 2), az + dz * ((s + e) / 2)];
      // Left out only where both ends are on the mound's ground (a piece reaching onto its foot is kept: no gap).
      const onMound = (t: number): boolean => moundGround(ax + dx * t, az + dz * t) > BOARDWALK.top - 0.05;
      if (onMound(s) && onMound(e)) continue;
      const hl = (e - s) / 2;
      out.push({ x: cx, y: BOARDWALK.top - BOARDWALK.deck / 2, z: cz, hx: hl, hy: BOARDWALK.deck / 2, hz: half, yaw, ground: true });
      // Under the deck, down to well below the bed.
      const below = BOARDWALK.top - BOARDWALK.deck - 0.02;
      const floor = SURFACE - 2.5;
      out.push({ x: cx, y: (below + floor) / 2, z: cz, hx: hl, hy: (below - floor) / 2, hz: half, yaw });
    }
    // Rails along both sides, except on the mound and at the tower. At each bend the inner rail stops where it meets the
    // next leg's and the outer one runs on to meet it, so the walk turns the corner with no gap and nothing across it.
    for (const side of [-1, 1]) {
      const [nx, nz] = [dz * side, -dx * side];
      const from = -bendShift(pts, k - 1, k, side);
      const to = len + bendShift(pts, k, k + 1, side);
      for (let s = from; s < to - 0.01; s += STEP) {
        const e = Math.min(to, s + STEP);
        const [cx, cz] = [ax + dx * ((s + e) / 2), az + dz * ((s + e) / 2)];
        if (moundGround(cx, cz) > SURFACE - 0.1 || towerDistance(cx, cz) < TOWER.half + 3) continue;
        out.push({ x: cx + nx * (half - 0.05), y: BOARDWALK.top + BOARDWALK.rail / 2, z: cz + nz * (half - 0.05), hx: (e - s) / 2, hy: BOARDWALK.rail / 2, hz: 0.05, yaw });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The observation tower

/**
 * The tower: a square timber stair tower at the loop's far end, four flights round its sides (each a quarter turn
 * higher, a landing at each corner) up to a roofed platform. Its ground floor is at the boardwalk's level.
 */
export const TOWER = {
  x: 1760,
  z: -1625,
  half: 4,
  /** Corner landings' side, and the flights' width (the same). */
  landing: 1.4,
  rise: 0.18,
  tread: 0.3,
  steps: 17,
  flights: 4,
  roof: 2.6,
  /** The open south side's clear height at the ground floor. */
  door: 2.4,
} as const;

function towerDistance(x: number, z: number): number {
  return Math.max(Math.abs(x - TOWER.x) - TOWER.half, Math.abs(z - TOWER.z) - TOWER.half, 0);
}

/** The platform's height: four flights above the ground floor. */
export function towerPlatform(): number {
  return BOARDWALK.top + TOWER.flights * TOWER.steps * TOWER.rise;
}

/** A stand: a box (axis-aligned here) whose top is walked on. */
interface Stand {
  west: number;
  east: number;
  north: number;
  south: number;
  top: number;
}

/**
 * The tower's treads and landings, and its platform, as stands. Flight 1 climbs north up the east side from the
 * south-east corner, flight 2 west along the north side, flight 3 south down the west side, flight 4 east along the
 * south side; the platform covers the rest of the top (not over flight 4, which needs the headroom).
 */
export function towerStands(): Stand[] {
  const { x, z, half, landing: L, rise, tread, steps } = TOWER;
  const [w, e, n, s] = [x - half, x + half, z - half, z + half];
  const out: Stand[] = [];
  const base = BOARDWALK.top;
  // The ground floor (the boardwalk's level) over the whole footprint.
  out.push({ west: w, east: e, north: n, south: s, top: base });
  // Corners, in climbing order: SE (start), NE, NW, SW, then SE again at the top.
  for (let f = 0; f < TOWER.flights; f++) {
    const from = base + f * steps * rise;
    for (let k = 1; k <= steps; k++) {
      const top = from + k * rise;
      const a = L + (k - 1) * tread;
      const b = L + k * tread;
      if (f === 0) out.push({ west: e - L, east: e, north: s - b, south: s - a, top });
      else if (f === 1) out.push({ west: e - b, east: e - a, north: n, south: n + L, top });
      else if (f === 2) out.push({ west: w, east: w + L, north: n + a, south: n + b, top });
      else out.push({ west: w + a, east: w + b, north: s - L, south: s, top });
    }
    const top = from + steps * rise;
    // The landing at the flight's end.
    if (f === 0) out.push({ west: e - L, east: e, north: n, south: n + L, top });
    else if (f === 1) out.push({ west: w, east: w + L, north: n, south: n + L, top });
    else if (f === 2) out.push({ west: w, east: w + L, north: s - L, south: s, top });
    else out.push({ west: e - L, east: e, north: s - L, south: s, top });
  }
  // The platform: all of the top but the strip over flight 4.
  out.push({ west: w, east: e, north: n, south: s - L, top: towerPlatform() });
  return out;
}

/**
 * The tower's solids: each stand as a slab (treads and landings a step thick, the platform a beam's depth), the core
 * inside the flights from the ground up to the platform, rails round the flights' open sides and the platform, the
 * corner posts and the roof.
 */
export function towerStatics(): WorksBox[] {
  const { x, z, half, landing: L, rise } = TOWER;
  const out: WorksBox[] = [];
  const stands = towerStands();
  for (const st of stands) {
    const thick = st.top === BOARDWALK.top ? BOARDWALK.deck : st.top === towerPlatform() ? 0.25 : rise + 0.05;
    out.push({ x: (st.west + st.east) / 2, y: st.top - thick / 2, z: (st.north + st.south) / 2, hx: (st.east - st.west) / 2, hy: thick / 2, hz: (st.south - st.north) / 2, yaw: 0, ground: true });
  }
  // The core: inside the ring of flights, up to the platform's underside.
  const core = half - L;
  const top = towerPlatform() - 0.25;
  out.push({ x, y: (BOARDWALK.top + top) / 2, z, hx: core, hy: (top - BOARDWALK.top) / 2, hz: core, yaw: 0 });
  // Rails on the outside of every side, from the ground floor to above the platform: a lattice the stair climbs inside.
  const railTop = towerPlatform() + 1.05;
  const t = 0.06;
  // (The south side, where the boardwalk comes in, is open up to a doorway's height.)
  for (const [cx, cz, hx, hz, from] of [
    [x, z - half, half, t, 1.1],
    [x, z + half, half, t, TOWER.door],
    [x - half, z, t, half, 1.1],
    [x + half, z, t, half, 1.1],
  ] as const) {
    out.push({ x: cx, y: (BOARDWALK.top + from + railTop) / 2, z: cz, hx, hy: (railTop - BOARDWALK.top - from) / 2, hz, yaw: 0 });
  }
  // The way in: the ground floor's sides stay open below 1.1 m on the south (the boardwalk's side), rails elsewhere.
  for (const [cx, cz, hx, hz] of [
    [x, z - half, half, t],
    [x - half, z, t, half],
    [x + half, z, t, half],
  ] as const) {
    out.push({ x: cx, y: BOARDWALK.top + 0.55, z: cz, hx, hy: 0.55, hz, yaw: 0 });
  }
  // The platform's rail round the stairwell (over flight 4 and the landing below its foot), leaving the way down open.
  out.push({ x: (x - half + x + half - L) / 2, y: towerPlatform() + 0.55, z: z + half - L, hx: (2 * half - L) / 2, hy: 0.55, hz: t, yaw: 0 });
  // Roof.
  const roofY = towerPlatform() + TOWER.roof;
  out.push({ x, y: roofY + 0.1, z, hx: half + 0.4, hy: 0.1, hz: half + 0.4, yaw: 0 });
  // Posts at the corners, ground to roof.
  for (const [px, pz] of [
    [x - half, z - half],
    [x + half, z - half],
    [x - half, z + half],
    [x + half, z + half],
  ] as const) {
    out.push({ x: px, y: (SURFACE - 1 + roofY) / 2, z: pz, hx: 0.15, hy: (roofY - SURFACE + 1) / 2, hz: 0.15, yaw: 0 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The ranger station

/** The station: a timber cabin on short stilts on the mound's top, its porch and steps facing the dock (south). */
export const STATION = { x: 1822, z: -1072, hx: 5, hz: 3.2, lift: 1.1, wall: 3.0, porch: 2.2, steps: 6 } as const;

/** The station's floor: on stilts over the mound's level top. */
function stationFloor(): number {
  return MOUND_TOP + STATION.lift;
}

/** The station's stands: the porch along its south face and the steps down to the mound. */
export function stationStands(): Stand[] {
  const s = STATION;
  const floor = stationFloor();
  const out: Stand[] = [];
  const porchSouth = s.z + s.hz + s.porch;
  out.push({ west: s.x - s.hx, east: s.x + s.hx, north: s.z + s.hz, south: porchSouth, top: floor });
  const rise = s.lift / (s.steps + 1);
  const tread = 0.3;
  for (let k = 1; k <= s.steps; k++) out.push({ west: s.x - 1, east: s.x + 1, north: porchSouth + (k - 1) * tread, south: porchSouth + k * tread, top: floor - k * rise });
  return out;
}

/** The station's solids: the cabin (shut: no interior yet), its porch and steps, and the porch rails. */
export function stationStatics(): WorksBox[] {
  const s = STATION;
  const floor = stationFloor();
  const ground = floor - s.lift;
  const out: WorksBox[] = [];
  out.push({ x: s.x, y: (ground - 0.5 + floor + s.wall) / 2, z: s.z, hx: s.hx, hy: (floor + s.wall - ground + 0.5) / 2, hz: s.hz, yaw: 0 });
  for (const st of stationStands()) {
    const bottom = ground - 0.6;
    out.push({ x: (st.west + st.east) / 2, y: (st.top + bottom) / 2, z: (st.north + st.south) / 2, hx: (st.east - st.west) / 2, hy: (st.top - bottom) / 2, hz: (st.south - st.north) / 2, yaw: 0, ground: true });
  }
  const porchSouth = s.z + s.hz + s.porch;
  // Porch rails: the two ends and the front either side of the steps.
  for (const [cx, cz, hx, hz] of [
    [s.x - s.hx, s.z + s.hz + s.porch / 2, 0.05, s.porch / 2],
    [s.x + s.hx, s.z + s.hz + s.porch / 2, 0.05, s.porch / 2],
    [s.x - (s.hx + 1) / 2, porchSouth, (s.hx - 1) / 2, 0.05],
    [s.x + (s.hx + 1) / 2, porchSouth, (s.hx - 1) / 2, 0.05],
  ] as const) {
    out.push({ x: cx, y: floor + 0.5, z: cz, hx, hy: 0.5, hz, yaw: 0 });
  }
  return out;
}

/** The helipad on the mound's top, west of the station. */
export const GLADE_HELIPAD = { x: 1798, z: -1070, radius: 6 } as const;

// ---------------------------------------------------------------------------------------------------------------
// Standing on it

/** The top of whatever stand holds (x, z) highest within a step of `ref` (the feet now), or undefined. */
function standOn(stands: readonly Stand[], x: number, z: number, ref: number | undefined): number | undefined {
  let best: number | undefined;
  for (const st of stands) {
    if (x < st.west || x > st.east || z < st.north || z > st.south) continue;
    if (ref !== undefined && st.top > ref + STEP_UP) continue;
    if (best === undefined || st.top > best) best = st.top;
  }
  return best;
}

const TOWER_STANDS: readonly Stand[] = towerStands();
const STATION_STANDS: readonly Stand[] = stationStands();
/** Where the station's stands are (its porch and the foot of its steps), to skip them cheaply. */
const STATION_REACH = { west: STATION.x - STATION.hx, east: STATION.x + STATION.hx, north: STATION.z + STATION.hz, south: STATION.z + STATION.hz + STATION.porch + STATION.steps * 0.3 } as const;

/**
 * The ground a walker at (x, z) stands on among the visitor works (the boardwalk's deck, the tower's treads, landings
 * and platform, the station's porch and steps), or undefined off them. `ref`: the feet's height now, which picks the
 * storey in the tower.
 */
export function gladeWorksStand(x: number, z: number, ref: number | undefined): number | undefined {
  if (x < 1660 || x > 1920 || z < -1720 || z > -1010) return undefined;
  if (towerDistance(x, z) <= 0) return standOn(TOWER_STANDS, x, z, ref);
  const r = STATION_REACH;
  if (x >= r.west && x <= r.east && z >= r.north && z <= r.south) {
    const station = standOn(STATION_STANDS, x, z, ref);
    if (station !== undefined) return station;
  }
  if (onBoardwalk(x, z) && moundGround(x, z) < BOARDWALK.top - 0.05) {
    return ref === undefined || ref >= BOARDWALK.top - STEP_UP ? BOARDWALK.top : undefined;
  }
  return undefined;
}

/** Every solid of the visitor works, for the physics. */
export function gladeWorksStatics(): WorksBox[] {
  return [...boardwalkStatics(), ...towerStatics(), ...stationStatics()];
}

/** The mound's footpaths, worn to the shell: dock to the porch steps, round the cabin to the boardwalk's head, out to the helipad. */
export const MOUND_PATHS: readonly (readonly (readonly [number, number])[])[] = [
  [[1787.5, -1046], [1796, -1057], [1810, -1062], [1822, -1064.5]],
  [[1822, -1064.5], [1813, -1065], [1810.5, -1078], [1810, -1092]],
  [[1796, -1057], [1798, -1063.5]],
];

/** Metres from (x, z) to the nearest of the mound's footpaths. */
export function moundPathDistance(x: number, z: number): number {
  let best = Infinity;
  for (const p of MOUND_PATHS) {
    for (let k = 1; k < p.length; k++) best = Math.min(best, segDistance(x, z, p[k - 1]![0], p[k - 1]![1], p[k]![0], p[k]![1]).d);
  }
  return best;
}

/** How far out from the dock (m) the berths' water is kept clear of trees. */
const BERTH_WATER = 12;

/**
 * Whether (x, z) is within `margin` of the visitor works' footprint (the boardwalk, the tower, the station and its
 * porch, the helipad, the dock and the airboats' berths, the mound's footpaths): the plants keep out of it.
 */
export function nearGladeWorks(x: number, z: number, margin: number): boolean {
  if (x < 1640 - margin || x > 1940 + margin || z < -1700 - margin || z > -1000 + margin) return false;
  if (towerDistance(x, z) < margin) return true;
  const s = STATION;
  if (x > s.x - s.hx - margin && x < s.x + s.hx + margin && z > s.z - s.hz - margin && z < s.z + s.hz + s.porch + s.steps * 0.3 + margin) return true;
  if (Math.hypot(x - GLADE_HELIPAD.x, z - GLADE_HELIPAD.z) < GLADE_HELIPAD.radius + margin) return true;
  const d = GLADE_DOCK;
  if (x > d.west - margin && x < d.east + margin && z > d.north - margin && z < d.south + margin) return true;
  // The airboats' berths either side of the dock and the water out to the entry channel: clear for the boats.
  if (x > d.west - BERTH_WATER - margin && x < d.east + BERTH_WATER + margin && z > d.north - margin && z < d.south + BERTH_WATER + margin) return true;
  if (moundPathDistance(x, z) < 1.2 + margin) return true;
  return boardwalkDistance(x, z) < BOARDWALK.width / 2 + margin;
}
