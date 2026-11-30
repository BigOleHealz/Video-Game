import type { StaticBox } from '../casino/geometry';

/**
 * Biscayne Mutual Bank's placement. The street door is on the bank's north face, on the sidewalk of street 27. Inside
 * is a pocket room south of the map, like the casino's gaming floor: a lobby with the teller counter and the alarm
 * panel, and the vault behind a steel door in the lobby's east wall. Everything is in metres. Yaw 0 looks down -Z.
 */
export const BANK_DOOR = { x: -19, z: 34.3, radius: 3 } as const;
/** Where a player stands after leaving: on the sidewalk, facing the street. */
export const BANK_DOOR_EXIT = { x: -19, z: 33.2, yaw: 0 } as const;

/** The pocket room: lobby (west) and vault (east) share one floor, split by the vault wall at x -8.75. */
export const BANK_ROOM = { west: -29, east: 1, north: 140, south: 152, height: 4.5 } as const;
/** The vault wall's centre line, and the doorway in it. */
export const VAULT_WALL_X = -8.75;
export const VAULT_DOOR = { x: VAULT_WALL_X, y: 1.1, z: 146, halfWidth: 0.8, height: 2.2 } as const;
/** The vault floor, inside the wall. */
export const VAULT = { west: -8.5, east: 1, north: 140, south: 152 } as const;

/** Arrival inside, facing the counter. */
export const BANK_ARRIVE = { x: -19, z: 149, yaw: 0 } as const;
/** Walking onto this pad and pressing Use leads back to the street. */
export const BANK_EXIT_PAD = { x: -19, z: 151, radius: 1.6 } as const;

/** The teller counter across the lobby, and the teller behind it (facing +Z, yaw π). */
export const TELLER_COUNTER = { x: -19, z: 142.6, hx: 3.5, hz: 0.45, height: 1.1 } as const;
export const TELLER = { x: -19, z: 141.3, yaw: Math.PI } as const;
/** Where a robber stands to talk to the teller. */
export const BANK_DESK = { x: -19, z: 143.7, reach: 1.05 } as const;

/** The alarm panel on the lobby's north wall, west of the counter. */
export const ALARM_PANEL = { x: -26, z: 140.9, reach: 1 } as const;
/** Where the drill or charge goes: on the lobby side of the vault door. */
export const VAULT_DOOR_SPOT = { x: -10.2, z: 146, reach: 1.25 } as const;

export type LootKind = 'cash' | 'gold';
export interface LootItem {
  /** Bit position in the vault's loot mask. */
  id: number;
  kind: LootKind;
  value: number;
  /** The prop. */
  x: number;
  y: number;
  z: number;
  /** Where a player stands to bag it. */
  reachX: number;
  reachZ: number;
}

export const CART_CASH = 200;
export const BAR_VALUE = 400;
/** Cash carts against the vault's north and south walls. */
export const VAULT_CARTS: readonly { x: number; z: number }[] = [-6.5, -3.75, -1].flatMap((x) => [
  { x, z: 140.6 },
  { x, z: 151.4 },
]);
export const CART = { hx: 0.4, hz: 0.3, height: 1 } as const;
/** The bullion table at the vault's east end. */
export const BULLION_TABLE = { x: 0.2, z: 146, hx: 0.45, hz: 1, height: 0.9 } as const;

/** Six cash carts (ids 0 to 5), then four gold bars (6 to 9). */
export const VAULT_LOOT: readonly LootItem[] = [
  ...VAULT_CARTS.map((c, i): LootItem => ({ id: i, kind: 'cash', value: CART_CASH, x: c.x, y: CART.height, z: c.z, reachX: c.x, reachZ: c.z < 146 ? c.z + 0.9 : c.z - 0.9 })),
  ...[-0.45, -0.15, 0.15, 0.45].map((dz, i): LootItem => ({
    id: 6 + i,
    kind: 'gold',
    value: BAR_VALUE,
    x: BULLION_TABLE.x,
    y: BULLION_TABLE.height,
    z: BULLION_TABLE.z + dz,
    reachX: BULLION_TABLE.x - BULLION_TABLE.hx - 0.5,
    reachZ: BULLION_TABLE.z + dz,
  })),
];
export const FULL_HAUL = VAULT_LOOT.reduce((n, l) => n + l.value, 0);
export const ALL_LOOT = (1 << VAULT_LOOT.length) - 1;

