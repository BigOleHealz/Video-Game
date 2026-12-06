import type { StaticBox } from '../casino/geometry';

/**
 * Biscayne Mutual Bank's Harbor Key branch: a walk-in building at its real place on the island, on the corner of
 * avenue 0 and the south shore street (the first corner off the causeway). There is no pocket room and no Use to go in:
 * you walk through the bronze doors on the avenue. shared/bank/building.ts has its walls, glass, slabs and furniture;
 * this file has the places the heist uses. Everything is in metres. Yaw 0 looks down -Z; yaw -π/2 looks down +X.
 *
 * Ground floor, west to east: the teller line (behind the walnut counter) and the banking hall; along the north side
 * the vault (north-west, its round door in its south wall, opening onto the teller line), the security room (with the
 * alarm panel) and the manager's glass office (north-east). A staff door leads out of the teller line onto the alley.
 */

/** The layout footprint the bank stands on (shared/world/city.ts). */
export const BANK_BUILDING_ID = 'bank';

/** The building's outer faces. */
export const BANK = { west: -28, east: -9, north: -186, south: -169 } as const;
/** Outer walls are this thick. */
export const BANK_WALL = 0.4;
/** The banking hall's ceiling; the back rooms' ceiling; the vault's; the top of the ground floor slab. */
export const HALL_CEILING = 6.6;
export const ROOM_CEILING = 3.3;
export const VAULT_CEILING = 3.0;
export const GROUND_TOP = 7;
/** The roof and the parapet round it. */
export const BANK_ROOF = 11.4;
export const BANK_PARAPET = 12.2;

/** The interior wall lines: the back rooms' front wall (z), the vault's east wall and the security room's east wall (x). */
export const BACK_WALL_Z = -180;
export const VAULT_EAST_X = -20;
export const SECURITY_EAST_X = -15.5;
/** The vault's walls are 0.5 m of steel and concrete; the other partitions 0.2 m. */
export const VAULT_WALL = 0.5;
export const PARTITION = 0.2;

/** The vault floor, inside its walls. */
export const VAULT = { west: BANK.west + BANK_WALL, east: VAULT_EAST_X - VAULT_WALL / 2, north: BANK.north + BANK_WALL, south: BACK_WALL_Z - VAULT_WALL / 2 } as const;
/**
 * The vault doorway in its south wall. The round door (radius VAULT_DOOR_RADIUS, its centre `y` up) covers it, its
 * bottom sunk into the floor as a real vault door's sill is.
 */
export const VAULT_DOOR = { x: -24, y: 1.0, z: BACK_WALL_Z, halfWidth: 0.65, height: 2.0 } as const;
export const VAULT_DOOR_RADIUS = 1.25;
/**
 * The round bore through the vault wall that the door closes into: a machined steel collar (drawn by the client) with
 * a circular opening of `radius` about the door's centre, its bottom cut off by the floor. The stone wall leaves the
 * bore's bounding square open (`half` either side, up to `top`); colliders fill the square's corners round the
 * walkable doorway, so the way in is still the VAULT_DOOR rectangle (which fits inside the circle).
 */
export const VAULT_BORE = { radius: 1.2, half: VAULT_DOOR_RADIUS, top: VAULT_DOOR.y + VAULT_DOOR_RADIUS } as const;

/** The main doors on the avenue (east) face, and the staff door onto the alley (west face). */
export const MAIN_DOOR = { z: -174.5, width: 2.4, height: 3.4 } as const;
export const STAFF_DOOR = { z: -171.4, width: 1.1, height: 2.3 } as const;
/** Where the police wait and the map marks the bank: on the sidewalk outside the main doors. */
export const BANK_DOOR = { x: BANK.east + 1.6, z: MAIN_DOOR.z, radius: 3 } as const;

