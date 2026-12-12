import { inBay } from '../water';
import { PLACE_TEXT } from '../net/session-codec';
import { yawTowards } from '../heli';
import type { BlockLayout } from './block';
import { BASE_SPAWN } from './military';
import { mapPois } from './map';
import { fromFirstMiamiFrame, miamiToWorld as mi } from './miami/frame';
import { MIAMI_SPOTS } from './miami/map-points';
import { MIAMI_TEST_LOOK, MIAMI_TEST_SPOT } from './miami/test-block';
import { AIRBOAT_BERTHS } from './city';
import { GLADE_DOCK } from './glades';
import { boardwalkLegs, BOARDWALK_SPANS, STATION } from './glades-station';
import { CAMP_SHACK } from './glades-camp';
import { MANGROVE_OVERLOOK } from './mangrove-key';
import { HUMPBACK_ROUTE } from '../whales';
import { STRIP_BOARDWALK } from './strip-works';
import { AIRLINER_SPOT } from './airport';
import { AIRLINE_HANGAR, AIRPORT_HANGARS } from './airport-hangars';
import { AIRPORT_TOWER } from './airport-tower';
import { TERMINAL, TERMINAL_ENTRANCE_Z } from './airport-terminal';
import { AIRPORT_APRON_Z, AIRPORT_UNDERPASS_EAST } from './isla-larga';
import { PILAR_MIDDLE, PILAR_ST_SOUTH } from './cayo-pilar';
import { PROTEST_CENTRE } from './ephue-protest';
import { FORT_CENTRE, FORT_ROAD_END_Z } from './fort-boomer';
import { FORT_GUNS, fortGunStand } from './fort-guns';
import { TUNNEL_SHORE_END, TUNNEL_SHORE_Z } from './mudshark-tunnel';
import { AIRPORT_BUSES } from './airport-car-park';
import { AIRPORT_BAGGAGE_TRUCKS } from './airport-ground-vehicles';
import { ATLANTIC_AVE_X, STRIP_STREETS, STRIP_X } from './the-strip';

/**
 * Place links (`?at=<place>`): a URL that quick-joins free roam and starts a fresh character at a named place, facing
 * what's worth seeing there, so every report of a new feature can carry a link that drops the reader right at it.
 * `?at=x,z` and `?at=x,z,yaw` start at any spot instead. The server resolves and checks every one (game-server.ts
 * `place`, room.ts `startAt`); the client only reads the yaw back to point its camera, and lists the places for
 * `?at=list`. Pure data and pure functions.
 *
 * A place is either a showcase spot (its own x/z) or a map pin (map.ts mapPois) stood `from` metres off, so it
 * follows the world when the pin moves. Either way the player faces `look` (default: the pin itself).
 * A place with a road beside it can also get a parked supercar: add its id to SUPERCAR_SPOT_PLACES (supercar-spots.ts).
 */
export interface PlaceSpec {
  id: string;
  name: string;
  /** A map pin's id (mapPois): the place is that pin, offset by `from`. */
  poi?: string;
  /** Offset from the pin (m). */
  from?: readonly [number, number];
  /** A showcase spot's own position. */
  x?: number;
  z?: number;
  /** What the player faces (default: the pin, for a pin's place). */
  look?: { readonly x: number; readonly z: number };
  /** A fixed heading instead of `look` (radians, the player's yaw). */
  yaw?: number;
  /** Starts swimming at the surface: a dive spot or open water. */
  sea?: boolean;
}

/** Where a place link starts a player: on foot at (x, z) facing `yaw` (swimming when `sea`). */
export interface PlaceStart {
  x: number;
  z: number;
  yaw: number;
  sea: boolean;
  /** The place's id, or '' for coordinates. */
  id: string;
}


const leg = boardwalkLegs()[BOARDWALK_SPANS[0]!.leg]!;
const span = BOARDWALK_SPANS[0]!.along;

