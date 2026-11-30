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
 * Palma de Sal's street door, on the tower's east face (x -114, on the resort quay) at the back of the valet forecourt.
 * The resort faces east, toward the mainland: the forecourt runs from the tower out to the quay's edge (x -76), with the
 * centaur fountain in the middle of a drive loop.
 */
export const CASINO_DOOR = { x: -112.4, z: 52, radius: 2.8 } as const;
/** Where a player stands after leaving: at the door, facing the forecourt (east). */
export const CASINO_DOOR_EXIT = { x: -111.6, z: 52, yaw: -Math.PI / 2 } as const;
/**
 * The fountain's centre: a 2.4 m tiered basin with the centaur at its middle, standing in a green-marble pool 8 m in radius
 * (16 m across), with the valet drive looping round the pool between 9 and 13.6 m.
 */
export const FOUNTAIN = { x: -92, z: 52, basin: 2.4, pool: 8, loopInner: 9, loopOuter: 13.6 } as const;
/** The forecourt slab: from the tower face (x -114) 38 m out to the quay's edge, and 44 m along it. */
export const FORECOURT_SLAB = { x: -95, z: 52, hx: 19, hz: 22 } as const;
/** The valet stand: a small booth at the loop's south edge, with an awning. */
export const VALET_STAND = { x: -84, z: 64.5, hx: 0.6, hz: 0.6, height: 2.3 } as const;
/** The porte-cochere's trumpet column: a bronze stem that flares into the fan-ribbed canopy over the door. */
export const CANOPY_COLUMN = { x: -109.5, z: 46, radius: 0.9, height: 5.2, spread: 9.5 } as const;
/** The bronze statues that flank the approach: where each plinth stands. */
export const FORECOURT_STATUES: readonly { x: number; z: number }[] = [
  { x: -104, z: 37 },
  { x: -104, z: 67 },
];
/**
 * The courtyard's landscaping. Clipped boxwood hedges run along the slab's north and south edges (solid, but clear of the
 * z 70 walk in from the street); two small reflecting pools flank the marble walk to the door; rose beds are low enough to
 * step through. The valet loop around the great pool is untouched.
 */
export const COURTYARD_HEDGES: readonly StaticBox[] = [
  { x: -95, y: 0.55, z: 31.8, hx: 17.5, hy: 0.55, hz: 0.6 },
  { x: -95, y: 0.55, z: 72.2, hx: 17.5, hy: 0.55, hz: 0.6 },
];
export const COURTYARD_POOLS: readonly StaticBox[] = [
  { x: -108.5, y: 0.15, z: 41, hx: 2, hy: 0.15, hz: 3 },
  { x: -108.5, y: 0.15, z: 63, hx: 2, hy: 0.15, hz: 3 },
];
/** Rose beds (walkable): centre and half sizes. */
export const COURTYARD_BEDS: readonly { x: number; z: number; hx: number; hz: number }[] = [-106, -96, -86].flatMap((x) => [
  { x, z: 34, hx: 4, hz: 0.8 },
  { x, z: 70.2, hx: 4, hz: 0.8 },
]);
/** Topiary spheres either side of the marble walk and at the pool's corners. */
export const COURTYARD_TOPIARY: readonly { x: number; z: number }[] = [
  { x: -113, z: 48 }, { x: -113, z: 56 }, { x: -106.6, z: 48 }, { x: -106.6, z: 56 },
];

/** Collision for the forecourt: the fountain's pool (a box inside the circle), the canopy's column and the valet booth. */
export const FORECOURT_STATICS: readonly StaticBox[] = [
  { x: FOUNTAIN.x, y: 0.25, z: FOUNTAIN.z, hx: 5.6, hy: 0.25, hz: 5.6 },
  { x: CANOPY_COLUMN.x, y: CANOPY_COLUMN.height / 2, z: CANOPY_COLUMN.z, hx: CANOPY_COLUMN.radius * 0.8, hy: CANOPY_COLUMN.height / 2, hz: CANOPY_COLUMN.radius * 0.8 },
  ...FORECOURT_STATUES.map((p): StaticBox => ({ x: p.x, y: 1.2, z: p.z, hx: 0.65, hy: 1.2, hz: 0.65 })),
  ...COURTYARD_HEDGES,
  ...COURTYARD_POOLS,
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
