/**
 * The casino's placement. The Palma de Sal front door is on the mainland street; the gaming floor is a
 * separate pocket room south of the map (so its art can be replaced without touching the tower's
 * kit-built shell). Players travel between them through the doors. Everything is in metres.
 */
export interface StaticBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/**
 * Palma de Sal's street door, on the tower's south face (z 68, on the resort quay) at the back of the valet forecourt.
 * The forecourt runs from the tower south to the quay edge (z 100), with the centaur fountain in the middle of a drive loop.
 */
export const CASINO_DOOR = { x: -118, z: 69.6, radius: 2.8 } as const;
/** Where a player stands after leaving: at the door, facing the street. */
export const CASINO_DOOR_EXIT = { x: -118, z: 70.4, yaw: Math.PI } as const;
/** The fountain's centre; its basin is a 1.7 m circle and the valet loop runs round it between 2.2 and 3.7 m. */
export const FOUNTAIN = { x: -118, z: 76.6, basin: 1.7, loopInner: 2.2, loopOuter: 3.7 } as const;
/** The forecourt slab: from the tower face (z 68) to 24 m out, and 40 m wide. */
export const FORECOURT_SLAB = { x: -118, z: 80, hx: 20, hz: 12 } as const;
/** The valet stand: a small booth at the loop's west edge, with an awning. */
export const VALET_STAND = { x: -124.4, z: 76, hx: 0.6, hz: 0.6, height: 2.3 } as const;
/** Collision for the forecourt: the fountain's basin (a box inside the circle) and the valet booth. */
export const FORECOURT_STATICS: readonly StaticBox[] = [
  { x: FOUNTAIN.x, y: 0.4, z: FOUNTAIN.z, hx: 1.5, hy: 0.4, hz: 1.5 },
  { x: VALET_STAND.x, y: VALET_STAND.height / 2, z: VALET_STAND.z, hx: VALET_STAND.hx, hy: VALET_STAND.height / 2, hz: VALET_STAND.hz },
];

/**
 * The pocket room: the gaming floor in the north (z 142..158) and the lobby in the south (z 158..172), split by a
 * partition wall with a wide archway. The ceiling is tall because the lobby's waterfall is.
 */
export const CASINO_ROOM = { x: -62, z: 157, hx: 12, hz: 15, height: 8 } as const;
/** The partition between lobby and gaming floor, and half the width of the archway in it. */
export const CASINO_PARTITION = { z: 158, halfGap: 3 } as const;
/** Arrival point inside, in the lobby facing north, through the archway at the table. */
export const CASINO_ARRIVE = { x: -62, z: 169.6, yaw: 0 } as const;
/** Walking onto this pad and using it leads back to the street. */
export const CASINO_EXIT_PAD = { x: -62, z: 171.2, radius: 2.5 } as const;

export const BLACKJACK_TABLE = { x: -62, z: 148.4, hx: 2.1, hz: 0.8, height: 0.92 } as const;
/** The dealer stands behind the table, facing the players (+Z, yaw π). */
export const BLACKJACK_DEALER = { x: -62, z: 146.9, yaw: Math.PI } as const;
export const SEAT_COUNT = 4;
/** Where each seat's player stands, in front of the table, facing the dealer. */
export const BLACKJACK_SEATS: readonly { x: number; z: number; yaw: number }[] = [-1.5, -0.5, 0.5, 1.5].map((dx) => ({ x: BLACKJACK_TABLE.x + dx, z: 150.1, yaw: 0 }));
/** How close you must be to a seat to take it with Use, and to the table to take it from the menu. */
export const SEAT_REACH = 1.4;
export const TABLE_REACH = 4;

/** The roulette table, east of the blackjack table. Players stand along its south side; the wheel is at the west end. */
export const ROULETTE_TABLE = { x: -54.5, z: 147.4, hx: 2, hz: 0.8, height: 0.92 } as const;
/** How close you must stand to the roulette table to bet. */
export const ROULETTE_REACH = 3.4;

/** Two islands of slot machines on the gaming floor, machines on both long sides. */
export const SLOT_ISLANDS: readonly { x: number; z: number; hx: number; hz: number }[] = [
  { x: -71, z: 153, hx: 2.4, hz: 0.7 },
  { x: -53, z: 153, hx: 2.4, hz: 0.7 },
];
/** The waterfall's pool along the lobby's west wall, the grand stairs against its east wall, and the columns by the archway. */
export const LOBBY_POOL = { x: -71.3, z: 165, hx: 1.5, hz: 4.5, height: 0.6 } as const;
export const GRAND_STAIRS = { x: -53.2, z: 165, hx: 2, hz: 4.5, height: 1.4 } as const;
export const LOBBY_COLUMNS: readonly { x: number; z: number }[] = [
  { x: -67, z: 160.5 },
  { x: -57, z: 160.5 },
  { x: -67, z: 168 },
  { x: -57, z: 168 },
];
export const COLUMN_RADIUS = 0.4;

/** Static collision for the pocket room: floor, four walls, the partition, the lobby's pool, stairs and columns, the slot islands and the table. Added to every physics world, server and client alike. */
export const CASINO_STATICS: readonly StaticBox[] = (() => {
  const { x, z, hx, hz, height } = CASINO_ROOM;
  const wall = 0.5;
  const t = BLACKJACK_TABLE;
  return [
    { x, y: -0.5, z, hx: hx + wall, hy: 0.5, hz: hz + wall },
    { x: x - hx - wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x: x + hx + wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x, y: height / 2, z: z - hz - wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    { x, y: height / 2, z: z + hz + wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    { x: t.x, y: t.height / 2, z: t.z, hx: t.hx, hy: t.height / 2, hz: t.hz },
    { x: ROULETTE_TABLE.x, y: ROULETTE_TABLE.height / 2, z: ROULETTE_TABLE.z, hx: ROULETTE_TABLE.hx, hy: ROULETTE_TABLE.height / 2, hz: ROULETTE_TABLE.hz },
    // The partition either side of the archway.
    ...[-1, 1].map((side): StaticBox => {
      const inner = CASINO_PARTITION.halfGap;
      const outer = hx;
      const mid = (inner + outer) / 2;
      return { x: x + side * mid, y: height / 2, z: CASINO_PARTITION.z, hx: (outer - inner) / 2, hy: height / 2, hz: 0.25 };
    }),
    ...SLOT_ISLANDS.map((i): StaticBox => ({ x: i.x, y: 0.9, z: i.z, hx: i.hx, hy: 0.9, hz: i.hz })),
    { x: LOBBY_POOL.x, y: LOBBY_POOL.height / 2, z: LOBBY_POOL.z, hx: LOBBY_POOL.hx, hy: LOBBY_POOL.height / 2, hz: LOBBY_POOL.hz },
    { x: GRAND_STAIRS.x, y: GRAND_STAIRS.height / 2, z: GRAND_STAIRS.z, hx: GRAND_STAIRS.hx, hy: GRAND_STAIRS.height / 2, hz: GRAND_STAIRS.hz },
    ...LOBBY_COLUMNS.map((c): StaticBox => ({ x: c.x, y: height / 2, z: c.z, hx: COLUMN_RADIUS, hy: height / 2, hz: COLUMN_RADIUS })),
  ];
})();

/** True anywhere inside the pocket room. Clients hide players on the other side of the wall. */
export function inCasinoRoom(x: number, z: number): boolean {
  return Math.abs(x - CASINO_ROOM.x) <= CASINO_ROOM.hx + 1 && Math.abs(z - CASINO_ROOM.z) <= CASINO_ROOM.hz + 1;
}

export const distance2 = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
