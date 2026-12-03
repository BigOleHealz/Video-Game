import type { Furniture } from '../walk-in';

/**
 * Hotel Maravela's lobby, laid out by hand: the walk-in ground floor of `hero-maravela` (inside x -28.7..-9.3,
 * z -35.7..-18.3, ceiling 4.2), entered from avenue 0 through the east door. Walking in you face west down the lobby's
 * axis (z -27.75) to a round centre table under the chandelier; the reception desk stands to the right before a
 * full-height walnut and backlit onyx wall, the two-car lift bank to the left; a lounge sits in each eastern corner
 * and a grand piano by the west windows. Pure data, shared so the server collides with exactly what the client draws
 * (client hotel-lobby.ts). Everything here is world metres.
 */

export const HOTEL_BUILDING = 'hero-maravela';

/** What a piece is, for the client's drawing; the server only sees its box. */
export type LobbyPieceKind =
  | 'desk'
  | 'feature-wall'
  | 'column'
  | 'centre-table'
  | 'sofa'
  | 'armchair'
  | 'coffee-table'
  | 'side-table'
  | 'piano'
  | 'plant'
  | 'floor-lamp'
  | 'bench';

export interface LobbyPiece {
  kind: LobbyPieceKind;
  x: number;
  z: number;
  /** Size along x and z (already turned), and height. */
  w: number;
  d: number;
  h: number;
  /** Which way its front faces (yaw 0 faces +z, the way walk-in furniture does). */
  yaw: number;
  solid: boolean;
}

const N = Math.PI;
const S = 0;
const E = Math.PI / 2;

/** The lobby's walk-in room (the plan's inner rectangle) and ceiling, checked against walkInPlan by hotel-lobby.test. */
export const LOBBY_ROOM = { x0: -28.7, x1: -9.3, z0: -35.7, z1: -18.3, ceiling: 4.2 } as const;

/** The entrance axis, from the east door down the lobby. */
export const LOBBY_AXIS_Z = -27.75;

/** The reception: the desk, and the wall behind it standing flush on the north glass. */
export const LOBBY_RECEPTION = { x: -23.7, z: -32.6, w: 6, d: 0.9, h: 1.1 } as const;
export const LOBBY_FEATURE_WALL = { x0: -27.75, x1: -19.8, z0: -35.7, z1: -35.4 } as const;
/** The backlit onyx panel on the feature wall (with the hotel's name on it), and the key wall beside it. */
export const LOBBY_ONYX = { x: -24.8, w: 3.6, y0: 1.35, y1: 3.65 } as const;
export const LOBBY_KEY_WALL = { x: -21.2, w: 2.4, h: 2.2 } as const;

/** The four marble columns flanking the axis. */
export const HOTEL_COLUMN_RADIUS = 0.32;
export const HOTEL_COLUMNS: readonly { x: number; z: number }[] = [
  { x: -24.2, z: -30.3 },
  { x: -14.2, z: -30.3 },
  { x: -24.2, z: -25.2 },
  { x: -14.2, z: -25.2 },
];

/** The centre table under the grand chandelier, on the floor's medallion. */
export const LOBBY_CENTRE = { x: -19.2, z: LOBBY_AXIS_Z, r: 0.7, h: 0.78 } as const;

/** The two lounges' middles (their rugs and chandeliers), north-east and south-east. */
export const LOBBY_LOUNGES: readonly { x: number; z: number; facing: number }[] = [
  { x: -13.5, z: -33.0, facing: S },
  { x: -12.9, z: -20.7, facing: N },
];

/** The grand piano by the west windows, its keyboard toward the room's middle. */
export const LOBBY_PIANO = { x: -27.0, z: -29.9, yaw: E } as const;

function lounge(cx: number, cz: number, facing: number): LobbyPiece[] {
  // A sofa with its back to the windows, a coffee table, and two armchairs facing it. `facing` is the sofa's.
  const s = facing === S ? 1 : -1;
  return [
    { kind: 'sofa', x: cx, z: cz - s * 1.55, w: 2.2, d: 0.95, h: 0.85, yaw: facing, solid: true },
    { kind: 'coffee-table', x: cx, z: cz, w: 1.2, d: 0.7, h: 0.45, yaw: facing, solid: true },
    { kind: 'armchair', x: cx - 1.2, z: cz + s * 1.35, w: 0.9, d: 0.9, h: 0.9, yaw: facing + Math.PI, solid: true },
    { kind: 'armchair', x: cx + 1.2, z: cz + s * 1.35, w: 0.9, d: 0.9, h: 0.9, yaw: facing + Math.PI, solid: true },
    { kind: 'side-table', x: cx + 1.75, z: cz - s * 1.55, w: 0.5, d: 0.5, h: 0.6, yaw: facing, solid: true },
    { kind: 'floor-lamp', x: cx - 1.75, z: cz - s * 1.6, w: 0.45, d: 0.45, h: 1.7, yaw: facing, solid: false },
  ];
}

