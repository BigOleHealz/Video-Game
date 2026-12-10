import { createRng } from '../rng';
import { PILAR_FRONTAGE_SOUTH, PILAR_ST_SOUTH } from './cayo-pilar';

/**
 * The tenants' march on Cayo Pilar: a column of local people (a mixed crowd, men and women of every kind, the street's
 * own cast in their own clothes) walking the roadway round the block between the 715 and 790 avenues and the south
 * frontage and south streets, some carrying placards about rents and evictions and the front row a banner. They fill
 * the street, so its traffic stops and queues behind them (traffic stops for anyone in the road). Ported from the
 * brother's fork (its march code), with the crowd, placards and banner changed to a local tenants' march: no real
 * movement's name or banner (owner's call, 2026-12-10).
 *
 * This module is the route and the column (shared, so the server's marchers and every client's signs agree); the server
 * walks them (server/pilar-march.ts) and the client draws their placards (client/pilar-march-view.ts).
 */

/** The block the march goes round: its avenues (x) and streets (z). */
const WEST = 715;
const EAST = 790;
const NORTH = PILAR_FRONTAGE_SOUTH;
const SOUTH = PILAR_ST_SOUTH;
/** Each corner is taken round an arc this wide (m) on the streets' centre lines. */
const CORNER = 7;

export const MARCH = {
  /** Rows and marchers abreast: five abreast fills the 10 m street kerb to kerb. */
  rows: 6,
  cols: 5,
  /** Between rows and between neighbours (m). */
  rowGap: 1.5,
  colGap: 1.6,
  /** Walking pace (m/s): a slow, steady march. */
  speed: 0.95,
  /** The march is out while a player is within `near` of the block (m), and stood down once none is within `far`. */
  near: 290,
  far: 350,
  /** Players this close to the block are sent the marchers; the rest get the snapshot without them (m). */
  send: 230,
} as const;

/** Where the block's middle is, for the ranges above. */
export const MARCH_CENTRE = { x: (WEST + EAST) / 2, z: (NORTH + SOUTH) / 2 } as const;

/** Marchers' `look` (the snapshot's) runs from here for MARCH_LOOKS: an index into MARCHER_LOOKS. 64..79: the bank's protesters have 80..95 and the camp 96..111. */
export const MARCH_LOOK = 64;
export const MARCH_LOOKS = 16;
export const isMarchLook = (look: number): boolean => look >= MARCH_LOOK && look < MARCH_LOOK + MARCH_LOOKS;

/** What the placards say: a tenants' march about rents, repairs and evictions on the island. */
export const MARCH_SLOGANS: readonly string[] = ['FAIR RENT NOW', 'HOMES NOT HOTELS', 'STOP THE EVICTIONS', 'REPAIRS NOT RENT HIKES', 'KEEP PILAR HOME', 'TENANTS UNITED'];
/** The front row's banner. */
export const MARCH_BANNER = 'CAYO PILAR TENANTS';

/**
 * A marcher's look: the body (an index into the street's cast, client/pedestrians-view.ts streetCast, so each tier draws
 * one of the bodies it holds), what they carry (a placard with slogan `sign`, -1 for none) and, for the banner's two holders, which end they hold.
 */
export interface MarcherLook {
  body: number;
  sign: number;
  banner?: 'left' | 'right';
}

/** The 16 looks (MARCH_LOOK + i): the banner's ends first, then placards and empty hands. */
export const MARCHER_LOOKS: readonly MarcherLook[] = [
  { body: 3, sign: -1, banner: 'left' },
  { body: 10, sign: -1, banner: 'right' },
  { body: 0, sign: 0 },
  { body: 7, sign: 1 },
  { body: 12, sign: -1 },
  { body: 5, sign: 2 },
  { body: 14, sign: -1 },
  { body: 1, sign: 3 },
  { body: 9, sign: -1 },
  { body: 4, sign: 4 },
  { body: 15, sign: 5 },
  { body: 6, sign: -1 },
  { body: 11, sign: 0 },
  { body: 2, sign: 2 },
  { body: 13, sign: 1 },
  { body: 8, sign: -1 },
];

/** One marcher's place in the column: its row (0 at the front), metres off the centre line (+ to the right of the way it goes) and a little back or forward of the row. */
export interface MarcherSlot {
  row: number;
  side: number;
  back: number;
  look: number;
}

