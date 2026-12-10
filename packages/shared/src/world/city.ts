import { clearOfLuceroDoor, LUCERO_CARS } from './club-lucero';
import { CAFE } from './lantern-cafe';
import { AIRBOAT, boatSpec, JET_SKI, SUB, VehicleModel } from '../boat';
import { CROSSING_LANDS, CROSSING_ROADS, ISLA_BUILDINGS } from './isla-larga';
import { CAY_LANDINGS, CAY_LANDS } from './cays';
import { GLADE_DOCK, GLADES_LANDS } from './glades';
import { NORTH_POINT_LANDING, NORTH_POINT_LANDS } from './north-point';
import { STRIP_BUILDINGS, STRIP_LANDS, STRIP_ROADS } from './the-strip';
import { AIRPORT_FORECOURT_ROADS, INTERCHANGE_RAMP_VIADUCTS, INTERCHANGE_RAMPS, HIGHWAY_ROAD, HIGHWAY_VIADUCTS, PILAR_RAMP_ROADS } from './airport-interchange';
import { PILAR_BUILDINGS } from './pilar-buildings';
import { CAYO_PILAR_LANDS, CAYO_PILAR_ROADS } from './cayo-pilar';
import { nearTunnelTaper, TUNNEL_BORES, TUNNEL_PORTAL_LANDS, TUNNEL_RAMPS } from './mudshark-tunnel';
import { EPHUE_BANK_FOOTPRINT } from '../bank/sites';
import { curbLamps, landBounds, type BlockLayout, type Footprint, type Land, type Mooring, type Pose, type Road } from './block';
import { MARE_DOCK } from '../estates/palazzo-mare';
import { PALMA_QUAY, RESORT_BUILDINGS } from './resort';
import { OVERLOOK } from './lantern-park';
import { MAINLAND, MAINLAND_BUILDINGS, MAINLAND_LAND, MAINLAND_ROADS, ROAD_WIDTH, SIDEWALK } from './mainland';

/**
 * The causeway and Harbor Key, from reference/map/world-map.json, joined to the mainland.
 *
 * The causeway is a 20 m deck (x -10..10) carrying avenue 0 north from the mainland's edge at z -60 to Harbor Key's
 * south shore at z -152. Its drawbridge stays down until the yacht that needs it exists.
 *
 * Harbor Key (x -61..38, z -280..-152) is a ring of waterfront streets (x -53 and 30, z -160 and -272) with avenue 0
 * up the middle and a cross street at z -216. Its sand beach runs along the east shore out to x 76. From the old
 * game: an Art Deco "South Beach" stretch on the avenue, four timber houses, the two Harbor Key Market halls, Pelican
 * Fuel on the north shore. The Beach Club, the courts and the skate park on the sand are shared/leisure's: open-air
 * venues with colliders of their own, not footprints.
 *
 * The Lantern Bridge (x -10..10, z -370..-280) carries avenue 0 on north from Harbor Key's north shore to Lantern
 * Point (x -70..67, z -499..-370), laid out as in the old game's lantern-point.js: a loop of avenues at x -49 and 49
 * and streets at z -484, -437 and -388 round the centre avenue. Its four blocks hold Palazzo Mare (limestone villa,
 * north-east), Casa Luma (a two-level glass, travertine and bronze house over an infinity pool, south-west), Caffè Lanterna
 * (south-east) and a walled garden (north-west), with the yacht club's service garage on the east quay. East Quay
 * is the island's east shore: a ramp out to the guest marina's spine and three finger piers, and south of them the
 * fixed jetty with its wider head: timber decks on piles (`piled`), walkable, with the water running under them.
 */
export const CAUSEWAY: Land = { name: 'Causeway', kind: 'bridge', west: -10, east: 10, north: -152, south: -60 };
export const HARBOR_KEY: Land = { name: 'Harbor Key', kind: 'land', west: -61, east: 38, north: -280, south: -152 };
export const HARBOR_BEACH: Land = { name: 'Harbor Key beach', kind: 'sand', west: 38, east: 76, north: -280, south: -152 };

export const HARBOR_STREETS_Z = [-272, -216, -160];
export const HARBOR_AVENUES_X = [-53, 30];

