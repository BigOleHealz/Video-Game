import type { StaticBox } from '../casino/geometry';
import type { HouseDoor, HouseFurniture, HousePart, HouseRoom, HouseSurface } from '../estates/houses';
import { furnitureExtent, isLooseSeat } from '../estates/houses';
import {
  BACK_WALL_Z,
  BANK,
  BANK_PARAPET,
  BANK_ROOF,
  BANK_WALL,
  BULLION_TABLE,
  CART,
  DEPOSIT_DEPTH,
  GROUND_TOP,
  HALL_CEILING,
  MAIN_DOOR,
  PARTITION,
  ROOM_CEILING,
  SECURITY_EAST_X,
  STAFF_DOOR,
  TELLER_COUNTER,
  VAULT,
  VAULT_CARTS,
  VAULT_CEILING,
  VAULT_DOOR,
  VAULT_EAST_X,
  VAULT_WALL,
  VAULT_BORE,
} from './geometry';

/**
 * The branch as parts, in the same form as the walk-in mansions (estates/houses.ts) so physics, the camera and the
 * client treat it the same way: every solid part is a collider the server, prediction, bullets and the camera agree
 * on, and the client draws the same parts (client/src/bank-building.ts) in travertine, bronze, glass and marble.
 *
 * The facades on the avenue (east) and the street (south) are tall bronze-framed windows between fluted travertine
 * pilasters, two storeys high over the banking hall; the alley (west) and north faces are plain stone with a few
 * windows. The upper floor is a closed volume for now. Each part is a plain box, so the destruction work can cut the
 * walls into chunks later the way it cuts kit buildings.
 */

export interface BankLayout {
  parts: readonly HousePart[];
  doors: readonly HouseDoor[];
  furniture: readonly HouseFurniture[];
  /** Chairs and stools that knock over (props.ts looseSeats), apart from the fixed furniture. */
  loose: readonly HouseFurniture[];
  rooms: readonly (HouseRoom & { name: 'hall' | 'vault' | 'security' | 'manager' })[];
  /** Warm lights inside (the client lights a few). */
  lights: readonly { x: number; y: number; z: number }[];
  /** The facade bays on the avenue and street faces, for the client's pilasters and window frames. */
  bays: readonly { alongX: boolean; line: number; side: 1 | -1; from: number; to: number }[];
}

/** Window bays on the two street faces are about this wide, and the pilasters between them this wide (m). */
export const BANK_BAY = 2.6;
export const PILASTER = 0.62;
/** Window sill and head on the ground storey; the upper storey's windows. */
const SILL = 0.7;
const HEAD = 5.9;
const UPPER_SILL = GROUND_TOP + 0.9;
const UPPER_HEAD = BANK_ROOF - 0.9;

function box(surface: HouseSurface, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, solid = true, face?: HousePart['face']): HousePart {
  const part: HousePart = { surface, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom, top, solid };
  if (face) part.face = face;
  return part;
}

function piece(kind: string, x: number, z: number, yaw: number, w: number, d: number, h: number, y = 0, solid = true): HouseFurniture {
  return { kind, x, z, yaw, w, d, h, y, solid };
}

const QUARTER = Math.PI / 2;

/** The banking hall's columns, and the radius they are drawn at (their collider is a 0.6 m square inside it). */
export const BANK_COLUMNS: readonly (readonly [number, number])[] = [-17.4, -12.8].flatMap((x) => [-176.6, -172.6].map((z) => [x, z] as const));
export const BANK_COLUMN_RADIUS = 0.43;

