import { LUCERO_LOOK } from '../net/codec';
export { LUCERO_ATHLETE_BODY } from '../leisure/athlete-look';
import { PartyAct } from '../leisure/club-party';
import { LUCERO, LUCERO_STAFF, luceroPlan } from './club-lucero';
import { LUCERO_DJ, LUCERO_INTERIOR, LUCERO_IN, LUCERO_RUNWAY, LUCERO_ROUND, LUCERO_STAGE, LUCERO_VIP } from './club-interior';

/**
 * Club Lucero's people: the bouncer, the valet and the queue on the street, and the dancers, the bartender and the
 * patrons inside. They are real pedestrians (server/club-lucero.ts posts them) so they can be shot, run over, burnt and
 * scared like anyone. Their `look` is LUCERO_LOOK + an index into LUCERO_BODIES.
 */

/** The bodies they wear (an index is the person's look minus LUCERO_LOOK), and which skeleton: the clips follow it. */
export const LUCERO_BODIES: readonly { model: string; female: boolean }[] = [
  { model: 'characters/civilian-25', female: false }, // 0 the bouncer (security)
  { model: 'characters/civilian-9', female: false }, // 1 the valet (suit)
  { model: 'characters/civilian-24', female: true }, // 2 in the queue
  { model: 'characters/civilian-17', female: false }, // 3 in the queue
  { model: 'characters/civilian-26', female: true }, // 4 dancer
  { model: 'characters/civilian-20', female: true }, // 5 dancer
  { model: 'characters/civilian-23', female: true }, // 6 the bartender
  { model: 'characters/civilian-18', female: false }, // 7 at the bar
  { model: 'characters/civilian-13', female: false }, // 8 at the bar
  { model: 'characters/civilian-2', female: false }, // 9 patron
  { model: 'characters/civilian-4', female: false }, // 10 patron
  // The beach and court athletes (volleyball.ts, basketball.ts), in the sports scans' shorts and tops: outdoors, so no venue light.
  { model: 'characters/civilian-19', female: false }, // 11 sports man
  { model: 'characters/civilian-20', female: true }, // 12 sports woman
  { model: 'characters/civilian-21', female: true }, // 13 sports woman
  { model: 'characters/civilian-22', female: false }, // 14 sports man
];

/** Bodies from this index up stand inside the club (the dancers, the bartender, the guests and the patrons); the staff and the queue are on the street. */
export const LUCERO_INDOOR_BODY = 4;

export type LuceroRole = 'bouncer' | 'valet' | 'queue' | 'dancer' | 'bartender' | 'guest' | 'patron';

export interface LuceroPerson {
  role: LuceroRole;
  /** Feet (a seated person's pelvis) in the world, and the floor under them. */
  x: number;
  y: number;
  z: number;
  /** The pedestrian's heading (yaw 0 faces -Z, as on the wire). */
  yaw: number;
  look: number;
  /** What they're doing (PartyAct), PartyAct.None for standing. */
  act: number;
  /** For a seated person: the seat's top above `y`. */
  seat?: number;
  /** Drawn from this tier up (0 every tier), as the old scenery was: the server posts everyone, the client's crowd limit does the rest. */
  tier: 0 | 1 | 2;
}

/** Seat tops (m above the floor under them) and how far behind its front edge a sitter's pelvis is. */
export const LUCERO_SEAT_SHAPE = {
  tub: { height: 0.44, back: 0.02 },
  banquette: { height: 0.47, back: 0.27 },
  sofa: { height: 0.44, back: 0.3 },
  stool: { height: 0.76, back: 0.05 },
} as const;

const look = (body: number): number => LUCERO_LOOK + body;