/**
 * Where a heist bag is cashed in. The old game's drop-offs were on islands that aren't built yet, so these are the
 * mainland's two ends: the Bayfront Motor Works garage on the south strip and the causeway ramp at the north edge.
 */
export const DROP_OFFS: readonly { name: string; x: number; z: number }[] = [
  { name: 'Bayfront Motor Works', x: 17, z: 67 },
  { name: 'Causeway ramp', x: 0, z: -55 },
];
export const DROP_RADIUS = 8;

/** Static collision for the pocket room: floor, outer walls, the vault wall either side of its door, counter, carts and table. */
export const BANK_STATICS: readonly StaticBox[] = (() => {
  const { west, east, north, south, height } = BANK_ROOM;
  const wall = 0.5;
  const cx = (west + east) / 2;
  const cz = (north + south) / 2;
  const hx = (east - west) / 2;
  const hz = (south - north) / 2;
  const h = height / 2;
  const doorN = VAULT_DOOR.z - VAULT_DOOR.halfWidth;
  const doorS = VAULT_DOOR.z + VAULT_DOOR.halfWidth;
  const boxes: StaticBox[] = [
    { x: cx, y: -0.5, z: cz, hx: hx + wall, hy: 0.5, hz: hz + wall },
    { x: west - wall / 2, y: h, z: cz, hx: wall / 2, hy: h, hz: hz + wall },
    { x: east + wall / 2, y: h, z: cz, hx: wall / 2, hy: h, hz: hz + wall },
    { x: cx, y: h, z: north - wall / 2, hx: hx + wall, hy: h, hz: wall / 2 },
    { x: cx, y: h, z: south + wall / 2, hx: hx + wall, hy: h, hz: wall / 2 },
    // The vault wall, north and south of the doorway, and above it.
    { x: VAULT_WALL_X, y: h, z: (north + doorN) / 2, hx: 0.25, hy: h, hz: (doorN - north) / 2 },
    { x: VAULT_WALL_X, y: h, z: (doorS + south) / 2, hx: 0.25, hy: h, hz: (south - doorS) / 2 },
    { x: VAULT_WALL_X, y: (VAULT_DOOR.height + height) / 2, z: VAULT_DOOR.z, hx: 0.25, hy: (height - VAULT_DOOR.height) / 2, hz: VAULT_DOOR.halfWidth },
    { x: TELLER_COUNTER.x, y: TELLER_COUNTER.height / 2, z: TELLER_COUNTER.z, hx: TELLER_COUNTER.hx, hy: TELLER_COUNTER.height / 2, hz: TELLER_COUNTER.hz },
    { x: BULLION_TABLE.x, y: BULLION_TABLE.height / 2, z: BULLION_TABLE.z, hx: BULLION_TABLE.hx, hy: BULLION_TABLE.height / 2, hz: BULLION_TABLE.hz },
  ];
  for (const c of VAULT_CARTS) boxes.push({ x: c.x, y: CART.height / 2, z: c.z, hx: CART.hx, hy: CART.height / 2, hz: CART.hz });
  return boxes;
})();

/** The closed vault door's collision. PhysicsWorld adds it and switches it off while the vault stands open. */
export const VAULT_DOOR_BOX: StaticBox = { x: VAULT_WALL_X, y: VAULT_DOOR.height / 2, z: VAULT_DOOR.z, hx: 0.25, hy: VAULT_DOOR.height / 2, hz: VAULT_DOOR.halfWidth };

/** Anywhere in the pocket room, lobby or vault. Clients hide players on the other side of its walls. */
export function inBankRoom(x: number, z: number): boolean {
  return x >= BANK_ROOM.west - 1 && x <= BANK_ROOM.east + 1 && z >= BANK_ROOM.north - 1 && z <= BANK_ROOM.south + 1;
}

/** The lobby, west of the vault wall. */
export function inBankLobby(x: number, z: number): boolean {
  return inBankRoom(x, z) && x < VAULT_WALL_X;
}

export function inVault(x: number, z: number): boolean {
  return x > VAULT.west + 0.1 && x < VAULT.east && z > VAULT.north && z < VAULT.south;
}
