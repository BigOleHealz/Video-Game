import type { StaticBox } from '../casino/geometry';

/**
 * The hero towers' upper floors: Hotel Maravela and 810 Brickell. Each tower's lobby is its real walk-in ground
 * floor (walkInPlan), entered through its open street doors; a lift core in the lobby takes you up to pocket rooms
 * south of the map (x 60..100, z 160..200), one per floor, and the lift on the top one brings you back down to the
 * lobby. Only the room a player is in is drawn, so a phone pays for one room at a time. Everything is in metres; the
 * rooms sit at street level (y 0) and the client dresses each as the floor it stands for.
 */

export type TowerId = 'maravela' | 'b810';
export type RoomKind = 'corridor' | 'suite' | 'office';

export interface TowerRoom {
  /** Unique across all towers, e.g. "maravela:18". */
  key: string;
  tower: TowerId;
  /** The floor number the lift shows (the lobby, 0, is the walk-in ground floor). */
  floor: number;
  label: string;
  kind: RoomKind;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  /** Where a lift ride leaves you: just out of the lift doors, facing into the room. */
  fromLift: { x: number; z: number; yaw: number };
  /** Stand here and Use to ride the lift to the next floor up (from the top, back down to the lobby). */
  lift: { x: number; z: number; radius: number };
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
  /**
   * The middle of its street doorway on the sidewalk face (a walk-in plan doorway: towers.test checks it), and `out`,
   * the way out of it along x. Police wait for a player upstairs here.
   */
  door: { x: number; z: number; out: 1 | -1 };
  /** The lift core in the walk-in lobby: a closed box from the floor to the lobby's ceiling, its doors on the north face. */
  core: { x0: number; x1: number; z0: number; z1: number };
  /** Stand here in the lobby and Use to ride up to the first of `rooms`. */
  lift: { x: number; z: number; radius: number };
  /** Where the lift down leaves you in the lobby: out of the core's doors, facing away from them. */
  liftOut: { x: number; z: number; yaw: number };
  rooms: readonly TowerRoom[];
}

/** The lobby's ceiling (walkInLevels: the street storey of a tower); the lift core fills the lobby floor to it. */
export const LOBBY_CEILING = 4.2;

/** Facing +Z, -X and so on (yaw 0 faces -Z). */
const SOUTH = Math.PI;
const NORTH = 0;

/** Every room's lift is in the middle of its north wall; you arrive just in front of it, facing into the room. */
function room(tower: TowerId, floor: number, label: string, kind: RoomKind, x: number, z: number, hx: number, hz: number, height: number, props: LocalBox[]): TowerRoom {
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
    fromLift: { x, z: z - hz + 2.2, yaw: SOUTH },
    lift: { x, z: z - hz + 1.1, radius: 1.5 },
    props,
  };
}

/** A lift core 2.56 m wide and 2.26 m deep against a lobby's south wall (z1), its doors facing north into the lobby. */
function core(x0: number, z1: number): Pick<Tower, 'core' | 'lift' | 'liftOut'> {
  const x1 = x0 + 2.56;
  const z0 = z1 - 2.26;
  const x = (x0 + x1) / 2;
  return { core: { x0, x1, z0, z1 }, lift: { x, z: z0 - 0.7, radius: 1.4 }, liftOut: { x, z: z0 - 1, yaw: NORTH } };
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
    door: { x: -9.15, z: -27.75, out: 1 },
    // Beside the stairwell (the lobby's south-west corner), clear of the south door and the wider stair.
    ...core(-21.5, -21),
    rooms: [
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
    door: { x: 9.15, z: -26.25, out: -1 },
    // West of the stairwell in the lobby's south-east corner, clear of the south door and the wider stair.
    ...core(16.6, -21),
    rooms: [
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
  /** Up a floor, from the lobby or a room. */
  | { kind: 'lift'; tower: Tower; to: TowerRoom }
  /** From the top room back down to the lobby. */
  | { kind: 'down'; tower: Tower };

/** Standing on the lobby floor (not a storey above it, which has no lift). */
const ON_LOBBY_FLOOR = 2;

/** What the Use button does at (x, y, z): call a lift, in a lobby or a room. Null when nothing. */
export function towerAction(x: number, z: number, y = 0): TowerAction | null {
  const inside = towerRoomAt(x, z);
  if (!inside) {
    if (y > ON_LOBBY_FLOOR) return null;
    for (const t of TOWERS) if (Math.hypot(x - t.lift.x, z - t.lift.z) <= t.lift.radius) return { kind: 'lift', tower: t, to: t.rooms[0]! };
    return null;
  }
  const tower = TOWERS.find((t) => t.id === inside.tower)!;
  if (Math.hypot(x - inside.lift.x, z - inside.lift.z) > inside.lift.radius) return null;
  const next = tower.rooms[tower.rooms.indexOf(inside) + 1];
  return next ? { kind: 'lift', tower, to: next } : { kind: 'down', tower };
}

/** Collision for every tower room (floor, four walls and the furniture) and the lobbies' lift cores. Added to every physics world. */
export const TOWER_STATICS: readonly StaticBox[] = [
  ...TOWERS.map(({ core: c }) => ({ x: (c.x0 + c.x1) / 2, y: LOBBY_CEILING / 2, z: (c.z0 + c.z1) / 2, hx: (c.x1 - c.x0) / 2, hy: LOBBY_CEILING / 2, hz: (c.z1 - c.z0) / 2 })),
  ...TOWER_ROOMS.flatMap((r) => {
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
}),
];
