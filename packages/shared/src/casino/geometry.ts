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

/** Street door on Palma de Sal's south face, on the sidewalk of the street at z 61. */
export const CASINO_DOOR = { x: -62, z: 54, radius: 3 } as const;
/** Where a player stands after leaving: on the sidewalk, facing away from the tower. */
export const CASINO_DOOR_EXIT = { x: -62, z: 55, yaw: Math.PI } as const;

export const CASINO_ROOM = { x: -62, z: 150, hx: 12, hz: 8, height: 5 } as const;
/** Arrival point inside, facing the table. */
export const CASINO_ARRIVE = { x: -62, z: 154.8, yaw: 0 } as const;
/** Walking onto this pad and using it leads back to the street. */
export const CASINO_EXIT_PAD = { x: -62, z: 157, radius: 2.5 } as const;

export const BLACKJACK_TABLE = { x: -62, z: 148.4, hx: 2.1, hz: 0.8, height: 0.92 } as const;
/** The dealer stands behind the table, facing the players (+Z, yaw π). */
export const BLACKJACK_DEALER = { x: -62, z: 146.9, yaw: Math.PI } as const;
export const SEAT_COUNT = 4;
/** Where each seat's player stands, in front of the table, facing the dealer. */
export const BLACKJACK_SEATS: readonly { x: number; z: number; yaw: number }[] = [-1.5, -0.5, 0.5, 1.5].map((dx) => ({ x: BLACKJACK_TABLE.x + dx, z: 150.1, yaw: 0 }));
/** How close you must be to a seat to take it with Use, and to the table to take it from the menu. */
export const SEAT_REACH = 1.4;
export const TABLE_REACH = 4;

/** Static collision for the pocket room: floor, four walls and the table. Added to every physics world, server and client alike. */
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
  ];
})();

/** True anywhere inside the pocket room. Clients hide players on the other side of the wall. */
export function inCasinoRoom(x: number, z: number): boolean {
  return Math.abs(x - CASINO_ROOM.x) <= CASINO_ROOM.hx + 1 && Math.abs(z - CASINO_ROOM.z) <= CASINO_ROOM.hz + 1;
}

export const distance2 = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