/** The teller counter (walnut under bronze-framed glass), running north-south, with the staff gate at its north end. */
export const TELLER_COUNTER = { x: -21.2, z: -174.65, hx: 0.4, hz: 4.25, height: 1.05, glass: 2.3 } as const;
/** The tellers behind the counter, facing the hall (+X). The first one is the one you rob. */
export const TELLERS: readonly { x: number; z: number; yaw: number }[] = [
  { x: -22.3, z: -175.6, yaw: -Math.PI / 2 },
  { x: -22.3, z: -171.8, yaw: -Math.PI / 2 },
];
export const TELLER = TELLERS[0]!;
/** The teller windows along the counter (z), one in front of each teller and two more. */
export const TELLER_WINDOWS: readonly number[] = [-177.5, TELLERS[0]!.z, -173.7, TELLERS[1]!.z];
/** Where a robber stands to talk to the teller: at their window, on the hall side. */
export const BANK_DESK = { x: -20.1, z: TELLER.z, reach: 1.05 } as const;

/**
 * The bank's people: two tellers behind the counter, the manager in the glass office, a guard inside the doors and three
 * customers in the hall. They are real server pedestrians posted at these spots (ids BANK_PED_ID_BASE + index), so they
 * can be shot, run over and killed like anyone on the street. `look` is an index into the street cast.
 */
export type BankRole = 'teller' | 'manager' | 'guard' | 'customer';
export const BANK_PEOPLE: readonly { role: BankRole; x: number; z: number; yaw: number; look: number }[] = [
  { role: 'teller', x: TELLERS[0]!.x, z: TELLERS[0]!.z, yaw: TELLERS[0]!.yaw, look: 4 },
  { role: 'teller', x: TELLERS[1]!.x, z: TELLERS[1]!.z, yaw: TELLERS[1]!.yaw, look: 2 },
  // The manager behind the desk, facing the hall; the guard inside the doors, facing the counter.
  // Looks (client CAST_ORDER): the manager is the business-suit scan where the tier holds it, and the client dresses
  // the staff for work (ped-style.ts roles). The client draws the guard in the security firm's uniform (GUARD_CAST),
  // whatever his look, since the only men in every tier's street cast are in hoodies.
  { role: 'manager', x: -13.4, z: -184.75, yaw: Math.PI, look: 18 },
  { role: 'guard', x: -10.4, z: -177.9, yaw: Math.PI / 2, look: 17 },
  { role: 'customer', x: -19.2, z: -175.6, yaw: Math.PI / 2, look: 15 },
  { role: 'customer', x: -18.0, z: -178.8, yaw: Math.PI / 2, look: 1 },
  { role: 'customer', x: -14.2, z: -175.0, yaw: Math.PI * 0.8, look: 8 },
];
/** Index of the teller you rob, and of the manager, in BANK_PEOPLE. */
export const BANK_TELLER_INDEX = 0;
export const BANK_MANAGER_INDEX = 2;
/**
 * Wire ids of the bank's people: just under the officers' range (0xf000), above the street pedestrians, so a client can
 * tell who is who from the id alone.
 */
export const BANK_PED_ID_BASE = 0xf000 - 16;
export const bankPersonIndex = (id: number): number => (id >= BANK_PED_ID_BASE && id < BANK_PED_ID_BASE + BANK_PEOPLE.length ? id - BANK_PED_ID_BASE : -1);

/** The alarm panel in the security room, on the vault's east wall. */
export const ALARM_PANEL = { x: VAULT_EAST_X + VAULT_WALL / 2 + 0.05, z: -183.2, reach: 1 } as const;
/** The manager's glass office (north-east), where a robber holding the bank up demands the vault keycard. */
export function inManagerOffice(x: number, z: number): boolean {
  return x > SECURITY_EAST_X + PARTITION / 2 && x < BANK.east - BANK_WALL && z > BANK.north + BANK_WALL && z < BACK_WALL_Z - PARTITION / 2;
}
/** Where the drill or charge goes: in the teller line, in front of the vault door. */
export const VAULT_DOOR_SPOT = { x: VAULT_DOOR.x, z: BACK_WALL_Z + VAULT_WALL / 2 + 0.85, reach: 1.25 } as const;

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
export const CART = { hx: 0.4, hz: 0.3, height: 1 } as const;
/** The brass deposit-box walls stand this far out from the vault's north, west and east walls. */
export const DEPOSIT_DEPTH = 0.35;
/**
 * Cash carts: four along the deposit boxes on the north wall, one against each side wall. `reach` is the side the
 * robber stands on.
 */