function build(): LuceroPerson[] {
  const out: LuceroPerson[] = [];
  const s = LUCERO_STAFF;
  out.push({ role: 'bouncer', x: s.bouncer.x, y: 0, z: s.bouncer.z, yaw: s.bouncer.yaw, look: look(0), act: PartyAct.None, tier: 0 });
  out.push({ role: 'valet', x: s.valet.x, y: 0, z: s.valet.z, yaw: s.valet.yaw, look: look(1), act: PartyAct.None, tier: 0 });
  s.queue.forEach((q, i) => out.push({ role: 'queue', x: q.x, y: 0, z: q.z, yaw: q.yaw, look: look(2 + i), act: PartyAct.None, tier: 1 }));
  const room = LUCERO_INTERIOR;
  room.dancers.forEach((d, i) => out.push({ role: 'dancer', x: d.x, y: d.y, z: d.z, yaw: d.yaw + Math.PI, look: look(i % 2 ? 5 : 4), act: PartyAct.Pole, tier: d.tier }));
  out.push({ role: 'bartender', x: room.bartender.x, y: 0, z: room.bartender.z, yaw: room.bartender.yaw + Math.PI, look: look(6), act: PartyAct.None, tier: 0 });
  room.standing.forEach((p, i) => out.push({ role: 'guest', x: p.x, y: 0, z: p.z, yaw: p.yaw + Math.PI, look: look(7 + (i % 2)), act: PartyAct.None, tier: p.tier }));
  let n = 0;
  for (const seat of room.seats) {
    if (seat.tier === null) continue;
    const shape = LUCERO_SEAT_SHAPE[seat.seat];
    const floor = seat.seat === 'sofa' ? LUCERO_VIP.top : 0;
    // The pelvis goes `back` behind the seat's front edge (yaw 0 faces +Z in the plan's convention, which the turned interior keeps).
    out.push({
      role: 'patron',
      x: seat.x - Math.sin(seat.yaw) * shape.back,
      y: floor,
      z: seat.z - Math.cos(seat.yaw) * shape.back,
      yaw: seat.yaw + Math.PI,
      look: look(9 + (n++ % 2)),
      act: PartyAct.Sit,
      seat: shape.height,
      tier: seat.tier,
    });
  }
  return out;
}

/** Everyone at the club, in the world. */
export const LUCERO_PEOPLE: readonly LuceroPerson[] = build();

/** How close a shoved or slid person is to a seat or pole mark and still counts as being at it (m). */
export const LUCERO_MARK_TOLERANCE = 0.05;

/** The seat top (m above the floor) of the person sitting at (x, z), or undefined when nobody's mark is there. */
export function luceroSeatAt(x: number, z: number): { seat: number } | undefined {
  const p = LUCERO_PEOPLE.find((q) => q.seat !== undefined && Math.abs(q.x - x) < LUCERO_MARK_TOLERANCE && Math.abs(q.z - z) < LUCERO_MARK_TOLERANCE);
  return p ? { seat: p.seat! } : undefined;
}

/** The pole a dancer at (x, z) is working (her mark is 0.4 m from it), or null for one swaying free. */
export function luceroPoleAt(x: number, z: number): number | null {
  const i = LUCERO_INTERIOR.poles.findIndex((p) => Math.hypot(p.x - x, p.z - z) < 0.6);
  return i < 0 ? null : i;
}

/**
 * The height of the floor at (x, z) inside the club: the stage, its runway and round platform, the VIP lounge's step and
 * the DJ's booth; undefined elsewhere (the pedestrians' usual ground applies).
 */
export function luceroFloor(x: number, z: number): number | undefined {
  const p = luceroPlan({ x, z });
  if (p.x < LUCERO_IN.west || p.x > LUCERO_IN.east || p.z < LUCERO_IN.north || p.z > LUCERO_IN.south) return undefined;
  const inRect = (r: { west: number; east: number; north: number; south: number }): boolean => p.x >= r.west && p.x <= r.east && p.z >= r.north && p.z <= r.south;
  if (p.x >= LUCERO_STAGE.west && p.x <= LUCERO_STAGE.east && p.z >= LUCERO_STAGE.north) return LUCERO_STAGE.top;
  if (Math.abs(p.x - LUCERO.x) <= LUCERO_RUNWAY.halfWidth && p.z >= LUCERO_RUNWAY.north && p.z <= LUCERO_STAGE.north) return LUCERO_STAGE.top;
  if (Math.hypot(p.x - LUCERO_ROUND.x, p.z - LUCERO_ROUND.z) <= LUCERO_ROUND.r) return LUCERO_STAGE.top;
  if (inRect(LUCERO_VIP)) return LUCERO_VIP.top;
  if (inRect(LUCERO_DJ)) return LUCERO_DJ.top;
  return undefined;
}