/** Every piece of the lobby. */
export const LOBBY_PIECES: readonly LobbyPiece[] = [
  { kind: 'desk', x: LOBBY_RECEPTION.x, z: LOBBY_RECEPTION.z, w: LOBBY_RECEPTION.w, d: LOBBY_RECEPTION.d, h: LOBBY_RECEPTION.h, yaw: S, solid: true },
  { kind: 'feature-wall', x: (LOBBY_FEATURE_WALL.x0 + LOBBY_FEATURE_WALL.x1) / 2, z: (LOBBY_FEATURE_WALL.z0 + LOBBY_FEATURE_WALL.z1) / 2, w: LOBBY_FEATURE_WALL.x1 - LOBBY_FEATURE_WALL.x0, d: LOBBY_FEATURE_WALL.z1 - LOBBY_FEATURE_WALL.z0, h: LOBBY_ROOM.ceiling, yaw: S, solid: true },
  ...HOTEL_COLUMNS.map((c): LobbyPiece => ({ kind: 'column', x: c.x, z: c.z, w: HOTEL_COLUMN_RADIUS * 2, d: HOTEL_COLUMN_RADIUS * 2, h: LOBBY_ROOM.ceiling, yaw: S, solid: true })),
  { kind: 'centre-table', x: LOBBY_CENTRE.x, z: LOBBY_CENTRE.z, w: LOBBY_CENTRE.r * 2, d: LOBBY_CENTRE.r * 2, h: LOBBY_CENTRE.h, yaw: S, solid: true },
  ...LOBBY_LOUNGES.flatMap((l) => lounge(l.x, l.z, l.facing)),
  { kind: 'piano', x: LOBBY_PIANO.x, z: LOBBY_PIANO.z, w: 1.5, d: 1.9, h: 1.0, yaw: LOBBY_PIANO.yaw, solid: true },
  // A bench for the piano and a pair of armchairs across the axis from it.
  { kind: 'bench', x: LOBBY_PIANO.x + 1.15, z: LOBBY_PIANO.z + 0.25, w: 0.4, d: 0.8, h: 0.5, yaw: -E, solid: false },
  // Palms in the corners, by the reception and either side of the lift bank.
  { kind: 'plant', x: -10.1, z: -35.0, w: 0.8, d: 0.8, h: 2.2, yaw: S, solid: false },
  { kind: 'plant', x: -10.1, z: -19.0, w: 0.8, d: 0.8, h: 2.2, yaw: S, solid: false },
  { kind: 'plant', x: -28.0, z: -34.9, w: 0.8, d: 0.8, h: 2.2, yaw: S, solid: false },
  { kind: 'plant', x: -16.9, z: -35.0, w: 0.7, d: 0.7, h: 1.8, yaw: S, solid: false },
  { kind: 'plant', x: -15.85, z: -22.3, w: 0.7, d: 0.7, h: 1.8, yaw: S, solid: false },
  { kind: 'plant', x: -28.0, z: -31.8, w: 0.7, d: 0.7, h: 1.8, yaw: S, solid: false },
];

/**
 * The lobby as walk-in furniture: every solid piece as a collision box the kit doesn't draw (`fixture`), plus the
 * pieces the kit already draws well (the key wall's pigeonholes, a brass luggage cart). Storey 0, on the floor.
 */
export function hotelLobbyFurniture(floor: number): Furniture[] {
  const out: Furniture[] = LOBBY_PIECES.filter((p) => p.solid).map((p) => ({
    kind: 'fixture',
    x: p.x,
    y: floor,
    z: p.z,
    yaw: 0,
    w: p.w,
    d: p.d,
    h: p.h,
    storey: 0,
    solid: true,
    tint: 0xffffff,
  }));
  out.push({ kind: 'key-wall', x: LOBBY_KEY_WALL.x, y: floor, z: LOBBY_FEATURE_WALL.z1 + 0.15, yaw: 0, w: LOBBY_KEY_WALL.w, d: 0.3, h: LOBBY_KEY_WALL.h, storey: 0, solid: true, tint: 0x5a3a26 });
  out.push({ kind: 'luggage-cart', x: -11.0, y: floor, z: -24.0, yaw: -E, w: 0.7, d: 1.1, h: 1.8, storey: 0, solid: false, tint: 0xc9a74a });
  return out;
}
