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
  /** Turn about +Y, radians (0 or absent: axis-aligned). */
  ry?: number;
}

/**
 * Palma de Sal's street door, on the tower's east face (x -114, on the resort quay) at the back of the valet forecourt.
 * The resort faces east, toward the mainland: the forecourt runs from the tower out to the quay's edge (x -76), with the
 * centaur fountain in the middle of a drive loop.
 */
export const CASINO_DOOR = { x: -112.4, z: 44, radius: 2.8 } as const;
/**
 * Walking in works without pressing anything: on foot at the tower's face (x at or west of this), within half a door's width
 * of the door's centre line, at street level (feet below `top`: the strip runs up the tower's whole face, and a player on
 * the roof's east edge, the Palma Plunge's start, or flying past was pulled into the lobby). The spot you step out onto
 * (CASINO_DOOR_EXIT) is outside it, so leaving never re-enters.
 */
export const CASINO_DOOR_WALK = { x: -113.0, halfWidth: 2.4, top: 2.5 } as const;
/** Where a player stands after leaving: at the door, facing the forecourt (east). */
export const CASINO_DOOR_EXIT = { x: -111.6, z: 44, yaw: -Math.PI / 2 } as const;
/**
 * The fountain's centre: a black-granite drum and pedestal with the centaur on top, standing in a round mirror pool 8 m
 * in radius (16 m across), with the valet drive looping round the pool between 9 and 13.6 m.
 */
export const FOUNTAIN = { x: -92, z: 44, basin: 2.4, pool: 8, loopInner: 9, loopOuter: 13.6 } as const;
/**
 * The great pool is a real, shallow basin you can climb into: a marble kerb (inner face at `inner`, coping out to
 * `outer`, top at `wallTop`) round a floor just above the slab, with water to `water`, about shin deep. Too high to step
 * over: jump in. The drum in the middle (out to `column`) is solid to `drumTop`, a table brimming with a film of water
 * you can climb onto; the pedestal on it (out to `pedestal`) is solid up to the upper bowl.
 */
export const FOUNTAIN_POOL = { inner: 7.8, outer: 8.45, wallTop: 0.52, floor: 0.04, water: 0.36, column: 3.4, drumTop: 1.1, pedestal: 1.0, pedestalTop: 3.85 } as const;

/** A ring of `n` tangent boxes from radius `r0` to `r1` and height `y0` to `y1`, round (cx, cz): a round wall in boxes. */
export function ringBoxes(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, n: number): StaticBox[] {
  const t = (r1 - r0) / 2;
  const rc = (r0 + r1) / 2;
  // Each box's tangent half-length reaches the outer edge's polygon corner, so the ring has no gaps.
  const half = r1 * Math.tan(Math.PI / n);
  const out: StaticBox[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    // Local x runs radially (half-width t), local z tangentially; rotating by -a about +Y points local x along (cos a, sin a).
    out.push({ x: cx + Math.cos(a) * rc, y: (y0 + y1) / 2, z: cz + Math.sin(a) * rc, hx: t, hy: (y1 - y0) / 2, hz: half, ry: -a });
  }
  return out;
}
/** The forecourt slab: from the tower face (x -114) 38 m out to the quay's edge, and 44 m along it. */
export const FORECOURT_SLAB = { x: -95, z: 44, hx: 19, hz: 22 } as const;
/** The valet stand: a small booth at the loop's south edge, with an awning. */
export const VALET_STAND = { x: -84, z: 56.5, hx: 0.6, hz: 0.6, height: 2.3 } as const;
/** The bronze statues that flank the approach: where each plinth stands. */
export const FORECOURT_STATUES: readonly { x: number; z: number }[] = [
  { x: -104, z: 29 },
  { x: -104, z: 59 },
];
/**
 * The courtyard's landscaping. Clipped boxwood hedges run along the slab's north and south edges (solid, but clear of the
 * z 62 walk in from the street); two cascade basins flank the marble walk to the door; rose beds are low enough to
 * step through. The valet loop around the great pool is untouched.
 */