/** Every place a link can name, in the order `?at=list` shows them. */
export const PLACES: readonly PlaceSpec[] = [
  // Sawgrass Island (glades*.ts).
  { id: 'sawgrass', name: 'Sawgrass Island: Ranger Station mound', x: 1806, z: -1066, look: STATION },
  // On the ranger station dock, a few steps back from the west airboat's berth so the camera has her in view.
  { id: 'airboat', name: 'Sawgrass Island: airboat berth at the ranger dock', x: GLADE_DOCK.east - 1, z: AIRBOAT_BERTHS[0]!.z - 6, look: AIRBOAT_BERTHS[0]! },
  // Partway up the raised span's first ramp, looking along it up and over the airboats' way.
  { id: 'boardwalk', name: 'Sawgrass Island: boardwalk span over the airboat way', x: leg.ax + leg.dx * (span - 26), z: leg.az + leg.dz * (span - 26), look: { x: leg.ax + leg.dx * (span + 8), z: leg.az + leg.dz * (span + 8) } },
  { id: 'hammock', name: 'Gumbo Limbo Hammock', x: 1290, z: -1722, look: { x: 1300, z: -1750 } },
  { id: 'camp', name: "Smuggler's camp", x: 1334, z: -1756, look: CAMP_SHACK },
  // Mangrove Key's overlook, over the east creek where its alligators float and bask (mangrove-gators.ts).
  { id: 'gators', name: 'Mangrove Key: gator creek from the overlook', x: (MANGROVE_OVERLOOK.west + MANGROVE_OVERLOOK.east) / 2, z: (MANGROVE_OVERLOOK.north + MANGROVE_OVERLOOK.south) / 2, look: { x: 1809, z: -370 } },
  // The tropical keys (cays.ts) and North Point (north-point.ts).
  { id: 'palm-cay', name: 'Palm Cay', poi: 'palm-cay' },
  { id: 'mangrove-key', name: 'Mangrove Key', poi: 'mangrove-key' },
  { id: 'turtle-rocks', name: 'Turtle Rocks and its battery', poi: 'turtle-battery', from: [-30, 2] },
  // North Point's fishing pier, from over its beach end, looking out along it to the T-head over the surf.
  { id: 'north-point', name: 'North Point (Isla Larga barrier island) and its pier', poi: 'north-point-pier', from: [-200, 0] },
  // The Strip (the-strip.ts): on its boardwalk off Hotel Arenal, looking north up the beach past the towers.
  { id: 'the-strip', name: 'The Strip (Isla Larga): boardwalk and beach towers', x: STRIP_BOARDWALK.x, z: -1560, look: { x: STRIP_X.dune - 20, z: -1760 } },
  // A Strip crossroads: on the corner of Atlantic Avenue and a cross street, looking up the avenue where traffic runs.
  { id: 'strip-avenue', name: 'The Strip (Isla Larga): Atlantic Avenue crossroads', x: ATLANTIC_AVE_X - 8, z: STRIP_STREETS[3]! + 8, look: { x: ATLANTIC_AVE_X, z: STRIP_STREETS[3]! - 60 } },
  // The city.
  // The mainland seawall, where the bay gulls perch and wheel (shared/birds.ts FLOCKS[0]); look out at the parapet.
  { id: 'gulls', name: 'Seagulls on the mainland seawall', x: 27, z: -57.4, look: { x: 26, z: -60.25 } },
  // The mainland's west shore, looking across the bay at the Westshore downtown skyline (client skyline.ts); add &time=22 for night.
  { id: 'skyline', name: 'Westshore skyline across the bay', x: -150, z: 50, look: { x: -900, z: -120 } },
  // The airport island (the brother's buildings, airport-*.ts; private-aviation.ts).
  { id: 'airport-terminal', name: 'Airport: terminal entrance on the spur road', x: TERMINAL.east + 14, z: TERMINAL_ENTRANCE_Z + 6, look: { x: TERMINAL.east, z: TERMINAL_ENTRANCE_Z } },
  { id: 'airport-hangars', name: 'Airport: the airline hangars from the apron', x: AIRPORT_HANGARS[1]!.x + 50, z: AIRPORT_APRON_Z + 18, look: { x: AIRPORT_HANGARS[1]!.x, z: AIRLINE_HANGAR.south } },
  { id: 'airport-buses', name: 'Airport: the shuttle buses in the car park', x: AIRPORT_BUSES[0]!.x + 4, z: AIRPORT_BUSES[0]!.z + 9, look: AIRPORT_BUSES[0]! },
  { id: 'baggage-trucks', name: 'Airport: the baggage trucks at the gate', x: AIRPORT_BAGGAGE_TRUCKS[0]!.x - 6, z: AIRPORT_BAGGAGE_TRUCKS[0]!.z + 9, look: AIRPORT_BAGGAGE_TRUCKS[0]! },
  { id: 'cayo-pilar', name: 'Cayo Pilar: the middle avenue under the highway', x: PILAR_MIDDLE + 6, z: PILAR_ST_SOUTH - 20, look: { x: PILAR_MIDDLE, z: -9 } },
  { id: 'pilar-camp', name: 'Cayo Pilar: the camp under the highway', x: 490, z: -36, look: { x: 500, z: -12 } },
  { id: 'ephue-bank', name: 'Cayo Pilar: Ephue Bank and the protest outside it', x: PROTEST_CENTRE.x + 16, z: PROTEST_CENTRE.z + 6, look: { x: PROTEST_CENTRE.x - 4, z: PROTEST_CENTRE.z } },
  { id: 'pilar-march', name: "Cayo Pilar: the tenants' march round the 715-790 block", x: 796, z: 21, look: { x: 762, z: 30 } },
  { id: 'fort-boomer', name: 'Fort Boomer: the gate, across the moat from the end of avenue 500', x: FORT_CENTRE.x + 7, z: FORT_ROAD_END_Z + 12, look: { x: FORT_CENTRE.x, z: FORT_CENTRE.z } },
  { id: 'fort-cannon', name: 'Fort Boomer: behind a cannon on the gun deck (Use to man it)', x: fortGunStand(FORT_GUNS[0]!).x, z: fortGunStand(FORT_GUNS[0]!).z, look: { x: FORT_GUNS[0]!.x, z: FORT_GUNS[0]!.z } },
  { id: 'pilar-diamond', name: 'Cayo Pilar: the diamond\'s south ramp street', x: PILAR_MIDDLE - 60, z: 40, look: { x: PILAR_MIDDLE - 200, z: 8 } },
  { id: 'airport-tower', name: 'Airport: control tower door', x: AIRPORT_TOWER.x + AIRPORT_TOWER.baseDoorX, z: AIRPORT_TOWER.z + AIRPORT_TOWER.baseZ + 5, look: AIRPORT_TOWER },
  { id: 'hangar-ladder', name: 'Airport: ladder up a hangar onto its roof (walk into it)', x: AIRPORT_HANGARS[0]!.x + AIRLINE_HANGAR.width / 2 + 1.2, z: AIRLINE_HANGAR.south - 3, yaw: -Math.PI / 2 },
  { id: 'jet-center', name: 'Airport: Bayside Jet Center', poi: 'jet-center', from: [0, 34], look: { x: AIRLINER_SPOT.x + 40, z: AIRLINER_SPOT.z } },
  // The Mudshark Tunnel (mudshark-tunnel.ts): its mainland mouth off street 61, its airport cut, and the apron underpass.
  { id: 'mudshark', name: 'Mudshark Tunnel: mainland mouth on street 61', x: 30, z: 68, look: { x: 120, z: 61 } },
  { id: 'mudshark-airport', name: 'Mudshark Tunnel: airport cut on the south shore', x: TUNNEL_SHORE_END + 20, z: TUNNEL_SHORE_Z - 8, look: { x: TUNNEL_SHORE_END - 60, z: TUNNEL_SHORE_Z } },
  { id: 'apron-underpass', name: 'Airport: apron road underpass', x: AIRPORT_UNDERPASS_EAST + 14, z: AIRPORT_APRON_Z + 8, look: { x: AIRPORT_UNDERPASS_EAST - 60, z: AIRPORT_APRON_Z } },
  { id: 'palazzo', name: 'Palazzo Mare', poi: 'estate-palazzo-mare', from: [0, 26] },
  { id: 'casa-luma', name: 'Casa Luma', poi: 'estate-casa-luma', from: [31, 6] },
  { id: 'casino', name: 'Casino', poi: 'casino', from: [15, 0] },
  { id: 'bank', name: 'Bank', poi: 'bank', from: [12, 0] },
  { id: 'marina', name: 'East Quay Marina', poi: 'marina', from: [-1, 4], look: { x: 89, z: -451 } },
  { id: 'military', name: 'Naval Air Station (same as ?military)', x: BASE_SPAWN.x, z: BASE_SPAWN.z, yaw: BASE_SPAWN.yaw },
  // Real Miami at 1:1, north of the map (docs/MIAMI-ISLAND.md; every spot in packet-local metres, placed by the frame's
  // miamiToWorld): on Miami Beach's sand by Ocean Drive and 5th, looking
  // north up the beach (on the sand east of the hotels: the MI3 blockout's buildings stand where MI1's slab was bare).
  { id: 'miami', name: 'Miami (South Beach, Ocean Drive and 5th)', ...mi(185, 40), look: mi(200, -400) },
  // MI3's true-scale blockout (every building as plain massing at its real height; docs/MIAMI-ISLAND.md phase MI3).
  // Ocean Drive at 8th Street, on the Lummus Park side, looking north up the drive past the hotels.
  { id: 'ocean-drive', name: 'Miami: Ocean Drive at 8th Street', ...MIAMI_SPOTS.oceanDrive, look: mi(103, -500) },
  // Lummus Park's lawn between Ocean Drive and the beach, facing the hotels across the drive (the lawn in front).
  { id: 'lummus-park', name: 'Miami: Lummus Park lawn', ...MIAMI_SPOTS.lummusPark, look: mi(40, -555) },
  // Washington Avenue and 5th Street, looking north up the avenue.
  { id: 'south-beach', name: 'Miami: South Beach, Washington Avenue and 5th', ...MIAMI_SPOTS.southBeach, look: mi(-200, -150) },
  // Washington Avenue at Española Way, on the avenue's east side, looking north up its shops and bars (#1342's
  // businesses; their signs come with #1356).
  { id: 'washington-ave', name: 'Miami: Washington Avenue at Española Way', ...mi(20, -1345), look: mi(10, -1650) },
  // The Riverwalk on the Miami River's south (Brickell) bank by its mouth, at the wall, looking upriver along the
  // water with Downtown's towers on the right bank and Brickell's on the left.
  // MI2's lazy-destruction test block (world/miami/test-block.ts), on Flamingo Park's grass west of it, facing it. The
  // block itself stands only on a local server and client run with MIAMI_TEST_BLOCK=1 and VITE_MIAMI_TEST_BLOCK=1;
  // elsewhere this is open park ground.
  { id: 'miami-test-block', name: 'Miami: lazy destruction test block, Flamingo Park (local test only)', ...MIAMI_TEST_SPOT, look: MIAMI_TEST_LOOK },
  { id: 'miami-river', name: 'Miami: Riverwalk at the Miami River mouth', ...MIAMI_SPOTS.miamiRiver, look: mi(-6000, 510) },
  // Brickell Key's west side, facing Brickell's towers across the water.
  { id: 'brickell-key', name: 'Miami: Brickell Key, facing Brickell', ...mi(-5478, 811), look: mi(-5850, 830) },
  // Brickell Avenue at SE 8th Street, looking north up the avenue towards the river.
  { id: 'brickell-ave', name: 'Miami: Brickell Avenue at SE 8th Street', ...MIAMI_SPOTS.brickell, look: mi(-5892, 800) },
  // Brickell Key's south-west seawall (its open south end), looking west across the water at Brickell's bayfront
  // towers (Panorama ahead, the Four Seasons to the left).
  { id: 'bay-skyline', name: 'Miami: the Brickell skyline across the water from Brickell Key', ...mi(-5346, 1143), look: mi(-5830, 1230) },
  // Out on Biscayne Bay south-east of Brickell Key, looking north-west at Brickell Key, Brickell and Downtown.
  { id: 'bay', name: 'Miami: Biscayne Bay, the skyline from the water', ...mi(-4950, 1550), look: mi(-5750, 900), sea: true },
  // Miami's crossings (MI4, world/miami/crossings.ts; spots from assets/miami/crossings.json). Each starts on a low deck
  // or the road on land at a span's foot, looking up to it: place-links.test keeps starts under 8 m.
  { id: 'macarthur', name: 'Miami: MacArthur Causeway, at the foot of its west bridge looking up to the crest', ...mi(-4569, -1319), look: mi(-4946, -1356) },
  { id: 'venetian', name: 'Miami: Venetian Causeway, its west bridge', ...mi(-5077, -1643), look: mi(-4100, -1700) },
  { id: 'brickell-bridge', name: 'Miami: Brickell Avenue Bridge over the river, from its south end', ...mi(-5820, 701), look: mi(-5817, 564) },
  { id: 'rickenbacker', name: 'Miami: Rickenbacker Causeway, at the foot of the William Powell Bridge', ...mi(-5869, 3178), look: mi(-5279, 3164) },
  // Real Miami's destructible buildings (F6 #1574, docs/DESTRUCTION.md "Miami's polygon buildings"): each 22 m out in
  // the open, facing a wall to blow open (the screenshots' buildings; BLAST_AT and TOPPLE_AT set them off locally).
  // A Brickell low-rise of two storeys standing turned 21 degrees to the axes (bk-w255188229), facing its 30 m side.
  { id: 'miami-blast-lowrise', name: 'Miami: a turned two-storey low-rise in Brickell to blow open', ...mi(-6204.6, 1776.2), look: mi(-6225.1, 1768.3) },
  // A South Pointe low-rise with diagonal walls (sp-w433295688), facing its 14 m diagonal wall.
  { id: 'miami-blast-diagonal', name: 'Miami: a South Pointe low-rise with diagonal walls to blow open', ...mi(-190.9, 434.4), look: mi(-209.7, 445.9) },
  // A 20 m South Beach mid-rise (sb-w828252891), facing its 40 m west front.
  { id: 'miami-blast-midrise', name: 'Miami: a South Beach mid-rise to blow open', ...mi(-193.1, -166.5), look: mi(-215.1, -165.6) },
  // The 30 m Brickell tower the topple and storey-drop screenshots bring down (bk-w294683622), from 45 m off its long side.
  { id: 'miami-blast-tower', name: 'Miami: a 30 m Brickell tower to topple', ...mi(-6871.5, 1640.4), look: mi(-6907.5, 1667.4) },
  // Out on the water.
  { id: 'shipwreck', name: 'Shipwreck dive (43 m down)', poi: 'shipwreck', sea: true },
  { id: 'whales', name: 'Humpback whales', x: HUMPBACK_ROUTE.x + HUMPBACK_ROUTE.rx + 15, z: HUMPBACK_ROUTE.z, look: HUMPBACK_ROUTE, sea: true },
];

