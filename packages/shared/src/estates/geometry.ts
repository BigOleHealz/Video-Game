import { houseAt, houseOf, type House, type HouseId } from './houses';

/**
 * Lantern Point's estates: Palazzo Mare and Casa Luma, each with a wall safe to crack. The houses are walk-in at their
 * real place in the world (shared/estates/houses.ts): you walk through the front door and the safe is in one of the
 * ground-floor rooms, set in a wall behind a painting.
 */

export type EstateId = HouseId;

export interface Estate {
  id: EstateId;
  /** Index on the wire. */
  index: number;
  name: string;
  /** The layout building this is the inside of. */
  building: string;
  house: House;
  /** The safe, set in a wall facing `facing`; stand within `reach` of `pad` to work its dial. */
  safe: { x: number; z: number; facing: number; pad: { x: number; z: number }; reach: number };
  /** Seconds of uninterrupted dial work to open it. */
  crackSeconds: number;
  /** What's inside. */
  cash: number;
}

function estate(index: number, id: EstateId, name: string, building: string, crackSeconds: number, cash: number): Estate {
  const house = houseOf(id);
  return { id, index, name, building, house, safe: { ...house.safe, reach: 1.4 }, crackSeconds, cash };
}

export const ESTATES: readonly Estate[] = [estate(0, 'palazzo', 'Palazzo Mare', 'estate-palazzo-mare', 28, 900), estate(1, 'casa', 'Casa Luma', 'estate-casa-luma', 20, 600)];

/** The estate whose house contains (x, z), or null; with feet height `y`, only on the storey at that height. */
export function estateAt(x: number, z: number, y?: number): Estate | null {
  const at = houseAt(x, z, y);
  return at ? ESTATES.find((e) => e.house === at.house)! : null;
}

export type EstateAction = { kind: 'safe'; estate: Estate };

/** What Use does at (x, z): work the safe there. Null when nothing (the houses are walked into, not entered with Use). */
export function estateAction(x: number, z: number, y?: number): EstateAction | null {
  // The safes are on the ground floor: someone on the storey above the pad isn't at it.
  if (y !== undefined && y > 1) return null;
  const inside = estateAt(x, z);
  if (inside && Math.hypot(x - inside.safe.pad.x, z - inside.safe.pad.z) <= inside.safe.reach) return { kind: 'safe', estate: inside };
  return null;
}
