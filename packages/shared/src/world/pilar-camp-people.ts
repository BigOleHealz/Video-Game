import { CAMP_LOOK } from '../net/codec';
import { PartyAct } from '../leisure/club-party';
import { createRng } from '../rng';
import { CAMP_BOUNDS, CAMP_SHAPE, CampKind, PILAR_CAMP, type CampItem } from './pilar-camp';

/**
 * The people who live in the camp under the highway on Cayo Pilar (pilar-camp.ts has their camps), and their dogs.
 * They are real pedestrians (server/pilar-camp-people.ts posts them), so they can be shot, run over, burnt and scared
 * like anyone, and are back at their camp a minute after: sitting on the sofas and crates round the fires, or standing
 * warming themselves at a drum. Each wears a street body in clothes worn by living outdoors (CAMP_LOOK + the body);
 * ordinary people, drawn with the same care as anyone in the city.
 */

/** The street bodies they wear (indices into the street cast): the casual adults, men and women. */
export const CAMP_BODIES: readonly number[] = [1, 3, 0, 4, 9, 14, 8, 6];

export interface CampPerson {
  /** Feet (a seated person's pelvis) in the world. */
  x: number;
  z: number;
  /** The ground under them. */
  y: number;
  /** Heading (yaw 0 faces -Z, as on the wire). */
  yaw: number;
  look: number;
  /** PartyAct.Sit on a seat, else PartyAct.None: standing. */
  act: number;
  /** For a seated person: the seat's top above `y`. */
  seat?: number;
}

/** Seat tops (m above the ground): a sofa's cushion, an upturned crate. */
export const CAMP_SEAT = { sofa: 0.42, crate: CAMP_SHAPE[CampKind.Crate].h } as const;
/** A seated mark matches a drawn person within this (m): the server sends positions to the centimetre. */
const MARK_TOLERANCE = 0.05;

/** (x, z) `side` metres to an item's right and `ahead` metres in front of it (yaw 0 faces -Z). */
const offset = (c: CampItem, side: number, ahead: number): { x: number; z: number } => ({
  x: c.x + Math.cos(c.yaw) * side - Math.sin(c.yaw) * ahead,
  z: c.z - Math.sin(c.yaw) * side - Math.cos(c.yaw) * ahead,
});

function build(): { people: CampPerson[]; dogs: { x: number; z: number; yaw: number; coat: number }[] } {
  const rng = createRng(0xca_9e);
  const people: CampPerson[] = [];
  const dogs: { x: number; z: number; yaw: number; coat: number }[] = [];
  const body = (): number => CAMP_LOOK + CAMP_BODIES[rng.int(0, CAMP_BODIES.length)]!;
  for (const c of PILAR_CAMP) {
    switch (c.kind) {
      case CampKind.Crate:
        // Most crates have someone on them, facing the fire as the crate does.
        if (rng.next() < 0.75) people.push({ x: c.x, z: c.z, y: 0, yaw: c.yaw, look: body(), act: PartyAct.Sit, seat: CAMP_SEAT.crate });
        break;
      case CampKind.Sofa: {
        // One at an end of the sofa, the other end free.
        if (rng.next() < 0.7) {
          const at = offset(c, rng.next() < 0.5 ? -0.45 : 0.45, 0.05);
          people.push({ ...at, y: 0, yaw: c.yaw, look: body(), act: PartyAct.Sit, seat: CAMP_SEAT.sofa });
        }
        break;
      }
      case CampKind.Drum:
        // Someone standing at a lit drum, warming their hands: a step from it, facing it.
        if (c.fire && rng.next() < 0.6) {
          const a = rng.next() * Math.PI * 2;
          const [x, z] = [c.x + Math.cos(a) * 0.95, c.z + Math.sin(a) * 0.95];
          people.push({ x, z, y: 0, yaw: Math.atan2(-(c.x - x), -(c.z - z)), look: body(), act: PartyAct.None });
        }
        break;
      case CampKind.Tent:
        // A dog lying out by some of the tents, tied to a stake.
        if (rng.next() < 0.14) {
          const at = offset(c, (rng.next() < 0.5 ? -1 : 1) * (CAMP_SHAPE[CampKind.Tent].hx + 0.7), -0.3);
          dogs.push({ ...at, yaw: c.yaw + (rng.next() - 0.5) * 1.5, coat: rng.int(0, 6) });
        }
        break;
      default:
        break;
    }
  }
  return { people, dogs };
}

const BUILT = build();
/** Everyone at the camp, at their marks (a constant of the world). */
export const CAMP_PEOPLE: readonly CampPerson[] = BUILT.people;
/** The camp's dogs, each tied up by a tent: where, facing, and its coat. */
export const CAMP_DOGS: readonly { x: number; z: number; yaw: number; coat: number }[] = BUILT.dogs;

/** The seat of whoever sits at (x, z) in the camp, for drawing them on it; undefined for anyone else. */
export function campSeatAt(x: number, z: number): { seat: number } | undefined {
  if (x < CAMP_BOUNDS.west || x > CAMP_BOUNDS.east || z < CAMP_BOUNDS.north || z > CAMP_BOUNDS.south) return undefined;
  const p = CAMP_PEOPLE.find((q) => q.seat !== undefined && Math.abs(q.x - x) < MARK_TOLERANCE && Math.abs(q.z - z) < MARK_TOLERANCE);
  return p ? { seat: p.seat! } : undefined;
}

/** Players this close to the camp (m, to its nearest edge) are sent its people; the rest get the snapshot without them. */
export const CAMP_SEND_RANGE = 150;
/** Whether a player at (x, z) is near enough to the camp to be sent its people. */
export function seesCamp(x: number, z: number): boolean {
  const dx = Math.max(CAMP_BOUNDS.west - x, 0, x - CAMP_BOUNDS.east);
  const dz = Math.max(CAMP_BOUNDS.north - z, 0, z - CAMP_BOUNDS.south);
  return dx < CAMP_SEND_RANGE && dz < CAMP_SEND_RANGE && Math.hypot(dx, dz) < CAMP_SEND_RANGE;
}
