import { JET_CENTER } from './private-aviation';
import { DESTROYER_ANCHORAGE } from '../warship';
import { OVERLOOK, PARK_CENTRE } from './lantern-park';
import { COURT } from '../leisure/basketball';
import { CLUB_DECK } from '../leisure/beach-club';
import { SKATE_PARK } from '../leisure/skate-park';
import { VOLLEY_COURT } from '../leisure/volleyball';
import { SKYDIVE_COURSES } from '../skydive/rules';
import { RAMP_LENGTH, rampsIn } from './stunts';
import { BANK_DOOR } from '../bank/geometry';
import { bankDoorOf, EPHUE_BANK } from '../bank/sites';
import { CASINO_DOOR } from '../casino/geometry';
import { FUEL_SITES } from '../fuel';
import { DIVE_TOWER } from '../dive';
import { FISHMONGER } from './fish-stall';
import { CAVE_NAME, CAVE_SITE } from '../sea-caves';
import { ARCH_CENTRE } from '../sea-arches';
import { DEBRIS_SITE } from '../debris-field';
import { VENT_SITE } from '../vents';
import { REEF } from '../reef';
import { routesIn } from './races';
import { DEEP_WRECK_SITE } from '../water';
import type { BlockLayout, Land } from './block';
import { RENTAL_DESK } from './city';
import { GUN_STORE_BUILDING, GUN_STORE_NAME } from '../gun-store';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_SPUR_X, ISLA_LARGA } from './isla-larga';
import { CAYO_PILAR_NAME, PILAR_MIDDLE, PILAR_ST_SOUTH } from './cayo-pilar';
import { landingLand, TURTLE_ROCKS } from './cays';
import { NATURAL_ISLES, NORTH_POINT } from './north-point';
import { pierMapPoint } from './north-point-works';
import { TURTLE_BATTERY } from './turtle-battery';
import { GLADE_DOCK, GLADE_MOUND_LAND, GUMBO_LIMBO } from './glades';
import { CAMP_SHACK } from './glades-camp';
import { BOARDWALK, boardwalkPoints, STATION, TOWER } from './glades-station';
import { GLADE_CREEKS, GLADE_ENTRY } from './glades-data';
import { FORT_CENTRE, FORT_MOAT, FORT_NAME } from './fort-boomer';
import { buildRoadGraph, type RoadGraph, type RoadLink } from './route';
import { BRICKELL, BRICKELL_KEY, DOWNTOWN_MIAMI, MIAMI_BEACH } from './miami/lands';
import { FISHER_ISLAND_LAND, landCentroid, MIAMI_SPOTS, PORT_MIAMI_LAND, VENETIANS_LAND } from './miami/map-points';

/** How far apart a ramp's points are kept for the map's route graph (m): enough to follow its curve on screen. */
const LINK_STEP = 15;

/**
 * The map's route graph for a layout: its streets and highways, and the interchange's ramps as links between them,
 * so a waypoint across the high bridge or up to the airport routes the way a driver goes.
 */
