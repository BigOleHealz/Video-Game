import type { Footprint } from '../world/block';
import { BANK, BANK_BUILDING_ID, BANK_DOOR, BANK_PED_ID_BASE, BANK_PEOPLE, BANK_PARAPET, inBankRoom } from './geometry';

/**
 * The bank branches. Every branch is the same walk-in building, heist and staff as Biscayne Mutual's Harbor Key branch
 * (shared/bank/geometry.ts), stood somewhere else: `dx`, `dz` move it, unturned, so its main doors still face east onto
 * an avenue. The heist's places (geometry.ts) are written in the Harbor Key branch's own coordinates, which are every
 * branch's local frame: a world point is taken into a branch's frame by subtracting its offset (`toLocal`).
 *
 * Site 0 is Biscayne Mutual (offset zero, so nothing about it changed). Site 1 is Ephue Bank on Cayo Pilar, on avenue
 * 500's west side between the south frontage street and the south street, its doors on the avenue's west sidewalk.
 */
export interface BankSite {
  /** Its index in BANK_SITES, and the `site` byte on the bank messages. */
  index: number;
  /** The layout footprint it stands on (it is in the room only where the layout has it, `open`). */
  buildingId: string;
  /** The name over its doors and on the map. */
  name: string;
  /** Lettering over the cornice and over the doors. */
  lettering: string;
  plaque: string;
  /** Where it stands: its local frame (the Harbor Key branch's coordinates) moved by this much. */
  dx: number;
  dz: number;
  /** Wire ids of its people: pedBase + an index into BANK_PEOPLE. */
  pedBase: number;
  /** Whether its walls are destructible chunks (Harbor Key's) or solid and standing (the others, for now). */
  destructible: boolean;
}

/** Ephue Bank's offset: its east face on the west sidewalk of Cayo Pilar's avenue 500 (as Harbor Key's is on avenue 0). */
export const EPHUE_DX = 500;
export const EPHUE_DZ = 231;

export const BANK_SITES: readonly BankSite[] = [
  { index: 0, buildingId: BANK_BUILDING_ID, name: 'Biscayne Mutual Bank', lettering: 'BISCAYNE MUTUAL', plaque: 'BISCAYNE MUTUAL BANK', dx: 0, dz: 0, pedBase: BANK_PED_ID_BASE, destructible: true },
  { index: 1, buildingId: 'ephue-bank', name: 'Ephue Bank', lettering: 'EPHUE BANK', plaque: 'EPHUE BANK · CAYO PILAR', dx: EPHUE_DX, dz: EPHUE_DZ, pedBase: BANK_PED_ID_BASE - 16, destructible: false },
];
export const EPHUE_BANK = BANK_SITES[1]!;

/** Ephue Bank's footprint, for Cayo Pilar's layout: Biscayne Mutual's, moved. */
export const EPHUE_BANK_FOOTPRINT: Footprint = {
  id: EPHUE_BANK.buildingId,
  kind: 'bank',
  name: EPHUE_BANK.name,
  x: (BANK.west + BANK.east) / 2 + EPHUE_DX,
  z: (BANK.north + BANK.south) / 2 + EPHUE_DZ,
  w: BANK.east - BANK.west,
  d: BANK.south - BANK.north,
  h: BANK_PARAPET,
  open: true,
};

/** The branches whose building the layout has. */
export function bankSitesIn(buildings: readonly { id: string; open?: boolean }[]): BankSite[] {
  return BANK_SITES.filter((s) => buildings.some((b) => b.id === s.buildingId && b.open));
}

/** A world point in a branch's local frame. */
export const localX = (site: BankSite, x: number): number => x - site.dx;
export const localZ = (site: BankSite, z: number): number => z - site.dz;

/** The branch whose walls (x, z) is inside, among `sites`, or null. */
export function bankSiteAt(sites: readonly BankSite[], x: number, z: number): BankSite | null {
  for (const s of sites) if (inBankRoom(x - s.dx, z - s.dz)) return s;
  return null;
}

/** The branch nearest (x, z) by its front door, among `sites` (null for none). */
export function nearestBankSite(sites: readonly BankSite[], x: number, z: number): BankSite | null {
  let best: BankSite | null = null;
  let d = Infinity;
  for (const s of sites) {
    const e = Math.hypot(x - (BANK_DOOR.x + s.dx), z - (BANK_DOOR.z + s.dz));
    if (e < d) {
      d = e;
      best = s;
    }
  }
  return best;
}

/** Which branch's person a pedestrian id is, and their index in BANK_PEOPLE; null for anyone else. */
export function bankPersonOf(id: number): { site: BankSite; index: number } | null {
  for (const site of BANK_SITES) if (id >= site.pedBase && id < site.pedBase + BANK_PEOPLE.length) return { site, index: id - site.pedBase };
  return null;
}

/** The front door of a branch in the world (where the police wait and the map marks it). */
export const bankDoorOf = (site: BankSite): { x: number; z: number; radius: number } => ({ x: BANK_DOOR.x + site.dx, z: BANK_DOOR.z + site.dz, radius: BANK_DOOR.radius });