function build(): BankLayout {
  const parts: HousePart[] = [];
  const doors: HouseDoor[] = [];
  const bays: BankLayout['bays'][number][] = [];
  const add = (p: HousePart) => parts.push(p);
  const { west: W, east: E, north: N, south: S } = BANK;
  const t = BANK_WALL;

  /**
   * One outer face: from `from` to `to` along it, solid stone with window bays (glass between pilasters) and doorways.
   * `windows` are [a, b] spans that get bays; `openings` are doorways with their height (stone above them).
   */
  const face = (alongX: boolean, side: 1 | -1, from: number, to: number, windows: [number, number][], openings: { at: number; width: number; height: number }[], upper: boolean) => {
    const line = alongX ? (side > 0 ? S : N) : side > 0 ? E : W;
    const inner = line - side * t;
    const [l0, l1] = side > 0 ? [inner, line] : [line, inner];
    const f = { alongX, side };
    const run = (surface: HouseSurface, a: number, b: number, bottom: number, top: number, depth0 = l0, depth1 = l1, solid = true) => {
      if (b - a < 0.001 || top - bottom < 0.001) return;
      add(alongX ? box(surface, a, b, depth0, depth1, bottom, top, solid, f) : box(surface, depth0, depth1, a, b, bottom, top, solid, f));
    };
    // Spans of the face that aren't windows or doorways are stone, full height of the ground floor.
    const cuts = [...windows.map(([a, b]) => ({ a, b, kind: 'window' as const, height: 0 })), ...openings.map((o) => ({ a: o.at - o.width / 2, b: o.at + o.width / 2, kind: 'door' as const, height: o.height }))].sort((p, q) => p.a - q.a);
    let at = from;
    for (const c of cuts) {
      run('stone', at, c.a, 0, GROUND_TOP);
      if (c.kind === 'door') {
        run('stone', c.a, c.b, c.height, GROUND_TOP);
      } else {
        // Bays: stone pilasters with glass between them, a stone sill below and a spandrel above.
        const n = Math.max(1, Math.round((c.b - c.a) / BANK_BAY));
        const step = (c.b - c.a) / n;
        bays.push({ alongX, line, side, from: c.a, to: c.b });
        for (let i = 0; i < n; i++) {
          const a = c.a + i * step;
          const b = a + step;
          const half = PILASTER / 2;
          run('stone', a, a + half, 0, GROUND_TOP);
          run('stone', b - half, b, 0, GROUND_TOP);
          run('stone', a + half, b - half, 0, SILL);
          run('pane', a + half, b - half, SILL, HEAD, line - side * 0.12 - 0.03, line - side * 0.12 + 0.03);
          run('stone', a + half, b - half, HEAD, GROUND_TOP);
        }
      }
      at = c.b;
    }
    run('stone', at, to, 0, GROUND_TOP);
    // The upper storey: stone, with a window over each bay below on the street faces, a band at the floor line.
    const upperCuts = upper ? bays.filter((b) => b.line === line) : [];
    let u = from;
    for (const c of upperCuts) {
      const n = Math.max(1, Math.round((c.to - c.from) / BANK_BAY));
      const step = (c.to - c.from) / n;
      for (let i = 0; i < n; i++) {
        const a = c.from + i * step;
        const b = a + step;
        const half = PILASTER / 2;
        run('stone', u, a + half, GROUND_TOP, BANK_ROOF);
        run('stone', a + half, b - half, GROUND_TOP, UPPER_SILL);
        run('window', a + half, b - half, UPPER_SILL, UPPER_HEAD, line - side * 0.12 - 0.03, line - side * 0.12 + 0.03);
        run('stone', a + half, b - half, UPPER_HEAD, BANK_ROOF);
        u = b - half;
      }
    }
    run('stone', u, to, GROUND_TOP, BANK_ROOF);
    // The parapet over the roof.
    run('stone', from, to, BANK_ROOF, BANK_PARAPET);
  };

  // The avenue (east) face: windows either side of the main doors; the manager's office has the north-most bay.
  const doorA = MAIN_DOOR.z - MAIN_DOOR.width / 2;
  const doorB = MAIN_DOOR.z + MAIN_DOOR.width / 2;
  face(false, 1, N, S, [[N + 1.2, doorA - 1.3], [doorB + 1.3, S - 1.2]], [{ at: MAIN_DOOR.z, width: MAIN_DOOR.width, height: MAIN_DOOR.height }], true);
  doors.push({ x: E - t / 2, z: MAIN_DOOR.z, alongX: false, width: MAIN_DOOR.width, height: MAIN_DOOR.height, side: 1, kind: 'swing' });
  // A glass transom over the main doors, up to the window heads.
  add(box('pane', E - 0.15, E - 0.09, doorA, doorB, MAIN_DOOR.height + 0.25, HEAD, true, { alongX: false, side: 1 }));
  // The street (south) face: windows all along the banking hall and the teller line.
  face(true, 1, W, E, [[W + 1.2, E - 1.2]], [], true);
  // The alley (west) face: stone, the staff door, and no windows (it's the teller line and the vault).
  face(false, -1, N, S, [], [{ at: STAFF_DOOR.z, width: STAFF_DOOR.width, height: STAFF_DOOR.height }], false);
  doors.push({ x: W + t / 2, z: STAFF_DOOR.z, alongX: false, width: STAFF_DOOR.width, height: STAFF_DOOR.height, side: -1, kind: 'swing' });
  // The north face: stone (another building stands three metres away).
  face(true, -1, W, E, [], [], false);

  // The floor slab over the ground floor (a cornice proud of the walls), the roof slab.
  add(box('slab', W - 0.25, E + 0.25, N - 0.25, S + 0.25, GROUND_TOP - 0.3, GROUND_TOP));
  add(box('roof', W + t, E - t, N + t, S - t, BANK_ROOF - 0.3, BANK_ROOF));
  // The upper floor is closed: one volume inside its walls.
  add(box('plaster', W + t, E - t, N + t, S - t, GROUND_TOP, BANK_ROOF - 0.3));

  // Floors: marble in the hall and teller line, the back rooms' own.
  add(box('floor', W + t, E - t, BACK_WALL_Z + PARTITION / 2, S - t, 0, 0.02, false));
  add(box('worktop', VAULT.west, VAULT.east, VAULT.north, VAULT.south, 0, 0.02, false));
  add(box('floor', VAULT_EAST_X + VAULT_WALL / 2, E - t, N + t, BACK_WALL_Z - PARTITION / 2, 0, 0.02, false));

  // The vault: walls of steel-lined concrete faced in travertine (east and south; north and west are the outer walls),
  // its doorway. The client lines the inside with steel.
  const vs = BACK_WALL_Z;
  const half = VAULT_WALL / 2;
  add(box('stone', VAULT_EAST_X - half, VAULT_EAST_X + half, N + t, vs + half, 0, GROUND_TOP - 0.3));
  // The stone stops at the round bore's bounding square; the client fills it with the steel collar.
  const b0 = VAULT_DOOR.x - VAULT_BORE.half;
  const b1 = VAULT_DOOR.x + VAULT_BORE.half;
  add(box('stone', W + t, b0, vs - half, vs + half, 0, GROUND_TOP - 0.3));
  add(box('stone', b1, VAULT_EAST_X - half, vs - half, vs + half, 0, GROUND_TOP - 0.3));
  add(box('stone', b0, b1, vs - half, vs + half, VAULT_BORE.top, GROUND_TOP - 0.3));
  // The collar's colliders (`metal`: not drawn by the shell) leave the same walkable doorway as before.
  const d0 = VAULT_DOOR.x - VAULT_DOOR.halfWidth;
  const d1 = VAULT_DOOR.x + VAULT_DOOR.halfWidth;
  add(box('metal', b0, d0, vs - half, vs + half, 0, VAULT_BORE.top));
  add(box('metal', d1, b1, vs - half, vs + half, 0, VAULT_BORE.top));
  add(box('metal', d0, d1, vs - half, vs + half, VAULT_DOOR.height, VAULT_BORE.top));
  // Over the vault and the back rooms, a closed mezzanine up to the slab.
  add(box('plaster', W + t, VAULT_EAST_X - half, N + t, vs - half, VAULT_CEILING, GROUND_TOP - 0.3));
  add(box('plaster', VAULT_EAST_X + half, E - t, N + t, vs - PARTITION / 2, ROOM_CEILING, GROUND_TOP - 0.3));
  // The brass deposit-box walls: north, west and east, floor to ceiling inside the vault.
  add(box('wood', VAULT.west, VAULT.east, VAULT.north, VAULT.north + DEPOSIT_DEPTH, 0, VAULT_CEILING));
  add(box('wood', VAULT.west, VAULT.west + DEPOSIT_DEPTH, VAULT.north + DEPOSIT_DEPTH, VAULT.south - 0.6, 0, VAULT_CEILING));
  add(box('wood', VAULT.east - DEPOSIT_DEPTH, VAULT.east, VAULT.north + DEPOSIT_DEPTH, VAULT.south - 0.6, 0, VAULT_CEILING));
  // The cash carts and the bullion table (`metal`: the client draws them as furniture over these colliders).
  for (const c of VAULT_CARTS) add(box('metal', c.x - CART.hx, c.x + CART.hx, c.z - CART.hz, c.z + CART.hz, 0, CART.height));
  const bt = BULLION_TABLE;
  add(box('metal', bt.x - bt.hx, bt.x + bt.hx, bt.z - bt.hz, bt.z + bt.hz, 0, bt.height));

  // The security room's front wall (door at x -18.6) and the wall between it and the manager's office.
  const sDoor = { x: -18.6, width: 1 };
  const mDoor = { x: -12.4, width: 1.1 };
  const bw0 = vs - PARTITION / 2;
  const bw1 = vs + PARTITION / 2;
  add(box('plaster', VAULT_EAST_X + half, sDoor.x - sDoor.width / 2, bw0, bw1, 0, ROOM_CEILING, true, { alongX: true, side: 1 }));
  add(box('plaster', sDoor.x + sDoor.width / 2, SECURITY_EAST_X - PARTITION / 2, bw0, bw1, 0, ROOM_CEILING, true, { alongX: true, side: 1 }));
  add(box('plaster', sDoor.x - sDoor.width / 2, sDoor.x + sDoor.width / 2, bw0, bw1, 2.3, ROOM_CEILING));
  doors.push({ x: sDoor.x, z: vs, alongX: true, width: sDoor.width, height: 2.3, side: 1, kind: 'swing' });
  add(box('plaster', SECURITY_EAST_X - PARTITION / 2, SECURITY_EAST_X + PARTITION / 2, N + t, bw1, 0, ROOM_CEILING));
  // The manager's office: a glass front onto the hall, with a glass door.
  add(box('pane', SECURITY_EAST_X + PARTITION / 2, mDoor.x - mDoor.width / 2, vs - 0.03, vs + 0.03, 0, ROOM_CEILING, true, { alongX: true, side: 1 }));
  add(box('pane', mDoor.x + mDoor.width / 2, E - t, vs - 0.03, vs + 0.03, 0, ROOM_CEILING, true, { alongX: true, side: 1 }));
  add(box('pane', mDoor.x - mDoor.width / 2, mDoor.x + mDoor.width / 2, vs - 0.03, vs + 0.03, 2.4, ROOM_CEILING));
  doors.push({ x: mDoor.x, z: vs, alongX: true, width: mDoor.width, height: 2.4, side: 1, kind: 'slide' });
  // The bulkhead over the back rooms' front, up to the hall's ceiling.
  add(box('plaster', VAULT_EAST_X + half, E - t, bw0, bw1, ROOM_CEILING, HALL_CEILING));
  // The hall's ceiling (a coffered plaster slab under the floor slab).
  add(box('plaster', W + t, E - t, vs + half, S - t, HALL_CEILING, GROUND_TOP - 0.3));

  // The teller counter: walnut, a marble top, bronze-framed glass above it.
  const c = TELLER_COUNTER;
  add(box('wood', c.x - c.hx, c.x + c.hx, c.z - c.hz, c.z + c.hz, 0, c.height - 0.04));
  add(box('worktop', c.x - c.hx - 0.06, c.x + c.hx + 0.06, c.z - c.hz, c.z + c.hz, c.height - 0.04, c.height));
  add(box('pane', c.x - 0.03, c.x + 0.03, c.z - c.hz, c.z + c.hz, c.height, c.glass, true, { alongX: false, side: 1 }));

  // The hall's four columns (drawn round, BANK_COLUMN_RADIUS, over this square core).
  for (const [x, z] of BANK_COLUMNS) add(box('stone', x - 0.3, x + 0.3, z - 0.3, z + 0.3, 0, HALL_CEILING));

  const furniture: HouseFurniture[] = [
    // The hall: writing desks between the columns, chandeliers over them, a lounge by the doors, palms in urns.
    piece('console-carved', -15.1, -177.6, 0, 1.54, 0.59, 0.95),
    piece('console-carved', -15.1, -171.6, Math.PI, 1.54, 0.59, 0.95),
    piece('chandelier-deco', -15.1, -176.4, 0, 1.3, 1.3, 1.5, HALL_CEILING - 1.9, false),
    piece('chandelier-deco', -15.1, -172.8, 0, 1.3, 1.3, 1.5, HALL_CEILING - 1.9, false),
    piece('chandelier-deco', -24.6, -174.6, 0, 1.1, 1.1, 1.2, HALL_CEILING - 1.6, false),
    piece('sofa-chesterfield', -11.6, -170.1, Math.PI, 1.81, 0.82, 0.71),
    piece('armchair-classic', -13.6, -170.3, Math.PI, 0.85, 0.77, 1.07),
    piece('plant-potted', -10.0, -177.3, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', -10.0, -171.7, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', -20.2, -170.1, 0, 0.6, 0.6, 1.2),
    // The manager's office: a carved desk facing the hall, a chair behind it, two for clients, a sideboard.
    piece('sideboard-modern', -12.3, -183.9, 0, 2.44, 0.52, 0.68),
    piece('armchair-modern', -12.3, -185.05, 0, 0.82, 0.99, 1.02),
    piece('armchair-classic', -13.3, -182.6, Math.PI, 0.85, 0.77, 1.07),
    piece('armchair-classic', -11.3, -182.6, Math.PI, 0.85, 0.77, 1.07),
    piece('plant-potted', -10.0, -180.9, 0, 0.6, 0.6, 1.2),
    piece('console-carved', -15.0, -184.6, QUARTER, 1.54, 0.59, 0.95),
    piece('bust-marble', -15.0, -184.6, QUARTER, 0.27, 0.3, 0.51, 0.95, false),
    // The security room: a desk under the CCTV wall, a stool.
    piece('sideboard-modern', -17.7, -185.2, 0, 2.44, 0.52, 0.68),
    piece('stool-metal', -17.7, -184.2, 0, 0.45, 0.47, 0.46),
  ];

  return {
    parts,
    doors,
    furniture: furniture.filter((f) => !isLooseSeat(f)),
    loose: furniture.filter(isLooseSeat),
    rooms: [
      { name: 'hall', west: W + t, east: E - t, north: vs + half, south: S - t, ceiling: HALL_CEILING },
      { name: 'vault', west: VAULT.west, east: VAULT.east, north: VAULT.north, south: VAULT.south, ceiling: VAULT_CEILING },
      { name: 'security', west: VAULT_EAST_X + half, east: SECURITY_EAST_X - PARTITION / 2, north: N + t, south: bw0, ceiling: ROOM_CEILING },
      { name: 'manager', west: SECURITY_EAST_X + PARTITION / 2, east: E - t, north: N + t, south: bw0, ceiling: ROOM_CEILING },
    ],
    lights: [
      { x: -15.1, y: 5.0, z: -176.4 },
      { x: -15.1, y: 5.0, z: -172.8 },
      { x: -24.5, y: 3.0, z: -175 },
      { x: -24, y: 2.6, z: -183 },
      { x: -12.3, y: 2.8, z: -183 },
    ],
    bays,
  };
}

