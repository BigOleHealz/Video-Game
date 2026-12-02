import type { StaticBox } from '../casino/geometry';
import type { Footprint, Pose } from './block';
import { MAINLAND_BUILDINGS, ROAD_WIDTH, STREETS_Z } from './mainland';

/**
 * Club Lucero's street front: the gentlemen's club on the west seawall (x -74..-60, z 2..18). Its door is on the south face,
 * on street 27 (the drive west to the casino): a black canopy over a red carpet to the curb, a velvet rope queue along the
 * wall, a bouncer, and a valet stand at the curb with two of the club's supercars parked past it. The north face, on the
 * cul-de-sac at the end of street -9, carries the big sign too, over a side door. Everything here is shared so the client
 * dresses exactly where the server's colliders stand.
 *
 * The club was built with its door on the north face and turned half round (December 2026) to face the casino side. The
 * interior plan (club-interior.ts) is still laid out in that north-door frame and turned into place with luceroWorld; the
 * street front is laid out here in world coordinates, with its queue running east along the wall toward the avenue.
 */
export const LUCERO: Footprint = MAINLAND_BUILDINGS.find((b) => b.id === 'club')!;

/** The front face: the door's wall (south), and +1, the way out of it along z. */
const FRONT = LUCERO.z + LUCERO.d / 2;
const OUT = 1;
const EAST = LUCERO.x + LUCERO.w / 2;
/** World z of a point `m` metres out from the front face. */
const out = (m: number): number => FRONT + OUT * m;
/** The front street's curb (street 27's north curb) and its distance from the front face. */
const CURB = STREETS_Z[2]! - ROAD_WIDTH / 2;
export const LUCERO_CURB_OUT = Math.abs(CURB - FRONT);

/**
 * Turns a point of the club's interior plan (laid out with the door on the north face) into the world: half a turn about
 * the footprint's centre. Half a turn twice is no turn, so the same map takes a world point back into the plan.
 */
export function luceroWorld(p: { x: number; z: number }): { x: number; z: number } {
  return { x: 2 * LUCERO.x - p.x, z: 2 * LUCERO.z - p.z };
}
export const luceroPlan = luceroWorld;
/** What the turn adds to a heading. */
export const LUCERO_TURN = Math.PI;

/** The door, centred on the front face. `out` is the unit z pointing out of it (into the street). */
export const LUCERO_DOOR = { x: LUCERO.x, z: FRONT, halfWidth: 1.1, out: OUT } as const;

/** The canopy over the door: from the wall out over the carpet, `depth` metres, at `height`. */
export const LUCERO_CANOPY = { x: LUCERO.x, w: 4.4, depth: 2.4, height: 3.3 } as const;

/**
 * The velvet rope's chrome posts, 1 m off the front wall (clear of the sidewalk's walking line on its centre, 2.5 m out):
 * one either side of the door, then the queue line east along the wall. The bouncer works the gap at the door. (The
 * club's black cladding stands 0.25 m proud of the footprint.)
 */
const ROPE_Z = out(1);
export const LUCERO_POSTS: readonly { x: number; z: number }[] = [
  { x: LUCERO.x - 1.7, z: ROPE_Z },
  { x: LUCERO.x + 1.6, z: ROPE_Z },
  { x: LUCERO.x + 3.3, z: ROPE_Z },
  { x: LUCERO.x + 5, z: ROPE_Z },
  { x: EAST - 0.4, z: ROPE_Z },
];
/** Rope spans between posts (indices into LUCERO_POSTS); the west post's rope runs back to a ring on the wall. */
export const LUCERO_ROPES: readonly [number, number][] = [[1, 2], [2, 3], [3, 4]];
export const LUCERO_WALL_ROPE = { post: 0, x: LUCERO.x - 2.6, z: FRONT } as const;
export const LUCERO_POST_HEIGHT = 0.95;

/** The valet stand: a lectern at the curb off the club's east corner, outside the sidewalk's walking line. */
export const LUCERO_VALET = { x: EAST + 1.1, z: CURB - OUT * 0.65, hx: 0.35, hz: 0.28, height: 1.15 } as const;

/** Headings that turn a north-facing one (yaw 0 faces -Z) to face out of the front, mirrored left for right. */
const facing = (yaw: number): number => (OUT > 0 ? Math.PI - yaw : yaw);

/** Where the staff and the queue stand (client-only people: drawn, not simulated). yaw 0 faces north (-Z). */
export const LUCERO_STAFF = {
  bouncer: { x: LUCERO.x + 0.95, z: out(1.2), yaw: facing(0.3) },
  valet: { x: EAST + 1.95, z: CURB - OUT * 0.45, yaw: facing(0.4) },
  queue: [
    { x: LUCERO.x + 2.4, z: out(0.62), yaw: facing(Math.PI / 2) },
    { x: LUCERO.x + 4.1, z: out(0.62), yaw: facing(Math.PI / 2 + 0.3) },
  ],
} as const;

/**
 * The club's two supercars, parked nose west at the north curb of street 27 just east of the valet stand (the car side of
 * the street: traffic heading west drives this lane). Real cars: they drive, wreck and respawn here like the spawn's.
 */
const CURB_Z = CURB + OUT * 1.15;
export const LUCERO_CARS: readonly Pose[] = [
  { x: EAST + 6.8, z: CURB_Z, yaw: OUT * (Math.PI / 2) },
  { x: EAST + 12.6, z: CURB_Z, yaw: OUT * (Math.PI / 2) },
];

/**
 * The curb's street lamps (block.ts curbLamps) fall one right in front of the door, in the way of the carpet: that one
 * slides along the curb to the far side of the canopy, clear of the wall rope's ring.
 */
export function clearOfLuceroDoor(lamps: readonly Pose[]): Pose[] {
  const line = CURB - OUT * 0.6;
  const reach = LUCERO_CANOPY.w / 2 + 1;
  return lamps.map((l) => (Math.abs(l.z - line) < 0.3 && Math.abs(l.x - LUCERO.x) < reach ? { ...l, x: LUCERO.x - (reach + 0.6) } : l));
}

/** Collision: the valet stand, and each rope span as a waist-high bar (posts included). */
export const LUCERO_STATICS: readonly StaticBox[] = [
  { x: LUCERO_VALET.x, y: LUCERO_VALET.height / 2, z: LUCERO_VALET.z, hx: LUCERO_VALET.hx, hy: LUCERO_VALET.height / 2, hz: LUCERO_VALET.hz },
  ...LUCERO_ROPES.map(([a, b]): StaticBox => {
    const [p, q] = [LUCERO_POSTS[a]!, LUCERO_POSTS[b]!];
    return { x: (p.x + q.x) / 2, y: LUCERO_POST_HEIGHT / 2, z: p.z, hx: Math.abs(q.x - p.x) / 2 + 0.15, hy: LUCERO_POST_HEIGHT / 2, hz: 0.15 };
  }),
  { x: LUCERO_POSTS[0]!.x, y: LUCERO_POST_HEIGHT / 2, z: LUCERO_POSTS[0]!.z, hx: 0.15, hy: LUCERO_POST_HEIGHT / 2, hz: 0.15 },
];
