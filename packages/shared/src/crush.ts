import { TANK } from './armor';
import { carCabin, PANES, Pane, paneLevel, SHATTERED, withPane } from './car-glass';
import { Wheel } from './tyres';
import { CHEETAH, type VehicleState } from './vehicle';

/**
 * Where a tank crushed a car. A tank doesn't press a car flat like a hydraulic press: each track (about 0.6 m wide)
 * mashes a strip of the car down to its floor where it rolls, and the hull's belly between the tracks, a little lower
 * than a car's roof, caves the roof and pillars in over the cabin while the doors, wheels and floor stay recognisable.
 * Whatever the tank never reached keeps its shape.
 *
 * The car's footprint (its collision box: every car shares the Cheetah's) is cut into a grid, CRUSH_COLS across (left
 * to right) by CRUSH_ROWS along (front to back). Each cell keeps a level (Crush), two bits a cell, 48 bits in all in
 * `VehicleState.crush` (a plain number: 48 bits fit a double exactly). The server stamps cells as the tank rolls over
 * them; clients bend the body to match.
 */
export const CRUSH_COLS = 4;
export const CRUSH_ROWS = 6;
export const CRUSH_CELLS = CRUSH_COLS * CRUSH_ROWS;
/** A cell's level: untouched, under the hull's belly (roof caved in), or under a track (mashed to the floor). */
export const Crush = { None: 0, Belly: 1, Track: 2 } as const;
/** Bytes the grid takes on the wire. */
export const CRUSH_BYTES = 6;

/** Inside edge of a track, across the tank from its centreline (m): outboard of it is track, inboard is belly. */
export const TRACK_INNER = TANK.halfWidth - 0.64;
/** How far past the tank's box (m) a track still mashes: the front idler climbs onto what the hull touches. */
const REACH = 0.18;

const POW4: readonly number[] = Array.from({ length: CRUSH_CELLS }, (_, i) => 4 ** i);

export const cellIndex = (col: number, row: number): number => row * CRUSH_COLS + col;

/** A cell's level in a crush word. */
export function crushLevel(crush: number | undefined, cell: number): number {
  return Math.floor((crush ?? 0) / POW4[cell]!) % 4;
}

/** The crush word with `cell` raised to `level` (never lowered: a mashed panel doesn't spring back). */
export function withCrush(crush: number | undefined, cell: number, level: number): number {
  const was = crushLevel(crush, cell);
  return level > was ? (crush ?? 0) + (level - was) * POW4[cell]! : (crush ?? 0);
}

/** A cell's centre in the car frame (forward -Z, +X to the car's right), m. */
export function cellCentre(col: number, row: number): [number, number] {
  return [-CHEETAH.halfWidth + ((col + 0.5) / CRUSH_COLS) * CHEETAH.halfWidth * 2, -CHEETAH.halfLength + ((row + 0.5) / CRUSH_ROWS) * CHEETAH.halfLength * 2];
}

/** What a tank at `tank` does to a point (world x, z): mashes it under a track, caves it under the belly, or nothing. */
export function tankFootprint(tank: { x: number; z: number; yaw: number }, wx: number, wz: number): number {
  const c = Math.cos(tank.yaw);
  const s = Math.sin(tank.yaw);
  const dx = wx - tank.x;
  const dz = wz - tank.z;
  const lx = Math.abs(dx * c - dz * s);
  const lz = Math.abs(dx * s + dz * c);
  if (lz > TANK.halfLength + REACH || lx > TANK.halfWidth + 0.05) return Crush.None;
  return lx >= TRACK_INNER ? Crush.Track : Crush.Belly;
}

/** Sub-samples per cell side: a track narrower than a cell still marks the cells it runs through. */
const SUB = [-0.3, 0, 0.3] as const;

/**
 * Stamps a tank's footprint on a car's crush word: each cell takes the deepest level of the points in it the tank
 * covers. Pure.
 */