export const LANTERN_BRIDGE: Land = { name: 'Lantern Bridge', kind: 'bridge', west: -10, east: 10, north: -370, south: -280 };
/** The island in three strips: the main body, the narrower north lawn, and the landing where the bridge comes in. */
export const LANTERN_POINT: Land = { name: 'Lantern Point', kind: 'land', west: -70, east: 67, north: -492, south: -376 };
const LANTERN_NORTH: Land = { name: 'Lantern Point north lawn', kind: 'land', west: -46, east: 45, north: -499, south: -492 };
const LANTERN_LANDING: Land = { name: 'Lantern Point landing', kind: 'land', west: -34, east: 38, north: -376, south: -370 };
/** East Quay, off Lantern Point's east shore (x 67): the marina ramp, spine and fingers A to C, then the jetty and its head. */
export const EAST_QUAY: Land[] = [
  { name: 'East Quay ramp', kind: 'land', piled: true, west: 67, east: 70, north: -439, south: -435 },
  { name: 'East Quay spine', kind: 'land', piled: true, west: 70, east: 74, north: -468, south: -430 },
  ...(['A', 'B', 'C'] as const).map((id, i): Land => {
    const z = [-464, -451, -438][i]!;
    return { name: `East Quay finger ${id}`, kind: 'land', piled: true, west: 74, east: 89, north: z - 1.2, south: z + 1.2 };
  }),
  { name: 'East Quay jetty', kind: 'land', piled: true, west: 67, east: 85, north: -427.5, south: -424.5 },
  { name: 'East Quay jetty head', kind: 'land', piled: true, west: 85, east: 97.5, north: -428, south: -423 },
];
/** Palazzo Mare's private dock off the north lawn: a timber walk out from the gap in its balustrade to a T-head. */
export const MARE_DOCK_LANDS: Land[] = [
  { name: 'Palazzo Mare dock', kind: 'land', piled: true, west: MARE_DOCK.west, east: MARE_DOCK.east, north: MARE_DOCK.north, south: LANTERN_NORTH.north },
  { name: 'Palazzo Mare dock head', kind: 'land', piled: true, west: MARE_DOCK.headWest, east: MARE_DOCK.headEast, north: MARE_DOCK.headNorth, south: MARE_DOCK.north },
];
/**
 * Casa Luma's private dock off Lantern Point's west shore (x -70): a teak walk out to a T head, on piles like the
 * marina's, with the estate's boat lying along the head's west face.
 */
export const CASA_DOCK: Land[] = [
  { name: 'Casa Luma dock', kind: 'land', piled: true, west: -84, east: -70, north: -404, south: -400.5 },
  { name: 'Casa Luma dock head', kind: 'land', piled: true, west: -88, east: -84, north: -411, south: -393 },
];
/** Every timber deck on piles (dock-view.ts draws them; no paving, lawn or seawall on them). */
export const DOCK_LANDS: Land[] = [...EAST_QUAY, ...MARE_DOCK_LANDS, ...CASA_DOCK, ...CAY_LANDINGS, GLADE_DOCK, NORTH_POINT_LANDING];

/** Water left between a moored hull and the stone it lies against (m). */
const BERTH_GAP = 0.72;
/** Finger piers are 2.4 m wide. */
const FINGER_HALF = 1.2;

/**
 * The guest marina's berths: a yacht-club boat either side of each finger, port side to it (so the
 * helmsman steps off onto the pier), centred along it, BERTH_GAP off the stone. North-side boats lie
 * bow west, south-side bow east. A mix of the club's cruisers, speedboats and a RIB; finger C's south
 * berth stays a cruiser (the fuel dock's approach is laid out round it).
 */
export const MARINA_BERTHS: Mooring[] = (
  [
    [-464, VehicleModel.Speedboat, VehicleModel.Speedboat],
    [-451, VehicleModel.Rib, VehicleModel.Paloma],
    [-438, VehicleModel.Speedboat, VehicleModel.Paloma],
  ] as const
).flatMap(([z, north, south]) => [
  { x: 82, z: z - FINGER_HALF - BERTH_GAP - boatSpec({ model: north }).halfWidth, yaw: Math.PI / 2, model: north },
  { x: 82, z: z + FINGER_HALF + BERTH_GAP + boatSpec({ model: south }).halfWidth, yaw: -Math.PI / 2, model: south },
]);
/** The dockmaster's post at the foot of the spine, looking out over the fingers. */
export const DOCKMASTER: Pose = { x: 72, z: -432, yaw: Math.atan2(-10, 19) };