/** A named place's start in `layout`, or null when there's no such place or the layout lacks it. */
export function placeStart(layout: BlockLayout, id: string, pois = mapPois(layout)): PlaceStart | null {
  const spec = PLACES.find((p) => p.id === id);
  if (!spec) return null;
  let x = spec.x;
  let z = spec.z;
  let look = spec.look;
  if (spec.poi) {
    const pin = pois.find((p) => p.id === spec.poi);
    if (!pin) return null;
    x = pin.x + (spec.from?.[0] ?? 0);
    z = pin.z + (spec.from?.[1] ?? 0);
    look ??= pin;
  }
  if (x === undefined || z === undefined) return null;
  const yaw = spec.yaw ?? (look && Math.hypot(look.x - x, look.z - z) > 0.01 ? yawTowards(x, z, look.x, look.z) : 0);
  return { x, z, yaw, sea: spec.sea === true, id };
}

/** How far inside the sea's walls (m) a coordinate start must be. */
const EDGE = 4;

/**
 * Reads an `?at=` value: a place id, or `x,z` / `x,z,yaw` (metres, radians). Null for anything else, an unknown
 * place, or a spot outside the playable world (past the sea's walls, or in the pocket rooms' fenced zone, which holds
 * the sealed interiors). Whether the spot is clear to stand on is the server's physics question (room.ts startAt).
 */
export function resolvePlace(layout: BlockLayout, text: string): PlaceStart | null {
  if (!PLACE_TEXT.test(text) || text === '') return null;
  if (/^[a-z]/.test(text)) return placeStart(layout, text);
  const parts = text.split(',');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => (/^-?\d+(\.\d+)?$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [x0, z0, yaw = 0] = nums as [number, number, number?];
  // A spot outside the world may be a link written before Miami moved north of the map (2026-12-11): hundreds of
  // tickets and PRs hold `?at=x,z` in that first frame, and nothing else lies where it stood.
  const moved = inBay(x0, z0, EDGE) ? null : fromFirstMiamiFrame(x0, z0);
  const x = moved ? moved.x : x0;
  const z = moved ? moved.z : z0;
  if (!inBay(x, z, EDGE)) return null;
  return { x, z, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), sea: false, id: '' };
}