export const VAULT_CARTS: readonly { x: number; z: number; reachX: number; reachZ: number }[] = [
  ...[-26.5, -25, -23, -21.5].map((x) => ({ x, z: VAULT.north + DEPOSIT_DEPTH + CART.hz + 0.05, reachX: x, reachZ: VAULT.north + DEPOSIT_DEPTH + CART.hz + 0.95 })),
  { x: VAULT.west + DEPOSIT_DEPTH + CART.hx + 0.05, z: -182.4, reachX: VAULT.west + DEPOSIT_DEPTH + CART.hx + 0.9, reachZ: -182.4 },
  { x: VAULT.east - DEPOSIT_DEPTH - CART.hx - 0.05, z: -182.4, reachX: VAULT.east - DEPOSIT_DEPTH - CART.hx - 0.9, reachZ: -182.4 },
];
/** The bullion table in the middle of the vault, its long side facing the door. */
export const BULLION_TABLE = { x: VAULT_DOOR.x, z: -182.6, hx: 0.9, hz: 0.4, height: 0.9 } as const;

/** Six cash carts (ids 0 to 5), then four gold bars (6 to 9). */
export const VAULT_LOOT: readonly LootItem[] = [
  ...VAULT_CARTS.map((c, i): LootItem => ({ id: i, kind: 'cash', value: CART_CASH, x: c.x, y: CART.height, z: c.z, reachX: c.reachX, reachZ: c.reachZ })),
  ...[-0.6, -0.2, 0.2, 0.6].map((dx, i): LootItem => ({
    id: 6 + i,
    kind: 'gold',
    value: BAR_VALUE,
    x: BULLION_TABLE.x + dx,
    y: BULLION_TABLE.height,
    z: BULLION_TABLE.z,
    reachX: BULLION_TABLE.x + dx,
    reachZ: BULLION_TABLE.z + BULLION_TABLE.hz + 0.55,
  })),
];
export const FULL_HAUL = VAULT_LOOT.reduce((n, l) => n + l.value, 0);
export const ALL_LOOT = (1 << VAULT_LOOT.length) - 1;

/**
 * Where a heist bag is cashed in: far enough from the branch that the getaway is a real drive, one each way. Bayfront
 * Motor Works on the mainland's south strip, over the causeway, and the Lantern Yacht Club's service garage on East
 * Quay, over the Lantern Bridge (the boat garage, for a getaway by water).
 */
export const DROP_OFFS: readonly { name: string; x: number; z: number }[] = [
  { name: 'Bayfront Motor Works', x: 17, z: 67 },
  { name: 'Lantern Yacht Club Service', x: 55.5, z: -410 },
];
export const DROP_RADIUS = 8;

/** The closed vault door's collision. PhysicsWorld adds it and switches it off while the vault stands open. */
export const VAULT_DOOR_BOX: StaticBox = { x: VAULT_DOOR.x, y: VAULT_DOOR.height / 2, z: VAULT_DOOR.z, hx: VAULT_DOOR.halfWidth, hy: VAULT_DOOR.height / 2, hz: VAULT_WALL / 2 };

/** Anywhere inside the branch's walls (the vault too). The police hold robbers in here at the front door. */
export function inBankRoom(x: number, z: number): boolean {
  return x > BANK.west && x < BANK.east && z > BANK.north && z < BANK.south;
}

export function inVault(x: number, z: number): boolean {
  return x > VAULT.west && x < VAULT.east && z > VAULT.north && z < VAULT.south;
}

/** The public side and the teller line: anywhere inside but the vault. */
export function inBankLobby(x: number, z: number): boolean {
  return inBankRoom(x, z) && !inVault(x, z);
}

/** Standing in the vault doorway, where the door can't shut. */
export function inVaultDoorway(x: number, z: number): boolean {
  return Math.abs(z - VAULT_DOOR.z) < VAULT_WALL / 2 + 0.45 && Math.abs(x - VAULT_DOOR.x) < VAULT_DOOR.halfWidth + 0.4;
}