export const BANK_LAYOUT: BankLayout = build();

/** The bank room containing (x, z), or null. */
export function bankRoomAt(x: number, z: number): BankLayout['rooms'][number] | null {
  for (const room of BANK_LAYOUT.rooms) if (x >= room.west && x <= room.east && z >= room.north && z <= room.south) return room;
  return null;
}

/**
 * A part left out of the collision and the chunks: the upper storey's closed volume (the storey is hollow now, so a
 * breach shows a room, not a solid block).
 */
export const isUpperVolume = (i: number): boolean => {
  const p = BANK_LAYOUT.parts[i]!;
  return p.surface === 'plaster' && p.bottom >= GROUND_TOP - 0.01 && p.w > 10 && p.d > 10;
};

/** The bank's collision when whole: solid parts and furniture. */
export function bankStatics(): StaticBox[] {
  const out: StaticBox[] = [];
  for (const [i, p] of BANK_LAYOUT.parts.entries()) {
    if (!p.solid || isUpperVolume(i)) continue;
    const hx = Math.max(p.w / 2, p.face && !p.face.alongX ? 0.06 : 0);
    const hz = Math.max(p.d / 2, p.face && p.face.alongX ? 0.06 : 0);
    out.push({ x: p.x, y: (p.bottom + p.top) / 2, z: p.z, hx, hy: (p.top - p.bottom) / 2, hz });
  }
  for (const f of BANK_LAYOUT.furniture) {
    if (!f.solid) continue;
    const { hx, hz } = furnitureExtent(f);
    out.push({ x: f.x, y: f.y + f.h / 2, z: f.z, hx, hy: f.h / 2, hz });
  }
  return out;
}