export const COURTYARD_HEDGES: readonly StaticBox[] = [
  { x: -95, y: 0.55, z: 23.8, hx: 17.5, hy: 0.55, hz: 0.6 },
  { x: -95, y: 0.55, z: 64.2, hx: 17.5, hy: 0.55, hz: 0.6 },
];
/**
 * The cascade basins either side of the walk to the door, mirror images of each other across it: black-granite basins
 * of dark water (half sizes `hx`, `hz` round x and each of `zs`) inside a coping `cope` wide topped at `copeTop`. On the
 * tower side a spill wall `wall` thick and `wallTop` high stands in the water, and a gold lip near its top pours a sheet
 * of water into the basin.
 */
export const COURTYARD_BASIN = { x: -108.5, zs: [33, 55], hx: 2, hz: 3, cope: 0.35, copeTop: 0.45, wall: 0.5, wallTop: 1.25 } as const;
/** The basins' collision: the coping (solid to its top, water and all, like the garden pool) and the spill wall. */
export const COURTYARD_POOLS: readonly StaticBox[] = COURTYARD_BASIN.zs.flatMap((z): StaticBox[] => {
  const b = COURTYARD_BASIN;
  const ox = b.hx + b.cope, oz = b.hz + b.cope;
  return [
    { x: b.x, y: b.copeTop / 2, z, hx: ox, hy: b.copeTop / 2, hz: oz },
    { x: b.x - ox + b.wall / 2, y: b.wallTop / 2, z, hx: b.wall / 2, hy: b.wallTop / 2, hz: oz },
  ];
});
/** Rose beds (walkable): centre and half sizes. */
export const COURTYARD_BEDS: readonly { x: number; z: number; hx: number; hz: number }[] = [-106, -96, -86].flatMap((x) => [
  { x, z: 26, hx: 4, hz: 0.8 },
  { x, z: 62.2, hx: 4, hz: 0.8 },
]);
/** Topiary spheres either side of the marble walk and at the pool's corners. */
export const COURTYARD_TOPIARY: readonly { x: number; z: number }[] = [
  { x: -113, z: 40 }, { x: -113, z: 48 }, { x: -106.6, z: 40 }, { x: -106.6, z: 48 },
];

/**
 * The casino gardens: the mainland block east of the forecourt (x -76..-46, z 35..53, where the old arcade stood) taken
 * over as a formal garden. A long reflecting pool lies down its middle with a marble statue at each end, boxwood parterres
 * with rose borders run along both sides behind a walk, rose arches span the cross walks and palms line the edges.
 */
export const CASINO_GARDEN = { west: -76, east: -46, north: 35, south: 53 } as const;
export const GARDEN_POOL = { x: -61, z: 44, hx: 10, hz: 2.4 } as const;
/**
 * Statue plinths at the pool's two ends. Both statues face east, toward the street (x -38) and away from the casino: the
 * marble model looks down its -z, so a yaw of -π/2 turns it to +x.
 */
export const GARDEN_STATUES: readonly { x: number; z: number; yaw: number }[] = [
  { x: -73.6, z: 44, yaw: -Math.PI / 2 },
  { x: -48.4, z: 44, yaw: -Math.PI / 2 },
];
/** The two parterre beds (clipped boxwood with a rose border), north and south of the walks. Solid. */
export const GARDEN_BEDS: readonly StaticBox[] = [
  { x: -61, y: 0.5, z: 37.3, hx: 12, hy: 0.5, hz: 1.3 },
  { x: -61, y: 0.5, z: 50.7, hx: 12, hy: 0.5, hz: 1.3 },
];
/** Collision for the gardens: the pool's coping, the two beds and the statue plinths. */
export const GARDEN_STATICS: readonly StaticBox[] = [
  { x: GARDEN_POOL.x, y: 0.2, z: GARDEN_POOL.z, hx: GARDEN_POOL.hx + 0.4, hy: 0.2, hz: GARDEN_POOL.hz + 0.4 },
  ...GARDEN_BEDS,
  ...GARDEN_STATUES.map((p): StaticBox => ({ x: p.x, y: 1.1, z: p.z, hx: 0.7, hy: 1.1, hz: 0.7 })),
];