/**
 * The rental dock: two jet skis alongside the jetty head's south face (z -423), south of the rental shack
 * (world/rental-shack.ts), so the rider steps off onto the deck. The inner one lies alongside, bow west down the jetty;
 * the outer one sits stern-to the face, bow south into the open water, so each has clear water ahead (both bow east
 * put the inner one's bow on the outer's stern, and east of the outer one lies the submarine's tail: #957). Boarding one pays the hire and a deposit; the deposit comes back when the hirer brings it in to the same
 * berth. The attendant stands in the shack's service window.
 */
export const RENTAL_BERTHS: Mooring[] = [
  { x: 87.9, z: -423 + BERTH_GAP + JET_SKI.halfWidth, yaw: Math.PI / 2, model: VehicleModel.JetSki },
  { x: 92.4, z: -423 + BERTH_GAP + JET_SKI.halfLength, yaw: Math.PI, model: VehicleModel.JetSki },
];
/**
 * The submarine's berth (sub.ts): along the jetty head's east face (x 97.5), port side to it, bow north, so the pilot
 * steps off onto the head beside the rental shack. Hired on the same terms as the jet skis, at SUB_FEE and SUB_DEPOSIT.
 */
export const SUB_BERTHS: Mooring[] = [{ x: 97.5 + BERTH_GAP + SUB.halfWidth, z: -425.5, yaw: 0, model: VehicleModel.Sub }];
/**
 * Sawgrass Island's airboats (boat.ts AIRBOAT), free to take: one either side of the ranger station dock (GLADE_DOCK),
 * bow south toward the entry channel, so each has clear water ahead (two down one face put the inner boat's bow on the
 * outer's stern). Left adrift they come back here like any mooring (marina.ts).
 */
export const AIRBOAT_BERTHS: Mooring[] = [GLADE_DOCK.west - BERTH_GAP - AIRBOAT.halfWidth, GLADE_DOCK.east + BERTH_GAP + AIRBOAT.halfWidth].map((x) => ({ x, z: -1031, yaw: Math.PI, model: VehicleModel.Airboat }));
/** Casa Luma's boat at its dock head (CASA_DOCK). */
export const CASA_BERTH: Mooring = { x: -88 - BERTH_GAP - boatSpec({ model: VehicleModel.Paloma }).halfWidth, z: -402, yaw: Math.PI, model: VehicleModel.Paloma };
/**
 * Palazzo Mare's three boats at its private dock (MARE_DOCK), each port side to the timber, BERTH_GAP off it: the
 * cruiser along the T-head's north face (bow west), a speedboat down the walk's west face (bow south) and a jet ski
 * down its east face (bow north). Ids BOAT_ID_BASE + 11 on.
 */
const MARE_WALK_Z = (MARE_DOCK.north + LANTERN_NORTH.north) / 2;
export const MARE_BERTHS: Mooring[] = [
  { x: (MARE_DOCK.headWest + MARE_DOCK.headEast) / 2, z: MARE_DOCK.headNorth - BERTH_GAP - boatSpec({ model: VehicleModel.Paloma }).halfWidth, yaw: Math.PI / 2, model: VehicleModel.Paloma },
  { x: MARE_DOCK.west - BERTH_GAP - boatSpec({ model: VehicleModel.Speedboat }).halfWidth, z: MARE_WALK_Z, yaw: Math.PI, model: VehicleModel.Speedboat },
  { x: MARE_DOCK.east + BERTH_GAP + JET_SKI.halfWidth, z: MARE_WALK_Z, yaw: 0, model: VehicleModel.JetSki },
];
/** A hire: the fee is kept, the deposit comes back when the hirer brings the boat in to its berth. */
export const RENTAL_FEE = 50;
export const RENTAL_DEPOSIT = 150;
/** The boat counts as brought in this close to its berth (centre to centre). */
export const RENTAL_RETURN_RADIUS = 6;
/** The service window inside the rental shack (world/rental-shack.ts), looking west down the jetty. */
export const RENTAL_DESK: Pose = { x: 93, z: -426.1, yaw: -Math.PI / 2 };

