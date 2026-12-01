import type { StaticBox } from '../casino/geometry';
import type { Footprint, Pose } from './block';
import { MAINLAND_BUILDINGS, STREETS_Z } from './mainland';

/**
 * Club Lucero's street front: the gentlemen's club on the west seawall (x -74..-60, z 2..18). Its door is on the north face,
 * on the cul-de-sac at the west end of street -9, which makes a private drop-off: a black canopy over a red carpet, a velvet
 * rope queue along the wall, a bouncer, and a valet stand at the corner with two of the club's supercars at the curb. The
 * south face, on street 27 (the drive to the casino), carries the big sign too. Everything here is shared so the client
 * dresses exactly where the server's colliders stand.
 */
export const LUCERO: Footprint = MAINLAND_BUILDINGS.find((b) => b.id === 'club')!;

const NORTH = LUCERO.z - LUCERO.d / 2;
const EAST = LUCERO.x + LUCERO.w / 2;

/** The door, centred on the north face. */
export const LUCERO_DOOR = { x: LUCERO.x, z: NORTH, halfWidth: 1.1 } as const;

/** The canopy over the door: from the wall out over the carpet, `depth` metres, at `height`. */
export const LUCERO_CANOPY = { x: LUCERO.x, w: 4.4, depth: 2.4, height: 3.3 } as const;

/**
 * The velvet rope's chrome posts, 1 m off the north wall (clear of the sidewalk's walking line, which runs about 1.5 m
 * out): one either side of the door, then the queue line east along the wall. The bouncer works the gap at the door.
 * (The club's black cladding stands 0.25 m proud of the footprint.)
 */
const ROPE_Z = NORTH - 1;
export const LUCERO_POSTS: readonly { x: number; z: number }[] = [
  { x: LUCERO.x - 1.7, z: ROPE_Z },
  { x: LUCERO.x + 1.6, z: ROPE_Z },
  { x: LUCERO.x + 3.3, z: ROPE_Z },
  { x: LUCERO.x + 5, z: ROPE_Z },
  { x: EAST - 0.4, z: ROPE_Z },
];
/** Rope spans between posts (indices into LUCERO_POSTS); the west post's rope runs back to a ring on the wall. */
export const LUCERO_ROPES: readonly [number, number][] = [[1, 2], [2, 3], [3, 4]];
export const LUCERO_WALL_ROPE = { post: 0, x: LUCERO.x - 2.6, z: NORTH } as const;
export const LUCERO_POST_HEIGHT = 0.95;

/** The valet stand: a lectern at the club's north-east corner, where the sidewalk meets the cul-de-sac. */
export const LUCERO_VALET = { x: EAST + 1.1, z: NORTH - 1.6, hx: 0.35, hz: 0.28, height: 1.15, yaw: 0 } as const;

/** Where the staff and the queue stand (client-only people: drawn, not simulated). yaw 0 faces north (-Z). */
export const LUCERO_STAFF = {
  bouncer: { x: LUCERO.x + 0.95, z: NORTH - 1.2, yaw: 0.3 },
  valet: { x: EAST + 1.2, z: NORTH - 2.4, yaw: 0.4 },
  queue: [
    { x: LUCERO.x + 2.4, z: NORTH - 0.62, yaw: Math.PI / 2 },
    { x: LUCERO.x + 4.1, z: NORTH - 0.62, yaw: Math.PI / 2 + 0.3 },
  ],
} as const;

/**
 * The club's two supercars, parked nose east at the south curb of street -9 just past the cul-de-sac (the car side of
 * the street: traffic heading east drives this lane). Real cars: they drive, wreck and respawn here like the spawn's.
 */
const CURB_Z = STREETS_Z[1]! + 5 - 1.15;
export const LUCERO_CARS: readonly Pose[] = [
  { x: EAST + 6.8, z: CURB_Z, yaw: -Math.PI / 2 },
  { x: EAST + 12.6, z: CURB_Z, yaw: -Math.PI / 2 },
];

/** Collision: the valet stand, and each rope span as a waist-high bar (posts included). */
export const LUCERO_STATICS: readonly StaticBox[] = [
  { x: LUCERO_VALET.x, y: LUCERO_VALET.height / 2, z: LUCERO_VALET.z, hx: LUCERO_VALET.hx, hy: LUCERO_VALET.height / 2, hz: LUCERO_VALET.hz },
  ...LUCERO_ROPES.map(([a, b]): StaticBox => {
    const [p, q] = [LUCERO_POSTS[a]!, LUCERO_POSTS[b]!];
    return { x: (p.x + q.x) / 2, y: LUCERO_POST_HEIGHT / 2, z: p.z, hx: Math.abs(q.x - p.x) / 2 + 0.15, hy: LUCERO_POST_HEIGHT / 2, hz: 0.15 };
  }),
  { x: LUCERO_POSTS[0]!.x, y: LUCERO_POST_HEIGHT / 2, z: LUCERO_POSTS[0]!.z, hx: 0.15, hy: LUCERO_POST_HEIGHT / 2, hz: 0.15 },
];