/** Collision for the forecourt: the fountain pool's kerb, its drum and pedestal, and the valet booth. */
export const FORECOURT_STATICS: readonly StaticBox[] = [
  ...ringBoxes(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN_POOL.inner - 0.05, FOUNTAIN_POOL.outer, 0, FOUNTAIN_POOL.wallTop, 32),
  ...ringBoxes(FOUNTAIN.x, FOUNTAIN.z, 0, FOUNTAIN_POOL.column, 0, FOUNTAIN_POOL.drumTop, 16),
  ...ringBoxes(FOUNTAIN.x, FOUNTAIN.z, 0, FOUNTAIN_POOL.pedestal, FOUNTAIN_POOL.drumTop, FOUNTAIN_POOL.pedestalTop, 12),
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
/**
 * The two wings of the resort, as rooms off the casino floor: the Fan Hall in the north (open to the gaming floor) and the
 * Supper Club in the south (open to the lobby), side by side on the room's west. Each has a wide doorway in the casino's west wall.
 */
export const CASINO_WINGS = {
  fanHall: { x: -86, z: 149.5, hx: 12, hz: 7.5, door: { z: 150, halfGap: 3 } },
  supperClub: { x: -86, z: 165, hx: 12, hz: 7, door: { z: 160.2, halfGap: 1.6 } },
  height: 6,
} as const;
/** The wall between the two wings. */
export const WINGS_DIVIDER = { z: 157.5, hz: 0.25 } as const;
/** The Fan Hall's bar along its north wall, for collision and for the view. */
export const FAN_HALL_BAR = { x: -86, z: 143.4, hx: 6, hz: 0.6, height: 1.1 } as const;
/** The eight stools along the Fan Hall's bar, facing it (their back to the room). */
export const FAN_HALL_STOOLS: readonly { x: number; z: number; yaw: number }[] = Array.from({ length: 8 }, (_, i) => ({ x: FAN_HALL_BAR.x - 5.25 + i * 1.5, z: FAN_HALL_BAR.z + FAN_HALL_BAR.hz + 0.62, yaw: Math.PI }));
/**
 * The Fan Hall's two lounge groups in its south half (a sofa facing a sofa across a low table, an armchair at each
 * end): the footprint each takes, clear of the walk across the room at z 152.
 */
export const FAN_HALL_LOUNGES: readonly { x: number; z: number; hx: number; hz: number }[] = [
  { x: -92, z: 155, hx: 2.4, hz: 1.7 },
  { x: -80, z: 155, hx: 2.4, hz: 1.7 },
];
/** The Supper Club's free-standing tables (each with four tub chairs round it), in a row across the room. */
export const SUPPER_TABLES: readonly { x: number; z: number; r: number }[] = [
  { x: -93, z: 163.5, r: 0.8 },
  { x: -86, z: 163.5, r: 0.8 },
  { x: -79, z: 163.5, r: 0.8 },
];
/** How far a table's chairs reach past its edge (m): the chairs stand this far out, as loose chairs that knock over. */
export const SUPPER_CHAIR_REACH = 0.75;
/** The four leather tub chairs round each Supper Club table, facing it (yaw 0 faces +Z). */
export const SUPPER_CHAIRS: readonly { x: number; z: number; yaw: number }[] = SUPPER_TABLES.flatMap((t) =>
  [0, 1, 2, 3].map((i) => {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const d = t.r + SUPPER_CHAIR_REACH * 0.62;
    return { x: t.x + Math.cos(a) * d, z: t.z + Math.sin(a) * d, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) };
  }),
);
/**
 * Horseshoe booths along the Supper Club's south wall, open to the north: `r` is the table's radius, and the booth's
 * curved seat wraps it at `seat` metres from the centre, its back reaching out to `back`.
 */
export const SUPPER_BOOTHS: readonly { x: number; z: number; r: number; seat: number; back: number }[] = [-93, -86, -79].map((x) => ({ x, z: 169.6, r: 0.75, seat: 1.3, back: 1.62 }));
/** The grand piano on its round dais in the Supper Club's north-west corner. */
export const SUPPER_PIANO = { x: -95.6, z: 160.1, r: 1.7, height: 0.2 } as const;
/** The bounds of everything casino: the gaming room, the lobby and the two wings. */
export const CASINO_BOUNDS = { west: -98, east: -50, north: 142, south: 172 } as const;