export const LANTERN_STREETS_Z = [-484, -437, -388];
export const LANTERN_AVENUES_X = [-49, 49];


// A closed loop: the outer avenues end at the outer streets' far kerbs and the streets at the avenues', so no
// road runs into the bay or onto the beach.
const HARBOR_ROADS: Road[] = [
  ...HARBOR_AVENUES_X.map((at): Road => ({ axis: 'ns', at, width: ROAD_WIDTH, from: HARBOR_STREETS_Z[0]! - ROAD_WIDTH / 2, to: HARBOR_STREETS_Z[2]! + ROAD_WIDTH / 2, lampAnchor: HARBOR_KEY.north + 10 })),
  ...HARBOR_STREETS_Z.map((at): Road => ({ axis: 'ew', at, width: ROAD_WIDTH, from: HARBOR_AVENUES_X[0]! - ROAD_WIDTH / 2, to: HARBOR_AVENUES_X[1]! + ROAD_WIDTH / 2, lampAnchor: HARBOR_KEY.west + 10 })),
];

/**
 * Blocks between the sidewalks: columns x -45..-8 and 8..22; rows z -264..-224 and -208..-168. The beach east of the
 * east waterfront street is open sand.
 */
const HARBOR_BUILDINGS: Footprint[] = [
  // North-west: Pelican Fuel's shop with its forecourt on the north shore street, and two timber houses.
  { id: 'pelican-fuel', kind: 'fuel', name: 'Pelican Fuel', x: -40, z: -258, w: 10, d: 8, h: 6, destructible: true },
  { id: 'house-1', kind: 'house', x: -38, z: -233, w: 12, d: 10, h: 7, destructible: true },
  { id: 'house-2', kind: 'house', x: -21, z: -233, w: 12, d: 10, h: 7, destructible: true },
  // South-west: two more houses, and the Deco stretch along the avenue's west side.
  { id: 'house-3', kind: 'house', x: -38, z: -197, w: 12, d: 12, h: 7, destructible: true },
  { id: 'house-4', kind: 'house', x: -38, z: -178, w: 12, d: 12, h: 7, destructible: true },
  { id: 'deco-w1', kind: 'storefront', name: 'Ocean Deco', x: -17, z: -198, w: 16, d: 18, h: 12, destructible: true },
  // Biscayne Mutual's Harbor Key branch on the corner off the causeway: walk-in (`open`), bank/building.ts has its walls,
  // rooms and furniture, and the bank heist happens inside it.
  { id: 'bank', kind: 'bank', name: 'Biscayne Mutual Bank', x: -18.5, z: -177.5, w: 19, d: 17, h: 12.2, open: true },
  // East of the avenue: Deco shops to the north, the market halls to the south.
  { id: 'deco-e1', kind: 'storefront', x: 15, z: -253, w: 14, d: 18, h: 12, destructible: true },
  { id: 'deco-e2', kind: 'storefront', x: 15, z: -233, w: 14, d: 14, h: 10, destructible: true },
  { id: 'market-1', kind: 'market', name: 'Harbor Key Market', x: 15, z: -198, w: 14, d: 18, h: 8, destructible: true },
  { id: 'market-2', kind: 'market', x: 15, z: -177, w: 14, d: 16, h: 8, destructible: true },
];

/**
 * Lantern Point's roads. The two waterfront estates take the island's corners: Casa Luma the south-west (to the west
 * and south shores) and Palazzo Mare the north-east (to the north and east shores), so the loop is cut back there:
 * - avenue 0 and the middle street (z -437, x -54..54) run whole;
 * - the west avenue (x -49) runs from the north street's far kerb to the middle street's far kerb;
 * - the east avenue (x 49) runs from the middle street's far kerb to the south street's far kerb;
 * - the north street (z -484) runs from x -54 to avenue 0's far kerb, the south street (z -388) from avenue 0's far
 *   kerb to x 54.
 * Every end is a T into a through road (or a corner), so none runs into the bay and traffic has no dead ends.
 */
