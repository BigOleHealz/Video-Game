import type { StaticBox } from '../casino/geometry';

/**
 * The hero towers' interiors: Hotel Maravela and 810 Brickell. Like the casino, each tower's street
 * door leads to pocket rooms south of the map (x 20..120, z 160..200), one per floor, joined by the
 * lifts: the lobby, and a couple of floors up. Only the room a player is in is drawn, so a phone
 * pays for one room at a time. Everything is in metres; the rooms sit at street level (y 0) and
 * the client dresses each as the floor it stands for.
 */

export type TowerId = 'maravela' | 'b810';
export type RoomKind = 'lobby' | 'corridor' | 'suite' | 'office';

export interface TowerRoom {
  /** Unique across all towers, e.g. "maravela:18". */
  key: string;
  tower: TowerId;
  /** The floor number the lift shows (0 is the lobby). */
  floor: number;
  label: string;
  kind: RoomKind;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  /** Where the lift (or, for a lobby, the street door) leaves you, facing into the room. */
  arrive: { x: number; z: number; yaw: number };
  /** Where a lift ride leaves you: just out of the lift doors, facing into the room. */
  fromLift: { x: number; z: number; yaw: number };
  /** Stand here and Use to ride the lift to the next floor up (from the top, back down to the lobby). */
  lift: { x: number; z: number; radius: number };
  /** Lobbies only: the front doors back to the street. */
  exit?: { x: number; z: number; radius: number };
  /** Furniture and fittings that block walking, in room-local metres from the centre (x right, z south). */
  props: readonly LocalBox[];
}

export interface LocalBox {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** Height of the top (from the floor). */
  h: number;
}

export interface Tower {
  id: TowerId;
  name: string;
  /** The building in the layout this is the inside of. */
  building: string;
  /** Use within `radius` of this street spot to go in. */
  door: { x: number; z: number; radius: number };
  /** Where you're left on the sidewalk coming out, facing away from the doors. */
  doorExit: { x: number; z: number; yaw: number };
  rooms: readonly TowerRoom[];
}

/** Facing +Z, -X and so on (yaw 0 faces -Z). */
const SOUTH = Math.PI;
const NORTH = 0;

/** Every room's lift is in the middle of its north wall; you arrive just in front of it, facing into the room. */
function room(tower: TowerId, floor: number, label: string, kind: RoomKind, x: number, z: number, hx: number, hz: number, height: number, props: LocalBox[], exitSouth = false): TowerRoom {
  return {
    key: `${tower}:${floor}`,
    tower,
    floor,
    label,
    kind,
    x,
    z,
    hx,
    hz,
    height,
    arrive: exitSouth ? { x, z: z + hz - 2, yaw: NORTH } : { x, z: z - hz + 2.2, yaw: SOUTH },
    fromLift: { x, z: z - hz + 2.2, yaw: SOUTH },
    lift: { x, z: z - hz + 1.1, radius: 1.5 },
    ...(exitSouth ? { exit: { x, z: z + hz - 0.9, radius: 2.2 } } : {}),
    props,
  };
}

/** A row of desks in an open-plan office: pairs facing each other. */
function desks(columns: readonly number[], rows: readonly number[]): LocalBox[] {
  return columns.flatMap((x) => rows.map((z) => ({ x, z, hx: 1.4, hz: 0.75, h: 0.75 })));
}