/** The partition between lobby and gaming floor, and half the width of the archway in it. */
export const CASINO_PARTITION = { z: 158, halfGap: 3 } as const;
/** Arrival point inside, in the lobby facing north, through the archway at the table. */
export const CASINO_ARRIVE = { x: -62, z: 169.6, yaw: 0 } as const;
/**
 * Walking out works the same way: at the lobby's south wall (z at or past this), within the doorway's width. The arrival
 * point is short of it, but only 1.3 m: so the doorway only lets someone out once they have walked into the lobby, to
 * `armed` or further north. A step back on arrival (a key still held, the view still turned the way they came) used to
 * put them straight back on the street.
 */
export const CASINO_EXIT_WALK = { z: 170.9, halfWidth: 2.4, armed: 168.9 } as const;
/** Walking onto this pad and using it leads back to the street. */
export const CASINO_EXIT_PAD = { x: -62, z: 171.2, radius: 2.5 } as const;

/** The table is the library model (2.65 m across its curved front); its collision is the box round it. */
export const BLACKJACK_TABLE = { x: -62, z: 148.4, hx: 1.35, hz: 0.8, height: 0.92 } as const;
/** The dealer stands behind the table, facing the players (+Z, yaw π). */
export const BLACKJACK_DEALER = { x: -62, z: 146.9, yaw: Math.PI } as const;
export const SEAT_COUNT = 4;
/** Where each seat's player stands, in front of the table, facing the dealer. */
export const BLACKJACK_SEATS: readonly { x: number; z: number; yaw: number }[] = [-1.5, -0.5, 0.5, 1.5].map((dx) => ({ x: BLACKJACK_TABLE.x + dx, z: 150.1, yaw: 0 }));
/**
 * The stools seated players are drawn on, round the table's curved front: on an arc about the middle of the dealer's
 * straight edge, each turned to face the dealer. Seat `i` here is BLACKJACK_SEATS[i] (where the player stands to take it).
 */
export const BLACKJACK_STOOLS: readonly { x: number; z: number; yaw: number }[] = [-0.96, -0.48, 0.48, 0.96].map((angle) => {
  const x = BLACKJACK_TABLE.x + Math.sin(angle) * 1.78;
  const z = BLACKJACK_TABLE.z - BLACKJACK_TABLE.hz + Math.cos(angle) * 1.98;
  return { x, z, yaw: Math.atan2(-(BLACKJACK_DEALER.x - x), -(BLACKJACK_DEALER.z - z)) };
});
/** The stool's seat height: the pelvis rests here, a little under the table's padded rail. */
export const STOOL_SEAT = 0.74;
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
export const LOBBY_POOL = { x: -71.3, z: 165, hx: 1.5, hz: 3, height: 0.6 } as const;
export const GRAND_STAIRS = { x: -53.2, z: 165, hx: 2, hz: 4.5, height: 1.4 } as const;
export const LOBBY_COLUMNS: readonly { x: number; z: number }[] = [
  { x: -67, z: 160.5 },
  { x: -57, z: 160.5 },
  { x: -67, z: 168 },
  { x: -57, z: 168 },
];
export const COLUMN_RADIUS = 0.4;

/** Static collision for the pocket room: floor, four walls, the partition, the lobby's pool, stairs and columns, the slot islands and the table. Added to every physics world, server and client alike. */
/** The casino's west wall (x -74), in pieces either side of the two wings' doorways. */
function westWall(): StaticBox[] {
  const { x, z, hx, hz, height } = CASINO_ROOM;
  const wall = 0.5;
  const wx = x - hx - wall / 2;
  const gaps = [CASINO_WINGS.fanHall.door, CASINO_WINGS.supperClub.door].map((d) => [d.z - d.halfGap, d.z + d.halfGap] as const);
  const spans: [number, number][] = [];
  let from = z - hz - wall;
  for (const [a, b] of gaps) {
    spans.push([from, a]);
    from = b;
  }
  spans.push([from, z + hz + wall]);
  return spans.map(([a, b]): StaticBox => ({ x: wx, y: height / 2, z: (a + b) / 2, hx: wall / 2, hy: height / 2, hz: (b - a) / 2 }));
}