export function mapRoadGraph(layout: BlockLayout): RoadGraph {
  const links: RoadLink[] = (layout.ramps ?? []).map(({ viaduct: v }) => {
    const points = [v.points[0]!];
    for (const p of v.points) if (Math.hypot(p.x - points[points.length - 1]!.x, p.z - points[points.length - 1]!.z) >= LINK_STEP) points.push(p);
    const last = v.points[v.points.length - 1]!;
    if (points[points.length - 1] !== last) points.push(last);
    return { points: points.map((p) => ({ x: p.x, z: p.z })) };
  });
  return buildRoadGraph([...layout.roads, ...(layout.highways ?? [])], links);
}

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
  Stunt: 'stunt',
  Airport: 'airport',
  Town: 'town',
  Ship: 'ship',
  Guns: 'guns',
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

  building('bank', PoiKind.Bank, 'Bank', BANK_DOOR);
  building(EPHUE_BANK.buildingId, PoiKind.Bank, EPHUE_BANK.name, bankDoorOf(EPHUE_BANK));
  building('casino', PoiKind.Casino, 'Casino', CASINO_DOOR);
  // The gun store (gun-store.ts), at its shop's front door on the street side.
  const guns = buildings.find((q) => q.id === GUN_STORE_BUILDING);
  if (guns) out.push({ id: 'gun-store', kind: PoiKind.Guns, name: GUN_STORE_NAME, note: 'guns, ammo and body armor', x: guns.x, z: guns.z - guns.d / 2 });
  building('estate-palazzo-mare', PoiKind.Estate, 'Palazzo Mare');
  building('estate-casa-luma', PoiKind.Estate, 'Casa Luma');
  // Lantern Park and its Sunset Overlook, where the layout has the overlook's terrace.
  const overlook = land(OVERLOOK.name);
  if (overlook) {
    out.push({ id: 'lantern-park', kind: PoiKind.Park, name: 'Lantern Park', x: PARK_CENTRE.x, z: PARK_CENTRE.z });
    out.push({ id: 'sunset-overlook', kind: PoiKind.Park, name: 'Sunset Overlook', x: (overlook.west + overlook.east) / 2, z: (overlook.north + overlook.south) / 2 });
  }
  // Stunt ramps, wherever the layout has them (the base's airfield).
  for (const r of rampsIn(layout.lands)) out.push({ id: `stunt-${r.id}`, kind: PoiKind.Stunt, name: r.name, note: 'stunt jump', x: r.x + r.dx * RAMP_LENGTH, z: r.z + r.dz * RAMP_LENGTH });
  // Only in the military rooms' layout: the base, marked at its gate.
  const island = land('Military island');
  if (island) out.push({ id: 'military-base', kind: PoiKind.Base, name: 'Naval Air Station', note: 'restricted', x: island.east - 4, z: (island.north + island.south) / 2 });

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
  // Where each checkpoint race starts, for the routes this layout has (the sky race only with the base).
  for (const r of routesIn(lands)) {
    const at = r.waypoints[0]!;
    out.push({ id: `race-${r.id}`, kind: PoiKind.Race, name: `${r.name} start`, note: r.class === 'car' ? 'checkpoint race, any car' : r.class === 'boat' ? 'checkpoint race, any boat' : 'checkpoint race, any aircraft', x: at.x, z: at.z, ...(r.class === 'boat' ? { sea: true } : {}) });
  }

  // Skydiving ring courses (skydive/rules.ts): marked where the jump starts. The first two need the mainland, the third
  // the long avenue out over Lantern Bridge.
  const mainland = land('Brickell mainland');
  for (const c of SKYDIVE_COURSES) {
    if (c.id === 3 ? !land('Lantern Bridge') : !mainland) continue;
    out.push({ id: `skydive-${c.id}`, kind: PoiKind.Dive, name: c.name, note: c.note, x: c.start.x, z: c.start.z });
  }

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
    // The fishmonger's stall at the jetty head's west end (fish-market.ts): where speared fish are sold.
    if (land('East Quay jetty head')) out.push({ id: 'fish-market', kind: PoiKind.Jetty, name: 'Fish market', note: 'sell your catch', x: FISHMONGER.x, z: FISHMONGER.z + 1.2 });
    out.push({ id: 'rental-dock', kind: PoiKind.Rental, name: 'Dive & boat rentals', note: 'jet skis, scuba gear', x: RENTAL_DESK.x, z: RENTAL_DESK.z });
  }
  // The freighter wreck on the deep floor offshore (shipwreck.ts): a scuba dive, with a cache hidden inside.
  // The Arches (sea-arches.ts): a rock spur off the west wall with a swim-through tunnel, a chimney and a stone arch.
  if (lands.length) out.push({ id: 'arches', kind: PoiKind.Reef, name: 'The Arches', note: 'swim-through tunnel, 12-41 m down', x: ARCH_CENTRE.x, z: ARCH_CENTRE.z, sea: true });
  // The debris field (debris-field.ts): a sunken plane on the plateau's edge and containers spilled down the wall.
  if (lands.length) out.push({ id: 'debris-field', kind: PoiKind.Reef, name: 'Plane & containers', note: 'sunken plane at 9 m, containers down to 41 m', x: DEBRIS_SITE.x, z: DEBRIS_SITE.z, sea: true });
  // The bubble vents (vents.ts): gas seeps and mineral chimneys on the deep floor northeast of the shipwreck.
  if (lands.length) out.push({ id: 'bubble-vents', kind: PoiKind.Reef, name: 'Bubble vents', note: '45 m down: gas seeps, bubble streams', x: VENT_SITE.x, z: VENT_SITE.z, sea: true });
  // Blackwater Caves (sea-caves.ts): tunnels into the north wall, air pockets, a stash at the back.
  if (lands.length) out.push({ id: 'caves', kind: PoiKind.Reef, name: CAVE_NAME, note: 'cave mouth 19 m down: bring air, stash at the back', x: CAVE_SITE.x, z: CAVE_SITE.z, sea: true });
  if (lands.length) out.push({ id: 'shipwreck', kind: PoiKind.Reef, name: 'Shipwreck', note: '43 m down: scuba, treasure inside', x: DEEP_WRECK_SITE.x, z: DEEP_WRECK_SITE.z, sea: true });
  // The crossing: the airport over its drawbridge, and Isla Larga across the high bridge.
  // The destroyer's anchorage (warship.ts): Free Roam rooms keep her there, and she comes back there when left.
  if (lands.length) out.push({ id: 'destroyer', kind: PoiKind.Ship, name: 'Destroyer', note: 'Free Roam: swim out and climb aboard; her helipad takes a helicopter', x: DESTROYER_ANCHORAGE.x, z: DESTROYER_ANCHORAGE.z, sea: true });
  if (lands.some((l) => l.name === AIRPORT_ISLAND.name)) out.push({ id: 'airport', kind: PoiKind.Airport, name: 'Airport', note: 'Exit 1 to Cayo Pilar, then the drawbridge; or the Mudshark Tunnel from street 61', x: AIRPORT_SPUR_X, z: AIRPORT_APRON_Z - 14 });
  // The airport's private side (private-aviation.ts): the jet centre south of the runway, where the private jets park.
  if (lands.some((l) => l.name === AIRPORT_ISLAND.name)) out.push({ id: 'jet-center', kind: PoiKind.Airport, name: JET_CENTER.name, note: 'private jets, south of the runway', x: (JET_CENTER.west + JET_CENTER.east) / 2, z: (JET_CENTER.north + JET_CENTER.south) / 2 });
  // Fort Boomer on Cayo Pilar's north-west headland (fort-boomer.ts), up avenue 500 from the far north street.
  if (lands.some((l) => l.basin === FORT_MOAT)) out.push({ id: 'fort-boomer', kind: PoiKind.Park, name: FORT_NAME, note: 'historic fort on Cayo Pilar', x: FORT_CENTRE.x, z: FORT_CENTRE.z });
  if (lands.some((l) => l.name === CAYO_PILAR_NAME)) out.push({ id: 'cayo-pilar', kind: PoiKind.Town, name: CAYO_PILAR_NAME, note: 'Exit 1 off the highway', x: PILAR_MIDDLE, z: PILAR_ST_SOUTH });
  if (lands.some((l) => l.name === ISLA_LARGA.name)) out.push({ id: 'isla-larga', kind: PoiKind.Town, name: 'Isla Larga', note: 'across the high bridge', x: (ISLA_LARGA.west + ISLA_LARGA.east) / 2, z: (ISLA_LARGA.north + ISLA_LARGA.south) / 2 });
  // The tropical keys north of the highway (cays.ts) and North Point (north-point.ts): each one, its boat landing and
  // what's there.
  for (const c of NATURAL_ISLES) {
    if (!land(c.name)) continue;
    for (const s of c.sights) out.push({ id: s.id, kind: s.sea ? PoiKind.Reef : PoiKind.Park, name: s.name, note: s.note, x: s.x, z: s.z, ...(s.sea ? { sea: true } : {}) });
    // Turtle Rocks' coastal battery (turtle-battery.ts): a place to visit (the Base pin is the military island's), drawn
    // with the base's badge (client map-math.ts BY_ID).
    if (c === TURTLE_ROCKS) out.push({ id: 'turtle-battery', kind: PoiKind.Park, name: 'Turtle Rocks Battery', note: 'old coastal gun battery over the channel', x: TURTLE_BATTERY.x, z: TURTLE_BATTERY.z });
    // North Point's fishing pier (north-point-works.ts): its T-head out over the surf.
    if (c === NORTH_POINT) {
      const head = pierMapPoint();
      out.push({ id: 'north-point-pier', kind: PoiKind.Jetty, name: 'North Point Pier', note: 'fishing pier: cast a rod off the T-head', x: head.x, z: head.z, sea: true });
    }
    const j = landingLand(c);
    out.push({ id: `${c.id}-landing`, kind: PoiKind.Jetty, name: c.landing.name, note: 'moor a boat here', x: j.west + 3, z: (j.north + j.south) / 2 });
  }
  // Sawgrass Island north of the keys (glades.ts): the swamp, the way in by boat, the creeks and the big hammock.
  if (lands.includes(GLADE_MOUND_LAND)) {
    out.push({ id: 'sawgrass-island', kind: PoiKind.Park, name: 'Sawgrass Island', note: 'Everglades swamp: sawgrass, mangrove creeks, cypress domes', x: 1560, z: -1820, sea: true });
    out.push({ id: 'sawgrass-entry', kind: PoiKind.Jetty, name: 'Entry channel', note: 'follow it by boat to the station basin', x: GLADE_ENTRY.points[0]!, z: GLADE_ENTRY.points[1]!, sea: true });
    for (const c of GLADE_CREEKS) {
      const name = c.id === 'mangrove-tunnel' ? 'Mangrove tunnel' : `${c.id.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ')} mouth`;
      out.push({ id: `sawgrass-${c.id}`, kind: PoiKind.Reef, name, note: c.id === 'mangrove-tunnel' ? 'jet skis and swimmers only' : 'a way through the mangroves', x: c.points[0]!, z: c.points[1]!, sea: true });
    }
    out.push({ id: 'sawgrass-station', kind: PoiKind.Park, name: 'Ranger Station', note: 'on the shell mound, its dock at the channel\'s head', x: STATION.x, z: STATION.z });
    if (lands.includes(GLADE_DOCK)) out.push({ id: 'sawgrass-dock', kind: PoiKind.Jetty, name: 'Ranger Station dock', note: 'moor a boat here', x: (GLADE_DOCK.west + GLADE_DOCK.east) / 2, z: GLADE_DOCK.south - 2 });
    const [bx, bz] = boardwalkPoints()[1]!;
    out.push({ id: 'sawgrass-boardwalk', kind: PoiKind.Park, name: 'Sawgrass Boardwalk', note: `a ${Math.round(BOARDWALK.width * 10) / 10} m timber walk out over the prairie`, x: bx, z: bz, sea: true });
    out.push({ id: 'sawgrass-tower', kind: PoiKind.Park, name: 'Observation tower', note: 'climb it for the view over the swamp', x: TOWER.x, z: TOWER.z, sea: true });
    out.push({ id: 'gumbo-limbo', kind: PoiKind.Park, name: GUMBO_LIMBO.name, note: 'the big tree island in the marsh', x: GUMBO_LIMBO.x, z: GUMBO_LIMBO.z });
    out.push({ id: 'smuggler-camp', kind: PoiKind.Bank, name: "Smuggler's camp", note: 'a stash in the shack; the buyer waits at its dock for the swamp drops', x: CAMP_SHACK.x, z: CAMP_SHACK.z });
  }
  // Real Miami at 1:1 (docs/MIAMI-ISLAND.md, MI3), south of the map: its districts, parks and islands, where the layout has
  // their land. Real public names only.
  const S = MIAMI_SPOTS;
  if (lands.includes(MIAMI_BEACH)) {
    out.push({ id: 'miami-south-beach', kind: PoiKind.Town, name: 'South Beach', note: 'Miami Beach: Art Deco hotels, the beach', ...S.southBeach });
    out.push({ id: 'miami-ocean-drive', kind: PoiKind.Town, name: 'Ocean Drive', note: 'the Deco hotels along Lummus Park', ...S.oceanDrive });
    out.push({ id: 'miami-lummus-park', kind: PoiKind.Park, name: 'Lummus Park', note: 'the lawn and palms between Ocean Drive and the beach', ...S.lummusPark });
  }
  if (lands.includes(DOWNTOWN_MIAMI)) {
    out.push({ id: 'miami-downtown', kind: PoiKind.Town, name: 'Downtown Miami', ...S.downtown });
    out.push({ id: 'miami-bayfront-park', kind: PoiKind.Park, name: 'Bayfront Park', note: 'on Biscayne Bay', ...S.bayfrontPark });
    out.push({ id: 'miami-river', kind: PoiKind.Jetty, name: 'Miami River', note: 'the Riverwalk at its mouth', ...S.miamiRiver });
  }
  if (lands.includes(BRICKELL)) out.push({ id: 'miami-brickell', kind: PoiKind.Town, name: 'Brickell', note: 'the financial district\'s towers', ...S.brickell });
  if (lands.includes(BRICKELL_KEY)) out.push({ id: 'miami-brickell-key', kind: PoiKind.Town, name: 'Brickell Key', ...landCentroid(BRICKELL_KEY) });
  const watson = land('Watson Island');
  if (watson) out.push({ id: 'miami-watson-island', kind: PoiKind.Town, name: 'Watson Island', ...S.watsonIsland });
  const dodge = land(PORT_MIAMI_LAND);
  if (dodge) out.push({ id: 'miami-port', kind: PoiKind.Ship, name: 'PortMiami', note: 'the cruise port on Dodge Island', ...landCentroid(dodge) });
  const fisher = land(FISHER_ISLAND_LAND);
  if (fisher) out.push({ id: 'miami-fisher-island', kind: PoiKind.Town, name: 'Fisher Island', ...landCentroid(fisher) });
  const venetian = land(VENETIANS_LAND);
  if (venetian) out.push({ id: 'miami-venetian-islands', kind: PoiKind.Town, name: 'Venetian Islands', note: 'six islands on the causeway to Miami Beach', ...landCentroid(venetian) });
  return out;
}