export function stampCrush(crush: number | undefined, car: { x: number; z: number; yaw: number }, tank: { x: number; z: number; yaw: number }): number {
  const c = Math.cos(car.yaw);
  const s = Math.sin(car.yaw);
  const cw = (CHEETAH.halfWidth * 2) / CRUSH_COLS;
  const cl = (CHEETAH.halfLength * 2) / CRUSH_ROWS;
  let out = crush ?? 0;
  for (let row = 0; row < CRUSH_ROWS; row++) {
    for (let col = 0; col < CRUSH_COLS; col++) {
      const [x0, z0] = cellCentre(col, row);
      let level = 0;
      for (const fx of SUB) {
        for (const fz of SUB) {
          const lx = x0 + fx * cw;
          const lz = z0 + fz * cl;
          level = Math.max(level, tankFootprint(tank, car.x + lx * c + lz * s, car.z - lx * s + lz * c));
        }
      }
      out = withCrush(out, cellIndex(col, row), level);
    }
  }
  return out;
}

/** The wheels sitting in cells a track mashed: their tyres burst. */
export function crushedTyres(crush: number | undefined): number {
  const cell = (x: number, z: number): number => {
    const col = Math.min(CRUSH_COLS - 1, Math.max(0, Math.floor(((x + CHEETAH.halfWidth) / (CHEETAH.halfWidth * 2)) * CRUSH_COLS)));
    const row = Math.min(CRUSH_ROWS - 1, Math.max(0, Math.floor(((z + CHEETAH.halfLength) / (CHEETAH.halfLength * 2)) * CRUSH_ROWS)));
    return cellIndex(col, row);
  };
  const hx = CHEETAH.halfWidth * 0.82;
  const [front, rear] = CHEETAH.axles;
  let flats = 0;
  if (crushLevel(crush, cell(-hx, front)) === Crush.Track) flats |= Wheel.FrontLeft;
  if (crushLevel(crush, cell(hx, front)) === Crush.Track) flats |= Wheel.FrontRight;
  if (crushLevel(crush, cell(-hx, rear)) === Crush.Track) flats |= Wheel.RearLeft;
  if (crushLevel(crush, cell(hx, rear)) === Crush.Track) flats |= Wheel.RearRight;
  return flats;
}

/**
 * The car's glass once its frame is crushed: a pane over any crushed row goes (the body twists, so a mashed side
 * window takes the other side's with it). Glass over rows the tank never reached stays as it was.
 */
export function crushedGlass(v: Pick<VehicleState, 'id' | 'police' | 'glass' | 'crush'>): number {
  const cab = carCabin(v);
  const cl = (CHEETAH.halfLength * 2) / CRUSH_ROWS;
  const rowHit = (z0: number, z1: number): boolean => {
    const lo = Math.min(z0, z1);
    const hi = Math.max(z0, z1);
    for (let row = 0; row < CRUSH_ROWS; row++) {
      const a = -CHEETAH.halfLength + row * cl;
      if (a + cl < lo || a > hi) continue;
      for (let col = 0; col < CRUSH_COLS; col++) if (crushLevel(v.crush, cellIndex(col, row)) > 0) return true;
    }
    return false;
  };
  const bands: Record<number, [number, number]> = {
    [Pane.Windscreen]: [cab.frontLow, cab.frontHigh],
    [Pane.Rear]: [cab.rearHigh, cab.rearLow],
    [Pane.FrontLeft]: [cab.frontHigh, cab.split],
    [Pane.FrontRight]: [cab.frontHigh, cab.split],
    [Pane.RearLeft]: [cab.split, cab.rearHigh],
    [Pane.RearRight]: [cab.split, cab.rearHigh],
  };
  let glass = v.glass ?? 0;
  for (let p = 0; p < PANES; p++) {
    const band = bands[p]!;
    if (paneLevel(glass, p) !== SHATTERED && rowHit(band[0], band[1])) glass = withPane(glass, p, SHATTERED);
  }
  return glass;
}

/** Writes the grid as CRUSH_BYTES bytes (little end first) and reads it back, for the codec. */
export function crushBytes(crush: number | undefined): number[] {
  const out: number[] = [];
  let n = crush ?? 0;
  for (let i = 0; i < CRUSH_BYTES; i++) {
    out.push(n % 256);
    n = Math.floor(n / 256);
  }
  return out;
}

export function crushFromBytes(bytes: readonly number[]): number {
  let n = 0;
  for (let i = CRUSH_BYTES - 1; i >= 0; i--) n = n * 256 + (bytes[i] ?? 0);
  return n;
}
