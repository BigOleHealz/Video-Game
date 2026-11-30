import { COURT } from '../leisure/basketball';
import { CLUB_DECK } from '../leisure/beach-club';
import { SKATE_PARK } from '../leisure/skate-park';
import { VOLLEY_COURT } from '../leisure/volleyball';
import { SPRINT_GATES } from '../sprint/rules';
import { ZOMBIE_ZONE } from '../zombies/rules';
import { BANK_DOOR } from '../bank/geometry';
import { CASINO_DOOR } from '../casino/geometry';
import { FUEL_SITES } from '../fuel';
import type { BlockLayout, Land } from './block';
import { RENTAL_DESK } from './city';

/**
 * The places the map marks, read from a layout so they stay where the world puts them (Lantern Point and East Quay
 * have moved before and will again). A place whose anchor the layout lacks (the mainland on its own has no East
 * Quay) is left out. Pure data, no DOM: the client draws it on the minimap and the full map.
 */
export const PoiKind = {
  Bank: 'bank',
  Casino: 'casino',
  Estate: 'estate',
  Marina: 'marina',
  Rental: 'rental',
  Jetty: 'jetty',
  Dive: 'dive',
  Reef: 'reef',
  Court: 'court',
  Skate: 'skate',
  Club: 'club',
  Race: 'race',
  Zombie: 'zombie',
  Fuel: 'fuel',
} as const;
export type PoiKind = (typeof PoiKind)[keyof typeof PoiKind];

export interface MapPoi {
  id: string;
  kind: PoiKind;
  name: string;
  /** What there is to do, shown with the name on the full map. */
  note?: string;
  x: number;
  z: number;
  /** On or over the water (a boat's berth, the reef): reached by boat or swimming, so the map says so. */
  sea?: boolean;
}

/**
 * Places from features whose own code is still on an open pull request (the high dive and the reef). They are placed by an offset from a named land instead of by world coordinates, so a shifted island
 * takes them along; when each feature merges, replace its entry with its own constants.
 */
const spine = (lands: readonly Land[]): Land | undefined => lands.find((l) => l.name === 'East Quay spine');

export function mapPois(layout: BlockLayout): MapPoi[] {
  const { lands, buildings } = layout;
  const out: MapPoi[] = [];
  const building = (id: string, kind: PoiKind, name: string, at?: { x: number; z: number }): void => {
    const b = buildings.find((q) => q.id === id);
    if (b) out.push({ id, kind, name: b.name ?? name, x: at?.x ?? b.x, z: at?.z ?? b.z });
  };
  const land = (name: string): Land | undefined => lands.find((l) => l.name === name);
  const centre = (l: Land): { x: number; z: number } => ({ x: (l.west + l.east) / 2, z: (l.north + l.south) / 2 });

  building('bank', PoiKind.Bank, 'Bank', BANK_DOOR);
  building('casino', PoiKind.Casino, 'Casino', CASINO_DOOR);
  building('estate-palazzo-mare', PoiKind.Estate, 'Palazzo Mare');
  building('estate-casa-luma', PoiKind.Estate, 'Casa Luma');

  const hasHarbor = !!land('Harbor Key');
  if (hasHarbor) {
    out.push({ id: 'basketball', kind: PoiKind.Court, name: 'Basketball court', x: COURT.x, z: COURT.z });
    out.push({ id: 'volleyball', kind: PoiKind.Court, name: 'Beach volleyball', x: VOLLEY_COURT.x, z: VOLLEY_COURT.z });
    out.push({ id: 'zombie-survival', kind: PoiKind.Zombie, name: 'Zombie Survival', note: 'Step on the marker to start waves of the infected', x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z });
    out.push({ id: 'beach-club', kind: PoiKind.Club, name: 'Beach Club', x: CLUB_DECK.x, z: CLUB_DECK.z });
    out.push({ id: 'skate-park', kind: PoiKind.Skate, name: 'Skate Park', x: (SKATE_PARK.west + SKATE_PARK.east) / 2, z: (SKATE_PARK.north + SKATE_PARK.south) / 2 });
  }
  for (const f of FUEL_SITES) {
    const here = f.kind === 'road' ? hasHarbor : !!land('East Quay jetty head');
    if (here) out.push({ id: f.kind === 'road' ? 'fuel-pelican' : 'fuel-dock', kind: PoiKind.Fuel, name: f.name, x: f.x, z: f.z, ...(f.kind === 'marine' ? { sea: true } : {}) });
  }
  const mainland = land('Brickell mainland');
  if (mainland) out.push({ id: 'marina-sprint', kind: PoiKind.Race, name: 'Marina Sprint start', x: SPRINT_GATES[0]!.x, z: SPRINT_GATES[0]!.z });

  const quay = spine(lands);
  if (quay) {
    out.push({ id: 'marina', kind: PoiKind.Marina, name: 'East Quay Marina', ...centre(quay) });
    out.push({ id: 'high-dive', kind: PoiKind.Dive, name: 'High dive', note: 'jump from the tower', x: quay.west + 2, z: quay.north + 1.6 });
    out.push({ id: 'reef', kind: PoiKind.Reef, name: 'Reef treasure', note: 'dive for caches', x: quay.west + 45, z: quay.north + 20, sea: true });
  }
  const jetty = land('East Quay jetty');
  if (jetty) {
    // The jetty runs east from the island's shore: the spearfishing starts off its end.
    out.push({ id: 'jetty', kind: PoiKind.Jetty, name: 'East Quay Jetty', note: 'spearfishing', ...centre(jetty) });
    out.push({ id: 'rental-dock', kind: PoiKind.Rental, name: 'Dive & boat rentals', note: 'jet skis, scuba gear', x: RENTAL_DESK.x, z: RENTAL_DESK.z });
  }
  return out;
}
