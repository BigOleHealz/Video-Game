import type { StaticBox } from '../casino/geometry';
import type { Pit } from '../leisure/beach-club';
import { WALL_STRENGTH, type WallRun } from '../breakable-walls';
import { SAFE_BOX } from './safe-box';
import type { HouseDraft, HouseDoor, HouseFurniture, HousePart, HouseRoom, HouseSafe } from './houses';

/**
 * Palazzo Mare, reimagined: a Mediterranean Revival palazzo on Lantern Point's north-east point, in the spirit of
 * Vizcaya and the great Palm Beach estates, finished as a modern ultra-luxury house. Ivory stucco over a coral-stone
 * base, honed travertine for every column, cornice, surround and balustrade, terracotta barrel-tile hip roofs, bronze
 * arched glazing, an arcaded loggia on the bay, and a belvedere tower you can see from across the water.
 *
 * The estate runs from the middle street (z -445) to the bay (z -499) and from avenue 0's sidewalk (x 8) to the marina
 * shore (x 67): a gated, palm-lined drive into a motor court round a fountain; the house with its colossal portico; a
 * garage and library wing on the west; a pool pavilion on the east; a 26 m pool on a travertine terrace facing the bay,
 * cabanas, a formal parterre along the marina, a domed tempietto on the point, and a private dock (city.ts lands).
 *
 * Everything here is pieces: a material, a shape and a box. The solid ones are the colliders the server, prediction,
 * bullets and the camera all use (through `House.parts`); the client draws every piece (client/palazzo-mare-view.ts),
 * so what you see and what you bump into are the same numbers. Inside, the ground floor and the upper floor are both
 * walk-in: an imperial staircase rises from the marble hall to a gallery, the primary suite and its terrace.
 */

/** What a piece is made of, for the renderer. `none` is an invisible collider (a sloped rail's steps). */
export type MareMat =
  | 'stucco'
  | 'coral'
  | 'travertine'
  | 'bronze'
  | 'glass'
  | 'upperGlass'
  | 'roof'
  | 'pavers'
  | 'court'
  | 'lawn'
  | 'hedge'
  | 'water'
  /** The pool's basin: small glazed tiles, sea green. */
  | 'poolTile'
  /** Louvred timber shutters beside the upper windows, painted a deep Riviera green. */
  | 'shutter'
  /** Hand-knotted rugs: a claret field inside an ivory-and-gold border. */
  /** A lantern's glass: warm light at night. */
  | 'lantern'
  | 'rug'
  | 'rugBorder'
  /** The pool's own water, clearer than the fountain's so you see the basin. */
  | 'poolWater'
  | 'marble'
  | 'marbleBlack'
  | 'walnut'
  | 'plaster'
  | 'gold'
  | 'canvas'
  | 'teak'
  | 'iron'
  | 'velvet'
  | 'linen'
  | 'terracotta'
  | 'stoneDark'
  /** Wall silk in the upstairs rooms: champagne damask (the guest suite) and deep emerald (the study). */
  | 'silkChampagne'
  /** Honed cream marble for the upstairs floors (the polished white one reads cold and blue under the sky). */
  | 'marbleCream'
  | 'silkGreen'
  | 'none';

/**
 * How a piece is drawn. `box` is the box. `arch` is a wall panel from spring to crown with a semicircle cut from its
 * underside (radius `r`); `archGlass` a window from sill to crown with a round head; `archBand` a stone architrave
 * round an arch. `column` a classical column (base, tapered shaft, capital) filling the box. `cyl`, `disc` and `ring`
 * are round (`r`, and the inner `r2` of a ring). `hip`, `pyramid` and `gable` are roofs over the box's plan from its
 * bottom (the eaves) at `pitch`. `rail` is a balustrade along the box (rising `rise` from its start to its end).
 */
export type MareShape = 'box' | 'arch' | 'archGlass' | 'archBand' | 'column' | 'cyl' | 'disc' | 'ring' | 'hip' | 'pyramid' | 'gable' | 'rail' | 'dome';

export interface MarePiece {
  mat: MareMat;
  shape: MareShape;
  /** Centre in the floor plane and size along X and Z (m). */
  x: number;
  z: number;
  w: number;
  d: number;
  /** Bottom and top (m above the ground). */
  bottom: number;
  top: number;
  solid: boolean;
  /** For walls, glass, arches and rails: the run is along X (else Z), and which way is out (+1 or -1 across it). */
  alongX?: boolean;
  side?: 1 | -1;
  /** Radius (arches, round shapes) and inner radius (rings). */
  r?: number;
  r2?: number;
  /** Roof pitch (radians). */
  pitch?: number;
  /** A rail's rise from its start (low x or z) to its end. */
  rise?: number;
  /** Lit from inside at night (upper glass), 0..1. */
  glow?: number;
  /** A shut door's leaf (drawn panelled), or a shelf unit (drawn with books). */
  door?: boolean;
  books?: boolean;
}

/** A furniture model, as the old houses had them (the view picks the model by kind). */
export type MareFurniture = HouseFurniture;

// ---------------------------------------------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------------------------------------------

/** The estate: the lot inside its walls, and the shore lines it runs to. */
export const MARE_LOT = { west: 8, east: 67, south: -445, north: -499, northEast: -492, notchX: 45 } as const;
/** Storey heights: the ground floor's ceiling, the upper floor's surface and ceiling, the roof's eaves. */
export const MARE_LEVELS = { groundCeiling: 4.5, upper: 4.8, upperCeiling: 8.4, eaves: 8.75 } as const;
/** The main block. */
export const MARE_MAIN = { west: 17, east: 45, north: -473, south: -459 } as const;
/** The double-height hall in the middle of the main block, between its two cross walls. */
export const MARE_HALL = { west: 25, east: 35 } as const;
/** The west wing (library, then the garage) and the east pool pavilion. */
export const MARE_WING = { west: 9, east: 17, north: -470, south: -452, top: 5.4 } as const;
/** The pool cabanas' centres (x) and their shared z, and the daybed in each: half-width, half-depth and mattress top. */
export const MARE_CABANA_XS = [49.6, 54.4] as const;
export const MARE_CABANA_Z = -484.2;
export const MARE_DAYBED = { hw: 1.2, hd: 1.0, top: 0.62 } as const;
export const MARE_PAVILION = { west: 45, east: 55, north: -473, south: -462 } as const;
/** The arcaded loggia along the bay front, with the primary suite's terrace on its roof. */
export const MARE_LOGGIA = { north: -476.6, south: -473 } as const;
/** The belvedere tower at the main block's north-east corner. */
export const MARE_TOWER = { west: 40, east: 45, north: -473, south: -468, shaftTop: 12.2, arcadeTop: 14.6, cornice: 14.95 } as const;
/**
 * The kitchen, in the main block's north-east room (client/src/palazzo-kitchen.ts draws it; the shared parts here are
 * only its colliders). A Riviera kitchen in the house's own language: painted cabinetry in the shutters' green along
 * the hall wall, a cream French range under a plaster hood between glass-fronted uppers, a tall fridge and pantry at
 * either end, a cream island with a marble top and stools on its south side, a plate dresser on the east wall and a
 * breakfast table in the window.
 */
export const MARE_KITCHEN = {
  /** The room's inner faces. */
  west: 35.15,
  east: 44.8,
  north: -472.8,
  south: -466.65,
  /** The west run's cabinet face and its counter top. */
  face: 35.81,
  top: 0.94,
  /** The range in the run, and the tall fridge (north) and pantry (south) at its ends; tall units stand 3 m high. */
  range: { north: -470.475, south: -468.975 },
  fridge: { north: -472.8, south: -471.9 },
  pantry: { north: -467.55, south: -466.65 },
  tall: 3.0,
  /** The island's painted body (its marble top overhangs 0.3 m on the stool side) and the stools along its south side. */
  island: { west: 37.5, east: 41.5, north: -470.4, south: -469.1 },
  stools: [38.3, 39.5, 40.7],
  stoolZ: -468.45,
  /** The plate dresser against the east wall, south of the pavilion door: its counter's face and its rack's face. */
  dresser: { north: -469.15, south: -466.95, face: 44.3, rackFace: 44.48 },
  /** The breakfast table in the north window, and the two lanterns over the island. */
  nook: { x: 42.9, z: -471.6 },
  lanterns: [38.6, 40.4],
  lanternZ: -469.75,
} as const;

/** The portico: four colossal columns before the front door, under a pediment. */
export const MARE_PORTICO = { west: 25, east: 35, north: -459, south: -455.4, columnZ: -455.95, columns: [25.65, 28.6, 31.4, 34.35], radius: 0.42 } as const;
/** The four carved urns round the motor court: each on a 0.75 m plinth, holding a boxwood topiary (the client draws both). */
export const MARE_URNS: readonly { x: number; z: number }[] = [
  { x: 24.2, z: -454.2 },
  { x: 35.8, z: -454.2 },
  { x: 24.2, z: -447.0 },
  { x: 35.8, z: -447.0 },
];

/**
 * The parterre along the marina: two columns of box-edged beds, 3 m by 3.6 m, every 4.4 m from north to south, framed
 * by clipped boxwood 0.45 m thick and 0.6 m tall, each with a stone urn holding a boxwood standard at its centre. The
 * shared plan holds the colliders only; the client draws the boxwood, the urns and the planting (palazzo-parterre.ts).
 */
export const MARE_PARTERRE = { west: 57.4, east: 64.4, north: -476, south: -450, bedW: 3, bedD: 3.6, pitch: 4.4, hedge: 0.45, hedgeH: 0.6, urnR: 0.3, urnTop: 0.97 } as const;

/** Each parterre bed's outer edges (the hedge's outside), north to south, west column then east. */
export const MARE_PARTERRE_BEDS: readonly { x0: number; x1: number; z0: number; z1: number }[] = (() => {
  const P = MARE_PARTERRE;
  const out: { x0: number; x1: number; z0: number; z1: number }[] = [];
  for (let z = P.north; z < P.south - 0.1; z += P.pitch) {
    for (const x0 of [P.west, P.east - P.bedW]) out.push({ x0, x1: x0 + P.bedW, z0: z, z1: z + P.bedD });
  }
  return out;
})();

/** The parterre's urns: one at the centre of each bed. */
export const MARE_PARTERRE_POTS: readonly { x: number; z: number }[] = MARE_PARTERRE_BEDS.map((b) => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }));

/** The motor court: a paved circle round the fountain, and the drive from the gate. */
export const MARE_COURT = { x: 30, z: -450.6, r: 5.4, fountain: 2.0, gateWest: 27.6, gateEast: 32.4 } as const;
/** The street walls: coral stone with a travertine coping, along the middle street (z) and avenue 0 (x), with its piers. */
const MARE_WALL = { height: 2.1, thick: 0.5, z: MARE_LOT.south - 0.6, x: MARE_LOT.west + 0.6, gatePier: 0.65 } as const;
/**
 * The coral walls between the piers as breakable runs: along the middle street either side of the gate, and up avenue
 * 0 to the seawall. A palazzo's wall: stronger than a garden wall.
 */