const LANTERN_TOP = LANTERN_STREETS_Z[0]! - ROAD_WIDTH / 2;
const [LANTERN_NORTH_ST, LANTERN_MID_ST, LANTERN_SOUTH_ST] = LANTERN_STREETS_Z as [number, number, number];
const [LANTERN_WEST_AV, LANTERN_EAST_AV] = LANTERN_AVENUES_X as [number, number];
const HALF_ROAD = ROAD_WIDTH / 2;
const LANTERN_ROADS: Road[] = [
  { axis: 'ns', at: LANTERN_WEST_AV, width: ROAD_WIDTH, from: LANTERN_TOP, to: LANTERN_MID_ST + HALF_ROAD },
  { axis: 'ns', at: LANTERN_EAST_AV, width: ROAD_WIDTH, from: LANTERN_MID_ST - HALF_ROAD, to: LANTERN_SOUTH_ST + HALF_ROAD },
  { axis: 'ew', at: LANTERN_NORTH_ST, width: ROAD_WIDTH, from: LANTERN_WEST_AV - HALF_ROAD, to: HALF_ROAD },
  { axis: 'ew', at: LANTERN_MID_ST, width: ROAD_WIDTH, from: LANTERN_WEST_AV - HALF_ROAD, to: LANTERN_EAST_AV + HALF_ROAD },
  { axis: 'ew', at: LANTERN_SOUTH_ST, width: ROAD_WIDTH, from: -HALF_ROAD, to: LANTERN_EAST_AV + HALF_ROAD },
];

/**
 * Lantern Point's blocks (x -41..-8 and 8..41; z -476..-445 and -429..-396) and its east quay, from the old game's
 * lantern-buildings-layout.js, palazzo-mare.js and casa-luma.js. The safe heists find the two estates by these ids.
 */
export const LANTERN_BUILDINGS: Footprint[] = [
  // Palazzo Mare's main block (estates/palazzo-mare.ts has the whole house, its wings, grounds and pool). The mansions
  // are walk-in (`open`): their walls, rooms and furniture are their own, not this footprint's.
  { id: 'estate-palazzo-mare', kind: 'hero', name: 'Palazzo Mare', x: 31, z: -466, w: 28, d: 14, h: 12, open: true },
  // Casa Luma: the contemporary villa on the south-west corner (estates/casa-luma.ts): its ground floor and the upper
  // level that overhangs the motor court and cantilevers over the pool.
  { id: 'estate-casa-luma', kind: 'hero', name: 'Casa Luma', x: -43.5, z: -402, w: 37, d: 36, h: 8, open: true },
  // Caffè Lanterna, the walk-in espresso and gelato café on the east block (world/lantern-cafe.ts has the whole building).
  CAFE,
  { id: 'lantern-service', kind: 'garage', name: 'Lantern Yacht Club Service', x: 61.5, z: -410, w: 8, d: 10, h: 6, destructible: true },
];

/** Avenue 0 runs unbroken from Lantern Point's north street, over both bridges, to the mainland's south street. */
const AVENUE_0: Road = { axis: 'ns', at: 0, width: ROAD_WIDTH, from: LANTERN_TOP, to: MAINLAND_ROADS.find((r) => r.axis === 'ns' && r.at === 0)!.to };