export const TOWERS: readonly Tower[] = [
  {
    id: 'maravela',
    name: 'Hotel Maravela',
    building: 'hero-maravela',
    // The east face (x -9) onto avenue 0's sidewalk.
    door: { x: -7, z: -27, radius: 2.5 },
    doorExit: { x: -6.3, z: -27, yaw: -Math.PI / 2 },
    rooms: [
      room('maravela', 0, 'Lobby', 'lobby', 40, 170, 10, 8, 7, [
        // Reception desk across the west side, two sofas and a low table in the lounge, four columns.
        { x: -6.5, z: -1, hx: 0.8, hz: 3, h: 1.1 },
        { x: 4.5, z: 0.5, hx: 1.3, hz: 0.45, h: 0.8 },
        { x: 4.5, z: 3.5, hx: 1.3, hz: 0.45, h: 0.8 },
        { x: 4.5, z: 2, hx: 0.6, hz: 0.6, h: 0.45 },
        { x: -3, z: -3.5, hx: 0.35, hz: 0.35, h: 7 },
        { x: 3, z: -3.5, hx: 0.35, hz: 0.35, h: 7 },
        { x: -3, z: 4, hx: 0.35, hz: 0.35, h: 7 },
        { x: 3, z: 4, hx: 0.35, hz: 0.35, h: 7 },
      ], true),
      // A guest floor: a corridor between the room doors (the rooms themselves are behind the walls).
      room('maravela', 18, 'Floor 18', 'corridor', 65, 170, 2.2, 8, 3, []),
      // The penthouse suite: lounge, dining table, bed, with the windows all down the south side.
      room('maravela', 41, 'Penthouse', 'suite', 90, 170, 9, 7, 3.6, [
        { x: -4.5, z: 2.5, hx: 1.5, hz: 0.5, h: 0.8 },
        { x: -4.5, z: 0.8, hx: 0.6, hz: 0.6, h: 0.45 },
        { x: 0.5, z: -1, hx: 1.1, hz: 0.6, h: 0.76 },
        { x: 5.8, z: 1.5, hx: 1.1, hz: 1.2, h: 0.6 },
      ]),
    ],
  },
  {
    id: 'b810',
    name: '810 Brickell',
    building: 'hero-810',
    // The west face (x 9) onto avenue 0's sidewalk.
    door: { x: 7, z: -27, radius: 2.5 },
    doorExit: { x: 6.3, z: -27, yaw: Math.PI / 2 },
    rooms: [
      room('b810', 0, 'Lobby', 'lobby', 40, 192, 8, 6.5, 6, [
        // Security desk, turnstile planters either side of the way through.
        { x: 0, z: -1.5, hx: 2, hz: 0.6, h: 1.05 },
        { x: -5, z: 1.5, hx: 1.2, hz: 0.5, h: 0.7 },
        { x: 5, z: 1.5, hx: 1.2, hz: 0.5, h: 0.7 },
      ], true),
      room('b810', 12, 'Floor 12', 'office', 65, 192, 9, 6.5, 3.4, desks([-5, 0, 5], [0.5, 3.5])),
      room('b810', 30, 'Floor 30', 'office', 90, 192, 9, 6.5, 3.4, [
        // The executive floor: a boardroom table and a reception counter.
        { x: -3, z: 1.5, hx: 3, hz: 1, h: 0.76 },
        { x: 5.5, z: -2.5, hx: 1.5, hz: 0.5, h: 1.05 },
      ]),
    ],
  },
];

export const TOWER_ROOMS: readonly TowerRoom[] = TOWERS.flatMap((t) => t.rooms);

/** The tower room containing (x, z), or null outdoors (anywhere else). */
export function towerRoomAt(x: number, z: number): TowerRoom | null {
  for (const r of TOWER_ROOMS) if (Math.abs(x - r.x) <= r.hx + 1 && Math.abs(z - r.z) <= r.hz + 1) return r;
  return null;
}

export type TowerAction =
  | { kind: 'enter'; tower: Tower; to: TowerRoom }
  | { kind: 'lift'; tower: Tower; to: TowerRoom }
  | { kind: 'leave'; tower: Tower };

/** What the Use button does at (x, z): go in at a tower's door, ride a lift, or leave by a lobby's doors. Null when nothing. */
export function towerAction(x: number, z: number): TowerAction | null {
  const inside = towerRoomAt(x, z);
  if (!inside) {
    for (const t of TOWERS) if (Math.hypot(x - t.door.x, z - t.door.z) <= t.door.radius) return { kind: 'enter', tower: t, to: t.rooms[0]! };
    return null;
  }
  const tower = TOWERS.find((t) => t.id === inside.tower)!;
  if (inside.exit && Math.hypot(x - inside.exit.x, z - inside.exit.z) <= inside.exit.radius) return { kind: 'leave', tower };
  if (Math.hypot(x - inside.lift.x, z - inside.lift.z) <= inside.lift.radius) {
    const i = tower.rooms.indexOf(inside);
    return { kind: 'lift', tower, to: tower.rooms[(i + 1) % tower.rooms.length]! };
  }
  return null;
}

/** Collision for every tower room: floor, four walls and the furniture. Added to every physics world. */
export const TOWER_STATICS: readonly StaticBox[] = TOWER_ROOMS.flatMap((r) => {
  const wall = 0.5;
  const { x, z, hx, hz, height } = r;
  return [
    { x, y: -0.5, z, hx: hx + wall, hy: 0.5, hz: hz + wall },
    { x: x - hx - wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x: x + hx + wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x, y: height / 2, z: z - hz - wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    { x, y: height / 2, z: z + hz + wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    ...r.props.map((p) => ({ x: x + p.x, y: p.h / 2, z: z + p.z, hx: p.hx, hy: p.h / 2, hz: p.hz })),
  ];
});