/** The column, front row first. The banner's holders are the front row's ends; everyone else is dealt the other looks. */
export const MARCHERS: readonly MarcherSlot[] = (() => {
  const rng = createRng(0x3a_c4);
  const out: MarcherSlot[] = [];
  let deal = 2;
  for (let row = 0; row < MARCH.rows; row++) {
    for (let col = 0; col < MARCH.cols; col++) {
      const edge = row === 0 && (col === 0 || col === MARCH.cols - 1);
      const look = edge ? (col === 0 ? 0 : 1) : deal;
      if (!edge) deal = deal + 1 >= MARCH_LOOKS ? 2 : deal + 1;
      // The banner's ends hold a straight line; everyone else keeps a loose, human spacing.
      const jitter = edge ? 0 : 1;
      out.push({ row, side: (col - (MARCH.cols - 1) / 2) * MARCH.colGap + (rng.next() - 0.5) * 0.4 * jitter, back: (rng.next() - 0.5) * 0.5 * jitter, look: MARCH_LOOK + look });
    }
  }
  return out;
})();

interface Piece {
  /** Start of the piece along the loop (m). */
  s: number;
  length: number;
  /** A straight: from (ax, az) along unit (dx, dz). An arc: centre (cx, cz), radius, start angle and turn (rad, signed). */
  ax: number;
  az: number;
  dx: number;
  dz: number;
  arc?: { cx: number; cz: number; r: number; a0: number; turn: number };
}

/** The loop, clockwise seen from above (+x east, +z south): east along the frontage street, south down 790, west along the south street, north up 715. */
const PIECES: readonly Piece[] = (() => {
  const corners: [number, number][] = [[WEST, NORTH], [EAST, NORTH], [EAST, SOUTH], [WEST, SOUTH]];
  const out: Piece[] = [];
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!;
    const [bx, bz] = corners[(i + 1) % 4]!;
    const [nx, nz] = corners[(i + 2) % 4]!;
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    // The straight from the end of the last arc to the start of the next.
    const straight = len - 2 * CORNER;
    out.push({ s, length: straight, ax: ax + dx * CORNER, az: az + dz * CORNER, dx, dz });
    s += straight;
    // The arc round corner b, from heading (dx, dz) to the next side's heading.
    const ex = (nx - bx) / Math.hypot(nx - bx, nz - bz);
    const ez = (nz - bz) / Math.hypot(nx - bx, nz - bz);
    const cx = bx - dx * CORNER + ex * CORNER;
    const cz = bz - dz * CORNER + ez * CORNER;
    const sx = bx - dx * CORNER;
    const sz = bz - dz * CORNER;
    const a0 = Math.atan2(sz - cz, sx - cx);
    const turn = Math.sign(dx * ez - dz * ex) * (Math.PI / 2);
    out.push({ s, length: CORNER * (Math.PI / 2), ax: sx, az: sz, dx, dz, arc: { cx, cz, r: CORNER, a0, turn } });
    s += CORNER * (Math.PI / 2);
  }
  return out;
})();

/** The loop's length (m). */
export const MARCH_LOOP = PIECES.reduce((n, p) => n + p.length, 0);

/** A spot on the loop: where, which way it goes (unit dx, dz) and its heading (yaw 0 faces -Z). */
export interface MarchSpot {
  x: number;
  z: number;
  dx: number;
  dz: number;
  yaw: number;
}

/** The point `s` metres round the loop (any s, wrapped), its direction and heading, written into `out`. */
export function marchAt(s: number, out: MarchSpot = { x: 0, z: 0, dx: 0, dz: 0, yaw: 0 }): MarchSpot {
  let t = s % MARCH_LOOP;
  if (t < 0) t += MARCH_LOOP;
  let p = PIECES[PIECES.length - 1]!;
  for (const q of PIECES) {
    if (t < q.s + q.length) {
      p = q;
      break;
    }
  }
  const u = Math.min(t - p.s, p.length);
  if (p.arc) {
    const a = p.arc.a0 + (u / p.length) * p.arc.turn;
    out.x = p.arc.cx + Math.cos(a) * p.arc.r;
    out.z = p.arc.cz + Math.sin(a) * p.arc.r;
    // The tangent, the way the arc turns.
    const sg = Math.sign(p.arc.turn);
    out.dx = -Math.sin(a) * sg;
    out.dz = Math.cos(a) * sg;
  } else {
    out.x = p.ax + p.dx * u;
    out.z = p.az + p.dz * u;
    out.dx = p.dx;
    out.dz = p.dz;
  }
  out.yaw = Math.atan2(-out.dx, -out.dz);
  return out;
}

/**
 * Where marcher `slot` walks when the front row is `s` metres round the loop: their row's spot on the centre line,
 * then their place across it (to the right of the way they go is (-dz, dx)).
 */
export function marcherAt(slot: MarcherSlot, s: number, out?: MarchSpot): MarchSpot {
  const at = marchAt(s - slot.row * MARCH.rowGap - slot.back, out);
  at.x += -at.dz * slot.side;
  at.z += at.dx * slot.side;
  return at;
}