const CORE_ROADS: Road[] = [...MAINLAND_ROADS.filter((r) => !(r.axis === 'ns' && r.at === 0)), AVENUE_0, ...HARBOR_ROADS, ...LANTERN_ROADS];
/** Cayo Pilar's streets and the diamond's ramp streets (after the others, so no earlier road moves). */
const PILAR_ROADS: Road[] = [...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS];
const ROADS: Road[] = [...CORE_ROADS, ...CROSSING_ROADS, ...AIRPORT_FORECOURT_ROADS, ...STRIP_ROADS, ...PILAR_ROADS];
/** Ephue Bank (shared/bank/sites.ts) last, on the lot Cayo Pilar's town keeps for it (PILAR_RESERVED): no earlier building's index moves. */
const BUILDINGS: Footprint[] = [...MAINLAND_BUILDINGS, ...HARBOR_BUILDINGS, ...LANTERN_BUILDINGS, ...RESORT_BUILDINGS, ...ISLA_BUILDINGS, ...STRIP_BUILDINGS, ...PILAR_BUILDINGS, EPHUE_BANK_FOOTPRINT];
const LANDS: Land[] = [MAINLAND_LAND, CAUSEWAY, HARBOR_KEY, HARBOR_BEACH, LANTERN_BRIDGE, LANTERN_POINT, LANTERN_NORTH, LANTERN_LANDING, OVERLOOK, ...EAST_QUAY, ...MARE_DOCK_LANDS, ...CASA_DOCK, PALMA_QUAY, ...CROSSING_LANDS, ...CAY_LANDS, ...GLADES_LANDS, GLADE_DOCK, ...NORTH_POINT_LANDS, ...STRIP_LANDS, ...TUNNEL_PORTAL_LANDS, ...CAYO_PILAR_LANDS];

/** The playable world: the mainland, the causeway, Harbor Key, the Lantern Bridge, Lantern Point and East Quay. */
export const CITY: BlockLayout = {
  bounds: landBounds(LANDS),
  lands: LANDS,
  roads: ROADS,
  // The Isla Larga highway: two carriageways on structure, and the road traffic follows along them.
  // ...and the Mudshark Tunnel's two bores, under the bay to the airport (mudshark-tunnel.ts).
  viaducts: [...HIGHWAY_VIADUCTS, ...INTERCHANGE_RAMP_VIADUCTS, ...TUNNEL_BORES],
  highways: [HIGHWAY_ROAD],
  // ...and the Mudshark Tunnel's bores as one-lane ramps, for traffic (mudshark-tunnel.ts).
  ramps: [...INTERCHANGE_RAMPS, ...TUNNEL_RAMPS],
  sidewalk: SIDEWALK,
  buildings: BUILDINGS,
  spawn: MAINLAND.spawn,
  // The spawn's Cheetah, then Club Lucero's two at the curb by its valet stand (ids 2 and 3: SUPERCAR_IDS in vehicle.ts).
  vehicles: [...MAINLAND.vehicles, ...LUCERO_CARS],
  // Two cruisers moored port side to the mainland's south seawall, bow east, by the garage. (The first lay off the
  // east promenade until the Isla Larga highway's low approach closed the water ahead of her bow, and north of its
  // mouth she stood in every player's first look at the bay.)
  boats: [
    { x: 36, z: 78.4, yaw: -Math.PI / 2 },
    { x: 20, z: 78.4, yaw: -Math.PI / 2 },
    // The East Quay marina (MARINA_BERTHS), after the two above: ids BOAT_ID_BASE + 2 on.
    ...MARINA_BERTHS,
    // The rental dock (RENTAL_BERTHS): ids BOAT_ID_BASE + 8 on.
    ...RENTAL_BERTHS,
    // Casa Luma's cruiser at its private dock, port side to the head's west face, bow south: id BOAT_ID_BASE + 10.
    CASA_BERTH,
    // Palazzo Mare's boats at its private dock (MARE_BERTHS): ids BOAT_ID_BASE + 11 on.
    ...MARE_BERTHS,
    // The submarine at the jetty head (SUB_BERTHS), after the others so no boat's id moves.
    ...SUB_BERTHS,
    // Sawgrass Island's airboats at the ranger station dock (AIRBOAT_BERTHS), last.
    ...AIRBOAT_BERTHS,
  ],
  // The crossing's islands light their own streets, after the city's (whose lamps, and the street furniture rolled
  // beside them, keep their places).
  lamps: [...clearOfLuceroDoor(curbLamps(CORE_ROADS, BUILDINGS)), ...curbLamps([...CROSSING_ROADS, ...AIRPORT_FORECOURT_ROADS], []).filter((l) => !nearTunnelTaper(l.x, l.z)), ...curbLamps([...STRIP_ROADS], []), ...curbLamps(PILAR_ROADS, [])],
};
