import type { StaticBox } from '../casino/geometry';
import type { BlockLayout } from '../world/block';

/**
 * Lantern Point's estates: Palazzo Mare and Casa Luma, each with a wall safe to crack. Like the casino and the
 * towers, each estate's front door leads to a pocket room south of the map (x 110..170, z 160..180): the study
 * that holds the safe. The doors sit on the estate buildings in the layout, found by building id, so an estate
 * whose building isn't in the layout yet has no door (and can't be reached) until the layout adds it.
 */

export type EstateId = 'palazzo' | 'casa';

export interface LocalBox {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** Height of the top (from the floor). */
  h: number;
}

export interface Estate {
  id: EstateId;
  /** Index on the wire. */
  index: number;
  name: string;
  /** The layout building this is the inside of. */
  building: string;
  /** The study: a pocket room at street level, in metres. */
  room: { x: number; z: number; hx: number; hz: number; height: number };
  /** Where the front door leaves you, facing into the room. */
  arrive: { x: number; z: number; yaw: number };
  /** Use here (within `radius`) to go back out. */
  exit: { x: number; z: number; radius: number };
  /** The safe, set in the west wall; stand within `reach` of `pad` to work its dial. */
  safe: { x: number; z: number; pad: { x: number; z: number }; reach: number };
  /** Seconds of uninterrupted dial work to open it. */
  crackSeconds: number;
  /** What's inside. */
  cash: number;
  /** Furniture that blocks walking, in room-local metres from the centre. */
  props: readonly LocalBox[];
}

const NORTH = 0;

function estate(index: number, id: EstateId, name: string, building: string, x: number, z: number, hx: number, hz: number, height: number, crackSeconds: number, cash: number, props: LocalBox[]): Estate {
  const safeZ = z - hz + 2.2;
  return {
    id,
    index,
    name,
    building,
    room: { x, z, hx, hz, height },
    arrive: { x, z: z + hz - 2, yaw: NORTH },
    exit: { x, z: z + hz - 0.9, radius: 2.2 },
    safe: { x: x - hx + 0.15, z: safeZ, pad: { x: x - hx + 1.1, z: safeZ }, reach: 1.4 },
    crackSeconds,
    cash,
    props,
  };
}

export const ESTATES: readonly Estate[] = [
  // The Palazzo's gallery study: a desk, two sofas facing over a low table, a piano and four columns.
  estate(0, 'palazzo', 'Palazzo Mare', 'estate-palazzo-mare', 125, 170, 10, 8, 4.6, 28, 900, [
    { x: 2, z: -4.5, hx: 1.2, hz: 0.6, h: 0.78 },
    { x: 4.5, z: 1, hx: 1.4, hz: 0.45, h: 0.8 },
    { x: 4.5, z: 4, hx: 1.4, hz: 0.45, h: 0.8 },
    { x: 4.5, z: 2.5, hx: 0.6, hz: 0.6, h: 0.42 },
    { x: -4, z: 3.5, hx: 0.9, hz: 0.75, h: 1 },
    { x: -2, z: -2, hx: 0.3, hz: 0.3, h: 4.6 },
    { x: 7, z: -2, hx: 0.3, hz: 0.3, h: 4.6 },
    { x: -2, z: 6, hx: 0.3, hz: 0.3, h: 4.6 },
    { x: 7, z: 6, hx: 0.3, hz: 0.3, h: 4.6 },
  ]),
  // Casa Luma's lounge: a long sofa, a kitchen island and a dining table.
  estate(1, 'casa', 'Casa Luma', 'estate-casa-luma', 155, 170, 8, 6.5, 3.4, 20, 600, [
    { x: 3, z: 3.5, hx: 2, hz: 0.5, h: 0.75 },
    { x: 1, z: -3, hx: 1.6, hz: 0.6, h: 0.95 },
    { x: 4.5, z: -1.5, hx: 1, hz: 0.6, h: 0.76 },
  ]),
];

/** The estate whose study contains (x, z), or null. */
export function estateAt(x: number, z: number): Estate | null {
  for (const e of ESTATES) if (Math.abs(x - e.room.x) <= e.room.hx + 1 && Math.abs(z - e.room.z) <= e.room.hz + 1) return e;
  return null;
}

export interface EstateDoor {
  estate: Estate;
  /** Use within `radius` of this street spot to go in. */
  x: number;
  z: number;
  radius: number;
  /** Where you're left coming out, facing away from the door. */
  exit: { x: number; z: number; yaw: number };
}

/** The front doors of the estates whose buildings are in `layout`: the middle of each building's south face. */
export function estateDoors(layout: BlockLayout): EstateDoor[] {
  const doors: EstateDoor[] = [];
  for (const e of ESTATES) {
    const b = layout.buildings.find((f) => f.id === e.building);
    if (!b) continue;
    const face = b.z + b.d / 2;
    doors.push({ estate: e, x: b.x, z: face + 1.2, radius: 2.2, exit: { x: b.x, z: face + 1.9, yaw: Math.PI } });
  }
  return doors;
}

/** Distance in the floor plane. */
const reach = (x: number, z: number, at: { x: number; z: number }): number => Math.hypot(x - at.x, z - at.z);

export type EstateAction =
  | { kind: 'enter'; door: EstateDoor }
  | { kind: 'leave'; door: EstateDoor | null; estate: Estate }
  | { kind: 'safe'; estate: Estate };

/** What Use does at (x, z): go in at a door, work the safe, or leave. Null when nothing. */
export function estateAction(x: number, z: number, doors: readonly EstateDoor[]): EstateAction | null {
  const inside = estateAt(x, z);
  if (!inside) {
    for (const d of doors) if (reach(x, z, d) <= d.radius) return { kind: 'enter', door: d };
    return null;
  }
  if (reach(x, z, inside.safe.pad) <= inside.safe.reach) return { kind: 'safe', estate: inside };
  if (reach(x, z, inside.exit) <= inside.exit.radius) return { kind: 'leave', door: doors.find((d) => d.estate === inside) ?? null, estate: inside };
  return null;
}

/** Collision for every study: floor, walls, the safe's housing and the furniture. Added to every physics world. */
export const ESTATE_STATICS: readonly StaticBox[] = ESTATES.flatMap((e) => {
  const wall = 0.5;
  const { x, z, hx, hz, height } = e.room;
  return [
    { x, y: -0.5, z, hx: hx + wall, hy: 0.5, hz: hz + wall },
    { x: x - hx - wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x: x + hx + wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x, y: height / 2, z: z - hz - wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    { x, y: height / 2, z: z + hz + wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    ...e.props.map((p) => ({ x: x + p.x, y: p.h / 2, z: z + p.z, hx: p.hx, hy: p.h / 2, hz: p.hz })),
  ];
});