export const MARE_WALLS: readonly WallRun[] = (() => {
  const W = MARE_WALL;
  const C = MARE_COURT;
  const cap = { surface: 'travertine', height: 0.14, thick: 0.68 };
  const run = (alongX: boolean, line: number, from: number, to: number): WallRun => ({ owner: 'palazzo', alongX, line, from, to, thick: W.thick, height: W.height, surface: 'coral', cap, strength: WALL_STRENGTH.estate });
  const walls = [run(true, W.z, W.x, C.gateWest - W.gatePier * 2), run(true, W.z, C.gateEast + W.gatePier * 2, MARE_LOT.east - 0.3), run(false, W.x, MARE_LOT.north + 0.6, W.z)];
  // The piers along them, about every 5.5 m from end to end (the corner one once), coral under a travertine cap: they
  // break as one block each, a little stronger than the wall.
  const pierTop = W.height + 0.35;
  const pierCap = { surface: 'travertine', height: 0.2, thick: 1, overhang: 0.1 };
  const piers: WallRun[] = [];
  const seen = new Set<string>();
  for (const w of walls) {
    const n = Math.max(1, Math.round((w.to - w.from) / 5.5));
    for (let i = 0; i <= n; i++) {
      const at = w.from + ((w.to - w.from) * i) / n;
      const key = w.alongX ? `${at.toFixed(2)},${w.line.toFixed(2)}` : `${w.line.toFixed(2)},${at.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      piers.push({ owner: 'palazzo', alongX: w.alongX, line: w.line, from: at - 0.4, to: at + 0.4, thick: 0.8, height: pierTop, surface: 'coral', cap: pierCap, pier: true, strength: WALL_STRENGTH.pier });
    }
  }
  // The gate piers: taller travertine with a bronze urn on the cap.
  const gate = [C.gateWest - W.gatePier, C.gateEast + W.gatePier].map(
    (gx): WallRun => ({ owner: 'palazzo', alongX: true, line: W.z, from: gx - W.gatePier, to: gx + W.gatePier, thick: W.gatePier * 2, height: 3.4, surface: 'travertine', cap: { surface: 'travertine', height: 0.25, thick: W.gatePier * 2 + 0.24, overhang: 0.12 }, finial: { surface: 'bronze', height: 0.7, r: 0.22, r2: 0.14 }, pier: true, strength: WALL_STRENGTH.pier }),
  );
  return [...walls, ...piers, ...gate];
})();
/**
 * The pool, sunk into the terrace: its water's edges and surface, a shallow end at the west with steps down into it,
 * then the deep end. The north edge is an infinity edge: the water runs flush over it into a trough below.
 */
export const MARE_POOL = { west: 19, east: 45, north: -484.6, south: -479.4, surface: -0.06, shallow: 1.15, deep: 2.1, steps: 4, stepRun: 0.5 } as const;
/** The pool's pit in the terrace (a hole in Lantern Point's ground slab, physics.ts). */
export const MARE_PIT: Pit = { west: MARE_POOL.west, east: MARE_POOL.east, north: MARE_POOL.north, south: MARE_POOL.south, floor: MARE_POOL.surface - MARE_POOL.deep };

/**
 * The pool's floor from west to east as bands (west and east edges in x, the height of each one's top): steps down
 * from the deck at the west end, the shallow end, two steps down, then the deep end to the east wall.
 */
export function marePoolBands(): { west: number; east: number; top: number }[] {
  const P = MARE_POOL;
  const out: { west: number; east: number; top: number }[] = [];
  let x = P.west;
  const band = (run: number, top: number) => {
    out.push({ west: x, east: x + run, top });
    x += run;
  };
  const rise = P.shallow / (P.steps + 1);
  for (let i = 1; i <= P.steps; i++) band(P.stepRun, P.surface - i * rise);
  band(7, P.surface - P.shallow);
  const drop = (P.deep - P.shallow) / 3;
  for (let i = 1; i <= 2; i++) band(0.5, P.surface - P.shallow - i * drop);
  band(P.east - x, MARE_PIT.floor);
  return out;
}
const MARE_BANDS = marePoolBands();

/** The pool's floor at x: down its steps from the west end, the shallow end, then the deep end. */
export function marePoolFloor(x: number): number {
  for (const b of MARE_BANDS) if (x < b.east) return b.top;
  return MARE_PIT.floor;
}

/** The pool floor's colliders (walkers stand on them; swimmers pass over them). */
export const MARE_POOL_FLOORS: readonly StaticBox[] = MARE_BANDS.map((b) => ({
  x: (b.west + b.east) / 2,
  y: (MARE_PIT.floor - 0.5 + b.top) / 2,
  z: (MARE_POOL.north + MARE_POOL.south) / 2,
  hx: (b.east - b.west) / 2,
  hy: (b.top - (MARE_PIT.floor - 0.5)) / 2,
  hz: (MARE_POOL.south - MARE_POOL.north) / 2,
}));

/** The round spa at the pool's west end, raised a step above the deck. */
export const MARE_SPA = { x: 16, z: -482, r: 1.7, height: 0.5 } as const;
/** The tempietto on the north-east point: a ring of columns under a dome. */
export const MARE_TEMPIETTO = { x: 60.5, z: -486, r: 2.6, columns: 8, height: 3.6 } as const;
/** The private dock off the north lawn (piled lands in city.ts). */
export const MARE_DOCK = { west: 27, east: 31, north: -511, headWest: 20, headEast: 38, headNorth: -513.5 } as const;

const G = MARE_LEVELS;
const QUARTER = Math.PI / 2;
/** The guest suite's door into the study behind it (it was a shut leaf), at the suite's west end by the hall. */
const STUDY_DOOR_X = 37;
const WALL = 0.4;
const PARTITION = 0.3;
const ROOF_PITCH = 0.42;
const RAIL_HEIGHT = 1.0;
const STEP_RISE = 0.16;
const STEP_RUN = 0.3;
/** The stair: central flight to the landing, then a flight up each side wall to the gallery. */
export const MARE_STAIR = {
  centreWest: 28.5,
  centreEast: 31.5,
  foot: -464.1,
  landingNorth: -472.8,
  landing: 2.4,
  sideWidth: 1.75,
  steps: 15,
} as const;
const LANDING_SOUTH = MARE_STAIR.foot - MARE_STAIR.steps * STEP_RUN;
/** The gallery round the hall's front half, at the upper floor's level. */
export const MARE_GALLERY = { north: MARE_STAIR.foot, frontNorth: -460.6 } as const;

interface Opening {
  /** No shutters (where the neighbouring windows stand too close for them to fold back). */
  noShutters?: boolean;
  /** Centre along the wall. */
  at: number;
  width: number;
  /** Bottom and top (crown) of the opening, from the wall's bottom. */
  sill: number;
  head: number;
  arch?: boolean;
  /** A doorway (no glass; leaves drawn by the view), or a window. */
  door?: 'swing' | 'fixed';
  /** A blind niche: glass-less, filled with stucco (for symmetry on a blank wall). */
  blind?: boolean;
}

class Builder {
  readonly pieces: MarePiece[] = [];
  readonly doors: HouseDoor[] = [];

  add(p: MarePiece): MarePiece {
    this.pieces.push(p);
    return p;
  }

  /** A box from its x and z ranges. */
  box(mat: MareMat, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, solid = true, extra: Partial<MarePiece> = {}): MarePiece {
    return this.add({ mat, shape: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom, top, solid, ...extra });
  }

  /** A run of wall along a line: `a` to `b` along it, `thick` across, `side` outward. */
  run(mat: MareMat, alongX: boolean, line: number, a: number, b: number, bottom: number, top: number, thick: number, side: 1 | -1, solid = true, shape: MareShape = 'box', extra: Partial<MarePiece> = {}): MarePiece | null {
    if (b - a <= 0.001 || top - bottom <= 0.001) return null;
    const [x0, x1, z0, z1] = alongX ? [a, b, line - thick / 2, line + thick / 2] : [line - thick / 2, line + thick / 2, a, b];
    return this.add({ mat, shape, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, bottom, top, solid, alongX, side, ...extra });
  }

  /**
   * A facade or partition from `from` to `to` along a line, with its openings: stucco piers, stone sills, glass (or
   * a doorway), round or square heads, travertine surrounds and keystones on the outside.
   */
  wall(o: { alongX: boolean; line: number; side: 1 | -1; from: number; to: number; bottom: number; top: number; thick?: number; mat?: MareMat; glass?: MareMat; dress?: boolean; openings: Opening[]; glow?: number }): void {
    const thick = o.thick ?? WALL;
    const mat = o.mat ?? 'stucco';
    const glass = o.glass ?? 'glass';
    const dress = o.dress ?? true;
    const out = o.side;
    // A coral stone base course along a dressed stucco wall's foot, stopping at its doorways.
    const plinth = o.bottom === 0 && dress && mat === 'stucco';
    const base = (a: number, b: number, top = 0.55): void => {
      if (plinth && top > 0.05) this.run('coral', o.alongX, o.line + out * (thick / 2), a, b, 0, top, 0.1, out, false);
    };
    let at = o.from;
    const sorted = [...o.openings].sort((p, q) => p.at - q.at);
    for (const op of sorted) {
      const a = op.at - op.width / 2;
      const b = op.at + op.width / 2;
      this.run(mat, o.alongX, o.line, at, a, o.bottom, o.top, thick, out);
      base(at, a);
      if (!op.door) base(a, b, Math.min(0.55, op.blind ? 0.55 : op.sill));
      const sill = o.bottom + op.sill;
      const head = o.bottom + op.head;
      const r = op.width / 2;
      const spring = op.arch ? head - r : head;
      if (op.blind) {
        // A blind arch: the wall carries on, recessed 8 cm, with its surround.
        this.run(mat, o.alongX, o.line - out * 0.04, a, b, o.bottom, o.top, thick - 0.08, out);
      } else {
        if (sill > o.bottom) this.run(mat, o.alongX, o.line, a, b, o.bottom, sill, thick, out);
        if (!op.door) this.run(glass, o.alongX, o.line, a, b, sill, head, 0.06, out, true, op.arch ? 'archGlass' : 'box', { r, ...(o.glow !== undefined ? { glow: o.glow } : {}) });
        if (op.arch) this.run(mat, o.alongX, o.line, a, b, spring, head, thick, out, true, 'arch', { r });
        this.run(mat, o.alongX, o.line, a, b, head, o.top, thick, out);
        if (op.door === 'fixed') {
          // A shut door: a panelled leaf filling the opening, solid.
          this.run('walnut', o.alongX, o.line, a, b, o.bottom, spring, 0.12, out, true, 'box', { door: true });
        } else if (op.door) {
          const mid = op.at;
          const door: HouseDoor = { x: o.alongX ? mid : o.line, z: o.alongX ? o.line : mid, alongX: o.alongX, width: op.width - 0.12, height: spring - o.bottom, side: out, kind: 'swing' };
          if (o.bottom > 0) door.bottom = o.bottom;
          this.doors.push(door);
        }
      }
      if (dress) {
        // The surround: jambs, a sill and an arched or square architrave, proud of the stucco, and a keystone.
        const face = o.line + out * (thick / 2 + 0.04);
        const band = 0.17;
        this.run('travertine', o.alongX, face, a - band, a, sill, spring, 0.08, out, false);
        this.run('travertine', o.alongX, face, b, b + band, sill, spring, 0.08, out, false);
        if (!op.door && !op.blind) this.run('travertine', o.alongX, o.line + out * (thick / 2 + 0.06), a - band - 0.05, b + band + 0.05, sill - 0.08, sill + 0.04, 0.2, out, false);
        if (op.arch) this.run('travertine', o.alongX, face, a - band, b + band, spring, head + band, 0.08, out, false, 'archBand', { r, r2: r });
        else this.run('travertine', o.alongX, face, a - band, b + band, head, head + band + 0.06, 0.1, out, false);
        this.run('travertine', o.alongX, o.line + out * (thick / 2 + 0.07), op.at - 0.14, op.at + 0.14, head - 0.05, head + band + 0.12, 0.14, out, false);
        // An upper window's louvred shutters, folded back against the stucco either side of its surround.
        if (glass === 'upperGlass' && !op.arch && !op.door && !op.blind && !op.noShutters) {
          const leaf = op.width / 2;
          const sf = o.line + out * (thick / 2 + 0.035);
          this.run('shutter', o.alongX, sf, a - band - 0.02 - leaf, a - band - 0.02, sill + 0.02, head, 0.05, out, false);
          this.run('shutter', o.alongX, sf, b + band + 0.02, b + band + 0.02 + leaf, sill + 0.02, head, 0.05, out, false);
        }
      }
      at = b;
    }
    this.run(mat, o.alongX, o.line, at, o.to, o.bottom, o.top, thick, out);
    base(at, o.to);
  }

  /** A classical column standing in a box `size` square (the collider is its shaft). */
  column(x: number, z: number, radius: number, bottom: number, top: number, mat: MareMat = 'travertine'): void {
    this.add({ mat, shape: 'column', x, z, w: radius * 2, d: radius * 2, bottom, top, solid: true, r: radius });
  }

  /**
   * A balustrade along a line, `a` to `b`, `rise` higher at `b` than at `a`. Flat rails are one collider; a sloped one
   * gets a collider step per 0.3 m so the top follows the stair.
   */
  rail(alongX: boolean, line: number, a: number, b: number, bottom: number, rise = 0, mat: MareMat = 'travertine', height = RAIL_HEIGHT): void {
    const [x0, x1, z0, z1] = alongX ? [a, b, line - 0.12, line + 0.12] : [line - 0.12, line + 0.12, a, b];
    this.add({ mat, shape: 'rail', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, bottom, top: bottom + height, solid: rise === 0, alongX, rise });
    if (rise !== 0) {
      const n = Math.max(1, Math.round((b - a) / STEP_RUN));
      for (let i = 0; i < n; i++) {
        const s = a + ((b - a) * i) / n;
        const e = a + ((b - a) * (i + 1)) / n;
        const y0 = bottom + (rise * i) / n;
        const y1 = bottom + (rise * (i + 1)) / n;
        // From the stair's surface under it (a rail's foot sits on the steps) to the rail's top.
        this.run('none', alongX, line, s, e, Math.min(y0, y1), Math.max(y0, y1) + height, 0.24, 1, true);
      }
    }
  }

  /** A hip roof over a plan rect from its eaves; `pyramid` when square. */
  roof(shape: 'hip' | 'pyramid' | 'gable', x0: number, x1: number, z0: number, z1: number, eaves: number, pitch = ROOF_PITCH, alongX?: boolean): void {
    const w = x1 - x0;
    const d = z1 - z0;
    // A gable rises across its ridge; a hip or pyramid from its shorter side.
    const rise = ((shape === 'gable' ? (alongX ? d : w) : Math.min(w, d)) / 2) * Math.tan(pitch);
    this.add({ mat: 'roof', shape, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w, d, bottom: eaves, top: eaves + rise, solid: false, pitch, ...(alongX !== undefined ? { alongX } : {}) });
    // Collision: a slab under the roof (nobody stands on tiles, but bullets and cameras stop on them).
    this.box('none', x0 + 0.3, x1 - 0.3, z0 + 0.3, z1 - 0.3, eaves - 0.05, eaves + rise * 0.6, true);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The house
// ---------------------------------------------------------------------------------------------------------------

function buildHouse(b: Builder): void {
  const M = MARE_MAIN;
  const H = MARE_HALL;
  const top = G.upperCeiling + 0.35;
  // Ground-floor windows: arched French windows; upstairs, tall square-headed windows.
  const groundWindow = (at: number, width = 1.6): Opening => ({ at, width, sill: 0.55, head: 3.75, arch: true });
  const groundDoor = (at: number, width = 1.7): Opening => ({ at, width, sill: 0, head: 3.75, arch: true, door: 'swing' });
  const upperWindow = (at: number, width = 1.4): Opening => ({ at, width, sill: 0.75, head: 3.0 });
  const upperDoor = (at: number, width = 1.5): Opening => ({ at, width, sill: 0, head: 2.95, door: 'swing' });

  // --- The main block's facades, ground and upper storeys.
  // South (the entrance front): the front door and two windows inside the portico, two windows either side.
  b.wall({ alongX: true, line: M.south, side: 1, from: M.west, to: M.east, bottom: 0, top: G.upper, openings: [groundWindow(19.2), groundWindow(22.8), groundWindow(27.25, 1.3), { at: 30, width: 2.4, sill: 0, head: 4.0, arch: true, door: 'swing' }, groundWindow(32.75, 1.3), groundWindow(37.2), groundWindow(40.8)] });
  b.wall({ alongX: true, line: M.south, side: 1, from: M.west, to: M.east, bottom: G.upper, top, glass: 'upperGlass', glow: 0.8, openings: [upperWindow(19.2), upperWindow(22.8), { ...upperWindow(27.4, 1.2), noShutters: true }, { ...upperWindow(30, 1.6), noShutters: true }, { ...upperWindow(32.6, 1.2), noShutters: true }, upperWindow(37.2), upperWindow(40.8)] });
  // North (the bay front): the salon's and kitchen's French doors onto the loggia, and the hall's great window over
  // the landing. Upstairs, the suite's doors onto the terrace.
  b.wall({ alongX: true, line: M.north, side: -1, from: M.west, to: H.west - 0.6, bottom: 0, top: G.upper, openings: [groundDoor(19.3), groundDoor(22.7)] });
  b.wall({ alongX: true, line: M.north, side: -1, from: H.east + 0.6, to: M.east, bottom: 0, top: G.upper, openings: [groundDoor(38.4), groundWindow(42.4)] });
  b.wall({ alongX: true, line: M.north, side: -1, from: M.west, to: H.west - 0.6, bottom: G.upper, top, glass: 'upperGlass', openings: [upperDoor(19.3), upperDoor(22.7)] });
  b.wall({ alongX: true, line: M.north, side: -1, from: H.east + 0.6, to: M.east, bottom: G.upper, top, glass: 'upperGlass', glow: 0.6, openings: [upperWindow(38.4), upperWindow(42.4)] });
  // The hall's north wall: solid to the landing, then the great arched window, 4.4 m wide, up to 8 m.
  b.wall({ alongX: true, line: M.north, side: -1, from: H.west - 0.6, to: H.east + 0.6, bottom: 0, top, openings: [{ at: 30, width: 4.4, sill: 2.75, head: 8.0, arch: true }] });
  // West: only the strip north of the wing shows on the ground floor; upstairs, two windows over the wing's roof.
  b.run('stucco', false, M.west, M.north, MARE_WING.north, 0, G.upper, WALL, -1);
  b.wall({ alongX: false, line: M.west, side: -1, from: MARE_WING.north, to: M.south, bottom: 0, top: G.upper, thick: WALL, dress: false, openings: [{ at: -466, width: 1.4, sill: 0, head: 3.0, door: 'swing' }] });
  b.wall({ alongX: false, line: M.west, side: -1, from: M.north, to: M.south, bottom: G.upper, top, glass: 'upperGlass', glow: 0.7, openings: [{ at: -468.8, width: 1.2, sill: 1.35, head: 3.15 }, { at: -463.2, width: 1.2, sill: 1.35, head: 3.15 }] });
  // East: the kitchen's door into the pavilion; upstairs, windows over the pavilion's roof terrace.
  b.wall({ alongX: false, line: M.east, side: 1, from: M.north, to: M.south, bottom: 0, top: G.upper, dress: false, openings: [{ at: -470.2, width: 1.5, sill: 0, head: 3.75, arch: true, door: 'swing' }] });
  b.wall({ alongX: false, line: M.east, side: 1, from: M.north, to: M.south, bottom: G.upper, top, glass: 'upperGlass', glow: 0.9, openings: [upperWindow(-469.8), upperWindow(-465.8), upperWindow(-461.8)] });

  // A travertine string course at the upper floor, and quoins.
  const [w, e, n, s] = [M.west - WALL / 2, M.east + WALL / 2, M.north - WALL / 2, M.south + WALL / 2];
  b.box('travertine', w - 0.12, e + 0.12, n - 0.12, n + 0.12, G.groundCeiling, G.upper + 0.08, false);
  b.box('travertine', w - 0.12, e + 0.12, s - 0.12, s + 0.12, G.groundCeiling, G.upper + 0.08, false);
  b.box('travertine', e - 0.12, e + 0.12, n, s, G.groundCeiling, G.upper + 0.08, false);
  b.box('travertine', w - 0.12, w + 0.12, n, s, G.groundCeiling + 0.6, G.upper + 0.08, false);
  // The main cornice: a deep travertine band under the eaves.
  b.box('travertine', w - 0.3, e + 0.3, n - 0.3, s + 0.3, top - 0.05, G.eaves, true);
  for (const [qx, qz] of [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ] as const) {
    for (let k = 0; k < 11; k++) {
      const y0 = 0.55 + k * 0.75;
      if (y0 + 0.36 > top) break;
      const long = k % 2 === 0;
      const [lx, lz] = [long ? 0.75 : 0.45, long ? 0.45 : 0.75];
      const sx = qx === w ? 1 : -1;
      const sz = qz === n ? 1 : -1;
      b.box('travertine', qx - sx * 0.04, qx + sx * lx, qz - sz * 0.04, qz + sz * 0.03, y0, y0 + 0.36, false);
      b.box('travertine', qx - sx * 0.04, qx + sx * 0.03, qz - sz * 0.04, qz + sz * lz, y0, y0 + 0.36, false);
    }
  }

  // --- Inside the main block: the hall's cross walls, the east partition, floors and ceilings.
  const inW = M.west + WALL / 2;
  const inE = M.east - WALL / 2;
  const inN = M.north + WALL / 2;
  const inS = M.south - WALL / 2;
  const hallDoor = -461.6;
  for (const [line, side] of [
    [H.west, -1],
    [H.east, 1],
  ] as const) {
    b.wall({ alongX: false, line, side, from: inN, to: inS, bottom: 0, top: G.upper, thick: PARTITION, mat: 'plaster', dress: false, openings: [{ at: hallDoor, width: 1.6, sill: 0, head: 3.2, arch: true, door: 'swing' }] });
    b.wall({ alongX: false, line, side, from: inN, to: inS, bottom: G.upper, top: G.upperCeiling, thick: PARTITION, mat: 'plaster', dress: false, openings: [{ at: hallDoor, width: 1.3, sill: 0, head: 2.6, door: 'swing' }] });
  }
  // The east side: the dining room (south) and the kitchen (north), and upstairs a guest suite and a shut room.
  b.wall({ alongX: true, line: -466.5, side: 1, from: H.east + PARTITION / 2, to: inE, bottom: 0, top: G.groundCeiling, thick: PARTITION, mat: 'plaster', dress: false, openings: [{ at: 39.6, width: 1.6, sill: 0, head: 3.0, arch: true, door: 'swing' }] });
  b.wall({ alongX: true, line: -466.5, side: 1, from: H.east + PARTITION / 2, to: inE, bottom: G.upper, top: G.upperCeiling, thick: PARTITION, mat: 'plaster', dress: false, openings: [{ at: STUDY_DOOR_X, width: 1.5, sill: 0, head: 2.75, door: 'swing' }] });
  // Marble floors, and the slabs between the storeys (the hall is open to its ceiling but for the gallery).
  b.box('marble', inW, inE, inN, inS, 0, 0.02, false);
  for (const [x0, x1] of [
    [inW, H.west - PARTITION / 2],
    [H.east + PARTITION / 2, inE],
  ] as const) {
    b.box('plaster', x0, x1, inN, inS, G.groundCeiling, G.upper - 0.02, true);
    b.box('marbleCream', x0, x1, inN, inS, G.upper - 0.02, G.upper, false);
  }
  b.box('plaster', inW, inE, inN, inS, G.upperCeiling, G.upperCeiling + 0.3, true);
  // The gallery: a strip down each side wall over the stair's top flights' arrival, and a bridge over the front door.
  const sideW = MARE_STAIR.sideWidth;
  const hw = H.west + PARTITION / 2;
  const he = H.east - PARTITION / 2;
  for (const [x0, x1] of [
    [hw, hw + sideW],
    [he - sideW, he],
  ] as const) {
    b.box('plaster', x0, x1, MARE_GALLERY.north, inS, G.groundCeiling, G.upper - 0.02, true);
    b.box('marble', x0, x1, MARE_GALLERY.north, inS, G.upper - 0.02, G.upper, false);
  }
  b.box('plaster', hw + sideW, he - sideW, MARE_GALLERY.frontNorth, inS, G.groundCeiling, G.upper - 0.02, true);
  b.box('marble', hw + sideW, he - sideW, MARE_GALLERY.frontNorth, inS, G.upper - 0.02, G.upper, false);

  // --- The imperial staircase, in solid marble: up the middle to the landing under the great window, then back
  // along each side wall to the gallery.
  const S = MARE_STAIR;
  for (let k = 1; k <= S.steps; k++) {
    const z1 = S.foot - (k - 1) * STEP_RUN;
    const z0 = S.foot - k * STEP_RUN;
    b.box('marble', S.centreWest, S.centreEast, z0, z1, 0, k * STEP_RISE, true);
    // The return flights rise southward from the landing.
    const sz0 = LANDING_SOUTH + (k - 1) * STEP_RUN;
    const sz1 = LANDING_SOUTH + k * STEP_RUN;
    for (const [x0, x1] of [
      [hw, hw + sideW],
      [he - sideW, he],
    ] as const)
      b.box('marble', x0, x1, sz0, sz1, 0, S.landing + k * STEP_RISE, true);
  }
  b.box('marble', hw, he, inN, LANDING_SOUTH, 0, S.landing, true);
  // A claret runner down the middle of every flight and across the landing, over each tread and down each riser.
  const runner = (x0: number, x1: number, zTread0: number, zTread1: number, top: number, riserZ: number): void => {
    b.box('rug', x0, x1, zTread0, zTread1, top, top + 0.012, false);
    b.box('rug', x0, x1, riserZ - 0.006, riserZ + 0.006, top - STEP_RISE, top + 0.012, false);
  };
  const cx = (S.centreWest + S.centreEast) / 2;
  for (let k = 1; k <= S.steps; k++) {
    runner(cx - 0.8, cx + 0.8, S.foot - k * STEP_RUN, S.foot - (k - 1) * STEP_RUN, k * STEP_RISE, S.foot - (k - 1) * STEP_RUN + 0.006);
    for (const sx of [hw + sideW / 2, he - sideW / 2]) runner(sx - 0.55, sx + 0.55, LANDING_SOUTH + (k - 1) * STEP_RUN, LANDING_SOUTH + k * STEP_RUN, S.landing + k * STEP_RISE, LANDING_SOUTH + (k - 1) * STEP_RUN - 0.006);
  }
  b.box('rug', cx - 0.8, cx + 0.8, inN + 0.4, LANDING_SOUTH, S.landing, S.landing + 0.012, false);
  // Balustrades: up both sides of the centre flight, the return flights' open sides, the landing's open edges, and
  // round the gallery.
  const stairRun = S.steps * STEP_RUN;
  for (const x of [S.centreWest + 0.12, S.centreEast - 0.12]) b.rail(false, x, LANDING_SOUTH, S.foot, S.landing, -S.landing, 'marble');
  for (const x of [hw + sideW - 0.12, he - sideW + 0.12]) b.rail(false, x, LANDING_SOUTH, S.foot, S.landing, S.landing, 'marble');
  for (const [a, c] of [
    [hw + sideW, S.centreWest],
    [S.centreEast, he - sideW],
  ] as const)
    b.rail(true, LANDING_SOUTH + 0.12, a, c, S.landing, 0, 'marble');
  for (const x of [hw + sideW - 0.12, he - sideW + 0.12]) b.rail(false, x, S.foot, MARE_GALLERY.frontNorth, G.upper, 0, 'marble');
  b.rail(true, MARE_GALLERY.frontNorth + 0.12, hw + sideW, he - sideW, G.upper, 0, 'marble');
  void stairRun;

  // --- The loggia on the bay front: an arcade of travertine columns and arches, the suite's terrace on its roof.
  const L = MARE_LOGGIA;
  const bays = 8;
  const span = (M.east + 0.2 - (M.west - 0.2)) / bays;
  const colR = 0.26;
  for (let i = 0; i <= bays; i++) b.column(M.west - 0.2 + i * span, L.north + 0.3, colR, 0, 2.95);
  for (let i = 0; i < bays; i++) {
    const a = M.west - 0.2 + i * span + colR;
    const c = M.west - 0.2 + (i + 1) * span - colR;
    const r = (c - a) / 2;
    b.run('stucco', true, L.north + 0.3, a, c, 2.95, 2.95 + r, 0.5, -1, true, 'arch', { r });
    b.run('travertine', true, L.north + 0.04, a - 0.05, c + 0.05, 2.95, 2.95 + r + 0.12, 0.06, -1, false, 'archBand', { r, r2: r });
  }
  b.box('stucco', M.west - 0.45, M.east + 0.45, L.north + 0.05, L.north + 0.55, 2.95 + span / 2 - colR, G.groundCeiling, true);
  b.box('travertine', M.west - 0.5, M.east + 0.5, L.north - 0.05, M.north - WALL / 2, G.groundCeiling, G.upper, true);
  b.box('pavers', M.west - 0.5, M.east + 0.5, L.north - 0.05, M.north - WALL / 2, G.upper, G.upper + 0.02, false);
  b.box('plaster', M.west - 0.45, M.east + 0.45, L.north + 0.05, M.north - WALL / 2, G.groundCeiling - 0.12, G.groundCeiling, false);
  b.rail(true, L.north + 0.08, M.west - 0.45, M.east + 0.45, G.upper);
  b.rail(false, M.west - 0.33, L.north + 0.2, M.north - WALL / 2, G.upper);
  b.rail(false, M.east + 0.33, L.north + 0.2, M.north - WALL / 2, G.upper);

  // --- The portico: four colossal columns, an entablature and a pediment over the front door.
  const P = MARE_PORTICO;
  for (const x of P.columns) b.column(x, P.columnZ, P.radius, 0.18, G.upperCeiling - 0.35);
  b.box('travertine', P.west - 0.45, P.east + 0.45, P.south - 0.05, M.south + WALL / 2, G.upperCeiling - 0.35, G.eaves, true);
  b.box('plaster', P.west, P.east, P.south + 0.2, M.south + WALL / 2, G.upperCeiling - 0.5, G.upperCeiling - 0.35, false);
  b.roof('gable', P.west - 0.6, P.east + 0.6, M.south - 4, P.south - 0.35, G.eaves, 0.36, false);
  b.box('travertine', P.west - 0.6, P.east + 0.6, P.north + 0.6, M.south + 0.25, 0, 0.18, true);
  b.box('travertine', P.west - 0.9, P.east + 0.9, P.south - 0.35, P.north + 0.6, 0, 0.18, true);

  // --- The main roof, the belvedere tower and its pyramid roof.
  b.roof('hip', M.west - 0.85, M.east + 0.85, M.north - 0.85, M.south + 0.85, G.eaves);
  const T = MARE_TOWER;
  b.box('stucco', T.west, T.east, T.north, T.south, G.eaves, T.shaftTop, true);
  b.box('travertine', T.west - 0.15, T.east + 0.15, T.north - 0.15, T.south + 0.15, T.shaftTop - 0.25, T.shaftTop, true);
  // The open belvedere: corner piers and an arch on each face, its floor and its cornice.
  for (const [px, pz] of [
    [T.west, T.north],
    [T.east, T.north],
    [T.east, T.south],
    [T.west, T.south],
  ] as const) b.box('stucco', px - 0.4, px + 0.4, pz - 0.4, pz + 0.4, T.shaftTop, T.arcadeTop, true);
  const tw = T.east - T.west - 0.8;
  for (const [alongX, line, side, a] of [
    [true, T.north, -1, T.west + 0.4],
    [true, T.south, 1, T.west + 0.4],
    [false, T.west, -1, T.north + 0.4],
    [false, T.east, 1, T.north + 0.4],
  ] as const) {
    b.run('stucco', alongX, line, a, a + tw, T.shaftTop + 1.15, T.arcadeTop, 0.4, side, true, 'arch', { r: tw / 2 });
    b.rail(alongX, line, a, a + tw, T.shaftTop);
  }
  b.box('travertine', T.west - 0.55, T.east + 0.55, T.north - 0.55, T.south + 0.55, T.arcadeTop, T.cornice, true);
  b.roof('pyramid', T.west - 0.75, T.east + 0.75, T.north - 0.75, T.south + 0.75, T.cornice, 0.62);

  // --- The west wing: the library (north) and the garage (south), under its own hip roof.
  const W = MARE_WING;
  b.wall({ alongX: true, line: W.north, side: -1, from: W.west, to: M.west - WALL / 2, bottom: 0, top: W.top, openings: [groundWindow(11.4, 1.5), groundWindow(14.6, 1.5)] });
  b.wall({ alongX: false, line: W.west, side: -1, from: W.north, to: W.south, bottom: 0, top: W.top, openings: [groundWindow(-466.9, 1.5), groundWindow(-463.6, 1.5), groundWindow(-457.5, 1.2), groundWindow(-454.4, 1.2)] });
  b.wall({ alongX: true, line: W.south, side: 1, from: W.west, to: W.east, bottom: 0, top: W.top, openings: [groundWindow(13, 1.4)] });
  // The garage's two carriage doors face the motor court; they stay shut.
  b.wall({ alongX: false, line: W.east, side: 1, from: M.south + WALL / 2, to: W.south, bottom: 0, top: W.top, openings: [{ at: -456.7, width: 2.7, sill: 0, head: 3.3, arch: true, door: 'fixed' }, { at: -453.6, width: 2.7, sill: 0, head: 3.3, arch: true, door: 'fixed' }] });
  b.box('stucco', W.west + WALL / 2, W.east - WALL / 2, -461.15, -460.85, 0, W.top - 0.3, true);
  b.box('walnut', W.west + WALL / 2, M.west - WALL / 2, W.north + WALL / 2, -461.15, 0, 0.02, false);
  b.box('plaster', W.west + WALL / 2, M.west - WALL / 2, W.north + WALL / 2, W.south - WALL / 2, W.top - 0.3, W.top, true);
  b.box('travertine', W.west - WALL / 2 - 0.3, W.east + 0.3, W.north - WALL / 2 - 0.3, W.south + WALL / 2 + 0.3, W.top - 0.05, W.top + 0.3, true);
  b.roof('hip', W.west - 0.75, W.east + 0.6, W.north - 0.75, W.south + 0.75, W.top + 0.3);

  // --- The east pool pavilion: arcades on the bay and garden sides, a bar inside, a roof terrace with urns.
  const V = MARE_PAVILION;
  const pier = 0.9;
  for (const [px, pz] of [
    [V.east, V.north],
    [V.east, V.south],
  ] as const) b.box('stucco', px - pier / 2, px + pier / 2, pz - pier / 2, pz + pier / 2, 0, G.groundCeiling, true);
  for (const [alongX, line, side, a, c] of [
    [true, V.north, -1, V.west + 0.2, V.east - pier / 2],
    [false, V.east, 1, V.north + pier / 2, V.south - pier / 2],
  ] as const) {
    const n3 = 3;
    const step = (c - a) / n3;
    for (let i = 1; i < n3; i++) {
      const at = a + i * step;
      if (alongX) b.column(at, line, 0.3, 0, 2.9);
      else b.column(line, at, 0.3, 0, 2.9);
    }
    for (let i = 0; i < n3; i++) {
      const s0 = a + i * step + 0.3;
      const s1 = a + (i + 1) * step - 0.3;
      b.run('stucco', alongX, line, s0, s1, 2.9, 2.9 + (s1 - s0) / 2, 0.5, side, true, 'arch', { r: (s1 - s0) / 2 });
    }
    b.run('stucco', alongX, line, a, c, 2.9 + (step - 0.6) / 2, G.groundCeiling, 0.5, side, true);
  }
  // The south side: a wall with three blind arches toward the parterre.
  b.wall({ alongX: true, line: V.south, side: 1, from: V.west, to: V.east - pier / 2, bottom: 0, top: G.groundCeiling, openings: [46.9, 49.85, 52.8].map((at) => ({ at, width: 1.5, sill: 0.4, head: 3.4, arch: true, blind: true })) });
  b.box('travertine', V.west, V.east + pier / 2 + 0.1, V.north - pier / 2 - 0.1, V.south + pier / 2 + 0.1, G.groundCeiling, G.upper, true);
  b.box('plaster', V.west, V.east, V.north, V.south, G.groundCeiling - 0.12, G.groundCeiling, false);
  b.box('pavers', V.west, V.east + pier / 2, V.north - pier / 2, V.south + 0.25, 0, 0.03, false);
  b.rail(true, V.north - 0.2, V.west, V.east + pier / 2, G.upper);
  b.rail(true, V.south + 0.2, V.west, V.east + pier / 2, G.upper);
  b.rail(false, V.east + 0.25, V.north - 0.2, V.south + 0.2, G.upper);
  // The bar: a travertine counter with a marble top against the south wall.
  b.box('travertine', 47.2, 52.6, V.south - 1.05, V.south - 0.45, 0, 1.05, true);
  b.box('marble', 47.1, 52.7, V.south - 1.12, V.south - 0.4, 1.05, 1.1, false);
}

// ---------------------------------------------------------------------------------------------------------------
// The grounds
// ---------------------------------------------------------------------------------------------------------------

/** Royal palms: along the drive, inside the street walls, along the bay and round the parterre. */
export const MARE_PALMS: readonly [x: number, z: number, scale: number][] = [
  [25.2, -447.6, 1.45], [34.8, -447.6, 1.4],
  [11.2, -447.6, 1.3], [15.6, -447.8, 1.5], [20.4, -447.4, 1.35],
  [44.2, -447.5, 1.4], [48.6, -447.7, 1.3], [53, -447.5, 1.5],
  [10.8, -495.6, 1.5], [15.4, -494.8, 1.35], [41.6, -495.2, 1.45], [37.2, -496.0, 1.3], [21.4, -496.2, 1.4],
  [56.4, -489.6, 1.35], [64.6, -480.4, 1.45], [64.8, -472.2, 1.3], [64.6, -464, 1.5], [64.8, -455.8, 1.35],
  [11, -474.6, 1.4], [11.6, -480.6, 1.3],
];

type Rect4 = readonly [west: number, east: number, north: number, south: number];

/** `area` less the `holes`, as rectangles: a grid on every hole's edges, each strip of cells outside them merged along x. */
export function lawnAround(area: Rect4, holes: readonly Rect4[]): Rect4[] {
  const [w, e, n, s] = area;
  const xs = [...new Set([w, e, ...holes.flatMap((h) => [h[0], h[1]]).filter((x) => x > w && x < e)])].sort((a, b) => a - b);
  const zs = [...new Set([n, s, ...holes.flatMap((h) => [h[2], h[3]]).filter((z) => z > n && z < s)])].sort((a, b) => a - b);
  const out: Rect4[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    let start: number | undefined;
    for (let i = 0; i + 1 <= xs.length; i++) {
      const open = i + 1 < xs.length && !holes.some((h) => (xs[i]! + xs[i + 1]!) / 2 > h[0] && (xs[i]! + xs[i + 1]!) / 2 < h[1] && (zs[j]! + zs[j + 1]!) / 2 > h[2] && (zs[j]! + zs[j + 1]!) / 2 < h[3]);
      if (open && start === undefined) start = xs[i]!;
      if (!open && start !== undefined) {
        out.push([start, xs[i]!, zs[j]!, zs[j + 1]!]);
        start = undefined;
      }
    }
  }
  return out;
}

function buildGrounds(b: Builder): void {
  const Lt = MARE_LOT;
  // Lawns over the whole lot but the house's floors and the pool, then the paving laid on them.
  const P0 = MARE_POOL;
  const holes: Rect4[] = [
    [MARE_MAIN.west, MARE_MAIN.east, MARE_LOGGIA.north, MARE_MAIN.south],
    [MARE_WING.west, MARE_WING.east, MARE_WING.north, MARE_WING.south],
    [MARE_PAVILION.west, MARE_PAVILION.east, MARE_PAVILION.north, MARE_PAVILION.south],
    [P0.west - 0.4, P0.east + 0.4, P0.north - 0.85, P0.south],
  ];
  for (const r of lawnAround([Lt.west + 0.3, Lt.notchX, Lt.north + 0.3, Lt.south - 0.3], holes)) b.box('lawn', r[0], r[1], r[2], r[3], 0, 0.03, false);
  for (const r of lawnAround([Lt.notchX, Lt.east - 0.3, Lt.northEast + 0.3, Lt.south - 0.3], holes)) b.box('lawn', r[0], r[1], r[2], r[3], 0, 0.03, false);
  // The drive from the gate, the motor court round the fountain, and the paving up to the portico.
  const C = MARE_COURT;
  b.box('court', C.gateWest - 0.2, C.gateEast + 0.2, C.z, Lt.south, 0, 0.05, false);
  b.add({ mat: 'court', shape: 'disc', x: C.x, z: C.z, w: C.r * 2, d: C.r * 2, bottom: 0, top: 0.05, solid: false, r: C.r });
  b.box('court', MARE_MAIN.west + 0.2, MARE_WING.east + 6, MARE_PORTICO.south - 0.3, MARE_WING.south, 0, 0.05, false);
  b.box('court', MARE_PORTICO.west - 3, MARE_PORTICO.east + 3, MARE_PORTICO.south - 1.6, MARE_PORTICO.south - 0.3, 0, 0.05, false);
  b.box('court', MARE_WING.east, MARE_WING.east + 3.6, MARE_WING.south + 0.2, MARE_PORTICO.north + 0.4, 0, 0.05, false);
  // The fountain: the round travertine basin (stone, drawn here) and invisible stand-ins for its carved pedestal and
  // stacked bowls (the client view draws those, with the statue, the falling veils and the water).
  b.add({ mat: 'travertine', shape: 'ring', x: C.x, z: C.z, w: C.fountain * 2, d: C.fountain * 2, bottom: 0, top: 0.6, solid: false, r: C.fountain, r2: C.fountain - 0.32 });
  b.box('none', C.x - 1.45, C.x + 1.45, C.z - 1.45, C.z + 1.45, 0, 0.6, true);
  b.add({ mat: 'none', shape: 'cyl', x: C.x, z: C.z, w: 0.7, d: 0.7, bottom: 0, top: 1.25, solid: true, r: 0.3, r2: 0.42 });

  // The street walls: coral stone with travertine caps and piers, the gate's tall piers and its open bronze gates.
  const wallZ = MARE_WALL.z;
  // The coral walls, their piers and the gate piers break (MARE_WALLS, breakable-walls.ts): drawn and collided as panels.
  // The gatehouse inside the wall, east of the gate.
  b.box('stucco', 37, 40.6, wallZ - 3.6, wallZ - 0.25, 0, 3.3, true);
  b.box('travertine', 36.8, 40.8, wallZ - 3.8, wallZ - 0.05, 3.3, 3.55, false);
  b.roof('hip', 36.5, 41.1, wallZ - 4.1, wallZ + 0.2, 3.55);
  b.wall({ alongX: false, line: 37, side: -1, from: wallZ - 3.6, to: wallZ - 0.25, bottom: 0, top: 3.3, openings: [{ at: wallZ - 1.9, width: 1.2, sill: 0.9, head: 2.7, arch: true }] });

  // The water's edge: a travertine balustrade along the seawall, open at the dock.
  const edge = 0.35;
  b.rail(true, Lt.north + edge, Lt.west + 0.85, MARE_DOCK.west, 0);
  b.rail(true, Lt.north + edge, MARE_DOCK.east, Lt.notchX + edge, 0);
  b.rail(false, Lt.notchX + edge, Lt.north + edge, Lt.northEast + edge, 0);
  b.rail(true, Lt.northEast + edge, Lt.notchX + edge, Lt.east - edge, 0);
  b.rail(false, Lt.east - edge, Lt.northEast + edge, wallZ - 0.3, 0);
  // The dock (its deck is piled land: city.ts MARE_DOCK_LANDS): bronze lantern posts at the head's corners, and
  // teak benches facing the bay at its ends.
  const D = MARE_DOCK;
  for (const [x, z] of [
    [D.headWest + 0.3, D.headNorth + 0.3],
    [D.headEast - 0.3, D.headNorth + 0.3],
    [D.headWest + 0.3, D.north - 0.3],
    [D.headEast - 0.3, D.north - 0.3],
  ] as const) {
    b.box('bronze', x - 0.08, x + 0.08, z - 0.08, z + 0.08, 0, 1.15, true);
    b.box('lantern', x - 0.13, x + 0.13, z - 0.13, z + 0.13, 1.15, 1.47, false);
    b.add({ mat: 'bronze', shape: 'pyramid', x, z, w: 0.34, d: 0.34, bottom: 1.47, top: 1.62, solid: false });
  }
  for (const x of [D.headWest + 2.2, D.headEast - 2.2]) {
    b.box('teak', x - 0.9, x + 0.9, D.north - 0.95, D.north - 0.5, 0, 0.45, true);
    b.box('teak', x - 0.9, x + 0.9, D.north - 0.5, D.north - 0.42, 0.45, 0.9, false);
  }
  // Steps down to the dock: two travertine piers either side.
  for (const x of [MARE_DOCK.west - 0.3, MARE_DOCK.east + 0.3]) {
    b.box('travertine', x - 0.35, x + 0.35, Lt.north + edge - 0.35, Lt.north + edge + 0.35, 0, 1.25, true);
    b.add({ mat: 'terracotta', shape: 'cyl', x, z: Lt.north + edge, w: 0.6, d: 0.6, bottom: 1.25, top: 1.85, solid: false, r: 0.3, r2: 0.2 });
  }

  // --- The pool terrace: travertine pavers from the loggia to the north lawn, the pool and its spa.
  const P = MARE_POOL;
  const deck = { west: 13, east: 59.5, north: -489.6, south: MARE_LOGGIA.north - 0.05 };
  // The deck as four strips round the pool (the pool is cut into it).
  b.box('pavers', deck.west, deck.east, P.south + 0.4, deck.south, 0, 0.06, false);
  b.box('pavers', deck.west, deck.east, deck.north, P.north - 1.1, 0, 0.06, false);
  b.box('pavers', deck.west, P.west - 0.4, P.north - 1.1, P.south + 0.4, 0, 0.06, false);
  b.box('pavers', P.east + 0.4, deck.east, P.north - 1.1, P.south + 0.4, 0, 0.06, false);
  b.box('pavers', MARE_MAIN.west - 0.5, MARE_PAVILION.east + 0.5, deck.south, MARE_LOGGIA.south - 0.2, 0, 0.05, false);
  // The coping: travertine round the south, west and east edges; the north is the infinity edge, its trough below.
  b.box('travertine', P.west - 0.4, P.east + 0.4, P.south, P.south + 0.4, 0, 0.08, false);
  b.box('travertine', P.west - 0.4, P.west, P.north, P.south, 0, 0.08, false);
  b.box('travertine', P.east, P.east + 0.4, P.north, P.south, 0, 0.08, false);
  b.box('travertine', P.west - 0.4, P.east + 0.4, P.north - 0.12, P.north, -0.08, P.surface + 0.005, false);
  b.box('travertine', P.west - 0.4, P.east + 0.4, P.north - 1.1, P.north - 0.85, -0.5, 0.06, false);
  // Over the trough a bronze grate you walk on, the water sheeting off the edge under it.
  b.box('marbleBlack', P.west - 0.4, P.east + 0.4, P.north - 0.85, P.north - 0.12, -0.06, 0.0, false);
  for (let x = P.west - 0.3; x < P.east + 0.4; x += 0.12) b.box('bronze', x - 0.025, x + 0.025, P.north - 0.85, P.north - 0.12, 0.0, 0.035, false);
  b.box('poolWater', P.west, P.east, P.north, P.south, P.surface - 0.01, P.surface, false);
  // The basin: the walls down to the deep floor, then each band of the floor (steps, shallow end, deep end) and the
  // risers between them, all tiled.
  const t = 0.02;
  b.box('poolTile', P.west, P.east, P.south - t, P.south, MARE_PIT.floor, 0, false);
  b.box('poolTile', P.west, P.east, P.north, P.north + t, MARE_PIT.floor, P.surface, false);
  b.box('poolTile', P.east - t, P.east, P.north, P.south, MARE_PIT.floor, 0, false);
  b.box('poolTile', P.west, P.west + t, P.north, P.south, MARE_PIT.floor, 0, false);
  let above = 0;
  for (const band of MARE_BANDS) {
    b.box('poolTile', band.west, band.east, P.north + t, P.south - t, band.top - t, band.top, false);
    if (above > band.top) b.box('poolTile', band.west, band.west + t, P.north + t, P.south - t, band.top, above, false);
    above = band.top;
  }
  // A low rail on the trough's outer kerb, so nobody walks off the infinity edge into the trough by surprise.
  // The spa: a round raised tub.
  const Sp = MARE_SPA;
  b.add({ mat: 'travertine', shape: 'ring', x: Sp.x, z: Sp.z, w: Sp.r * 2, d: Sp.r * 2, bottom: 0, top: Sp.height, solid: false, r: Sp.r, r2: Sp.r - 0.3 });
  b.box('none', Sp.x - Sp.r * 0.75, Sp.x + Sp.r * 0.75, Sp.z - Sp.r * 0.75, Sp.z + Sp.r * 0.75, 0, Sp.height, true);
  b.add({ mat: 'water', shape: 'disc', x: Sp.x, z: Sp.z, w: (Sp.r - 0.3) * 2, d: (Sp.r - 0.3) * 2, bottom: Sp.height - 0.12, top: Sp.height - 0.1, solid: false, r: Sp.r - 0.3 });

  // The cabanas east of the pool: four teak posts under a canvas roof, a daybed inside (drawn by the client, which
  // rounds its mattress and dresses it with pillows: here it is the collider).
  for (const cx of MARE_CABANA_XS) {
    const [cz, hw, hd] = [MARE_CABANA_Z, 1.9, 2.4];
    for (const [px, pz] of [
      [cx - hw, cz - hd],
      [cx + hw, cz - hd],
      [cx + hw, cz + hd],
      [cx - hw, cz + hd],
    ] as const) b.box('teak', px - 0.08, px + 0.08, pz - 0.08, pz + 0.08, 0, 2.65, true);
    b.box('teak', cx - hw - 0.1, cx + hw + 0.1, cz - hd - 0.1, cz + hd + 0.1, 2.65, 2.78, false);
    b.roof('pyramid', cx - hw - 0.35, cx + hw + 0.35, cz - hd - 0.35, cz + hd + 0.35, 2.78, 0.32);
    b.box('none', cx - MARE_DAYBED.hw, cx + MARE_DAYBED.hw, cz - MARE_DAYBED.hd, cz + MARE_DAYBED.hd, 0.06, MARE_DAYBED.top, true);
  }

  // --- The parterre along the marina: box-edged beds on travertine walks, a pergola walk on the shore. The boxwood, the
  // urns and the planting are the client's (palazzo-parterre.ts): here they are colliders.
  const Pt = MARE_PARTERRE;
  b.box('pavers', Pt.west - 0.8, Pt.east + 0.8, Pt.north - 0.8, Pt.south + 0.8, 0, 0.04, false);
  for (const { x0, x1, z0, z1 } of MARE_PARTERRE_BEDS) {
    const t = Pt.hedge;
    b.box('none', x0, x1, z0, z0 + t, 0, Pt.hedgeH, true);
    b.box('none', x0, x1, z1 - t, z1, 0, Pt.hedgeH, true);
    b.box('none', x0, x0 + t, z0 + t, z1 - t, 0, Pt.hedgeH, true);
    b.box('none', x1 - t, x1, z0 + t, z1 - t, 0, Pt.hedgeH, true);
  }
  for (const { x, z } of MARE_PARTERRE_POTS) b.add({ mat: 'none', shape: 'cyl', x, z, w: Pt.urnR * 2, d: Pt.urnR * 2, bottom: 0, top: Pt.urnTop, solid: true, r: Pt.urnR, r2: Pt.urnR });
  // The pergola: travertine columns with teak beams along the shore, from the parterre up to the tempietto.
  const pergolaX = Lt.east - 1.8;
  for (let z = -451; z >= -478; z -= 3) {
    b.column(pergolaX - 1.2, z, 0.17, 0, 2.6);
    b.column(pergolaX + 1.2, z, 0.17, 0, 2.6);
  }
  for (const x of [pergolaX - 1.2, pergolaX + 1.2]) b.box('teak', x - 0.1, x + 0.1, -478.3, -450.7, 2.6, 2.85, false);
  for (let z = -451; z >= -478.2; z -= 0.75) b.box('teak', pergolaX - 1.6, pergolaX + 1.6, z - 0.05, z + 0.05, 2.85, 3.0, false);

  // --- The tempietto on the point: eight columns in a ring on a stepped base, an entablature ring and a dome.
  const Tp = MARE_TEMPIETTO;
  b.add({ mat: 'travertine', shape: 'cyl', x: Tp.x, z: Tp.z, w: (Tp.r + 0.9) * 2, d: (Tp.r + 0.9) * 2, bottom: 0, top: 0.16, solid: false, r: Tp.r + 0.9, r2: Tp.r + 0.9 });
  b.add({ mat: 'travertine', shape: 'cyl', x: Tp.x, z: Tp.z, w: (Tp.r + 0.5) * 2, d: (Tp.r + 0.5) * 2, bottom: 0.16, top: 0.32, solid: false, r: Tp.r + 0.5, r2: Tp.r + 0.5 });
  for (let i = 0; i < Tp.columns; i++) {
    const a = (i / Tp.columns) * Math.PI * 2 + Math.PI / Tp.columns;
    b.column(Tp.x + Math.cos(a) * Tp.r, Tp.z + Math.sin(a) * Tp.r, 0.2, 0.32, 0.32 + Tp.height);
  }
  b.add({ mat: 'travertine', shape: 'ring', x: Tp.x, z: Tp.z, w: (Tp.r + 0.35) * 2, d: (Tp.r + 0.35) * 2, bottom: 0.32 + Tp.height, top: 0.32 + Tp.height + 0.55, solid: false, r: Tp.r + 0.35, r2: Tp.r - 0.35 });
  b.add({ mat: 'roof', shape: 'dome', x: Tp.x, z: Tp.z, w: (Tp.r + 0.25) * 2, d: (Tp.r + 0.25) * 2, bottom: 0.32 + Tp.height + 0.55, top: 0.32 + Tp.height + 0.55 + Tp.r * 0.85, solid: false, r: Tp.r + 0.25 });
  b.add({ mat: 'bronze', shape: 'cyl', x: Tp.x, z: Tp.z, w: 0.3, d: 0.3, bottom: 0.32 + Tp.height + 0.55 + Tp.r * 0.85, top: 0.32 + Tp.height + 1.3 + Tp.r * 0.85, solid: false, r: 0.04, r2: 0.12 });
  b.add({ mat: 'bronze', shape: 'cyl', x: Tp.x, z: Tp.z, w: 1.2, d: 1.2, bottom: 0.32, top: 1.15, solid: true, r: 0.32, r2: 0.42 });

  // Urns on the motor court's corners.
  for (const { x: ux, z: uz } of MARE_URNS) {
    // A carved plinth, an urn and a boxwood topiary stand here: the client view draws them over this collider.
    b.box('none', ux - 0.4, ux + 0.4, uz - 0.4, uz + 0.4, 0, 0.75, true);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Furniture, rooms, the safe and the lights
// ---------------------------------------------------------------------------------------------------------------

/** The hall's crystal chandelier (metres tall, chain to crystal drop) and the smaller ones in the rooms. */
export const HALL_CHANDELIER_H = 5;
const ROOM_CHANDELIER_H = 1.7;
/** The kitchen's lanterns: how tall, and how high their foot hangs (their chains run on up to the ceiling). */
export const KITCHEN_LANTERN_H = 0.85;
export const KITCHEN_LANTERN_Y = 2.05;

function piece(kind: string, x: number, z: number, yaw: number, w: number, d: number, h: number, y = 0, solid = true): HouseFurniture {
  return { kind, x, z, yaw, w, d, h, y, solid };
}

/** The salon's grand piano (centre; its keys face south) and the bench in front of them. */
export const PIANO = { x: 18.1, z: -470.7 } as const;

function furnish(): HouseFurniture[] {
  const U = G.upper;
  return [
    // The hall: one huge crystal chandelier hung from the coffered ceiling over the stair, urns in the bays beside the centre flight, consoles by the doors.
    piece('chandelier-grand', 30, -465.5, 0, 2.9, 2.9, HALL_CHANDELIER_H, G.upperCeiling - HALL_CHANDELIER_H + 0.05, false),
    piece('planter-urn', 27.6, -468.0, 0, 0.7, 0.7, 1.2),
    piece('planter-urn', 32.4, -468.0, 0, 0.7, 0.7, 1.2),
    piece('statue-marble-amphora', 30, -471.9, Math.PI, 0.7, 0.7, 1.6, MARE_STAIR.landing),
    piece('console-carved', 26.0, -460.0, Math.PI, 1.54, 0.59, 0.95),
    piece('console-carved', 34.0, -460.0, Math.PI, 1.54, 0.59, 0.95),
    piece('vase-blue-white', 26.0, -460.0, 0, 0.26, 0.26, 0.44, 0.95, false),
    piece('vase-blue-white', 34.0, -460.0, 0, 0.26, 0.26, 0.44, 0.95, false),
    // The salon: two green sofas facing over a carved table before the fireplace (west wall), armchairs, lamps and
    // palms, and the grand piano in the north-west corner (its tail toward the bay, keys to the south, bench set
    // square in front), clear of the French doors, the west door and the walk between them.
    piece('lounge-sofa-green', 21.0, -464.6, 0, 2.2, 0.95, 0.95),
    piece('lounge-sofa-green', 21.0, -460.6, Math.PI, 2.2, 0.95, 0.95),
    piece('coffee-table-carved', 21.0, -462.6, 0, 1.54, 0.97, 0.52),
    piece('armchair-classic', 23.1, -462.6, -QUARTER, 0.85, 0.77, 1.07),
    piece('grand-piano', PIANO.x, PIANO.z, QUARTER, 1.96, 1.51, 1.04),
    piece('floor-lamp-brass', 23.9, -465.6, 0, 0.45, 0.45, 1.7),
    piece('floor-lamp-brass', 23.9, -459.9, 0, 0.45, 0.45, 1.7),
    piece('plant-potted', 17.9, -459.9, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', 24.2, -472.0, 0, 0.6, 0.6, 1.2),
    piece('chandelier-crystal', 21.0, -462.6, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.groundCeiling - ROOM_CHANDELIER_H + 0.05, false),
    piece('chandelier-crystal', 21.0, -469.6, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.groundCeiling - ROOM_CHANDELIER_H + 0.05, false),
    // The library: a chesterfield and two club chairs round an ottoman, the desk under the window, the safe in the
    // west wall behind a painting.
    // Marked outdoor so the ceiling coming down never takes its collider: the safe is the piece that never falls.
    { ...piece('estate-safe', MARE_SAFE.x, MARE_SAFE.z, 0, SAFE_BOX.d, SAFE_BOX.w, SAFE_BOX.h), outdoor: true },
    piece('sofa-chesterfield', 13.6, -462.4, Math.PI, 1.81, 0.82, 0.71),
    piece('armchair-green', 11.9, -464.8, QUARTER, 0.67, 0.66, 1.06),
    piece('armchair-green', 15.3, -464.8, -QUARTER, 0.67, 0.66, 1.06),
    piece('ottoman-leather', 13.6, -464.4, 0, 0.88, 0.62, 0.42),
    piece('console-carved', 13.0, -469.0, 0, 1.54, 0.59, 0.95),
    piece('bust-marble', 13.0, -469.0, 0, 0.27, 0.3, 0.51, 0.95, false),
    piece('chandelier-crystal', 13.6, -465.5, 0, 0.9, 0.9, ROOM_CHANDELIER_H, MARE_WING.top - 0.3 - ROOM_CHANDELIER_H + 0.05, false),
    // The dining room: a long walnut table for ten under two chandeliers, a sideboard, palms in the corners.
    ...[38.0, 39.6, 41.2, 42.8].flatMap((x) => [piece('dining-chair-tufted', x, -463.95, 0, 0.43, 0.58, 0.97), piece('dining-chair-tufted', x, -461.85, Math.PI, 0.43, 0.58, 0.97)]),
    piece('dining-chair-tufted', 36.55, -462.9, QUARTER, 0.43, 0.58, 0.97),
    piece('dining-chair-tufted', 44.15, -462.9, -QUARTER, 0.43, 0.58, 0.97),
    piece('chandelier-crystal', 38.8, -462.9, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.groundCeiling - ROOM_CHANDELIER_H + 0.05, false),
    piece('chandelier-crystal', 42.0, -462.9, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.groundCeiling - ROOM_CHANDELIER_H + 0.05, false),
    piece('sideboard-modern', 35.56, -464.6, QUARTER, 2.44, 0.52, 0.68),
    piece('plant-potted', 35.9, -459.9, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', 44.2, -459.9, 0, 0.6, 0.6, 1.2),
    // The kitchen: leather counter stools at the island (facing it), two lanterns over it, the breakfast table in the
    // window with a chair either side, a potted olive in the corner.
    ...MARE_KITCHEN.stools.map((x) => piece('counter-stool', x, MARE_KITCHEN.stoolZ, Math.PI, 0.5, 0.42, 1.0)),
    ...MARE_KITCHEN.lanterns.map((x) => piece('kitchen-lantern', x, MARE_KITCHEN.lanternZ, 0, 0.6, 0.6, KITCHEN_LANTERN_H, KITCHEN_LANTERN_Y, false)),
    piece('table-round-pedestal', MARE_KITCHEN.nook.x, MARE_KITCHEN.nook.z, 0, 0.8, 0.8, 0.74),
    piece('dining-chair-tufted', MARE_KITCHEN.nook.x - 0.8, MARE_KITCHEN.nook.z, QUARTER, 0.43, 0.58, 0.97),
    piece('dining-chair-tufted', MARE_KITCHEN.nook.x + 0.8, MARE_KITCHEN.nook.z, -QUARTER, 0.43, 0.58, 0.97),
    piece('plant-potted', 44.3, -472.35, 0, 0.6, 0.6, 1.5),
    // The pool pavilion: stools at the bar, a lounge on the garden side.
    ...[48.2, 49.8, 51.4].map((x) => piece('bar-stool-leather', x, MARE_PAVILION.south - 1.55, Math.PI, 0.58, 0.46, 1.0)),
    piece('lounge-sofa-red', 50.0, -470.6, 0, 2.2, 0.95, 0.95),
    piece('coffee-table-modern', 50.0, -469.0, QUARTER, 0.6, 1.2, 0.39),
    piece('urn-garden', 46.0, -472.2, 0, 0.6, 0.6, 1.0),
    // Upstairs: the primary suite (the bed itself is built by the view) and its sitting corner; the guest suite.
    piece('armchair-classic', 18.4, -470.6, QUARTER, 0.85, 0.77, 1.07, U),
    piece('armchair-classic', 18.4, -468.8, QUARTER, 0.85, 0.77, 1.07, U),
    piece('coffee-table-modern', 19.6, -469.7, 0, 0.6, 1.2, 0.39, U),
    piece('chandelier-crystal', 22.4, -466.6, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.upperCeiling - ROOM_CHANDELIER_H + 0.05, false),
    piece('plant-potted', 24.2, -472.0, 0, 0.6, 0.6, 1.2, U),
    piece('floor-lamp-brass', 17.8, -459.9, 0, 0.45, 0.45, 1.7, U),
    // The guest suite: a seating pair round a pedestal table by the south windows, a console and a sideboard, an
    // ottoman at the bed's foot, lamps and palms.
    piece('armchair-classic', 36.9, -460.9, QUARTER, 0.85, 0.77, 1.07, U),
    piece('armchair-classic', 39.5, -460.9, -QUARTER, 0.85, 0.77, 1.07, U),
    piece('table-round-pedestal', 38.2, -460.9, 0, 0.7, 0.7, 0.62, U),
    piece('console-carved', 39.0, -459.6, Math.PI, 1.54, 0.59, 0.95, U),
    piece('vase-blue-white', 38.6, -459.6, 0, 0.26, 0.26, 0.44, U + 0.95, false),
    piece('bust-marble', 39.5, -459.6, 0, 0.27, 0.3, 0.51, U + 0.95, false),
    piece('sideboard-modern', 35.58, -463.9, QUARTER, 2.2, 0.52, 0.68, U),
    piece('vase-blue-white', 35.58, -463.3, 0, 0.26, 0.26, 0.44, U + 0.68, false),
    piece('ottoman-leather', 41.9, -463.6, QUARTER, 0.62, 1.3, 0.42, U),
    piece('floor-lamp-brass', 44.3, -466.0, 0, 0.45, 0.45, 1.7, U),
    piece('floor-lamp-brass', 44.3, -460.5, 0, 0.45, 0.45, 1.7, U),
    piece('plant-potted', 44.2, -459.7, 0, 0.6, 0.6, 1.2, U),
    // The study: a chesterfield facing the fireplace over a carved table, two club chairs, a console under a painting,
    // the books along the hall wall, lamps and palms.
    piece('sofa-chesterfield', 40.4, -469.2, Math.PI, 1.81, 0.82, 0.71, U),
    piece('coffee-table-carved', 40.4, -470.8, 0, 1.54, 0.97, 0.52, U),
    piece('armchair-green', 38.1, -470.8, QUARTER, 0.67, 0.66, 1.06, U),
    piece('armchair-green', 42.7, -470.8, -QUARTER, 0.67, 0.66, 1.06, U),
    piece('console-carved', 41.4, -466.95, Math.PI, 1.54, 0.59, 0.95, U),
    piece('bust-marble', 41.4, -466.95, 0, 0.27, 0.3, 0.51, U + 0.95, false),
    piece('floor-lamp-brass', 36.5, -472.2, 0, 0.45, 0.45, 1.7, U),
    piece('floor-lamp-brass', 44.3, -472.2, 0, 0.45, 0.45, 1.7, U),
    piece('plant-potted', 44.2, -467.1, 0, 0.6, 0.6, 1.2, U),
    piece('chandelier-crystal', 40.4, -469.7, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.upperCeiling - ROOM_CHANDELIER_H + 0.05, false),
    piece('chandelier-crystal', 40.0, -462.9, 0, 0.9, 0.9, ROOM_CHANDELIER_H, G.upperCeiling - ROOM_CHANDELIER_H + 0.05, false),
  ];
}


interface WallGap {
  a: number;
  b: number;
  /** A doorway reaches the floor, so the dado stops at it; a window leaves the dado running beneath. */
  door?: boolean;
}

/**
 * Dresses one inner face of an upstairs room: a walnut dado with a gilt chair rail round the foot, and framed silk
 * fields (a gilt border round a panel of wall silk) in each bay between the openings. `nrm` points into the room.
 */
function dressWall(b: Builder, alongX: boolean, line: number, nrm: 1 | -1, from: number, to: number, gaps: WallGap[], silk: MareMat, y0: number, y1: number): void {
  const at = (a: number, c: number, depth: number, thick: number, bottom: number, top: number, mat: MareMat): void => {
    const [d0, d1] = nrm > 0 ? [line + depth, line + depth + thick] : [line - depth - thick, line - depth];
    if (alongX) b.box(mat, a, c, d0, d1, bottom, top, false);
    else b.box(mat, d0, d1, a, c, bottom, top, false);
  };
  const sorted = [...gaps].sort((p, q) => p.a - q.a);
  // The dado: continuous but for doorways.
  let cursor = from;
  const dado = (a: number, c: number): void => {
    if (c - a < 0.1) return;
    at(a, c, 0, 0.05, y0 + 0.09, y0 + 0.72, 'walnut');
    at(a, c, 0, 0.09, y0 + 0.72, y0 + 0.78, 'gold');
    at(a, c, 0, 0.07, y0, y0 + 0.14, 'walnut');
  };
  for (const g of sorted) {
    if (!g.door) continue;
    dado(cursor, g.a);
    cursor = g.b;
  }
  dado(cursor, to);
  // The silk fields between the openings.
  let edge = from;
  const field = (a: number, c: number): void => {
    const [lo, hi] = [a + 0.14, c - 0.14];
    if (hi - lo < 0.7) return;
    const [f0, f1] = [y0 + 0.95, y1 - 0.4];
    at(lo, hi, 0, 0.03, f0, f1, silk);
    const k = 0.05;
    at(lo, hi, 0, 0.05, f0, f0 + k, 'gold');
    at(lo, hi, 0, 0.05, f1 - k, f1, 'gold');
    at(lo, lo + k, 0, 0.05, f0, f1, 'gold');
    at(hi - k, hi, 0, 0.05, f0, f1, 'gold');
  };
  for (const g of sorted) {
    field(edge, g.a);
    edge = g.b;
  }
  field(edge, to);
}

/** Framed paintings, drawn by the view: a gilt frame round a canvas. `yaw` turns the canvas to face into the room. */
export interface MarePainting {
  x: number;
  y: number;
  z: number;
  /** Which way the canvas faces (radians, 0 faces +Z). */
  yaw: number;
  w: number;
  h: number;
  art: 'sea' | 'dusk' | 'villa' | 'harbor';
}

const U_ = G.upper;
/** The upstairs rooms' paintings (the view paints them: seascapes, a sunset over cypresses, a villa, a harbour). */
export const MARE_PAINTINGS: readonly MarePainting[] = [
  // Guest suite: over the sideboard, over the bed, beside the study door, over the console.
  { x: 35.2 + 0.05, y: U_ + 2.2, z: -463.9, yaw: QUARTER, w: 1.5, h: 1.1, art: 'sea' },
  { x: 44.8 - 0.05, y: U_ + 2.45, z: -463.6, yaw: -QUARTER, w: 1.8, h: 1.1, art: 'dusk' },
  { x: 39.0, y: U_ + 2.3, z: -459.2 - 0.05, yaw: Math.PI, w: 1.2, h: 1.5, art: 'harbor' },
  // The study: over its console and on the east wall.
  { x: 41.4, y: U_ + 2.25, z: -466.65 - 0.06, yaw: Math.PI, w: 1.5, h: 1.2, art: 'villa' },
  { x: 44.8 - 0.05, y: U_ + 2.25, z: -467.85, yaw: -QUARTER, w: 1.3, h: 1.0, art: 'sea' },
  // The kitchen: a harbour over the stools, on the wall it shares with the dining room.
  { x: 42.4, y: 2.15, z: -466.65 - 0.06, yaw: Math.PI, w: 1.6, h: 1.1, art: 'harbor' },
];

/** Built-in fittings: the dining table, the kitchen's cabinets and island, the fireplace, the library's shelves, beds. */
function buildFittings(b: Builder): void {
  const U = G.upper;
  const M = MARE_MAIN;
  // The dining table: a walnut top for ten on two carved pedestals.
  b.box('none', 37.1, 43.7, -463.45, -462.35, 0, 0.79, true);
  b.box('walnut', 37.1, 43.7, -463.45, -462.35, 0.74, 0.79, false);
  for (const x of [38.4, 42.4]) {
    b.box('walnut', x - 0.28, x + 0.28, -463.18, -462.62, 0, 0.1, false);
    b.add({ mat: 'walnut', shape: 'cyl', x, z: -462.9, w: 0.3, d: 0.3, bottom: 0.1, top: 0.74, solid: false, r: 0.11, r2: 0.16 });
  }
  // The kitchen (drawn by client/src/palazzo-kitchen.ts): only its colliders here. The counter run with the range in
  // it, the tall fridge and pantry, the island, the dresser's counter and its plate rack.
  const K = MARE_KITCHEN;
  b.box('none', K.west, K.face + 0.06, K.fridge.south, K.pantry.north, 0, K.top, true);
  b.box('none', K.west, K.face, K.fridge.north, K.fridge.south, 0, K.tall, true);
  b.box('none', K.west, K.face, K.pantry.north, K.pantry.south, 0, K.tall, true);
  b.box('none', K.island.west, K.island.east, K.island.north, K.island.south, 0, K.top + 0.02, true);
  b.box('none', K.dresser.face, K.east, K.dresser.north, K.dresser.south, 0, 0.92, true);
  b.box('none', K.dresser.rackFace, K.east, K.dresser.north, K.dresser.south, 0.92, 2.65, true);
  // The salon's fireplace on its west wall: a travertine surround and mantel, a gilt overmantel mirror.
  const fx = M.west + WALL / 2;
  b.box('travertine', fx, fx + 0.32, -463.75, -461.45, 0, 1.45, true);
  b.box('travertine', fx, fx + 0.5, -463.9, -461.3, 1.45, 1.58, true);
  b.box('stoneDark', fx + 0.3, fx + 0.33, -463.15, -462.05, 0.12, 1.0, false);
  b.box('gold', fx, fx + 0.06, -463.4, -461.8, 1.75, 3.35, false);
  b.box('glass', fx + 0.06, fx + 0.07, -463.28, -461.92, 1.86, 3.24, false);
  // The library: walnut shelving between the windows and along the garage wall, filled with books.
  const W = MARE_WING;
  const lN = W.north + WALL / 2;
  for (const [a, c] of [
    [W.west + WALL / 2, 10.55],
    [12.25, 13.75],
    [15.45, M.west - WALL / 2],
  ] as const) b.box('walnut', a, c, lN, lN + 0.42, 0, 3.6, true, { books: true, alongX: true, side: 1 });
  b.box('walnut', 9.6, 16.6, -461.57, -461.15, 0, 3.6, true, { books: true, alongX: true, side: -1 });
  // Beds: an upholstered headboard against the wall, the bed, its linen and pillows; nightstands either side.
  const bed = (hx: number, z: number, out: 1 | -1, width: number, length: number) => {
    // `hx` is the wall the headboard stands against; the bed runs `out` from it.
    const x1 = hx + out * length;
    const [bx0, bx1] = out > 0 ? [hx, x1] : [x1, hx];
    b.box('none', bx0, bx1, z - width / 2, z + width / 2, U, U + 0.62, true);
    b.box('velvet', out > 0 ? hx : hx - 0.14, out > 0 ? hx + 0.14 : hx, z - width / 2 - 0.12, z + width / 2 + 0.12, U, U + 1.75, true);
    b.box('walnut', bx0, bx1, z - width / 2, z + width / 2, U, U + 0.32, false);
    b.box('linen', bx0 + 0.05, bx1 - 0.05, z - width / 2 + 0.04, z + width / 2 - 0.04, U + 0.32, U + 0.6, false);
    b.box('velvet', out > 0 ? bx1 - 0.55 : bx0, out > 0 ? bx1 : bx0 + 0.55, z - width / 2 - 0.02, z + width / 2 + 0.02, U + 0.5, U + 0.64, false);
    for (const s of [-1, 1]) {
      b.box('linen', out > 0 ? hx + 0.18 : hx - 0.62, out > 0 ? hx + 0.62 : hx - 0.18, z + s * width * 0.25 - width * 0.22, z + s * width * 0.25 + width * 0.22, U + 0.6, U + 0.8, false);
      const nz = z + s * (width / 2 + 0.45);
      b.box('walnut', out > 0 ? hx + 0.02 : hx - 0.52, out > 0 ? hx + 0.52 : hx - 0.02, nz - 0.25, nz + 0.25, U, U + 0.6, true);
      b.box('marble', out > 0 ? hx + 0.01 : hx - 0.53, out > 0 ? hx + 0.53 : hx - 0.01, nz - 0.26, nz + 0.26, U + 0.6, U + 0.63, false);
    }
  };
  bed(MARE_HALL.west - PARTITION / 2, -466.6, -1, 2.1, 2.3);
  bed(M.east - WALL / 2, -463.6, -1, 1.9, 2.2);

  // The piano bench: a padded seat on four legs, tucked up to the keys (the piano itself is a model, see furnish()).
  const bz = PIANO.z + 0.98 + 0.22;
  b.box('none', PIANO.x - 0.55, PIANO.x + 0.55, bz - 0.2, bz + 0.2, 0, 0.5, true);
  b.box('velvet', PIANO.x - 0.55, PIANO.x + 0.55, bz - 0.2, bz + 0.2, 0.42, 0.5, false);
  b.box('walnut', PIANO.x - 0.55, PIANO.x + 0.55, bz - 0.2, bz + 0.2, 0.38, 0.42, false);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('walnut', PIANO.x + sx * 0.49 - 0.03, PIANO.x + sx * 0.49 + 0.03, bz + sz * 0.14 - 0.03, bz + sz * 0.14 + 0.03, 0, 0.38, false);

  // Rugs: under the salon's sofas, the library's chairs, the dining table and the primary bed.
  const rug = (w: number, e: number, n: number, so: number, y = 0): void => {
    b.box('rugBorder', w, e, n, so, y + 0.02, y + 0.03, false);
    b.box('rug', w + 0.28, e - 0.28, n + 0.28, so - 0.28, y + 0.02, y + 0.034, false);
  };
  rug(19.2, 22.8, -465.4, -459.8);
  rug(11.9, 15.3, -465.7, -462.9);
  rug(36.3, 44.5, -464.7, -461.1);
  rug(20.4, 24.5, -468.4, -464.8, U);

  // --- The guest suite and the study behind it: silk walls with a walnut dado, rugs, a fireplace, books.
  const inE_ = M.east - WALL / 2;
  const hallE = MARE_HALL.east + PARTITION / 2;
  const partN = -466.5 + PARTITION / 2; // the partition's south face (the suite's north wall)
  const partS = -466.5 - PARTITION / 2; // its north face (the study's south wall)
  const suiteS = M.south - WALL / 2;
  const studyN = M.north + WALL / 2;
  // Guest suite (champagne silk).
  dressWall(b, false, hallE, 1, partN, suiteS, [{ a: -462.25, b: -460.95, door: true }], 'silkChampagne', U, G.upperCeiling);
  dressWall(b, true, partN, -1, hallE, inE_, [{ a: STUDY_DOOR_X - 0.75, b: STUDY_DOOR_X + 0.75, door: true }], 'silkChampagne', U, G.upperCeiling);
  dressWall(b, true, suiteS, 1, hallE, inE_, [{ a: 36.5, b: 37.9 }, { a: 40.1, b: 41.5 }], 'silkChampagne', U, G.upperCeiling);
  dressWall(b, false, inE_, -1, partN, suiteS, [{ a: -466.5, b: -465.1 }, { a: -462.5, b: -461.1 }], 'silkChampagne', U, G.upperCeiling);
  // Study (emerald silk).
  dressWall(b, true, partS, 1, hallE, inE_, [{ a: STUDY_DOOR_X - 0.75, b: STUDY_DOOR_X + 0.75, door: true }], 'silkGreen', U, G.upperCeiling);
  dressWall(b, true, studyN, -1, hallE, inE_, [{ a: 37.7, b: 39.1 }, { a: 39.45, b: 41.35 }, { a: 41.7, b: 43.1 }], 'silkGreen', U, G.upperCeiling);
  dressWall(b, false, inE_, -1, studyN, partS, [{ a: -470.5, b: -469.1 }], 'silkGreen', U, G.upperCeiling);
  // The guest suite's rug under the bed; the study's under its seating group.
  rug(37.9, 43.9, -466.0, -461.3, U);
  rug(37.3, 43.5, -472.1, -468.3, U);
  // The study's fireplace on its north wall (travertine surround, mantel, gilt overmantel mirror), and its books.
  const sn = M.north + WALL / 2;
  b.box('travertine', 39.5, 41.3, sn, sn + 0.32, U, U + 1.45, true);
  b.box('travertine', 39.35, 41.45, sn, sn + 0.5, U + 1.45, U + 1.58, true);
  b.box('stoneDark', 39.95, 40.85, sn + 0.3, sn + 0.33, U + 0.12, U + 1.0, false);
  b.box('gold', 39.6, 41.2, sn, sn + 0.06, U + 1.75, U + 3.3, false);
  b.box('glass', 39.7, 41.1, sn + 0.06, sn + 0.07, U + 1.86, U + 3.2, false);
  b.box('walnut', hallE, hallE + 0.42, -472.5, -467.1, U, U + 3.4, true, { books: true, alongX: false, side: 1 });
  // The hall's floor: white marble inside a black marble border, set with black cabochons on a 1.2 m grid.
  const H = MARE_HALL;
  const [hw0, hw1, hn, hs] = [H.west + PARTITION / 2 + 0.25, H.east - PARTITION / 2 - 0.25, MARE_STAIR.foot + 0.2, M.south - WALL / 2 - 0.25];
  b.box('marbleBlack', hw0, hw1, hn, hn + 0.22, 0.02, 0.024, false);
  b.box('marbleBlack', hw0, hw1, hs - 0.22, hs, 0.02, 0.024, false);
  b.box('marbleBlack', hw0, hw0 + 0.22, hn, hs, 0.02, 0.024, false);
  b.box('marbleBlack', hw1 - 0.22, hw1, hn, hs, 0.02, 0.024, false);
  for (let x = hw0 + 0.8; x < hw1 - 0.5; x += 1.2) for (let z = hn + 0.8; z < hs - 0.5; z += 1.2) b.box('marbleBlack', x - 0.12, x + 0.12, z - 0.12, z + 0.12, 0.02, 0.024, false);

  // Plaster cornices round every room's ceiling, and coffered ceilings in the main block's rooms.
  for (const r of rooms()) {
    const top = r.ceiling;
    const k = 0.2;
    b.box('plaster', r.west, r.east, r.north, r.north + k, top - 0.26, top, false);
    b.box('plaster', r.west, r.east, r.south - k, r.south, top - 0.26, top, false);
    b.box('plaster', r.west, r.west + k, r.north, r.south, top - 0.26, top, false);
    b.box('plaster', r.east - k, r.east, r.north, r.south, top - 0.26, top, false);
    if (r.west < M.west || r.east > M.east) continue;
    const nx = Math.max(2, Math.round((r.east - r.west) / 1.8));
    const nz = Math.max(2, Math.round((r.south - r.north) / 1.8));
    for (let i = 1; i < nx; i++) {
      const x = r.west + ((r.east - r.west) * i) / nx;
      b.box('plaster', x - 0.1, x + 0.1, r.north, r.south, top - 0.22, top, false);
    }
    for (let j = 1; j < nz; j++) {
      const z = r.north + ((r.south - r.north) * j) / nz;
      b.box('plaster', r.west, r.east, z - 0.1, z + 0.1, top - 0.22, top, false);
    }
  }
}

function rooms(): HouseRoom[] {
  const M = MARE_MAIN;
  const H = MARE_HALL;
  const inW = M.west + WALL / 2;
  const inE = M.east - WALL / 2;
  const inN = M.north + WALL / 2;
  const inS = M.south - WALL / 2;
  const W = MARE_WING;
  const V = MARE_PAVILION;
  const room = (west: number, east: number, north: number, south: number, ceiling: number, floor = 0): HouseRoom => (floor ? { west, east, north, south, ceiling, floor } : { west, east, north, south, ceiling }) as HouseRoom;
  return [
    room(H.west, H.east, inN, inS, G.upperCeiling),
    room(inW, H.west, inN, inS, G.groundCeiling),
    room(H.east, inE, inN, inS, G.groundCeiling),
    room(inW, H.west, inN, inS, G.upperCeiling, G.upper),
    room(H.east, inE, inN, inS, G.upperCeiling, G.upper),
    room(W.west + WALL / 2, M.west, W.north + WALL / 2, -461.15, W.top - 0.3),
    room(V.west, V.east, V.north, V.south, G.groundCeiling - 0.12),
  ];
}

/** The safe: a steel cube on the library's floor, its back to the west wall, its door facing east into the room. */
export const MARE_SAFE: HouseSafe = { x: MARE_WING.west + WALL / 2 + 0.33, z: -465.6, facing: QUARTER, pad: { x: MARE_WING.west + WALL / 2 + 1.33, z: -465.6 } };

// ---------------------------------------------------------------------------------------------------------------

const builder = new Builder();
buildHouse(builder);
buildFittings(builder);
buildGrounds(builder);

/** Every piece of the estate, house and grounds. */
export const MARE_PIECES: readonly MarePiece[] = builder.pieces;

/** The house as the estates' systems know it: colliders, doorways, furniture, rooms, the safe and lights. */
export function palazzoMare(): HouseDraft {
  const parts: HousePart[] = MARE_PIECES.filter((p) => p.solid).map((p) => {
    const part: HousePart = { surface: 'stone', x: p.x, z: p.z, w: p.w, d: p.d, bottom: p.bottom, top: p.top, solid: true, ...(p.shape !== 'box' && { whole: true as const }) };
    // Glass is drawn thin; give its collider a face so it is made at least 12 cm thick.
    if ((p.mat === 'glass' || p.mat === 'upperGlass') && p.alongX !== undefined) part.face = { alongX: p.alongX, side: p.side ?? 1 };
    return part;
  });
  const Lt = MARE_LOT;
  return {
    id: 'palazzo',
    buildings: ['estate-palazzo-mare'],
    parts,
    doors: builder.doors,
    furniture: furnish(),
    rooms: rooms(),
    safe: MARE_SAFE,
    lights: [
      { x: 30, y: 5.6, z: -465.5 },
      { x: 21, y: 3.4, z: -465 },
      { x: 13.6, y: 3.8, z: -465.5 },
      { x: 40.4, y: 3.4, z: -463 },
      { x: 21, y: 7.3, z: -466 },
      { x: 40, y: 7.7, z: -463 },
      { x: 40.4, y: 7.7, z: -469.5 },
      // The kitchen, over the island.
      { x: 39.5, y: 3.2, z: -469.6 },
    ],
    walls: MARE_WALLS,
    bounds: { west: Lt.west, east: Lt.east, north: MARE_DOCK.headNorth, south: Lt.south, top: MARE_TOWER.cornice + 3 },
  };
}