/** Floors, outer walls and the divider of the two wings. */
function wingShell(): StaticBox[] {
  const { fanHall: f, supperClub: s, height } = CASINO_WINGS;
  const wall = 0.5;
  const west = f.x - f.hx;
  const out: StaticBox[] = [];
  // One floor under both wings and the divider, out under their walls, so there is no seam to fall through.
  const north = f.z - f.hz - wall;
  const south = s.z + s.hz + wall;
  out.push({ x: f.x - wall / 2, y: -0.5, z: (north + south) / 2, hx: f.hx + wall / 2, hy: 0.5, hz: (south - north) / 2 });
  for (const w of [f, s]) out.push({ x: west - wall / 2, y: height / 2, z: w.z, hx: wall / 2, hy: height / 2, hz: w.hz + wall });
  // North wall of the Fan Hall, south wall of the Supper Club, the divider between them.
  out.push({ x: f.x, y: height / 2, z: f.z - f.hz - wall / 2, hx: f.hx + wall, hy: height / 2, hz: wall / 2 });
  out.push({ x: s.x, y: height / 2, z: s.z + s.hz + wall / 2, hx: s.hx + wall, hy: height / 2, hz: wall / 2 });
  out.push({ x: f.x, y: height / 2, z: WINGS_DIVIDER.z, hx: f.hx, hy: height / 2, hz: WINGS_DIVIDER.hz });
  return out;
}

/** The Fan Hall's bar and lounges, the Supper Club's tables (their chairs are loose props), its booths and the piano's dais. */
function wingFurniture(): StaticBox[] {
  return [
    { x: FAN_HALL_BAR.x, y: FAN_HALL_BAR.height / 2, z: FAN_HALL_BAR.z, hx: FAN_HALL_BAR.hx, hy: FAN_HALL_BAR.height / 2, hz: FAN_HALL_BAR.hz },
    ...FAN_HALL_LOUNGES.map((l): StaticBox => ({ x: l.x, y: 0.45, z: l.z, hx: l.hx, hy: 0.45, hz: l.hz })),
    ...SUPPER_TABLES.map((t): StaticBox => ({ x: t.x, y: 0.4, z: t.z, hx: t.r, hy: 0.4, hz: t.r })),
    // A booth and its table are one block, from the seat's front edge to the wall behind.
    ...SUPPER_BOOTHS.map((b): StaticBox => {
      const north = b.z - b.r - 0.15;
      const south = CASINO_WINGS.supperClub.z + CASINO_WINGS.supperClub.hz;
      return { x: b.x, y: 0.6, z: (north + south) / 2, hx: b.back, hy: 0.6, hz: (south - north) / 2 };
    }),
    { x: SUPPER_PIANO.x, y: 0.55, z: SUPPER_PIANO.z, hx: SUPPER_PIANO.r * 0.8, hy: 0.55, hz: SUPPER_PIANO.r * 0.8 },
  ];
}

const casinoShell = (): StaticBox[] => {
  const { x, z, hx, hz, height } = CASINO_ROOM;
  const wall = 0.5;
  return [
    { x, y: -0.5, z, hx: hx + wall, hy: 0.5, hz: hz + wall },
    // The west wall, with a doorway into each wing.
    ...westWall(),
    { x: x + hx + wall / 2, y: height / 2, z, hx: wall / 2, hy: height / 2, hz: hz + wall },
    { x, y: height / 2, z: z - hz - wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    { x, y: height / 2, z: z + hz + wall / 2, hx: hx + wall, hy: height / 2, hz: wall / 2 },
    ...wingShell(),
  ];
};
const shell = casinoShell();
/** How many of CASINO_STATICS are the room's shell (floors and outer walls); everything after is furniture, partitions and columns. */
export const CASINO_SHELL_COUNT = shell.length;
export const CASINO_STATICS: readonly StaticBox[] = (() => {
  const { x, hx, height } = CASINO_ROOM;
  const t = BLACKJACK_TABLE;
  return [
    ...shell,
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
    ...wingFurniture(),
  ];
})();

/** True anywhere inside the casino: the gaming room, the lobby and the wings. Clients hide players on the other side of the wall. */
export function inCasinoRoom(x: number, z: number): boolean {
  return x >= CASINO_BOUNDS.west - 1 && x <= CASINO_BOUNDS.east + 1 && z >= CASINO_BOUNDS.north - 1 && z <= CASINO_BOUNDS.south + 1;
}

export const distance2 = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
