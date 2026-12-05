import { OVERLOOK, PARK_CENTRE } from './lantern-park';
import { COURT } from '../leisure/basketball';
import { CLUB_DECK } from '../leisure/beach-club';
import { SKATE_PARK } from '../leisure/skate-park';
import { VOLLEY_COURT } from '../leisure/volleyball';
import { SPRINT_GATES } from '../sprint/rules';
import { BANK_DOOR } from '../bank/geometry';
import { CASINO_DOOR } from '../casino/geometry';
import { FUEL_SITES } from '../fuel';
import { DIVE_TOWER } from '../dive';
import { ARCH_CENTRE } from '../sea-arches';
import { DEBRIS_SITE } from '../debris-field';
import { VENT_SITE } from '../vents';
import { REEF } from '../reef';
import { DEEP_WRECK_SITE } from '../water';
import type { BlockLayout, Land } from './block';
import { RENTAL_DESK, SUB_BERTH } from './city';
import { AIRPORT_ISLAND, AIRPORT_LANDING, ISLA_LANDING, ISLA_LARGA } from './isla-larga';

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
  Fuel: 'fuel',
  Base: 'base',
  Park: 'park',
  Landing: 'landing',
  Cave: 'cave',
  CaveSea: 'cave-sea',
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

  for (const p of layout.islandPois ?? []) {
    const kind = p.kind === 'landing' ? PoiKind.Landing : p.kind === 'cave-dry' ? PoiKind.Cave :
      p.kind === 'cave-sea' ? PoiKind.CaveSea : p.kind === 'snorkel' ? PoiKind.Reef : PoiKind.Park;
    out.push({ id: p.id, kind, name: p.label, x: p.x, z: p.z,
      ...(p.kind === 'landing' || p.kind === 'cave-sea' || p.kind === 'snorkel' ? { sea: true } : {}) });
  }

  building('bank', PoiKind.Bank, 'Bank', BANK_DOOR);
  building('casino', PoiKind.Casino, 'Casino', CASINO_DOOR);
  building('estate-palazzo-mare', PoiKind.Estate, 'Palazzo Mare');
  building('estate-casa-luma', PoiKind.Estate, 'Casa Luma');
  // Lantern Park and its Sunset Overlook, where the layout has the overlook's terrace.
  const overlook = land(OVERLOOK.name);
  if (overlook) {
    out.push({ id: 'lantern-park', kind: PoiKind.Park, name: 'Lantern Park', x: PARK_CENTRE.x, z: PARK_CENTRE.z });
    out.push({ id: 'sunset-overlook', kind: PoiKind.Park, name: 'Sunset Overlook', x: (overlook.west + overlook.east) / 2, z: (overlook.north + overlook.south) / 2 });
  }
  // Only in the military rooms' layout: the base, marked at its gate.
  const island = land('Military island');
  if (island) out.push({ id: 'military-base', kind: PoiKind.Base, name: 'Naval Air Station', note: 'restricted', x: island.east - 4, z: (island.north + island.south) / 2 });

  // The two eastern islands, each marked on its west shore (the airport island is reached by boat until its bridge is built).
  if (land(ISLA_LARGA.name)) out.push({ id: 'isla-larga', kind: PoiKind.Park, name: 'Isla Larga', note: 'east over the Isla Bridge: streets, nothing built yet', x: ISLA_LANDING.x, z: ISLA_LANDING.z });
  if (land(AIRPORT_ISLAND.name)) out.push({ id: 'airport-island', kind: PoiKind.Park, name: 'Airport island', note: 'by boat for now: bare ground', x: AIRPORT_LANDING.x, z: AIRPORT_LANDING.z });

  const hasHarbor = !!land('Harbor Key');
  if (hasHarbor) {
    out.push({ id: 'basketball', kind: PoiKind.Court, name: 'Basketball court', x: COURT.x, z: COURT.z });
    out.push({ id: 'volleyball', kind: PoiKind.Court, name: 'Beach volleyball', x: VOLLEY_COURT.x, z: VOLLEY_COURT.z });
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
    out.push({ id: 'high-dive', kind: PoiKind.Dive, name: 'High dive', note: 'jump from the tower', x: DIVE_TOWER.x, z: DIVE_TOWER.z });
    out.push({ id: 'reef', kind: PoiKind.Reef, name: 'Reef treasure', note: 'dive for caches', x: REEF.x, z: REEF.z, sea: true });
  }
  const jetty = land('East Quay jetty');
  if (jetty) {
    // The jetty runs east from the island's shore: the spearfishing starts off its end.
    out.push({ id: 'jetty', kind: PoiKind.Jetty, name: 'East Quay Jetty', note: 'spearfishing', ...centre(jetty) });
    out.push({ id: 'sub-berth', kind: PoiKind.Rental, name: 'Research sub', note: 'six seats: dive it to the wreck', x: SUB_BERTH.x, z: SUB_BERTH.z, sea: true });
    out.push({ id: 'rental-dock', kind: PoiKind.Rental, name: 'Dive & boat rentals', note: 'jet skis, scuba gear', x: RENTAL_DESK.x, z: RENTAL_DESK.z });
  }
  // The freighter wreck on the deep floor offshore (shipwreck.ts): a scuba dive, with a cache hidden inside.
  // The Arches (sea-arches.ts): a rock spur off the west wall with a swim-through tunnel, a chimney and a stone arch.
  if (lands.length) out.push({ id: 'arches', kind: PoiKind.Reef, name: 'The Arches', note: 'swim-through tunnel, 12-41 m down', x: ARCH_CENTRE.x, z: ARCH_CENTRE.z, sea: true });
  // The debris field (debris-field.ts): a sunken plane on the plateau's edge and containers spilled down the wall.
  if (lands.length) out.push({ id: 'debris-field', kind: PoiKind.Reef, name: 'Plane & containers', note: 'sunken plane at 9 m, containers down to 41 m', x: DEBRIS_SITE.x, z: DEBRIS_SITE.z, sea: true });
  // The bubble vents (vents.ts): gas seeps and mineral chimneys on the deep floor northeast of the shipwreck.
  if (lands.length) out.push({ id: 'bubble-vents', kind: PoiKind.Reef, name: 'Bubble vents', note: '45 m down: gas seeps, bubble streams', x: VENT_SITE.x, z: VENT_SITE.z, sea: true });
  if (lands.length) out.push({ id: 'shipwreck', kind: PoiKind.Reef, name: 'Shipwreck', note: '43 m down: scuba, treasure inside', x: DEEP_WRECK_SITE.x, z: DEEP_WRECK_SITE.z, sea: true });
  return out;
}
