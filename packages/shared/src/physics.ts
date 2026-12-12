import RAPIER from '@dimforge/rapier3d-compat';
import { moundHull, rubbleBox, rubbleHull, type Chunk, type ChunkFixture, type Mound } from './destruction';
import { cutPanel, type PanelBox, type WallHole } from './window-holes';
import { LUCERO, LUCERO_STATICS } from './world/club-lucero';
import { luceroStatics } from './world/club-interior';
import { CAFE, cafeFixedStatics } from './world/lantern-cafe';
import { rentalShackStatics } from './world/rental-shack';
import { FORT_MOAT, fortBastions, fortStatics } from './world/fort-boomer';
import { fortProps } from './world/fort-furniture';
import { hasTunnel, TUNNEL_CUTS, tunnelRoadAt, tunnelSeawallGaps, tunnelStatics } from './world/mudshark-tunnel';
import { CAYO_PILAR_NAME } from './world/cayo-pilar';
import { pilarCampStatics } from './world/pilar-camp';
import { fishStallStatics } from './world/fish-stall';
import { CASINO_STATICS, FORECOURT_STATICS, GARDEN_STATICS } from './casino/geometry';
import { TERRACE_PIT, TERRACE_POOL_FLOORS, TERRACE_STATICS, terracePoolFloor, TURNTABLE, turntableAt, TURNTABLES } from './casino/terrace';
import { PALMA_QUAY } from './world/resort';
import { TOWER_STATICS } from './towers/geometry';
import { housesIn } from './estates/houses';
import { houseChunks } from './estates/house-chunks';
import { MARE_PIT, MARE_POOL_FLOORS } from './estates/palazzo-mare';
import { CASA_PIT, CASA_POOL_FLOORS } from './estates/casa-luma';
import { BANK_BUILDING_ID, VAULT_DOOR_BOX } from './bank/geometry';
import { bankChunks } from './bank/chunks';
import { bankStatics } from './bank/building';
import { BANK_SITES, bankSitesIn } from './bank/sites';
import { DOCK_PUMP_STATICS, FUEL_STATICS } from './fuel';
import { DIVE_STATICS, hasDiveTower } from './dive';
import { MARKET_STATICS } from './market';
import { beachClubFloor, CLUB_DECK_SLABS, CLUB_PIT, CLUB_POOL_FLOORS, CLUB_STATICS, type Pit } from './leisure/beach-club';
import { SKATE_STATICS } from './leisure/skate-park';
import { LIFEGUARD_STATICS } from './leisure/beach';
import { HARBOR_BEACH, LANTERN_POINT } from './world/city';
import { GROUNDS_STATICS } from './world/estates';
import { PARK_STATICS } from './world/lantern-park';
import { PLACED_WRECK_BOXES } from './shipwreck';
import { ARCH_COLLISION_CELL, archMesh, nearArches } from './sea-arches';
import { CAVE_COLLISION_CELL, caveMesh, nearCaves } from './sea-caves';
import { cayNaturalHeight, inMade, MANGROVE_KEY, PALM_CAY, PALM_TRUNK, TURTLE_ROCKS, type CayDef } from './world/cays';
import { NATURAL_ISLES, NORTH_POINT_ISLE } from './world/north-point';
import { northPointStand, northPointStatics } from './world/north-point-works';
import { stripWorksStand, stripWorksStatics } from './world/strip-works';
import { STRIP_BEACH } from './world/the-strip';
import { STRIP_POOLS, stripPoolFloors, stripPoolWalls } from './world/strip-pools';
import { batteryStand, batteryWalls } from './world/turtle-battery';
import { mangroveCores, overlookStand, overlookStatics } from './world/mangrove-key';
import { HAMMOCK_TRUNK, hammockTrees } from './world/palm-cay-hammock';
import { turtleStoneBoxes } from './world/turtle-rocks';
import { GLADE_MOUND_LAND, gladeThickets } from './world/glades';
import { gladeWorksStand, gladeWorksStatics } from './world/glades-station';
import { campStand, campStatics } from './world/glades-camp';
import { nearSunbreak, SUNBREAK_COLLISION_CELL, sunbreakColumn, sunbreakStand, sunbreakTileAt, sunbreakTileBox, sunbreakTileMesh, sunbreakTiles } from './world/sunbreak';
import { FLOOD_FLOOR, inSunbreakFlood, nearSunbreakFlood } from './world/sunbreak-flood';
import { sunbreakPropBoxes } from './world/sunbreak-props';
import { BASE_STATICS, FUEL_TANKS, RADOME_SHAPE, hasBase } from './world/military';
import { airportStatics, hasAirport } from './world/airport';
import { basinGround, edgeOf, insideLand, polygonDistance, shoreEdges, type Basin, type BlockLayout, type Bounds, type Land, type ShoreEdge } from './world/block';
import { coastGrid } from './world/coast-grid';
import { triangulate } from './world/triangulate';
import { MIAMI_TILE, tileAt, tileCentre, tileKey } from './world/miami/grid';
import { groundFieldOf, groundMesh, miamiGroundY, type MiamiGroundField } from './world/miami/ground';
import { TileResidency, type TileBox } from './world/miami/residency';

import { basinField, buildViaductIndex, isleField, isleFieldAt, isleSurfaceAt, viaductColliders } from './viaduct-physics';
import { ViaductIndex, type Viaduct, type ViaductSurface } from './viaduct';
import { highwayStructureColliders, highwayTerminalHulls } from './world/isla-highway';
import { ISLA_LARGA } from './world/isla-larga';
import { islaDressing, islaStatics, islaTrunks } from './world/isla-dressing';
import { stripDressing } from './world/strip-dressing';
import { HIGHWAY_EB, noseColliders } from './world/airport-interchange';
import { BRIDGE_PARAPET, BRIDGE_RISE, bridgesOf, DECK_DEPTH, deckAt, deckHeight, deckSlabs, deckStations, frameTurn, leafOf, localFootprints, nearestTip, overBridge, PARAPET_HEIGHT, toLocal, toWorld, type Bridge } from './bridge';
import { rampsIn, rampSurface, RAMP_HEIGHT, RAMP_LENGTH, RAMP_WIDTH, type StuntRamp } from './world/stunts';
import { coastWalls, seaWalls, BEACH_REACH, BEACH_SLOPE, DEEP_DEPTH, POCKET_ZONE, beachGround, carGround, type CarGround, FLOOR_DEPTH, SEAWALL_THICKNESS, seabedY, SEAWALL_TOP, WATER_LEVEL } from './water';

let ready: Promise<void> | null = null;

/** Loads the Rapier WASM once. Await before creating a PhysicsWorld. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

/**
 * A throwaway Rapier world of a few boxes, and the one pipeline step every room's PhysicsWorld.refresh runs, for the
 * server's start-up (server/src/warmup.ts primePhysicsStep). Rapier's step is one giant WebAssembly function (about 340 KB);
 * V8 optimises it once it has run a while, on a background thread, and that compile alone takes about 180 MB of scratch
 * memory. Stepping this world before any room exists gets it done while the process is small. Free it afterwards.
 */
export function physicsStepProbe(): { step(): void; free(): void } {
  const w = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const boxes = Array.from({ length: 48 }, (_, i) => w.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setTranslation((i % 8) * 3, 0, Math.floor(i / 8) * 3)));
  let n = 0;
  return {
    step(): void {
      // One box moves each step, so the broad phase has an update to make, as a room's moved cars give it.
      const b = boxes[n++ % boxes.length]!;
      const t = b.translation();
      b.setTranslation({ x: t.x, y: (n & 1) * 0.5, z: t.z });
      w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
    },
    free: () => w.free(),
  };
}

export const PLAYER_RADIUS = 0.3;
export const PLAYER_HALF_HEIGHT = 0.6;
/** The controller keeps this gap to every surface. The capsule rides that high above the feet. */
const CONTROLLER_OFFSET = 0.02;
/** Capsule centre above the feet. */
const CAPSULE_LIFT = PLAYER_HALF_HEIGHT + PLAYER_RADIUS + CONTROLLER_OFFSET;

/** A walker whose slope falls away more than this in one step (a cave's open cut) is over a drop: they fall instead. */
export const SLOPE_DROP = 0.6;
/** How far below a jetty's deck someone can be and still step up onto it from a beach's slope (slopeAt). */
const PIER_STEP = 0.4;

/** Palm Cay's ground before the Sunbreak Caves carve it: the roof's top, and the rim round the caves' openings. */
const naturalPalm = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);
/** A standing body, feet to the top of the head (m): the capsule's full height. */
export const STANDING_HEIGHT = 2 * (PLAYER_HALF_HEIGHT + PLAYER_RADIUS);
/**
 * Collision groups (Rapier's InteractionGroups: memberships in the high 16 bits, filter in the low 16) that let the
 * character sweeps leave out whole sets of colliders without a JS callback for every candidate they meet. Each set has
 * its own membership bit, and no collider is in two of them. Only the queries that pass WALKER_QUERY or SLOPE_QUERY
 * look at groups; every other query leaves them out, so these colliders stay solid to everything else.
 */
/** Tower footprints, solid to road vehicles only (vehicleWalls). */
const CAR_ONLY = 0x0002_ffff;
/** The ground's slabs, heightfields and decks (ground). */
const GROUND = 0x0004_ffff;
/** Aircraft hulls (hullHandles): clearOfHulls handles them for walkers. */
const HULL = 0x0008_ffff;
/** The walking sweep: everything but CAR_ONLY and HULL. */
const WALKER_QUERY = 0xffff_fff5;
/** The walking sweep less the ground (GROUND), over a floor it can't press into (walk). */
const WALKER_OVER_FLOOR = 0xffff_fff1;
/** The sweep along a beach's slope or a bridge's deck: everything but CAR_ONLY and GROUND. */
const SLOPE_QUERY = 0xffff_fff9;
/**
 * Contact skin on vehicle boxes (m): it fattens only their broad-phase leaves (queries test the shape itself, and a
 * world of colliders with no bodies makes no contacts), so a car can move this far inside its leaf before a query near
 * it needs a refresh (apply).
 */
const BOX_SKIN = 2;
/** Slack (m) for float32 poses and Rapier's own rounding when telling whether a box is still inside its leaf. */
const LEAF_TOLERANCE = 0.02;
/**
 * How far over the floor (m) feet still count as on it: a capsule stored on Rapier's float32 grid rides a few 1e-8 m
 * off it (centre). The snap brings such feet down onto the floor; moveCharacter's unsnapped sweep does the same.
 */
const FLOOR_SLACK = 1e-4;
/**
 * mayStep: colliders whose tops stand no more than this over the feet (m) are floor: nothing to step onto, and the most
 * a slide over one can lift the capsule.
 */
const STEP_LOW = 0.02;
/**
 * mayStep: upright boxes whose tops stand more than this over the feet (m) can't be stepped onto. A step up lifts the
 * capsule 0.32 m (autostep's 0.3 and the controller's gap), so its lifted foot is 0.34 m up and runs into anything
 * higher; this adds STEP_LOW's lift and slack. (A picnic table's top is 0.4 m: bots wedged against one ran the full
 * controller's 20 slides, a step try each, at 150 to 250 us a sweep.)
 */
const STEP_TALL = 0.38;
/** mayStep's slack round the capsule and its move (m). */
const STEP_SLACK = 0.05;
/** A box's rotation counts as about y alone when its quaternion's x and z parts are under this. */
const UPRIGHT = 1e-6;
/** Most entries stepTops holds before it starts again (destruction's chunks come and go). */
const STEP_TOPS_MAX = 200_000;
/** Slots in carGround's cache (a power of two). */
const GROUND_CACHE = 4096;
/** Slack round a moved box's bounds and a query's reach (m): past any query's target distance and Rapier's skins. */
const MOVED_SLACK = 0.5;
/** How far a character sweep reaches from the capsule's centre before its move (m): the capsule, autostep, snap and slack. */
const SWEEP_REACH = PLAYER_HALF_HEIGHT + PLAYER_RADIUS + 1;
/** The fields of Rapier's KinematicCharacterController that its computeColliderMovement passes to the wasm (moveProbe). */
/** mayStep's view of a collider: left out of the walking sweep (skip), or its top (m) and whether it's an upright box. */
interface StepTop {
  skip: boolean;
  upright: boolean;
  top: number;
  /** Its lowest point (m), and whether it's in the ground's set. */
  bottom: number;
  ground: boolean;
}
const STEP_SKIP: StepTop = { skip: true, upright: false, top: -Infinity, bottom: -Infinity, ground: false };
/** The broad phase's AABB query as Rapier's World wrapper calls it, with the visitor on handles (no Collider made). */
interface RawBroadPhase {
  collidersWithAabbIntersectingAabb(narrowPhase: unknown, bodies: unknown, colliders: unknown, centre: unknown, half: unknown, visit: (handle: number) => boolean): void;
}
interface RawController {
  raw: { computeColliderMovement(dt: number, broadPhase: unknown, narrowPhase: unknown, bodies: unknown, colliders: unknown, handle: number, delta: unknown, applyImpulses: boolean, mass: number | null, flags: number | undefined, groups: number | undefined, predicate: undefined): void };
  params: { dt: number };
  broadPhase: { raw: unknown };
  narrowPhase: { raw: unknown };
  bodies: { raw: unknown };
  colliders: { raw: unknown };
  _applyImpulsesToDynamicBodies: boolean;
  _characterMass: number | null;
}
/** Where the probe capsule waits between sweeps, far below everything. */
const PROBE_PARK = { x: 0, y: -10_000, z: 0 } as const;
/** The capsule that looks for ground under someone's feet: a little slimmer than them, so a wall at their side isn't ground. */
const FEELER_RADIUS = PLAYER_RADIUS - 0.04;
/** How far round someone (m) the Sunbreak Caves' rock is built, and the most of its tiles kept up at once. */
const SUNBREAK_REACH = 12;
const SUNBREAK_TILE_CAP = 40;
/** Tiles nearer than this (m) to someone are built at once; farther ones one a call. */
const SUNBREAK_NOW = 3;
/** How far the flooded level's floor and roof probes look (m): its caverns are tall. */
const FLOOD_RAY = 30;
/** How near the Arches (m) a swimmer or the camera comes before their rock is built. */
const ARCH_REACH = 60;
/** How far (m) a floor or roof probe looks. */
const ARCH_RAY = 40;
/** A body's floor and roof probes: its middle and its four sides (as fractions of its radius). */
const ARCH_PROBES: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

/** Half-width (m) under which an upright post, pole or trunk doesn't stop sphereCast. */
const THIN = 0.2;
/** A post, pole or trunk: an upright cuboid, cylinder or capsule thinner than THIN both ways across. */
function thin(c: RAPIER.Collider): boolean {
  const type = c.shapeType();
  if (type === RAPIER.ShapeType.Cuboid || type === RAPIER.ShapeType.RoundCuboid) {
    const e = c.halfExtents();
    return !!e && e.x < THIN && e.z < THIN && e.y > e.x;
  }
  if (type === RAPIER.ShapeType.Cylinder || type === RAPIER.ShapeType.Capsule || type === RAPIER.ShapeType.Ball) return c.radius() < THIN;
  return false;
}
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 } as const;

/** A capsule centre for feet at (x, y, z), rounded to float32 as Rapier would store it. */
function centre(x: number, y: number, z: number): { x: number; y: number; z: number } {
  return { x: Math.fround(x), y: Math.fround(y + CAPSULE_LIFT), z: Math.fround(z) };
}
/** The invisible rail over each seawall: how far it stands above the parapet, and how far proud of the wall's faces (m). */
const RAIL_HEIGHT = 20;
const RAIL_PROUD = 0.01;
/**
 * A bridge's rails start this high (m, street level 0): over a swimmer's head at rest (about -0.31), under a walker's
 * feet on the lowest deck (0).
 */
const BRIDGE_RAIL_FOOT = -0.15;
/** Water this shallow (m) off a beach grounds a boat: an invisible line for hulls only stands where the beach reaches it. */
export const BOAT_SHOAL_DEPTH = 1.5;
/** How far out from a beach's sand that line stands. */
export const BOAT_SHOAL = (BOAT_SHOAL_DEPTH - WATER_LEVEL) / BEACH_SLOPE;

export interface BoxShape {
  halfWidth: number;
  halfLength: number;
  halfHeight: number;
}

export interface SweepHit {
  /** 0..1 along the requested move. */
  fraction: number;
  nx: number;
  nz: number;
  /** The destructible chunk that was hit, if any. */
  chunk?: number;
  /** The vehicle that was hit, if any. */
  vehicle?: number;
  /** The knockable prop that was hit, if any (props.ts). */
  prop?: number;
  /** The breakable wall panel that was hit, if any (breakable-walls.ts). */
  wall?: number;
  /**
   * A zone's building mesh was hit (Miami's massing, addZoneMesh): a polygon building that hasn't been cut into chunks
   * yet may be behind it, so a hard enough hit asks `Destruction.near` at the contact (sim.ts impact).
   */
  mesh?: true;
  /** A point of the contact, world space (on the obstacle's surface). */
  px: number;
  pz: number;
}

export interface RayHit {
  t: number;
  chunk?: number;
  /** The vehicle that was hit, if any. */
  vehicle?: number;
  /** The street prop (palm, lamp, bench) that was hit, if any. */
  prop?: number;
  /** The breakable wall panel that was hit, if any. */
  wall?: number;
}

/**
 * The triangles of the prism over a convex ring of [x, z] corners, for vertices laid out as PhysicsWorld's clipped
 * tiles are (corner i's bottom at 2i, its top at 2i + 1), every face wound outward: what `ColliderDesc.convexMesh`
 * takes in place of a hull search (measured on real clipped tiles: 0 to 33% less time a collider than `convexHull`,
 * perf/miami-first-hit.ts). Null for a ring that isn't strictly convex (three corners in a line, a repeat, a reflex
 * corner), which stays a hull.
 */
export function prismMesh(ring: readonly (readonly [number, number])[]): Uint32Array | null {
  const n = ring.length;
  if (n < 3) return null;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    area += x0 * z1 - x1 * z0;
  }
  if (Math.abs(area) < 1e-6) return null;
  const turn = Math.sign(area);
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % n]!;
    const [cx, cz] = ring[(i + 2) % n]!;
    const ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz;
    // Every corner turns the ring's way, by more than a hair (sine of the turn over 1e-3, edges over a millimetre).
    const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    if (lu < 1e-3 || lv < 1e-3 || ((ux * vz - uz * vx) * turn) / (lu * lv) < 1e-3) return null;
  }
  // Wound so the top's normal is +Y: the ring taken with x to z turning clockwise (a negative area in x, z).
  const at = (i: number): number => (turn > 0 ? n - 1 - i : i);
  const faces = new Uint32Array((n - 2) * 6 + n * 6);
  let k = 0;
  for (let i = 1; i + 1 < n; i++) {
    faces.set([at(0) * 2 + 1, at(i) * 2 + 1, at(i + 1) * 2 + 1, at(0) * 2, at(i + 1) * 2, at(i) * 2], k);
    k += 6;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.set([at(i) * 2, at(j) * 2, at(j) * 2 + 1, at(i) * 2, at(j) * 2 + 1, at(i) * 2 + 1], k);
    k += 6;
  }
  return faces;
}

/**
 * Collision for the shared simulation. Only queries are used: nothing here is stepped as a dynamic body, which keeps
 * the server's per-tick cost low. Rapier's standard build (`rapier3d-compat`), not its `deterministic` one: compiled to
 * WebAssembly both are deterministic (WebAssembly's float maths is IEEE and the same on every machine, and the server
 * and the client's prediction load the same module), and a recorded perf run replays to the very same state on both
 * (tick-replay hash 6b83d21c), but the standard build's tick ran about 7% faster (2026-12-10).
 */
/**
 * A pose given in a bridge's own frame (bridge.ts): height y, along it lz, across it lx, tilted phi about its
 * across axis. Returns the world position and rotation, turned by the bridge's frameTurn about +y.
 */
function framePose(b: Bridge, y: number, lz: number, lx: number, phi: number): { x: number; y: number; z: number; q: { x: number; y: number; z: number; w: number } } {
  const [x, z] = toWorld(b, lx, lz);
  const [sx, cx] = [Math.sin(phi / 2), Math.cos(phi / 2)];
  const turn = frameTurn(b) / 2;
  const [s1, c1] = [Math.sin(turn), Math.cos(turn)];
  // The turn about y, then the tilt about the bridge's x: q = qy * qx.
  return { x, y, z, q: { x: c1 * sx, y: s1 * cx, z: -s1 * sx, w: c1 * cx } };
}

/** An aircraft's hull this deep (m) in something at the start of a move passes out through it rather than stick. */
const HULL_OVERLAP = 0.05;

/** A Z-order (Morton) key of (x, z) on a 4 m grid over ±131 km: neighbours on the ground get nearby keys. */
function morton(x: number, z: number): number {
  const spread = (v: number): number => {
    let n = Math.max(0, Math.min(0xffff, Math.floor(v / 4) + 0x8000));
    n = (n | (n << 8)) & 0x00ff00ff;
    n = (n | (n << 4)) & 0x0f0f0f0f;
    n = (n | (n << 2)) & 0x33333333;
    n = (n | (n << 1)) & 0x55555555;
    return n;
  };
  return (spread(x) | (spread(z) << 1)) >>> 0;
}

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private controller: RAPIER.KinematicCharacterController;
  /**
   * The walking controller without its snap to the ground (`controller` less enableSnapToGround). The snap only ever
   * lowers the move, and moveCharacter stands the feet at max(floorAt, feet + move.y): on the floor, where most walking
   * happens, that max is the floor whether the move was snapped or not, so the snap's cast (a fifth of a sweep) is spent
   * for nothing. moveCharacter sweeps with this first and sweeps again with `controller` when the snap could count.
   */
  private unsnapped: RAPIER.KinematicCharacterController;
  /**
   * The walking controller without its step up (`controller` less enableAutostep), and without the snap as well
   * (`bare`). A step up runs only when the sweep meets a wall, and climbs it only where the wall's top is below the
   * capsule's lifted foot; against a floor, something under the feet or an upright box standing past head... knee height,
   * it tries (two to four more casts, a third of a sweep) and fails. moveCharacter sweeps with these where every collider
   * within reach is one of those (stepless), and the result is the same.
   */
  private stepless: RAPIER.KinematicCharacterController;
  private bare: RAPIER.KinematicCharacterController;
  /**
   * Where each character's capsule centre is, on Rapier's float32 grid. Characters aren't colliders in the world:
   * nothing collides with them (every query leaves people out), and as leaves of the broad phase their moves changed
   * the order in which a sweep met the statics, which depended on how many world steps had run since. Along a
   * seawall that order decided whether a walker slid or stalled, so the server and a replaying client parted by up
   * to 25 cm. One probe capsule, parked far below the map whenever the world steps, stands in for each in turn.
   */
  private characters = new Map<number, { x: number; y: number; z: number }>();
  private probe: RAPIER.Collider;
  /**
   * `centre` is the box's height: a car's sits on the ground (`road`: it rides up a bridge's deck or down a beach's slope), a boat's
   * straddles the waterline. `px, py, pz, pyaw` is where placeBox last put it (NaN once placeBoxAt has moved it).
   * `x, y, z, q` is where it stands now. `held`: its collider (the hull's, for an aircraft) is out of collision and
   * hasn't been moved there yet (see `pose`).
   */
  private boxes = new Map<number, Box>();
  private boxByHandle = new Map<number, number>();
  /**
   * Ships' walkable decks (addDeck), by vehicle id: a height field carried with the box, its centre `cx, cz` in the
   * hull frame and its base at `y`. Its handle is in boxByHandle (a shot or a sweep meets the ship) and in deckOwner
   * (the ship's own sweeps pass it).
   */
  private decks = new Map<number, { collider: RAPIER.Collider; cx: number; cz: number; y: number; dy: number }>();
  /** Sunk ships lying on the bottom (warship-wrecks.ts): their hull and deck stop swimmers too, which pass ships afloat. */
  private solidWrecks = new Set<number>();
  private deckOwner = new Map<number, number>();
  /**
   * Aircraft bodies: a compound of convex hulls fitted to the model (aircraft-hulls.ts), by vehicle id, with the half
   * extents of the box around them. People, cars, shots and the aircraft's own flight all meet this one shape: under the
   * wings and between the gear legs is open. `boxes` keeps a bounding cuboid for each (disabled: never in a query).
   */
  private hulls = new Map<number, Hull>();
  /**
   * A collider in a world of its own, to turn a rotation into exactly what Rapier stores for it: an aircraft's hull
   * used to be set from its box's stored rotation, which is normalised again on the way in (pose).
   */
  private poser: { world: RAPIER.World; collider: RAPIER.Collider };
  private hullHandles = new Set<number>();
  private bodies = new Map<number, RAPIER.Shape>();
  /** Cars crushed flat under a tank, by collider handle: a tank's box rolls over them; everything else still meets them. */
  private flat = new Set<number>();
  /** Vehicle boxes that roll over flattened cars (the tank), by vehicle id. */
  private rollers = new Set<number>();
  private chunks = new Map<number, RAPIER.Collider>();
  private chunkData = new Map<number, Chunk>();
  private chunkByHandle = new Map<number, number>();
  /** Shot-out windows cut through wall panels (window-holes.ts): the holes, and the extra boxes a cut panel is made of. */
  private chunkHoles = new Map<number, WallHole[]>();
  private chunkExtras = new Map<number, RAPIER.Collider[]>();
  /** Rubble slabs, by handle. Players stand on them; cars drive through (they are below the bumper). */
  private rubble = new Set<number>();
  private rubbleKeys = new Set<string>();
  /** Each building's rubble heaps, so its rebuild can clear them. */
  private heapsByBuilding = new Map<string, { key: string; collider: RAPIER.Collider }[]>();
  /** Each collapsed building's mound (destruction.ts moundOf): solid to cars, unlike the rubble slabs. */
  private mounds = new Map<string, { key: string; mound: Mound; collider: RAPIER.Collider; buried: { fixture: ChunkFixture; collider: RAPIER.Collider | null }[] }>();
  /** Goes up whenever a collapse mound or debris field appears, changes or goes: the traffic re-reads the roads' rubble then (road-rubble.ts). */
  moundsVersion = 0;
  /** Walk-in buildings' furniture, by the chunk each stands on (-1: the ground). */
  private fixturesByOwner = new Map<number, { fixture: ChunkFixture; collider: RAPIER.Collider | null }[]>();
  /** Ground slabs, by handle: vehicles ride on them, so their sweeps ignore them. */
  private ground = new Set<number>();
  /** Holes cut into the ground slabs (the Beach Club's pool): inside one, the lowest floor is its bottom, not 0. */
  private readonly pits: Pit[] = [];
  /** Moats cut into an isle's ground (Fort Boomer's): their banks and floors are ground too. */
  private readonly basins: Basin[] = [];
  /** The Beach Club pool's floor and steps, by handle: swimmers pass over them. */
  private poolFloors = new Set<number>();
  /** Whether the layout has Palma de Sal's quay (the casino terrace's pool and turntables). */
  private quay = false;
  /** Whether the layout has the Mudshark Tunnel (world/mudshark-tunnel.ts): its road under the ground and the sea. */
  readonly tunnel: boolean;
  private feeler = new RAPIER.Capsule(PLAYER_HALF_HEIGHT, FEELER_RADIUS);
  /** A standing player's capsule, for standingAt. */
  private standBody = new RAPIER.Capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS);
  /** The invisible walls over the seawalls' parapets, by handle: shots and sight lines pass through them. */
  private rails = new Set<number>();
  /** Viaduct barrier pieces and crossing fill whose ends meet the next piece's face at a bend (ViaductCollider.joined, CrossingBox.joined), by handle. */
  private readonly joinedWalls = new Map<number, number>();
  /** Walls only boats meet, by handle: a beach's shallows. Cars, people, swimmers and shots pass. */
  private vehicleWalls = new Set<number>();
  /** Of those, towers' footprints: they stop road vehicles too (only people and shots pass). */
  private carBlocks = new Set<number>();
  /** Towers' fixed walls, which road vehicles pass (they meet the footprint's block instead). */
  private carSkips = new Set<number>();
  /** Whether the layout has the Beach Club (Harbor Key's beach), whose deck cars drive onto. */
  private club = false;
  readonly lands: readonly Land[];
  /** Miami's ground heights (world/miami/ground.ts), when its lands carry any: floorAt stands walkers on them. */
  private readonly miamiGround: MiamiGroundField | null;
  /** Isles with hills (the tropical keys, cays.ts): walkers stand on their heightfield's own surface, as on a beach. */
  private readonly reliefs: readonly Land[];
  /** The layout's bridges, whose raised decks people and cars stand on (bridge.ts). */
  readonly bridges: readonly Bridge[];
  /** Each bridge's leaf angle now (rad, 0 closed), by index: the room's bridge state sets it (setBridgeAngles). */
  readonly bridgeAngles: number[] = [];
  /** The stunt ramps this layout has (world/stunts.ts): wedges of ground a car drives up and leaves off the lip. */
  readonly ramps: readonly StuntRamp[];
  /** Roads on structure (viaduct.ts): the highway, its ramps and the airport spur, at any height, over and under one another. */
  /**
   * Roads on structure (viaduct.ts): the highway, its ramps and the airport spur, at any height, over and under one
   * another; and, while a zone with crossings is open, its crossings too (Miami's causeways and bridges, openZone).
   */
  viaducts: ViaductIndex;
  /** The layout's own viaducts' index (what `viaducts` goes back to when a zone closes). */
  private readonly coreViaducts: ViaductIndex;
  /** The leaves' deck and parapet slabs, with their closed pose, to turn about their hinges as the leaves lift. */
  /** The leaves' collider handles (mayStep reads them where they are, never from stepTops). */
  private readonly leafHandles = new Set<number>();
  private leaves: { collider: RAPIER.Collider; bridge: number; hinge: number; sense: number; x: number; y: number; z: number; phi: number }[] = [];
  /** Swimmers move with their own controller: no stepping up or snapping down, and the bay has no floor collider. */
  /** The Arches' rock, once built (ensureArches). */
  private arches: RAPIER.Collider | null = null;
  /** Blackwater Caves' tunnels, once built (ensureCaves). */
  private caves: RAPIER.Collider | null = null;
  /** The Sunbreak Caves under Palm Cay (world/sunbreak.ts), where the layout has the key: walls, and the floor (ground). */
  private readonly sunbreakLand: Land | undefined;
  /** Its rock's tiles built so far (by tile key), and when each was last wanted (a count of ensureSunbreak calls). */
  private readonly sunbreakTiles = new Map<number, { walls: RAPIER.Collider | null; floor: RAPIER.Collider | null; props: RAPIER.Collider[]; used: number }>();
  private sunbreakKnown: Set<number> | null = null;
  private sunbreakUse = 0;
  /** Every collider of the Sunbreak Caves' tiles (walls and floors), for the flooded level's floor and roof probes. */
  private readonly sunbreakRock = new Set<number>();
  /** Whether the layout has Turtle Rocks, whose coastal battery is stood on through slopeAt (world/turtle-battery.ts). */
  private battery = false;
  /** Mangrove Key, where the layout has it: its overlook's deck and stair are stood on through slopeAt. */
  private readonly mangroveLand: Land | undefined;
  private swimController: RAPIER.KinematicCharacterController;
  /** The skate park's rails, by handle: walkers meet them, riders grind them (ride.ts) and pass by them. */
  private skateRails = new Set<number>();
  /**
   * The bay's invisible edge walls, by collider handle (16 m tall, for swimmers and boats). Aircraft should filter
   * these out: the military runway's ends are only 9 m from the north and south walls.
   */
  readonly bayWalls = new Set<number>();
  /** Sawgrass Island's mangrove thicket walls, by handle: they stop movement, never shots or aircraft. */
  private readonly thickets = new Set<number>();
  /** Whether the layout has Sawgrass Island's visitor works (boardwalk, tower, station), stood on through slopeAt. */
  private gladeWorks = false;
  /** The layout has North Point, with its dune walkovers and fishing pier (world/north-point-works.ts). */
  private northPointWorks = false;
  private stripWorks = false;
  /** Isles with made ground on them (CayDef.made: North Point's, under the Strip's blocks), by land. */
  private readonly madeOn = new Map<Land, CayDef>();
  /** The decks on piles: stood on over a beach's slope (slopeAt). */
  private piers: readonly Land[] = [];
  /** A change the broad phase must take in before the next query of any kind (refresh). */
  private dirty = true;
  /**
   * Vehicle boxes moved since the last refresh, flat: the box's bounds (minX, minY, minZ, maxX, maxY, maxZ) and its id.
   * A query that cannot reach any of them needs no refresh first (flushNear): Rapier tests a collider where it stands
   * now, so a leaf the broad phase hasn't moved yet only matters to a query that overlaps where the collider went.
   */
  private readonly moved: number[] = [];
  /**
   * Vehicle boxes moved since their collider was last set (`pending`; not aircraft hulls or ships with decks): most cars
   * move every tick where no query looks, and each collider Rapier sees move costs its broad phase a couple of
   * microseconds at the next refresh. flushNear sets those a query could meet; flush sets them all.
   */
  private readonly lazy: Box[] = [];
  /** Boxes apply() has set since the last refresh (`touched`), whose leaves it settles (settleLeaves). */
  private readonly touched: Box[] = [];
  /** Each branch's vault door, by site index (null where the layout has no such branch). */
  private readonly vaultDoors: (RAPIER.Collider | null)[] = [];
  /** The layout has the walk-in bank (and so a vault door). */
  private hasBank = false;
  /** Knockable props (props.ts), by prop id, and back by handle. A knocked prop's collider is disabled until it stands again. */
  private props = new Map<number, RAPIER.Collider[]>();
  private propByHandle = new Map<number, number>();
  private walls = new Map<number, RAPIER.Collider>();
  private wallByHandle = new Map<number, number>();
  /** Isles whose ground and standing colliders wait for something to come near (the constructor's `deferIsles`). */
  private readonly isleBuilds: { land: Land; build: () => void }[] = [];

  /**
   * With `deferIsles` (the client's prediction world), each outlined isle's ground and the colliders standing on it wait
   * until something comes near (buildIslesNear): the keys and Sawgrass Island lie 1 to 3 km from the spawn and Isla
   * Larga 4.6 km, and working out their heightfields was the slowest part of a client's first join (~1.3 s on one core).
   * The server builds them all at once, as before.
   */
  constructor(layout: BlockLayout, options: { deferIsles?: boolean } = {}) {
    const atIsle = (land: Land, build: () => void): void => {
      if (options.deferIsles) this.isleBuilds.push({ land, build });
      else build();
    };
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const poserWorld = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.poser = { world: poserWorld, collider: poserWorld.createCollider(RAPIER.ColliderDesc.ball(0.1)) };
    // A ground slab under each land, and a seawall along every shore (not where lands join, so the
    // causeway connects): from the bay floor up to a parapet people can't step over and cars can't
    // drive through. Swimmers climb out over it and walkers vault it (swim.ts).
    // Where the layout has Harbor Key's beach, the Beach Club's pool is sunk into it: a pit cut out of the sand's slab.
    if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) this.pits.push(CLUB_PIT);
    // Palazzo Mare's pool is sunk into Lantern Point's ground the same way, where the layout has the estate.
    const palazzo = housesIn(layout.buildings).some((h) => h.id === 'palazzo');
    if (palazzo) this.pits.push(MARE_PIT);
    // And Casa Luma's infinity pool, where the layout has that estate.
    const casa = housesIn(layout.buildings).some((h) => h.id === 'casa');
    if (casa) this.pits.push(CASA_PIT);
    // And the casino terrace's pool in the resort quay.
    const quay = layout.lands.some((l) => l.name === PALMA_QUAY.name);
    if (quay) this.pits.push(TERRACE_PIT);
    for (const l of layout.lands) if (l.basin) this.basins.push(l.basin);
    // And the Strip's hotel pools in its oceanside land (world/strip-pools.ts).
    const strip = layout.lands.includes(STRIP_BEACH);
    if (strip) for (const p of STRIP_POOLS) this.pits.push(p.pit);
    // The far lands' slabs first (the Strip's: Land.far), then the rest. Rapier builds its broad phase's tree by
    // inserting colliders in the order they're made, and the Strip's long, thin slabs made in the middle of the list
    // stretched the boxes of the city's branches: every moved car or walker then cost the broad phase about twice as
    // much each refresh (0.07 -> 0.14 ms, issue #1129). Made first, they sit in a branch of their own. The isles'
    // heightfields too: Cayo Pilar's (700 m across, 300 m from the spawn), made after the city's slabs, doubled each
    // refresh again (0.22 -> 0.44 ms with 16 players about the spawn).
    const slabOrder = [...layout.lands.filter((l) => l.far || l.outline), ...layout.lands.filter((l) => !l.far && !l.outline)];
    // The Mudshark Tunnel's open cuts: the ground taken away down to its road (its deck is the floor there).
    this.tunnel = hasTunnel(layout.lands);
    const cuts = this.tunnel ? TUNNEL_CUTS : [];
    for (const l of slabOrder) {
      if (l.kind === 'bridge') continue;
      // A zone's lands (Miami's) wait for buildZone.
      if (l.zone) continue;
      // An isle's ground and beaches are one heightfield over its coast (isleGround).
      if (l.outline) {
        atIsle(l, () => {
          const f = isleField(l);
          const collider = this.world.createCollider(RAPIER.ColliderDesc.heightfield(f.cols - 1, f.rows - 1, f.heights, { x: f.sizeX, y: 1, z: f.sizeZ }).setTranslation(f.cx, 0, f.cz));
          this.addGround(collider.handle);
          // A moat's banks are steeper than a beach: swimmers pass over them like a pool's floor (swim.ts holds them
          // above it and stands them up where it's shallow), or they'd stop against the slope short of their feet.
          if (l.basin) this.poolFloors.add(collider.handle);
          // The moat's own finer field over it (basinField): the coarse one drops out of the way under it.
          const fine = basinField(l);
          if (fine) {
            const moat = this.world.createCollider(RAPIER.ColliderDesc.heightfield(fine.cols - 1, fine.rows - 1, fine.heights, { x: fine.sizeX, y: 1, z: fine.sizeZ }).setTranslation(fine.cx, 0, fine.cz));
            this.addGround(moat.handle);
            this.poolFloors.add(moat.handle);
          }
        });
        continue;
      }
      // The slab, in pieces round every pit inside it (Lantern Point holds two: Palazzo Mare's and Casa Luma's).
      let pieces: [number, number, number, number][] = [[l.west, l.east, l.north, l.south]];
      for (const pit of [...this.pits, ...cuts].filter((p) => p.east > l.west && p.west < l.east && p.south > l.north && p.north < l.south)) {
        pieces = pieces.flatMap(([w, e, n, s]): [number, number, number, number][] => {
          if (pit.east <= w || pit.west >= e || pit.south <= n || pit.north >= s) return [[w, e, n, s]];
          const [pw, pe, pn, ps] = [Math.max(w, pit.west), Math.min(e, pit.east), Math.max(n, pit.north), Math.min(s, pit.south)];
          const out: [number, number, number, number][] = [[w, pw, n, s], [pe, e, n, s], [pw, pe, n, pn], [pw, pe, ps, s]];
          return out.filter(([a, b, c, d]) => b - a > 1e-6 && d - c > 1e-6);
        });
      }
      for (const [w, e, n, s] of pieces) {
        const [cx, cz, hx, hz] = [(w + e) / 2, (n + s) / 2, (e - w) / 2, (s - n) / 2];
        this.addGround(this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(cx, -0.5, cz)).handle);
      }
    }
    this.ramps = rampsIn(layout.lands);
    // People can't walk through a ramp's concrete (cars drive up it: carGround): a block of half its height, which they vault.
    for (const r of this.ramps) {
      const hx = r.dx === 0 ? RAMP_WIDTH / 2 : RAMP_LENGTH / 2;
      const hz = r.dx === 0 ? RAMP_LENGTH / 2 : RAMP_WIDTH / 2;
      const block = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, RAMP_HEIGHT / 2, hz).setTranslation(r.x + r.dx * (RAMP_LENGTH / 2), RAMP_HEIGHT / 2, r.z + r.dz * (RAMP_LENGTH / 2)));
      this.carSkips.add(block.handle);
    }
    this.bridges = bridgesOf(layout.lands);
    this.bridges.forEach((b, i) => this.addBridge(b, i));
    this.viaducts = this.coreViaducts = buildViaductIndex(layout.viaducts ?? []);
    for (const c of viaductColliders(this.viaducts.viaducts)) {
      const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation(c.q));
      // The deck is ground (people stand on it, cars ride its profile: carGround); its barriers stop everything.
      if (c.kind === 'deck') this.addGround(collider.handle);
      if (c.joined) this.joinedWalls.set(collider.handle, c.joined);
    }
    // The highway's piers and pylons: boats, aircraft and anyone off the deck meet the concrete that's drawn.
    if (this.viaducts.viaducts.some((v) => v.id === HIGHWAY_EB.id)) {
      for (const c of highwayStructureColliders()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation(c.q));
      // The ramps' barrier noses and the crash cushions in front of the exits'.
      for (const c of noseColliders()) {
        const q = { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) };
        this.world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation(q));
      }
      // The median's crash cushions and the parapets' sloped ends: cars meet the shapes that are drawn.
      for (const hull of highwayTerminalHulls()) this.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(hull))!);
    }
    // The camp under the highway on Cayo Pilar (world/pilar-camp.ts): its tents, drums, cars and the bigger things people keep.
    if (layout.lands.some((l) => l.name === CAYO_PILAR_NAME)) {
      for (const b of pilarCampStatics()) {
        const half = Math.sin(b.yaw / 2);
        this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: half, z: 0, w: Math.cos(b.yaw / 2) }));
      }
    }
    // The Mudshark Tunnel's walls, its roof and its cuts' retaining walls (world/mudshark-tunnel.ts).
    if (this.tunnel) for (const c of tunnelStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation(c.q));
    for (let i = 0; i < this.bridges.length; i++) this.bridgeAngles.push(0);
    // Seawalls round every land but a zone's (those come with buildZone).
    this.addSeawalls(layout.lands.filter((l) => !l.zone), layout.lands);
    for (const l of layout.lands) if (l.zone) (this.zoneLands.get(l.zone) ?? this.zoneLands.set(l.zone, []).get(l.zone)!).push(l);
    this.lands = layout.lands;
    this.miamiGround = this.zoneLands.has('miami') ? groundFieldOf(layout.lands) : null;
    this.piers = layout.lands.filter((l) => l.piled);
    this.reliefs = layout.lands.filter((l) => l.relief && l.outline);
    for (const l of this.reliefs) {
      const def = NATURAL_ISLES.find((c) => c.name === l.name && c.made);
      if (def) this.madeOn.set(l, def);
    }
    this.sunbreakLand = this.reliefs.find((l) => l.name === PALM_CAY.name);
    // Mangrove Key's red mangroves (a cylinder round each trunk and its roots' heart: walkers, swimmers and boats go
    // round them), and its overlook's deck, stair and rails (world/mangrove-key.ts), where the layout has the key.
    this.mangroveLand = this.reliefs.find((l) => l.name === MANGROVE_KEY.name);
    if (this.mangroveLand) {
      for (const t of mangroveCores()) this.world.createCollider(RAPIER.ColliderDesc.cylinder(t.halfHeight, t.radius).setTranslation(t.x, t.y, t.z));
      for (const b of overlookStatics()) {
        const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
        if (b.ground) this.addGround(collider.handle);
      }
    }
    // Sawgrass Island's mangrove thicket, where the layout has the island: walls along the inside of its coast and round
    // its islets that walkers, swimmers and boats can't push through (bullets, rockets and aircraft pass: the foliage).
    if (layout.lands.includes(GLADE_MOUND_LAND)) {
      for (const t of gladeThickets()) {
        const q = { x: 0, y: Math.sin(t.yaw / 2), z: 0, w: Math.cos(t.yaw / 2) };
        this.thickets.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(t.hx, t.hy, t.hz).setTranslation(t.x, t.y, t.z).setRotation(q)).handle);
      }
      // Its visitor works (world/glades-station.ts): the boardwalk, the observation tower and the ranger station. Their
      // decks, treads and porch are stood on through slopeAt (gladeWorksStand); the rest stops walkers, boats and shots.
      this.gladeWorks = true;
      // And the smuggler's camp on Gumbo Limbo Hammock (world/glades-camp.ts): the shack, its porch, steps and dock, the wreck's tail.
      for (const b of [...gladeWorksStatics(), ...campStatics()]) {
        // The yaw, then the pitch about the box's own z (a ramp's slope).
        const [sy, cy, sp, cp] = [Math.sin(b.yaw / 2), Math.cos(b.yaw / 2), Math.sin((b.pitch ?? 0) / 2), Math.cos((b.pitch ?? 0) / 2)];
        const q = { x: sy * sp, y: sy * cp, z: cy * sp, w: cy * cp };
        const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation(q));
        if (b.ground) this.addGround(collider.handle);
      }
    }
    // The edge of the sea: invisible walls far out on the water, for swimmers and boats, from below the deepest seabed
    // to well over a boat. And the fence round the pocket rooms south of the mainland (the client marks it with buoys).
    {
      const [bottom, top] = [WATER_LEVEL - DEEP_DEPTH - 3, 16];
      const [hy, y] = [(top - bottom) / 2, (top + bottom) / 2];
      const ring = ({ west, east, north, south }: Bounds, out: number) => {
        const [cx, cz, hx, hz] = [(west + east) / 2, (north + south) / 2, (east - west) / 2, (south - north) / 2];
        for (const [x, z, wx, wz] of [[east + out, cz, 1, hz + 2], [west - out, cz, 1, hz + 2], [cx, south + out, hx + 2, 1], [cx, north - out, hx + 2, 1]] as const) {
          this.bayWalls.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(wx, hy, wz).setTranslation(x, y, z)).handle);
        }
      };
      // Round the sea's outline (the bay and Sawgrass Island's annex), a metre out past it.
      for (const w of seaWalls()) {
        const [cx, cz] = [(w.x0 + w.x1) / 2 + w.nx, (w.z0 + w.z1) / 2 + w.nz];
        const [hx, hz] = w.nx === 0 ? [Math.abs(w.x1 - w.x0) / 2 + 2, 1] : [1, Math.abs(w.z1 - w.z0) / 2 + 2];
        this.bayWalls.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, y, cz)).handle);
      }
      ring(POCKET_ZONE, -1);
    }
    for (const b of layout.buildings) {
      if (b.open || b.kind === 'base' || b.kind === 'airport') continue; // walk-in (below), or the base's and airport's own solids
      // A destructible building is built from chunks by addChunk.
      if (b.destructible) continue;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x, b.h / 2, b.z));
    }
    // The casino's pocket room, south of the map: floor, walls and the blackjack table.
    // The hero towers' pocket rooms beside it: a lobby and floors each.
    for (const b of [...CASINO_STATICS, ...FORECOURT_STATICS, ...GARDEN_STATICS, ...TERRACE_STATICS, ...TOWER_STATICS]) {
      const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
      if (b.ry) desc.setRotation({ x: 0, y: Math.sin(b.ry / 2), z: 0, w: Math.cos(b.ry / 2) });
      this.world.createCollider(desc);
    }
    // Club Lucero's velvet rope and valet stand, where the layout has the club.
    if (layout.buildings.some((b) => b.id === LUCERO.id)) for (const b of LUCERO_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Its interior, where the layout has it walk-in: walls, the stage, the bar, booths and the VIP lounge.
    if (layout.buildings.some((b) => b.id === LUCERO.id && b.open)) for (const b of luceroStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The terrace pool's floor and steps: walkers stand on them, swimmers float over them (stepSwim keeps them off the floor).
    // The supercar turntables: low marble drums that are ground (people step up onto them, cars drive over: carGround).
    if (quay) for (const t of TURNTABLES) this.addGround(this.world.createCollider(RAPIER.ColliderDesc.cylinder(TURNTABLE.height / 2, t.radius).setTranslation(t.x, TURNTABLE.height / 2, t.z)).handle);
    this.quay = quay;
    if (quay) for (const b of TERRACE_POOL_FLOORS) this.poolFloors.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
    // Lantern Point's walk-in mansions (where the layout has them): only the low pieces on the ground that never fall
    // (steps, kerbs, the pool's coping). Their walls, glass, slabs and columns are destructible chunks and their furniture
    // fixtures, which the simulation adds (addChunk, addFixture) from its Destruction.
    for (const house of housesIn(layout.buildings)) for (const b of houseChunks(house, 0).statics) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The walk-in bank on Harbor Key (where the layout has it): walls, glass, counter, vault and furniture. Its vault
    // door (below) is shut until the vault opens.
    // Caffè Lanterna, where the layout has Lantern Point's café: only its terrace's tables and planters. Its walls, glass
    // and roof are destructible chunks and its room's furniture fixtures (addChunk, addFixture).
    if (layout.buildings.some((b) => b.id === CAFE.id && b.open)) for (const b of cafeFixedStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    this.hasBank = layout.buildings.some((b) => b.id === BANK_BUILDING_ID && b.open);
    // Only the vault's block: the rest of the bank is destructible chunks, its furniture fixtures (bank/chunks.ts).
    if (this.hasBank) for (const b of bankChunks(0).statics) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The other branches (Ephue Bank on Cayo Pilar) stand whole: the same building's solid parts and furniture, moved.
    const branches = bankSitesIn(layout.buildings);
    for (const site of branches) {
      if (site.destructible) continue;
      for (const b of bankStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x + site.dx, b.y, b.z + site.dz));
    }
    // Harbor Key Market's counters, where the layout has the market halls.
    if (layout.buildings.some((b) => b.kind === 'market')) for (const b of MARKET_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Palazzo Mare's pool floor and steps: swimmers float over them.
    if (palazzo) for (const b of MARE_POOL_FLOORS) this.poolFloors.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
    if (casa) for (const b of CASA_POOL_FLOORS) this.poolFloors.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
    if (strip) {
      for (const p of STRIP_POOLS) {
        for (const b of stripPoolFloors(p)) this.poolFloors.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
        for (const b of stripPoolWalls(p)) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      }
    }
    // Lantern Point's estate grounds (hedges, gate piers, pools, topiary pots) and Lantern Park (the fountain, seat
    // walls, benches, pergola, masts, cart and the overlook's furniture), where the layout has Lantern Point.
    if (layout.lands.some((l) => l.name === LANTERN_POINT.name)) for (const b of [...GROUNDS_STATICS, ...PARK_STATICS]) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Hand-placed palms' trunks on the keys and North Point (CayDef `palms`; the fronds and the lean overhead are drawn only).
    for (const c of NATURAL_ISLES) {
      const isle = c.palms && this.reliefs.find((l) => l.name === c.name);
      if (!isle) continue;
      atIsle(isle, () => {
        for (const p of c.palms!) {
          const y = isleFieldAt(isleField(isle), p.x, p.z) ?? 0;
          this.world.createCollider(RAPIER.ColliderDesc.cylinder(PALM_TRUNK.h / 2, PALM_TRUNK.r).setTranslation(p.x, y + PALM_TRUNK.h / 2 - 0.2, p.z));
        }
      });
    }
    // North Point's dune walkovers and fishing pier (world/north-point-works.ts): decks stood on through slopeAt
    // (northPointStand), the skirts under the low decks, the pier's piles and every rail.
    if (layout.lands.includes(NORTH_POINT_ISLE)) {
      this.northPointWorks = true;
      atIsle(NORTH_POINT_ISLE, () => {
        for (const b of northPointStatics()) {
          const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
          if (b.pitch) desc.setRotation({ x: 0, y: 0, z: Math.sin(b.pitch / 2), w: Math.cos(b.pitch / 2) });
          const collider = this.world.createCollider(desc);
          if (b.ground) this.addGround(collider.handle);
        }
      });
    }
    // The Strip's boardwalk (world/strip-works.ts): its decks stood on through slopeAt (stripWorksStand), the closed space
    // under them and its rails.
    if (layout.lands.includes(STRIP_BEACH)) {
      this.stripWorks = true;
      for (const b of stripWorksStatics()) {
        const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
        if (b.tilt) {
          const [sn, c] = [Math.sin(b.tilt.angle / 2), Math.cos(b.tilt.angle / 2)];
          desc.setRotation(b.tilt.axis === 'x' ? { x: sn, y: 0, z: 0, w: c } : { x: 0, y: 0, z: sn, w: c });
        }
        const collider = this.world.createCollider(desc);
        if (b.ground) this.addGround(collider.handle);
      }
    }
    // Isla Larga's dressing (world/isla-dressing.ts), where the layout has the island: its palms' and oaks' trunks, the
    // garden walls, the beach's loungers, umbrella poles and lifeguard towers, the park's shelters, playground and seats.
    // The Strip's beach dressing (world/strip-dressing.ts) the same way: its palms, loungers, towers and seats.
    const dressings = [
      ...(layout.lands.includes(ISLA_LARGA) ? [{ dressing: islaDressing(), town: true }] : []),
      ...(layout.lands.includes(STRIP_BEACH) ? [{ dressing: stripDressing(), town: false }] : []),
    ];
    for (const { dressing, town } of dressings) {
      for (const t of islaTrunks(dressing)) this.world.createCollider(RAPIER.ColliderDesc.cylinder(t.h / 2, t.r).setTranslation(t.x, t.h / 2, t.z));
      for (const b of islaStatics(dressing, town)) {
        const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
        if (b.ry) desc.setRotation({ x: 0, y: Math.sin(b.ry / 2), z: 0, w: Math.cos(b.ry / 2) });
        this.world.createCollider(desc);
      }
    }
    // Palm Cay's hammock trees' trunks (world/palm-cay-hammock.ts; their crowns are drawn only).
    const palmIsle = this.reliefs.find((l) => l.name === PALM_CAY.name);
    if (palmIsle) {
      atIsle(palmIsle, () => {
        for (const t of hammockTrees(PALM_CAY)) this.world.createCollider(RAPIER.ColliderDesc.cylinder(HAMMOCK_TRUNK.h / 2, HAMMOCK_TRUNK.r).setTranslation(t.x, t.y + HAMMOCK_TRUNK.h / 2 - 0.2, t.z));
      });
    }
    // Turtle Rocks' shore outcrops and loose boulders (world/turtle-rocks.ts), where the layout has the key.
    const turtle = layout.lands.find((l) => l.name === TURTLE_ROCKS.name);
    if (turtle) {
      atIsle(turtle, () => {
        for (const b of turtleStoneBoxes()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) }));
        // And its coastal battery's walls (world/turtle-battery.ts): its floors are stood on through slopeAt (batteryStand).
        for (const b of batteryWalls()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) }));
      });
      this.battery = true;
    }
    // The Beach Club's deck, stairs and furniture, where the layout has Harbor Key's beach. (The sunbeds, the
    // basketball hoop and the volleyball net are knockable props: addProp.)
    if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) {
      for (const b of CLUB_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      // The deck's paving is ground a car drives up onto (carGround), not a wall; people step up onto it.
      for (const b of CLUB_DECK_SLABS) this.addGround(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
      this.club = true;
      // The club pool's floor and steps: swimmers float over them (stepSwim keeps them off the floor).
      for (const b of CLUB_POOL_FLOORS) this.poolFloors.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
      // And the skate park's rails.
      for (const b of SKATE_STATICS) this.skateRails.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
      // And the lifeguard stands' stilts.
      for (const b of LIFEGUARD_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    }
    // The military base's fence, watchtowers, booth, tanks, masts and barriers, where the layout has the island.
    if (hasBase(layout)) {
      for (const b of BASE_STATICS) {
        const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
        if (b.ry) desc.setRotation({ x: 0, y: Math.sin(b.ry / 2), z: 0, w: Math.cos(b.ry / 2) });
        this.world.createCollider(desc);
      }
      // The radome: its drum and the ball above it.
      const radome = layout.buildings.find((b) => b.id === 'base-radome');
      if (radome) {
        this.world.createCollider(RAPIER.ColliderDesc.cylinder(RADOME_SHAPE.drumH / 2, RADOME_SHAPE.drumR).setTranslation(radome.x, RADOME_SHAPE.drumH / 2, radome.z));
        this.world.createCollider(RAPIER.ColliderDesc.ball(RADOME_SHAPE.ballR).setTranslation(radome.x, RADOME_SHAPE.ballY, radome.z));
      }
      // Round tanks get round colliders, so no invisible box corner stands out past the steel.
      for (const t of FUEL_TANKS) this.world.createCollider(RAPIER.ColliderDesc.cylinder(t.h / 2, t.r).setTranslation(t.x, t.h / 2, t.z));
    }
    // The airport's buildings, fence, masts and what stands parked on its apron, where the layout has the island.
    if (hasAirport(layout)) {
      for (const b of airportStatics()) {
        const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
        if (b.ry) desc.setRotation({ x: 0, y: Math.sin(b.ry / 2), z: 0, w: Math.cos(b.ry / 2) });
        this.world.createCollider(desc);
      }
    }
    // Each branch's vault door, shut. A layout without a branch (a test block) has no vault door standing on its own somewhere.
    const d = VAULT_DOOR_BOX;
    for (const site of BANK_SITES) {
      this.vaultDoors[site.index] = branches.includes(site) ? this.world.createCollider(RAPIER.ColliderDesc.cuboid(d.hx, d.hy, d.hz).setTranslation(d.x + site.dx, d.y, d.z + site.dz)) : null;
    }
    // Pelican Fuel's pump islands, where the layout has the station.
    if (layout.buildings.some((b) => b.kind === 'fuel')) {
      for (const b of FUEL_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    }
    // The East Quay high-dive tower, where the layout has the marina spine.
    if (hasDiveTower(layout.lands)) for (const b of DIVE_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The East Quay fuel dock's pump, where the layout has the jetty head.
    if (layout.lands.some((l) => l.name === 'East Quay jetty head')) {
      for (const b of DOCK_PUMP_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      // ...and the rental shack at the head's east end (world/rental-shack.ts).
      for (const b of rentalShackStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      // ...and the fish stall's counter on the head's north edge (fish-market.ts).
      for (const b of fishStallStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    }
    // Fort Boomer's walls (world/fort-boomer.ts), where the layout has its moat (on Cayo Pilar's headland).
    if (layout.lands.some((l) => l.basin === FORT_MOAT)) {
      for (const b of fortStatics()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: Math.sin(b.ry! / 2), z: 0, w: Math.cos(b.ry! / 2) }));
      for (const hull of fortBastions()) this.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(hull))!);
      // ...and its furniture: the casemates' guns, bunks, casks and crates, and the shot by every gun (world/fort-furniture.ts).
      for (const { box: b } of fortProps()) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: Math.sin(b.ry! / 2), z: 0, w: Math.cos(b.ry! / 2) }));
    }
    this.probe = this.world.createCollider(RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS).setTranslation(PROBE_PARK.x, PROBE_PARK.y, PROBE_PARK.z));
    this.controller = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.controller.setSlideEnabled(true);
    this.controller.enableAutostep(0.3, 0.2, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
    this.unsnapped = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.unsnapped.setSlideEnabled(true);
    this.unsnapped.enableAutostep(0.3, 0.2, false);
    this.unsnapped.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
    this.stepless = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.stepless.setSlideEnabled(true);
    this.stepless.enableSnapToGround(0.3);
    this.stepless.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
    this.bare = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.bare.setSlideEnabled(true);
    this.bare.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
    this.swimController = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.swimController.setSlideEnabled(true);
    // The shipwreck on the deep floor (shipwreck.ts): its hull, decks and bulkheads stop swimmers, shots and the camera.
    // swim.ts finds its floors and ceilings itself; these meet a diver swimming into a wall.
    for (const b of PLACED_WRECK_BOXES) {
      const half = b.yaw / 2;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }));
    }
    this.refresh();
  }

  /**
   * A raised bridge: its deck as tilted slabs (ground: people and cars stand on its profile, shots meet it), its
   * parapets (shots only), and along each side an invisible wall from the bay floor up past head height over the
   * parapet and out past the deck's edge, one flat face for walkers and cars to slide along.
   */
  private addBridge(b: Bridge, index: number): void {
    const stations = deckStations(b);
    // Everything is laid out in the bridge's own frame (bridge.ts) and turned onto the world as it's placed.
    const slab = (s: ReturnType<typeof deckSlabs>[number], i: number) => {
      const pose = framePose(b, s.y, s.z, s.x, 2 * Math.atan2(s.qx, s.qw));
      const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz).setTranslation(pose.x, pose.y, pose.z).setRotation(pose.q));
      const leaf = leafOf(b, stations[i]!, stations[i + 1]!);
      if (leaf) this.leafHandles.add(collider.handle);
      if (leaf) this.leaves.push({ collider, bridge: index, hinge: leaf.hinge, sense: leaf.sense, x: s.x, y: s.y, z: s.z, phi: 2 * Math.atan2(s.qx, s.qw) });
      return collider.handle;
    };
    // An upright box in the bridge's frame: an east-west bridge's swaps its extents.
    const upright = (lx0: number, lx1: number, y0: number, y1: number, lz0: number, lz1: number) => {
      const [cx, cz] = toWorld(b, (lx0 + lx1) / 2, (lz0 + lz1) / 2);
      const [hx, hz] = b.axis === 'ew' ? [(lz1 - lz0) / 2, (lx1 - lx0) / 2] : [(lx1 - lx0) / 2, (lz1 - lz0) / 2];
      return RAPIER.ColliderDesc.cuboid(hx, (y1 - y0) / 2, hz).setTranslation(cx, (y0 + y1) / 2, cz);
    };
    deckSlabs(b).forEach((s, i) => this.addGround(slab(s, i)));
    const half = b.width / 2;
    for (const side of [-1, 1]) {
      const [x0, x1] = side < 0 ? [b.x - half, b.x - half + BRIDGE_PARAPET] : [b.x + half - BRIDGE_PARAPET, b.x + half];
      deckSlabs(b, x0, x1, PARAPET_HEIGHT, PARAPET_HEIGHT).forEach((s, i) => this.addGround(slab(s, i)));
      // From just above a swimmer's head (they pass under the deck) to far over a walker's.
      const foot = BRIDGE_RAIL_FOOT;
      const top = PARAPET_HEIGHT + RAIL_HEIGHT;
      const inner = side < 0 ? x1 + RAIL_PROUD : x0 - RAIL_PROUD;
      const outer = side < 0 ? x0 - SEAWALL_THICKNESS : x1 + SEAWALL_THICKNESS;
      const [a, c] = [Math.min(inner, outer), Math.max(inner, outer)];
      this.rails.add(this.world.createCollider(upright(a, c, foot, top, b.north, b.south)).handle);
    }
    // What stands in the water: the bents' columns and the leaf piers, up to the deck's soffit over them (the lowest
    // of it: a leaf pier runs back under the top of a ramp). Clear of the road, so a car's box, level on the grade, never
    // catches a pier's top.
    const floor = WATER_LEVEL - FLOOR_DEPTH - 0.5;
    for (const f of localFootprints(b)) {
      const top = Math.min(deckAt(b, f.z0)!.h, deckAt(b, f.z1)!.h) - DECK_DEPTH;
      this.world.createCollider(upright(f.x0, f.x1, floor, top, f.z0, f.z1));
    }
  }

  /** Opens or shuts the bank vault door. The server and every client switch it as the vault phase changes. */
  setVaultOpen(open: boolean, site = 0): void {
    const door = this.vaultDoors[site];
    if (!door || door.isEnabled() === !open) return;
    door.setEnabled(!open);
    this.dirty = true;
  }

  get vaultOpen(): boolean {
    return this.vaultOpenAt(0);
  }

  /** Whether a branch's vault door stands open (or there is no such branch). */
  vaultOpenAt(site: number): boolean {
    return !this.vaultDoors[site]?.isEnabled();
  }

  addCharacter(id: number, x: number, y: number, z: number): void {
    this.characters.set(id, centre(x, y, z));
  }

  /** Adds a collider (by handle) to the ground's set and its collision group. */
  private addGround(handle: number): void {
    this.ground.add(handle);
    this.world.getCollider(handle).setCollisionGroups(GROUND);
  }

  removeCharacter(id: number): void {
    this.characters.delete(id);
  }

  hasCharacter(id: number): boolean {
    return this.characters.has(id);
  }

  /** Teleports a character (spawn, reconcile, leaving a car). */
  placeCharacter(id: number, x: number, y: number, z: number): void {
    if (this.characters.has(id)) this.characters.set(id, centre(x, y, z));
  }

  /**
   * Moves a character by `dx, dz`, sliding along walls. Other characters are
   * ignored so the client's prediction (which can't know where others are
   * exactly) matches the server. Returns the resolved feet position.
   */
  /** `height`: how tall they stand (m; less crouched or prone), for ducking under an aircraft's wing (clearOfHulls). */
  /** `leaping`: in a jump's arc (jump.ts), which may carry them over the gap between raised leaves; on foot the gap is an edge. */
  moveCharacter(id: number, dx: number, dz: number, height = STANDING_HEIGHT, leaping = false): { x: number; y: number; z: number } {
    let t = this.character(id);
    // Left in the gap as the leaves lifted: onto the nearer leaf's tip (not while a jump is carrying them across it).
    for (let i = 0; i < this.bridges.length && !leaping; i++) {
      const b = this.bridges[i]!;
      if (!overBridge(b, t.x, t.z) || deckHeight([b], t.x, t.z, [this.bridgeAngles[i]!]) !== null) continue;
      const [lx, lz] = toLocal(b, t.x, t.z);
      const [x, z] = toWorld(b, lx, nearestTip(b, lz, this.bridgeAngles[i]!));
      t = centre(x, deckHeight([b], x, z, [this.bridgeAngles[i]!]) ?? 0, z);
    }
    const feet0 = t.y - CAPSULE_LIFT;
    if (this.slopeAt(t.x, t.z, feet0) !== undefined) {
      // On a beach's slope or a bridge's deck: slide along whatever stands there at this height (not the ground
      // slabs or the deck's, which the controller would climb or snap to in steps), and stand on the slope's
      // profile where the move ends.
      this.ensureSunbreak(t.x, t.z);
      const move = this.sweep(this.swimController, t, dx, dz, undefined, SLOPE_QUERY);
      let x = t.x + move.x;
      let z = t.z + move.z;
      // Not off a raised leaf's end into the gap, unless leaping: the jump clears it (a jump that falls short is put on the tip next move).
      if (!leaping && deckHeight(this.bridges, x, z, this.bridgeAngles) === null) [x, z] = [t.x, t.z];
      const slope = this.slopeAt(x, z, feet0) ?? 0;
      // Over a drop (the edge of a cave's open cut): left at this height, and the fall (fall.ts) takes them down.
      const feet = Math.fround(slope < feet0 - SLOPE_DROP ? feet0 : slope);
      const next = centre(x, feet, z);
      this.characters.set(id, next);
      return { x: next.x, y: feet, z: next.z };
    }
    // No downward push: the capsule rides CONTROLLER_OFFSET above the feet, and snap-to-ground
    // brings players down off rubble. Pushing down into the offset made the controller return
    // zero movement for a tick every second or so, a stall that differed between server and
    // client and showed as 10 to 30 cm corrections.
    // Aircraft hulls are left to clearOfHulls, which knows how tall they stand.
    // On the floor, swept without the snap (unsnapped), which only moves y: x and z stand either way. Up off the floor
    // (a stair, rubble, an upper storey) the snap counts, so the sweep has it from the start.
    const onFloor = feet0 <= this.floorAt(t.x, t.z, feet0) + FLOOR_SLACK;
    let move = this.walk(t, dx, dz, onFloor);
    // Store the capsule at exactly the returned feet height. The client's
    // prediction re-places characters from snapshots, so any hidden offset here
    // (the controller's skin, ground snapping) would make the two sides diverge.
    let nx = t.x + move.x;
    let nz = t.z + move.z;
    if (this.hulls.size) [nx, nz] = this.clearOfHulls(t.x, t.z, nx, nz, t.y - CAPSULE_LIFT, height);
    // Stepping off the sand's edge onto a beach's slope, or onto a bridge's ramp.
    // (Not down in the Sunbreak Caves' flooded level, where the key's ground is far overhead.)
    const beach = feet0 < WATER_LEVEL - 2 && this.slopeAt(nx, nz, feet0) === undefined ? undefined : this.slopeAt(nx, nz);
    let feet = beach;
    if (feet === undefined) {
      const floor = this.floorAt(nx, nz, t.y - CAPSULE_LIFT);
      // The snap (move.y down by up to 0.3 m, only when it isn't already rising) can only change max(floor, feet) when
      // the unsnapped feet stand above the floor: off a step, on rubble or an upper storey. Sweep again with it there.
      let snapped = !onFloor;
      if (!snapped && move.y <= 0 && t.y + move.y - CAPSULE_LIFT > floor + FLOOR_SLACK) {
        move = this.walk(t, dx, dz, false);
        snapped = true;
      }
      // Unsnapped, level with the floor: where the snap would have put them.
      feet = !snapped && move.y <= 0 ? floor : Math.max(floor, t.y + move.y - CAPSULE_LIFT);
    } else feet = Math.fround(feet);
    const next = centre(nx, feet, nz);
    this.characters.set(id, next);
    return { x: next.x, y: feet, z: next.z };
  }

  /**
   * The lowest anyone can stand at (x, z): the top of the land's ground slab, 0, or a pit's floor. Feet never go
   * below it, and a walker this close to it has nowhere to fall (fall.ts).
   */
  /** `ref`: the feet's height now (down in the Sunbreak Caves' flooded level there's rock under the key's floor). */
  floorAt(x: number, z: number, ref?: number): number {
    if (ref !== undefined && ref < WATER_LEVEL - 2 && this.sunbreakLand && inSunbreakFlood(x, ref + 1, z, 0.5)) return FLOOD_FLOOR - 2;
    // In the Sunbreak Caves the floor lies a little below the key's coast.
    if (this.sunbreakLand && nearSunbreak(x, z)) {
      const c = sunbreakColumn(x, z, naturalPalm(x, z));
      if (c.inside) return Math.min(0, c.floor);
    }
    for (const p of this.pits) if (x > p.west && x < p.east && z > p.north && z < p.south) return p.floor;
    for (const b of this.basins) {
      const g = basinGround(b, x, z);
      if (g !== undefined) return g;
    }
    // Inside the Mudshark Tunnel (under its roof, or down in a cut): its road.
    if (this.tunnel) {
      const road = tunnelRoadAt(x, z, ref ?? Infinity);
      if (road !== undefined) return road;
    }
    // On Miami's land with height data: its one ground (nothing to ask without data: the datum is street level).
    if (this.miamiGround) {
      for (const l of this.zoneLands.get('miami')!) if (l.kind !== 'bridge' && insideLand(l, x, z)) return miamiGroundY(x, z, this.miamiGround);
    }
    return 0;
  }

  /**
   * How far a character could drop before their feet meet something, looking at most `reach` down, or null when
   * there's nothing that close: a slim capsule swept down from where they stand, against everything but people and
   * vehicles (which move differently on the server and in prediction).
   */
  groundBelow(id: number, reach: number): number | null {
    this.flushStatics();
    const t = this.character(id);
    this.ensureSunbreak(t.x, t.z);
    // The feeler's bottom sits where the character's does, CONTROLLER_OFFSET above the feet: the gap to the ground is
    // the sweep's distance less that.
    const at = { x: t.x, y: t.y - (PLAYER_RADIUS - FEELER_RADIUS), z: t.z };
    const hit = this.world.castShape(at, IDENTITY, { x: 0, y: -1, z: 0 }, this.feeler, 0, reach + CONTROLLER_OFFSET, false, undefined, undefined, this.probe, undefined, (c) => !this.isCharacter(c) && !this.vehicleNotDeck(c.handle) && !this.thickets.has(c.handle));
    const gap = hit ? Math.max(0, hit.time_of_impact - CONTROLLER_OFFSET) : null;
    // What's stood on through slopeAt with no collider of its own (Turtle Rocks' battery, the overlook's and Sawgrass
    // Island's decks) is ground too: a fall, a jump's drop or a jetpack landing comes down on it, not through it onto
    // whatever lies underneath (the battery's pad), to be popped back up by the next step's walk.
    const feet = t.y - CAPSULE_LIFT;
    const stand = this.slopeAt(t.x, t.z, feet);
    if (stand === undefined || stand > feet + SLOPE_DROP || feet - stand > reach) return gap;
    const onStand = Math.max(0, feet - stand);
    return gap === null ? onStand : Math.min(gap, onStand);
  }

  /**
   * How far a character could rise before their head meets something, looking at most `reach` up, or null when nothing
   * is that close: groundBelow's feeler swept upward (a jetpack flyer under a roof or a balcony).
   */
  headroom(id: number, reach: number): number | null {
    this.flushStatics();
    const t = this.character(id);
    const at = { x: t.x, y: t.y + (PLAYER_RADIUS - FEELER_RADIUS), z: t.z };
    const hit = this.world.castShape(at, IDENTITY, { x: 0, y: 1, z: 0 }, this.feeler, 0, reach + CONTROLLER_OFFSET, false, undefined, undefined, this.probe, undefined, (c) => !this.isCharacter(c) && !this.vehicleNotDeck(c.handle) && !this.thickets.has(c.handle));
    if (!hit) return null;
    return Math.max(0, hit.time_of_impact - CONTROLLER_OFFSET);
  }

  /**
   * Moves someone in the air by `dx, dz` with their feet at `y` (set by the fall, not by the ground), sliding along
   * walls and anything else at their height. Returns the resolved position.
   */
  moveAirborne(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.vehicleNotDeck(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /**
   * Moves a swimmer by `dx, dz` at feet height `y` (set by the swim model, not by the ground),
   * sliding along seawalls. Other characters and vehicles are ignored here: swimmers are pushed
   * off hulls by the simulation, which knows where the boats are. Returns the resolved position.
   */
  moveSwimmer(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    if (nearArches(t0.x, t0.z, ARCH_REACH)) this.ensureArches();
    if (nearCaves(t0.x, t0.z, ARCH_REACH)) this.ensureCaves();
    if (y < WATER_LEVEL && nearSunbreakFlood(t0.x, t0.z, SUNBREAK_REACH)) this.ensureSunbreak(t0.x, t0.z);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.swimmerPasses(other.handle) && !this.vehicleWalls.has(other.handle) && !this.poolFloors.has(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /**
   * Moves a rider by `dx, dz` with their feet at `y` (set by the ride, not by the ground: ride.ts finds the floor),
   * sliding along walls, cars and anything else at their height. The ground slabs, other people and the skate park's
   * rails are left out. Returns the resolved position.
   */
  moveRider(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.ground.has(other.handle) && !this.skateRails.has(other.handle) && !this.vehicleWalls.has(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /** The height of a beach's slope or a bridge's deck under (x, z), or undefined over flat ground (and the water). */
  /** `ref`: the feet's height now, where the ground has two storeys (a cave under a key's ground): which one they're on. */
  slopeAt(x: number, z: number, ref?: number): number | undefined {
    const y = this.slopeUnder(x, z, ref);
    // A jetty on piles over a beach (a key's landing, the ranger station's dock): its deck, not the sand below it, for
    // anyone up at its level (the deck's slab is ground, which the slope's sweep leaves out).
    if (y !== undefined && y < 0 && (ref === undefined || ref > -PIER_STEP)) {
      for (const l of this.piers) if (x >= l.west && x <= l.east && z >= l.north && z <= l.south) return 0;
    }
    return y;
  }

  private slopeUnder(x: number, z: number, ref?: number): number | undefined {
    const deck = deckHeight(this.bridges, x, z, this.bridgeAngles);
    // The gap between raised leaves has no ground of its own: what stands there is the leaf's tip (barred() keeps people off).
    if (deck !== undefined) return deck ?? undefined;
    // Sawgrass Island's boardwalk, observation tower and station porch (by storey in the tower: `ref` picks it).
    if (this.gladeWorks) {
      const works = gladeWorksStand(x, z, ref) ?? campStand(x, z, ref);
      if (works !== undefined) return works;
    }
    // North Point's walkovers and pier (over the dunes, the beach and the surf).
    if (this.northPointWorks) {
      const deck = northPointStand(x, z, ref);
      if (deck !== undefined) return deck;
    }
    // The Strip's boardwalk.
    if (this.stripWorks) {
      const deck = stripWorksStand(x, z, ref);
      if (deck !== undefined) return deck;
    }
    // On a key's hills and its beaches: the heightfield's own surface, so walkers go up and down its slopes smoothly and
    // stand exactly where the collider (and the drawn ground) is.
    for (const l of this.reliefs) {
      if (x < l.west - BEACH_REACH || x > l.east + BEACH_REACH || z < l.north - BEACH_REACH || z > l.south + BEACH_REACH) continue;
      // On made ground standing on the isle (the Strip's blocks), the made land is the ground, not the isle's field under it.
      const made = this.madeOn.get(l);
      if (made && inMade(made, x, z)) continue;
      if (polygonDistance(l.outline!, x, z) > BEACH_REACH) continue;
      if (l === this.sunbreakLand) {
        // Down in the caves' flooded level the floor is its rock's (the tiles' floor colliders), not the key's top.
        if (ref !== undefined && ref < WATER_LEVEL - 2 && inSunbreakFlood(x, ref + 1, z, 0.5)) return undefined;
        const cave = sunbreakStand(x, z, ref, naturalPalm);
        if (cave !== undefined) return cave;
      }
      if (l === this.mangroveLand) {
        const deck = overlookStand(x, z, ref);
        if (deck !== undefined) return deck;
      }
      const y = isleSurfaceAt(l, x, z);
      // Turtle Rocks' battery: its berm, gun platforms, stairs and roof, never under the levelled pad round it.
      if (this.battery && y !== undefined) {
        const on = batteryStand(x, z);
        if (on !== undefined) return Math.max(on, y);
      }
      if (y !== undefined) return y;
    }
    return beachGround(this.lands, x, z);
  }

  /**
   * Whether the gap between a bridge's raised leaves lies just ahead of someone standing on a leaf at (x, z), heading
   * (dx, dz): the walk holds them at the tip, and a jump from there is what carries them across (sim.ts).
   */
  gapAhead(x: number, z: number, dx: number, dz: number): boolean {
    if (!this.bridges.length || deckHeight(this.bridges, x, z, this.bridgeAngles) == null) return false;
    for (const reach of [0.3, 0.6, 0.9]) if (deckHeight(this.bridges, x + dx * reach, z + dz * reach, this.bridgeAngles) === null) return true;
    return false;
  }

  /** Where a car's wheels (or a pedestrian's feet) stand at (x, z): a bridge's deck, a beach, else the street. */
  roadAt(x: number, z: number, ref = Infinity): number {
    return this.carGround(x, z, ref).y;
  }

  private character(id: number): { x: number; y: number; z: number } {
    const t = this.characters.get(id);
    if (!t) throw new Error(`no character ${id}`);
    return t;
  }


  /** Runs `controller` for the probe capsule standing at `at`, then parks the probe again. */
  private sweep(controller: RAPIER.KinematicCharacterController, at: { x: number; y: number; z: number }, dx: number, dz: number, keep: ((other: RAPIER.Collider) => boolean) | undefined, groups?: number): { x: number; y: number; z: number } {
    const r = SWEEP_REACH + Math.abs(dx) + Math.abs(dz);
    this.flushNear(at.x - r, at.y - r, at.z - r, at.x + r, at.y + r, at.z + r);
    this.probe.setTranslation(at);
    if (keep) controller.computeColliderMovement(this.probe, { x: dx, y: 0, z: dz }, undefined, groups, keep);
    else this.moveProbe(controller, dx, dz, groups);
    const move = controller.computedMovement();
    this.probe.setTranslation(PROBE_PARK);
    return { x: move.x, y: move.y, z: move.z };
  }

  /**
   * The walking sweep (WALKER_QUERY) from `at`, with the snap (`snap`) or without, and with the step up only where it could
   * climb something (stepless).
   */
  private walk(at: { x: number; y: number; z: number }, dx: number, dz: number, unsnapped: boolean): { x: number; y: number; z: number } {
    const r = SWEEP_REACH + Math.abs(dx) + Math.abs(dz);
    this.flushNear(at.x - r, at.y - r, at.z - r, at.x + r, at.y + r, at.z + r);
    const step = this.mayStep(at, Math.abs(dx) + Math.abs(dz));
    const controller = step ? (unsnapped ? this.unsnapped : this.controller) : unsnapped ? this.bare : this.stepless;
    // With no step and no snap over a floor nothing presses into, the floor's ground can only stand there: left out.
    const groups = !step && unsnapped && this.stepFloorOnly ? WALKER_OVER_FLOOR : WALKER_QUERY;
    this.probe.setTranslation(at);
    this.moveProbe(controller, dx, dz, groups);
    const move = controller.computedMovement();
    this.probe.setTranslation(PROBE_PARK);
    return { x: move.x, y: move.y, z: move.z };
  }

  /**
   * Whether a walker's step up could climb anything on a move of `reach` (m) from `at`: false when every collider the
   * walking sweep could meet is floor (STEP_LOW) or an upright box (turned about y only) taller than STEP_TALL. Anything
   * else in reach (a kerb, a stair, rubble, a slope, a mesh, a tilted box) keeps it. Without a step up the sweep ends
   * the same but for one thing: grazing along a wall, a step try that finds the floor again past a seam or corner
   * carries the capsule on a few tenths of a millimetre further than a slide does (the tick replay: 60 of 8,300 sweeps,
   * at most 6 mm, mean 1 mm, never a climb).
   */
  private mayStep(at: { x: number; y: number; z: number }, reach: number): boolean {
    const w = this.world;
    const feet = at.y - CAPSULE_LIFT;
    this.stepLow = feet + STEP_LOW;
    this.stepTall = feet + STEP_TALL;
    this.stepClimbs = false;
    this.stepFloorOnly = true;
    const c = (this.stepCentre ??= RAPIER.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }));
    const h = (this.stepHalf ??= RAPIER.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }));
    c.x = at.x;
    c.y = at.y;
    c.z = at.z;
    // The capsule, its controller gap, the move and a slide's climb, with slack.
    h.x = h.z = PLAYER_RADIUS + CONTROLLER_OFFSET + reach + STEP_SLACK;
    h.y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS + CONTROLLER_OFFSET + reach + STEP_SLACK;
    (w.broadPhase as unknown as { raw: RawBroadPhase }).raw.collidersWithAabbIntersectingAabb((w.narrowPhase as unknown as { raw: unknown }).raw, (w.bodies as unknown as { raw: unknown }).raw, (w.colliders as unknown as { raw: unknown }).raw, c, h, this.stepVisit);
    return this.stepClimbs;
  }

  /** mayStep's reach below and above, and its answer so far (set by stepVisit). */
  private stepLow = 0;
  private stepTall = 0;
  private stepClimbs = false;
  private stepFloorOnly = true;
  private stepCentre: ReturnType<typeof RAPIER.VectorOps.intoRaw> | undefined;
  private stepHalf: ReturnType<typeof RAPIER.VectorOps.intoRaw> | undefined;
  /**
   * What the step test needs of each collider that never moves, by handle (StepTop).
   */
  private readonly stepTops = new Map<number, StepTop>();

  /** mayStep's broad-phase visitor: false (stop) once a collider in reach could take a step. */
  private readonly stepVisit = (handle: number): boolean => {
    if (handle === this.probe.handle) return true;
    let top = this.stepTops.get(handle);
    if (top === undefined) {
      top = this.stepTop(handle);
      // Vehicles and decks move and tumble, and a drawbridge's leaves tilt: read where they are now, every time.
      if (!this.boxByHandle.has(handle) && !this.leafHandles.has(handle)) {
        if (this.stepTops.size > STEP_TOPS_MAX) this.stepTops.clear();
        this.stepTops.set(handle, top);
      }
    }
    if (top.skip) return true;
    // Floor-level ground, and nothing else hanging over the floor (an upright box stands on it): the sweep can't press
    // into the floor (floorOnly).
    if (top.ground ? top.top > this.stepLow : top.top > this.stepLow && !(top.upright && top.bottom <= this.stepLow)) this.stepFloorOnly = false;
    if (top.top <= this.stepLow || (top.upright && top.top >= this.stepTall)) return true;
    this.stepClimbs = true;
    return false;
  };

  /** stepTops' entry for a collider, worked out from Rapier. */
  private stepTop(handle: number): StepTop {
    const c = this.world.getCollider(handle);
    if (!c) return STEP_SKIP;
    // Left out of the walking sweep by its groups (cars-only footprints, aircraft hulls).
    const g = c.collisionGroups() >>> 0;
    if (((g >>> 16) & (WALKER_QUERY & 0xffff)) === 0 || ((WALKER_QUERY >>> 16) & g & 0xffff) === 0) return STEP_SKIP;
    const t = c.translation();
    const q = c.rotation();
    const shape = c.shape;
    const ground = this.ground.has(handle);
    switch (shape.type) {
      case RAPIER.ShapeType.Cuboid: {
        const hy = boxExtents((shape as RAPIER.Cuboid).halfExtents, q).y;
        return { skip: false, upright: Math.abs(q.x) < UPRIGHT && Math.abs(q.z) < UPRIGHT, top: t.y + hy, bottom: t.y - hy, ground };
      }
      case RAPIER.ShapeType.Ball: {
        const r = (shape as RAPIER.Ball).radius;
        return { skip: false, upright: false, top: t.y + r, bottom: t.y - r, ground };
      }
      case RAPIER.ShapeType.Cylinder:
      case RAPIER.ShapeType.Capsule: {
        const s = shape as RAPIER.Cylinder;
        return { skip: false, upright: false, top: t.y + s.halfHeight + s.radius, bottom: t.y - s.halfHeight - s.radius, ground };
      }
      case RAPIER.ShapeType.ConvexPolyhedron:
      case RAPIER.ShapeType.TriMesh: {
        const v = (shape as RAPIER.TriMesh).vertices;
        let top = -Infinity;
        let bottom = Infinity;
        for (let i = 0; i < v.length; i += 3) {
          const y = quatRotate(q, v[i]!, v[i + 1]!, v[i + 2]!).y;
          top = Math.max(top, y);
          bottom = Math.min(bottom, y);
        }
        return { skip: false, upright: false, top: t.y + top, bottom: t.y + bottom, ground };
      }
      default:
        return { skip: false, upright: false, top: Infinity, bottom: -Infinity, ground };
    }
  }

  /**
   * The controller's computeColliderMovement with no filter predicate at all. Rapier's wrapper always hands the wasm a
   * JS closure (castClosure), which it then calls for every candidate collider of every cast the controller makes, even
   * when there is nothing to filter: about 25 calls a sweep through wasm-bindgen's error wrapper, 10 to 15% of a
   * sweep. This makes the same call the wrapper does (rapier3d-compat 0.21.0) with no closure, so Rapier
   * filters by `groups` alone, natively. Same candidates, same result.
   */
  private moveProbe(controller: RAPIER.KinematicCharacterController, dx: number, dz: number, groups: number | undefined): void {
    const c = controller as unknown as RawController;
    // One wasm vector for every sweep's move, set in place: the wrapper makes and frees one a call, each registered
    // with and unregistered from wasm-bindgen's finalizer.
    const delta = (this.probeDelta ??= RAPIER.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }));
    delta.x = dx;
    delta.z = dz;
    c.raw.computeColliderMovement(c.params.dt, c.broadPhase.raw, c.narrowPhase.raw, c.bodies.raw, c.colliders.raw, this.probe.handle, delta, c._applyImpulsesToDynamicBodies, c._characterMass, undefined, groups, undefined);
  }

  /** moveProbe's move vector (made on first use, freed in dispose). */
  private probeDelta: ReturnType<typeof RAPIER.VectorOps.intoRaw> | undefined;

  /**
   * Builds the deferred isles (constructor `deferIsles`) whose box comes within `reach` of (x, z): their heightfield and
   * what stands on it. Returns how many builds ran. Cheap when none is near: a box distance per isle still waiting.
   */
  buildIslesNear(x: number, z: number, reach: number): number {
    let built = 0;
    for (let i = 0; i < this.isleBuilds.length; ) {
      const { land, build } = this.isleBuilds[i]!;
      const dx = Math.max(land.west - x, 0, x - land.east);
      const dz = Math.max(land.north - z, 0, z - land.south);
      if (dx * dx + dz * dz > reach * reach) {
        i++;
        continue;
      }
      this.isleBuilds.splice(i, 1);
      build();
      built++;
    }
    if (built) this.dirty = true;
    return built;
  }

  /**
   * The seawall along every shore edge of `lands` (beaches and bridges, judged among `all`, left open): the parapet, and
   * the invisible rail over it. Returns the colliders made.
   */
  private addSeawalls(lands: readonly Land[], all: readonly Land[]): RAPIER.Collider[] {
    const made: RAPIER.Collider[] = [];
    const foot = WATER_LEVEL - FLOOR_DEPTH - 0.5;
    const t = SEAWALL_THICKNESS / 2;
    const sands = all.filter((l) => l.kind === 'sand');
    const bridgeLands = all.filter((l) => l.kind === 'bridge');
    // Where the Mudshark Tunnel's tube passes through a seawall, the wall stands only over its roof.
    const gaps = this.tunnel ? tunnelSeawallGaps() : [];
    for (const edge of shoreEdges(lands)) {
      // Beaches have no seawall: people walk into the water there (water.ts beachGround). Bridges have their own parapets.
      if (sands.some((l) => edgeOf(edge, l)) || bridgeLands.some((l) => edgeOf(edge, l))) continue;
      for (const e of seawallPieces(edge, gaps, foot)) {
        const half = (e.to - e.from) / 2 + (e.padFrom + e.padTo) / 2;
        const mid = (e.from + e.to) / 2 + (e.padTo - e.padFrom) / 2;
        const at = e.at + e.out * t;
        const [wHalf, wMid] = [(SEAWALL_TOP - e.foot) / 2, (SEAWALL_TOP + e.foot) / 2];
        made.push(this.world.createCollider(e.axis === 'x' ? RAPIER.ColliderDesc.cuboid(half, wHalf, t).setTranslation(mid, wMid, at) : RAPIER.ColliderDesc.cuboid(t, wHalf, half).setTranslation(at, wMid, mid)));
        // Over it, from the foot up past head height, an invisible wall a centimetre proud of both faces, so walkers and
        // swimmers slide along one flat face. (The parapet's top edge at hip height made the controller ride up and
        // stall. A rail standing on the parapet, flush with it, left a seam there and two coplanar faces, and which one a
        // sweep met first depended on the broad phase's shape, so the server and a replaying client slid differently.)
        // Bullets pass through it and meet the parapet.
        const railHalf = (SEAWALL_TOP + RAIL_HEIGHT - e.foot) / 2;
        const railMid = (SEAWALL_TOP + RAIL_HEIGHT + e.foot) / 2;
        const rt = t + RAIL_PROUD;
        const rail = e.axis === 'x' ? RAPIER.ColliderDesc.cuboid(half, railHalf, rt).setTranslation(mid, railMid, at) : RAPIER.ColliderDesc.cuboid(rt, railHalf, half).setTranslation(at, railMid, mid);
        const railCollider = this.world.createCollider(rail);
        this.rails.add(railCollider.handle);
        made.push(railCollider);
      }
    }
    return made;
  }

  /** A zone's lands (Land.zone: Miami's), whose colliders wait for openZone and fillZone. */
  private readonly zoneLands = new Map<string, Land[]>();
  /** Each open zone's state: which tiles are in, their colliders, and what's still to make (OpenZone). */
  private readonly zonesOpen = new Map<string, OpenZone>();
  /** Zones opened in this world's life (OpenZone.epoch: a zone's builders start over when it's opened again). */
  private zoneOpens = 0;
  /** fillZone's distances, kept between calls. */
  private zoneScratch = new Float64Array(0);

  /**
   * Opens a zone (docs/MIAMI-ISLAND.md: the room's MiamiZone when a player comes near, the client's prediction world
   * when its player does) without making anything yet: its ground and seawalls come in pieces through fillZone, nearest
   * the players first and only within a reach of them (a 256 m tile at a time, residency.ts: docs/miami/ARCHITECTURE.md
   * F4), so no tick or frame pays for the ~5,000 colliders at once. True if it was opened now.
   */
  openZone(zone: NonNullable<Land['zone']>, crossings?: ZoneCrossings): boolean {
    if (this.zonesOpen.has(zone)) return false;
    const own = this.zoneLands.has(zone) ? zonePieces(this.lands, zone) : [];
    let pieces = own;
    if (crossings?.viaducts.length) {
      // Its crossings (world/miami/crossings-physics.ts): their decks, barriers, piers and fill load and free with the
      // tile each piece's box centre is in, like the rest; their roads join the viaduct index now (cars ride a deck's
      // profile through carGround).
      pieces = withCrossings(own, crossings);
      this.viaducts = indexWith(this.coreViaducts, crossings);
      // Roads came: carGround's cache may hold the water under them.
      this.groundSand.fill(0);
    }
    this.zonesOpen.set(zone, openZoneState(pieces, ++this.zoneOpens));
    return true;
  }

  /** Whether the zone is open (its pieces made or coming, and its buildings' meshes taken). */
  zoneOpen(zone: NonNullable<Land['zone']>): boolean {
    return this.zonesOpen.has(zone);
  }

  /**
   * Which opening of the zone this is (a number that changes each time it's opened; 0 while it's closed): a builder that
   * keeps its own record of what it added (blockout-physics.ts) starts over when it changes.
   */
  zoneEpoch(zone: NonNullable<Land['zone']>): number {
    return this.zonesOpen.get(zone)?.epoch ?? 0;
  }

  /** Pieces of the zone's loaded tiles still to make (0 once they're whole, or when it isn't open). */
  zonePending(zone: NonNullable<Land['zone']>): number {
    return this.zonesOpen.get(zone)?.waiting.length ?? 0;
  }

  /**
   * Makes an open zone's pieces, nearest to `points` first (a piece's distance is to its box), in the tiles within
   * `reach` m of a point (residency.ts: a tile is taken whole, its pieces then made over the next calls): up to `budget`
   * in cost (ZonePiece.cost, about a collider each; a fixed count sized from measurement, never the clock, so what exists
   * follows from the tick and the positions alone; a piece that would overrun it waits for the next call unless it's
   * the first), and every piece within `now` metres of a point whatever the budget (what anyone could reach in a second
   * or two, and a place link's start) up to `cap` in all. Returns the cost spent.
   */
  fillZone(zone: NonNullable<Land['zone']>, points: Iterable<{ x: number; z: number }>, budget: number, now = 0, reach = Infinity, cap = Infinity): number {
    const open = this.zonesOpen.get(zone);
    if (!open) return 0;
    const at = [...points];
    for (const tile of open.residency.want(at, Math.max(reach, now))) {
      open.residency.add(tile);
      for (const p of open.byTile.get(tile)!) open.waiting.push(p);
    }
    const waiting = open.waiting;
    if (!waiting.length) return 0;
    // Each waiting piece's squared distance to the nearest point (0 inside its box); a tick takes the nearest few by
    // scanning, so nothing is sorted or allocated per piece (this code runs too rarely to be optimised).
    const n = waiting.length;
    const d = this.zoneScratch.length >= n ? this.zoneScratch : (this.zoneScratch = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const p = waiting[i]!;
      let best = Infinity;
      for (let k = 0; k < at.length; k++) {
        const dx = Math.max(p.west - at[k]!.x, 0, at[k]!.x - p.east);
        const dz = Math.max(p.north - at[k]!.z, 0, at[k]!.z - p.south);
        best = Math.min(best, dx * dx + dz * dz);
      }
      d[i] = at.length ? best : 0;
    }
    const now2 = now * now;
    let spent = 0;
    let made = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity && (k < 0 || d[i]! < d[k]!)) k = i;
      if (k < 0) break;
      const piece = waiting[k]!;
      if (d[k]! >= now2 ? spent + piece.cost > budget && (spent > 0 || budget <= 0) : spent >= cap) break;
      d[k] = Infinity;
      const list = open.made.get(open.tileOf.get(piece)!)!;
      const before = list.length;
      this.makePiece(piece, list);
      open.count += list.length - before;
      spent += piece.cost;
      made++;
    }
    if (made) {
      let kept = 0;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity) waiting[kept++] = waiting[i]!;
      waiting.length = kept;
      this.dirty = true;
    }
    return spent;
  }

  /**
   * Frees the zone's tiles (their ground, seawalls and anything else their pieces made) whose box is farther than
   * `reach` m from every point, farthest first, at most `tiles` of them. Returns how many it freed. Buildings' meshes
   * (addZoneMesh) are their own builder's to free (removeZoneMesh).
   */
  trimZone(zone: NonNullable<Land['zone']>, points: Iterable<{ x: number; z: number }>, reach: number, tiles = Infinity): number {
    const open = this.zonesOpen.get(zone);
    if (!open || !open.residency.count) return 0;
    let freed = 0;
    for (const tile of open.residency.drop(points, reach)) {
      if (freed >= tiles) break;
      open.residency.remove(tile);
      const list = open.made.get(tile)!;
      for (const c of list) this.removeZoneCollider(c);
      open.count -= list.length;
      list.length = 0;
      const pieces = open.byTile.get(tile)!;
      if (open.waiting.length) {
        let kept = 0;
        for (const p of open.waiting) if (!pieces.includes(p)) open.waiting[kept++] = p;
        open.waiting.length = kept;
      }
      freed++;
    }
    if (freed) this.dirty = true;
    return freed;
  }

  /** The zone's tiles loaded now (taken by fillZone, not yet trimmed), and how many it has in all (tests, the readout). */
  zoneTiles(zone: NonNullable<Land['zone']>): { loaded: number; total: number } {
    const r = this.zonesOpen.get(zone)?.residency;
    return { loaded: r?.count ?? 0, total: r?.size ?? 0 };
  }

  /** The zone's loaded tiles and their boxes (tests: none past the free reach). */
  zoneLoadedTiles(zone: NonNullable<Land['zone']>): { key: number; box: TileBox }[] {
    const r = this.zonesOpen.get(zone)?.residency;
    return r ? r.keys.filter((k) => r.has(k)).map((key) => ({ key, box: r.box(key)! })) : [];
  }

  /** Whether a tile of the zone (grid.ts tileKey) is loaded (tests). */
  zoneTileLoaded(zone: NonNullable<Land['zone']>, tile: number): boolean {
    return this.zonesOpen.get(zone)?.residency.has(tile) ?? false;
  }

  private removeZoneCollider(c: RAPIER.Collider): void {
    this.ground.delete(c.handle);
    this.rails.delete(c.handle);
    this.joinedWalls.delete(c.handle);
    this.world.removeCollider(c, false);
  }

  /**
   * Builds a zone whole at once (tests, and a caller that can take the stall): openZone and every piece. True if it
   * was opened now.
   */
  buildZone(zone: NonNullable<Land['zone']>, crossings?: ZoneCrossings): boolean {
    const opened = this.openZone(zone, crossings);
    this.fillZone(zone, [], Infinity, Infinity);
    return opened;
  }

  private makePiece(piece: ZonePiece, made: RAPIER.Collider[]): void {
    if (piece.ground) {
      const g = piece.ground;
      const collider = this.world.createCollider(RAPIER.ColliderDesc.trimesh(g.vertices, g.indices).setTranslation(g.x, 0, g.z));
      this.addGround(collider.handle);
      made.push(collider);
    }
    if (piece.walls) {
      const w = piece.walls;
      const foot = WATER_LEVEL - FLOOR_DEPTH - 0.5;
      const t = SEAWALL_THICKNESS / 2;
      const [wHalf, wMid] = [(SEAWALL_TOP - foot) / 2, (SEAWALL_TOP + foot) / 2];
      const [railHalf, railMid] = [(SEAWALL_TOP + RAIL_HEIGHT - foot) / 2, (SEAWALL_TOP + RAIL_HEIGHT + foot) / 2];
      for (let k = 0; k < w.length; k += 5) {
        const cx = w[k]!;
        const cz = w[k + 1]!;
        const half = w[k + 2]!;
        const q = { x: 0, y: Math.sin(w[k + 3]! / 2), z: 0, w: Math.cos(w[k + 3]! / 2) };
        made.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(half, wHalf, t).setTranslation(cx, wMid, cz).setRotation(q)));
        // No rail where a crossing's deck passes over the parapet (coastWalls 2): it would stand across the road.
        if (!w[k + 4]) continue;
        const rail = this.world.createCollider(RAPIER.ColliderDesc.cuboid(half, railHalf, t + RAIL_PROUD).setTranslation(cx, railMid, cz).setRotation(q));
        this.rails.add(rail.handle);
        made.push(rail);
      }
    }
    if (piece.boxes) {
      // A crossing's stretch: deck slabs (ground: people stand on them, cars ride their profile), barriers, piers, fill
      // and end walls.
      const b = piece.boxes;
      for (let k = 0; k < b.length; k += CROSSING_BOX) {
        const collider = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(b[k + 3]!, b[k + 4]!, b[k + 5]!)
            .setTranslation(b[k]!, b[k + 1]!, b[k + 2]!)
            .setRotation({ x: b[k + 6]!, y: b[k + 7]!, z: b[k + 8]!, w: b[k + 9]! }),
        );
        // Flags: 1 ground, then ViaductCollider.joined shifted one bit up.
        const flags = b[k + 10]!;
        if (flags & 1) this.addGround(collider.handle);
        if (flags >> 1) this.joinedWalls.set(collider.handle, flags >> 1);
        made.push(collider);
      }
    }
    if (piece.slabs) {
      // A zone's plain rectangles (none of Miami's today): a slab each, and the seawalls round them.
      for (const l of piece.slabs) {
        const [cx, cz, hx, hz] = [(l.west + l.east) / 2, (l.north + l.south) / 2, (l.east - l.west) / 2, (l.south - l.north) / 2];
        const slab = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(cx, -0.5, cz));
        this.addGround(slab.handle);
        made.push(slab);
      }
      made.push(...this.addSeawalls(piece.slabs, this.lands));
    }
  }

  /** Frees everything the zone's pieces made, and its meshes (addZoneMesh), and closes it. True if it was open. */
  freeZone(zone: NonNullable<Land['zone']>): boolean {
    this.freeZoneMeshes(zone);
    const open = this.zonesOpen.get(zone);
    if (!open) return false;
    if (this.viaducts !== this.coreViaducts) {
      // Its crossings' roads go with it.
      this.viaducts = this.coreViaducts;
      this.groundSand.fill(0);
    }
    for (const list of open.made.values()) for (const c of list) this.removeZoneCollider(c);
    this.zonesOpen.delete(zone);
    this.dirty = true;
    return true;
  }

  /** Static meshes added to a zone (Miami's buildings, world/miami/blockout-physics.ts), by their key, while it's open. */
  private readonly zoneMeshes = new Map<string, Map<number, RAPIER.Collider>>();
  /** Their colliders' handles: a road vehicle's sweep says when it met one (SweepHit.mesh), never for the zone's ground or seawalls. */
  private readonly zoneMeshHandles = new Set<number>();

  /**
   * Adds one static triangle mesh to an open zone (a part of a tile of Miami's buildings: solid to walkers, cars, boats,
   * aircraft and shots, and stood on at its roofs). freeZone frees it with the zone, removeZoneMesh on its own. False if
   * the zone isn't open or the key is in.
   */
  addZoneMesh(zone: NonNullable<Land['zone']>, mesh: { key: number; x: number; z: number; vertices: Float32Array; indices: Uint32Array }): boolean {
    if (!this.zonesOpen.has(zone) || !mesh.indices.length) return false;
    const tiles = this.zoneMeshes.get(zone) ?? this.zoneMeshes.set(zone, new Map()).get(zone)!;
    if (tiles.has(mesh.key)) return false;
    const c = this.world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.vertices, mesh.indices).setTranslation(mesh.x, 0, mesh.z));
    tiles.set(mesh.key, c);
    this.zoneMeshHandles.add(c.handle);
    this.dirty = true;
    return true;
  }

  /**
   * Frees one of a zone's meshes (addZoneMesh) by its key: a tile's part leaving with its tile (per-tile residency,
   * #1572, BlockoutColliders.trim), or one being made again without a building that was cut into chunks
   * (BlockoutColliders.exclude, #1574). False if the zone held none.
   */
  removeZoneMesh(zone: NonNullable<Land['zone']>, key: number): boolean {
    const tiles = this.zoneMeshes.get(zone);
    const c = tiles?.get(key);
    if (!tiles || !c) return false;
    this.zoneMeshHandles.delete(c.handle);
    this.world.removeCollider(c, false);
    tiles.delete(key);
    this.dirty = true;
    return true;
  }

  /** Whether a zone holds a mesh for this key. */
  hasZoneMesh(zone: NonNullable<Land['zone']>, key: number): boolean {
    return this.zoneMeshes.get(zone)?.has(key) ?? false;
  }

  /** How many meshes a zone holds (tests and the debug readout). */
  zoneMeshCount(zone: NonNullable<Land['zone']>): number {
    return this.zoneMeshes.get(zone)?.size ?? 0;
  }

  private freeZoneMeshes(zone: NonNullable<Land['zone']>): void {
    const tiles = this.zoneMeshes.get(zone);
    if (!tiles) return;
    for (const c of tiles.values()) {
      this.zoneMeshHandles.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.zoneMeshes.delete(zone);
    this.dirty = true;
  }

  /** How many colliders the zone's pieces have made (tests and the debug readout; its meshes are zoneMeshCount). */
  zoneBuilt(zone: NonNullable<Land['zone']>): number {
    return this.zonesOpen.get(zone)?.count ?? 0;
  }

  /** Every collider in the world now (tests: a zone's sleep leaves the count where it was before it woke). */
  get colliderCount(): number {
    return this.world.colliders.len();
  }

  /** The zones this layout has (lands with Land.zone). */
  get zones(): string[] {
    return [...this.zoneLands.keys()];
  }

  /** Deferred isle builds still waiting (tests and the debug readout). */
  get islesPending(): number {
    return this.isleBuilds.length;
  }

  /**
   * Adds a chunk's collision. A plain chunk is its box; a turned one (Chunk.yaw, a Miami polygon building's) the same box
   * turned about +Y; a clipped slab or roof tile (Chunk.pieces) the convex hull of each of its pieces, as thick as the
   * tile, so nothing is solid where no floor is drawn. Every collider it makes answers to the chunk's id (sweeps, rays).
   */
  addChunk(chunk: Chunk): void {
    if (chunk.yaw !== undefined) {
      const made = this.turnedChunk(chunk);
      for (const c of made) this.chunkByHandle.set(c.handle, chunk.id);
      this.chunks.set(chunk.id, made[0]!);
      if (made.length > 1) this.chunkExtras.set(chunk.id, made.slice(1));
      this.chunkData.set(chunk.id, chunk);
      this.dirty = true;
      return;
    }
    // A panel with shot-out windows is the boxes around their holes: the first stands for the chunk, the rest are extras.
    const [first, ...rest] = cutPanel(chunk, this.chunkHoles.get(chunk.id) ?? []);
    const box = (b: PanelBox): RAPIER.Collider => {
      const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      this.chunkByHandle.set(c.handle, chunk.id);
      if (chunk.carSkip) this.carSkips.add(c.handle);
      return c;
    };
    // A panel that is all hole (a glass pane gone) keeps a 1 cm speck at its top edge, so the chunk still has a collider to stand for it.
    this.chunks.set(chunk.id, box(first ?? { x: chunk.x, y: chunk.y + chunk.hy - 0.005, z: chunk.z, hx: 0.005, hy: 0.005, hz: 0.005 }));
    if (rest.length) this.chunkExtras.set(chunk.id, rest.map(box));
    this.chunkData.set(chunk.id, chunk);
    for (const f of this.fixturesByOwner.get(chunk.id) ?? []) this.raiseFixture(f);
    this.dirty = true;
  }

  /**
   * A turned chunk's colliders: its pieces' hulls (points from its centre, world axes), else its box turned by its yaw.
   * At least one.
   */
  private turnedChunk(chunk: Chunk): RAPIER.Collider[] {
    const made: RAPIER.Collider[] = [];
    for (const piece of chunk.pieces ?? []) {
      const points = new Float32Array(piece.length * 6);
      piece.forEach(([x, z], i) => {
        points.set([x - chunk.x, -chunk.hy, z - chunk.z, x - chunk.x, chunk.hy, z - chunk.z], i * 6);
      });
      // A strictly convex ring is given as the mesh it already is (prismMesh): Rapier then has no hull to search for.
      const faces = prismMesh(piece);
      const hull = (faces && RAPIER.ColliderDesc.convexMesh(points, faces)) ?? RAPIER.ColliderDesc.convexHull(points);
      if (hull) made.push(this.world.createCollider(hull.setTranslation(chunk.x, chunk.y, chunk.z)));
    }
    if (!made.length) made.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(chunk.hx, chunk.hy, chunk.hz).setTranslation(chunk.x, chunk.y, chunk.z).setRotation(yawQuat(chunk.yaw ?? 0))));
    return made;
  }

  /**
   * Sets the shot-out window holes through a wall panel (none: solid again). A standing panel is rebuilt around them
   * now; a fallen one takes them when it comes back.
   */
  setChunkHoles(id: number, holes: readonly WallHole[]): void {
    if (holes.length) this.chunkHoles.set(id, [...holes]);
    else if (!this.chunkHoles.delete(id)) return;
    const chunk = this.chunkData.get(id);
    if (!chunk) return;
    this.dropChunkColliders(id);
    this.addChunk(chunk);
  }

  private dropChunkColliders(id: number): void {
    for (const c of [this.chunks.get(id), ...(this.chunkExtras.get(id) ?? [])]) {
      if (!c) continue;
      this.chunkByHandle.delete(c.handle);
      this.carSkips.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.chunks.delete(id);
    this.chunkExtras.delete(id);
  }

  /** `rubble`: leave a rubble slab where it fell (not under a collapse mound, which covers it). */
  removeChunk(id: number, rubble = true): void {
    const collider = this.chunks.get(id);
    if (!collider) return;
    const chunk = this.chunkData.get(id);
    const r = rubble && chunk && rubbleBox(chunk);
    const key = r && (r.yaw === undefined ? `${r.x},${r.y},${r.z},${r.hx},${r.hz}` : `${r.x},${r.y},${r.z},${r.hx},${r.hz},${r.yaw}`);
    // A column of panels leaves one slab: stacked identical heaps would be wasted contacts.
    if (chunk && r && key && !this.rubbleKeys.has(key)) {
      this.rubbleKeys.add(key);
      const heap = RAPIER.ColliderDesc.convexHull(new Float32Array(rubbleHull(r)))!.setTranslation(r.x, r.y, r.z);
      // A turned chunk's heap lies as it stood.
      if (r.yaw !== undefined) heap.setRotation(yawQuat(r.yaw));
      const slab = this.world.createCollider(heap);
      this.rubble.add(slab.handle);
      let heaps = this.heapsByBuilding.get(chunk.building);
      if (!heaps) this.heapsByBuilding.set(chunk.building, (heaps = []));
      heaps.push({ key, collider: slab });
    }
    // Furniture standing on it goes with it.
    for (const f of this.fixturesByOwner.get(id) ?? []) this.dropFixture(f);
    this.dropChunkColliders(id);
    this.chunkData.delete(id);
    this.dirty = true;
  }

  /**
   * A box that never moves or falls; `only` makes it solid to road vehicles only ('cars') or to everything else ('people').
   * `building`: a lazy district's building it belongs to, so removeBuilding can take it out again.
   */
  addStatic(b: { x: number; y: number; z: number; hx: number; hy: number; hz: number; only?: 'cars' | 'people' }, building?: string): void {
    const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    if (building !== undefined) {
      let list = this.staticsByBuilding.get(building);
      if (!list) this.staticsByBuilding.set(building, (list = []));
      list.push(c);
    }
    // A tower's footprint, solid to road vehicles only; its walls, solid to everything else (destruction FixedBox).
    if (b.only === 'cars') {
      this.vehicleWalls.add(c.handle);
      c.setCollisionGroups(CAR_ONLY);
      this.carBlocks.add(c.handle);
    } else if (b.only === 'people') this.carSkips.add(c.handle);
    this.dirty = true;
  }

  /**
   * A piece of furniture in a walk-in building: people meet it, cars plough through it (like rubble). `owner` is the
   * chunk it stands on (-1: the ground); it goes when that chunk falls and comes back with it.
   */
  addFixture(f: ChunkFixture): void {
    const entry = { fixture: f, collider: null as RAPIER.Collider | null };
    let list = this.fixturesByOwner.get(f.owner);
    if (!list) this.fixturesByOwner.set(f.owner, (list = []));
    list.push(entry);
    if (f.owner < 0 || this.chunks.has(f.owner)) this.raiseFixture(entry);
  }

  private raiseFixture(entry: { fixture: ChunkFixture; collider: RAPIER.Collider | null }): void {
    if (entry.collider) return;
    const f = entry.fixture;
    entry.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(f.hx, f.hy, f.hz).setTranslation(f.x, f.y, f.z));
    this.rubble.add(entry.collider.handle);
    this.dirty = true;
  }

  private dropFixture(entry: { fixture: ChunkFixture; collider: RAPIER.Collider | null }): void {
    if (!entry.collider) return;
    this.rubble.delete(entry.collider.handle);
    this.world.removeCollider(entry.collider, false);
    entry.collider = null;
    this.dirty = true;
  }

  /** Sets (or with null, clears) a building's collapse mound, turned by its `yaw` if it has one. Unchanged shapes cost nothing. */
  setMound(building: string, m: Mound | null): void {
    const key = m ? (m.yaw === undefined ? `${m.x},${m.y},${m.z},${m.hx},${m.hz},${m.h},${m.spread}` : `${m.x},${m.y},${m.z},${m.hx},${m.hz},${m.h},${m.spread},${m.yaw}`) : '';
    const had = this.mounds.get(building);
    if ((had?.key ?? '') === key) return;
    if (had) {
      this.world.removeCollider(had.collider, false);
      // The street floor's furniture it buried stands again (its rebuild); a bigger mound buries it again below.
      for (const f of had.buried) this.raiseFixture(f);
    }
    this.mounds.delete(building);
    this.moundsVersion++;
    if (m) {
      // Street-floor furniture under it is buried: a shelf poking out of the heap would be an invisible wall.
      // (A turned mound, a Miami polygon building's, stands on no kit building's street floor: it buries nothing.)
      const buried = m.yaw !== undefined ? [] : (this.fixturesByOwner.get(-1) ?? []).filter((e) => Math.abs(e.fixture.x - m.x) < m.hx + m.spread && Math.abs(e.fixture.z - m.z) < m.hz + m.spread && Math.abs(e.fixture.y - e.fixture.hy - m.y) < 0.5);
      for (const f of buried) this.dropFixture(f);
      const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(moundHull(m)))!.setTranslation(m.x, m.y, m.z);
      if (m.yaw !== undefined) hull.setRotation(yawQuat(m.yaw));
      this.mounds.set(building, { key, mound: { ...m }, collider: this.world.createCollider(hull), buried });
    }
    this.dirty = true;
  }

  /** Every collapse mound and debris field standing now. */
  moundList(): IterableIterator<{ mound: Mound }> {
    return this.mounds.values();
  }

  /** A lazy district's buildings' static boxes (addStatic with a building), so removeBuilding can take them out. */
  private readonly staticsByBuilding = new Map<string, RAPIER.Collider[]>();

  /**
   * Takes a destructible building out of the world altogether (a lazy district freed, destruction.ts): its chunks'
   * colliders, furniture, statics, rubble, mound and debris field. `chunks`: its chunk ids. Its window holes are forgotten.
   */
  removeBuilding(building: string, chunks: Iterable<number>, field?: string): void {
    // Its mound first: clearing one stands up the furniture it buried, which goes next.
    this.clearRubble(building);
    this.setMound(building, null);
    if (field !== undefined) this.setMound(field, null);
    for (const id of chunks) {
      for (const f of this.fixturesByOwner.get(id) ?? []) this.dropFixture(f);
      this.fixturesByOwner.delete(id);
      this.dropChunkColliders(id);
      this.chunkData.delete(id);
      this.chunkHoles.delete(id);
    }
    // Its street floor's furniture stands on the ground (owner -1), among every other building's.
    const ground = this.fixturesByOwner.get(-1);
    if (ground) {
      const keep = ground.filter((e) => {
        if (e.fixture.building !== building) return true;
        this.dropFixture(e);
        return false;
      });
      this.fixturesByOwner.set(-1, keep);
    }
    for (const c of this.staticsByBuilding.get(building) ?? []) {
      this.vehicleWalls.delete(c.handle);
      this.carBlocks.delete(c.handle);
      this.carSkips.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.staticsByBuilding.delete(building);
    this.dirty = true;
  }

  /** Clears a building's rubble heaps (its rebuild); its chunks come back through addChunk. */
  clearRubble(building: string): void {
    for (const h of this.heapsByBuilding.get(building) ?? []) {
      this.rubble.delete(h.collider.handle);
      this.rubbleKeys.delete(h.key);
      this.world.removeCollider(h.collider, false);
    }
    this.heapsByBuilding.delete(building);
    this.dirty = true;
  }

  /** A knockable prop's standing colliders: boxes (half sizes), each centred at (x, y, z) and turned by `yaw`. */
  addProp(id: number, boxes: readonly { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[]): void {
    const colliders = boxes.map((b) => this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation(yawQuat(b.yaw))));
    this.props.set(id, colliders);
    for (const c of colliders) this.propByHandle.set(c.handle, id);
    this.dirty = true;
  }

  /** A breakable wall panel's collider (breakable-walls.ts): an axis-aligned box. */
  addWallPanel(id: number, b: { x: number; y: number; z: number; hx: number; hy: number; hz: number }): void {
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    this.walls.set(id, collider);
    this.wallByHandle.set(collider.handle, id);
    this.dirty = true;
  }

  /** Takes a broken wall panel out of collision, or puts it back when it stands again. */
  setWallStanding(id: number, standing: boolean): void {
    const collider = this.walls.get(id);
    if (!collider || collider.isEnabled() === standing) return;
    collider.setEnabled(standing);
    this.dirty = true;
  }

  /** Takes a knocked prop out of collision, or puts it back when it stands again. */
  setPropStanding(id: number, standing: boolean): void {
    const colliders = this.props.get(id);
    if (!colliders || colliders[0]!.isEnabled() === standing) return;
    for (const c of colliders) c.setEnabled(standing);
    this.dirty = true;
  }

  /**
   * `centre` defaults to resting on the ground (y = halfHeight over the street, a bridge's deck or a beach's slope); given, it's fixed.
   * `hull`: the body is these convex hulls (each x, y, z after another, in the model's frame with y = 0 its lowest point),
   * not the box: an aircraft (aircraft-hulls.ts). The box still sets where it stands and turns about (`centre` over the origin).
   */
  addBox(id: number, shape: BoxShape, x: number, z: number, yaw: number, centre?: number, hull?: readonly (readonly number[])[]): void {
    // The skin only fattens its broad-phase leaf (Rapier's queries test the shape itself): see apply().
    const desc = RAPIER.ColliderDesc.cuboid(shape.halfWidth, shape.halfHeight, shape.halfLength).setContactSkin(BOX_SKIN);
    const collider = this.world.createCollider(desc);
    this.boxes.set(id, { collider, shape: collider.shape as RAPIER.Cuboid, centre: centre ?? shape.halfHeight, road: centre === undefined, lift: 0, level: Infinity, px: NaN, py: NaN, pz: NaN, pyaw: NaN, x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, held: false, reach: Math.hypot(shape.halfWidth, shape.halfHeight, shape.halfLength), id, pending: false, ax: 0, ay: 0, az: 0, aq: IDENTITY, touched: false, lx0: NaN, lx1: NaN, ly0: NaN, ly1: NaN, lz0: NaN, lz1: NaN, ux0: 0, ux1: 0, uz0: 0, uz1: 0 });
    this.boxByHandle.set(collider.handle, id);
    if (hull) {
      const lift = centre ?? shape.halfHeight;
      const half = { x: 0, y: 0, z: 0 };
      for (const part of hull) {
        for (let i = 0; i < part.length; i += 3) {
          half.x = Math.max(half.x, Math.abs(part[i]!));
          half.y = Math.max(half.y, Math.abs(part[i + 1]! - lift));
          half.z = Math.max(half.z, Math.abs(part[i + 2]!));
        }
      }
      const parts = hull.map((p) => new RAPIER.ConvexPolyhedron(Float32Array.from(p), null));
      const body = this.world.createCollider(RAPIER.ColliderDesc.compound(parts, parts.map(() => ({ x: 0, y: -lift, z: 0 })), parts.map(() => ({ x: 0, y: 0, z: 0, w: 1 }))));
      this.hulls.set(id, { collider: body, half, bounds: new RAPIER.Cuboid(half.x, half.y, half.z), x: 0, y: 0, z: 0 });
      this.boxes.get(id)!.reach = Math.hypot(half.x, half.y, half.z);
      this.hullHandles.add(body.handle);
      body.setCollisionGroups(HULL);
      this.boxByHandle.set(body.handle, id);
      // The bounding box is out of collision for good (its shape and handle are still used); the hull is what everything meets.
      collider.setEnabled(false);
    }
    this.placeBox(id, x, z, yaw);
    // Made at the origin: set where it stands now, not left there for whatever queries the spawn next.
    this.applyNow(this.boxes.get(id)!);
  }

  /**
   * Keeps a walker out of the aircraft hulls. The character controller leaves them alone: an airframe is all overhang
   * (the belly, the intakes, the wings are off the ground), the controller slides under anything it meets with the top
   * of its capsule, and its capsule is always a standing one. So this tests the body at its real height (a crouch ducks
   * under a wing): the move if clear, else slid along the hull's surface, else along one axis, else not at all.
   * Someone already inside (it landed on them) walks out freely.
   */
  private clearOfHulls(x0: number, z0: number, x1: number, z1: number, feet: number, height: number): [number, number] {
    const body = this.bodyShape(height);
    const y = feet + CONTROLLER_OFFSET + height / 2;
    const touching = (x: number, z: number): RAPIER.Collider | undefined => {
      for (const hull of this.hulls.values()) {
        const c = hull.collider;
        if (!c.isEnabled()) continue;
        // Where the hull stands, kept in JS (an enabled hull is always there): no call into Rapier per walker and hull.
        const reach = Math.max(hull.half.x, hull.half.y, hull.half.z) + PLAYER_RADIUS;
        if (Math.abs(x - hull.x) > reach || Math.abs(z - hull.z) > reach || Math.abs(y - hull.y) > reach + height) continue;
        if (c.intersectsShape(body, { x, y, z }, IDENTITY)) return c;
      }
      return undefined;
    };
    const hit = touching(x1, z1);
    if (!hit) return [x1, z1];
    // Already in it (it landed on them): out freely. Only properly in: a walker grazing it a hair deep after the
    // feet settled a few millimetres is still outside, and stays there.
    const start = touching(x0, z0);
    if (start && (start.contactShape(body, { x: x0, y, z: z0 }, IDENTITY, 0)?.distance ?? 0) < -HULL_OVERLAP) return [x1, z1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    // Slide along the surface met: the move less its part into the hull (horizontally).
    const contact = hit.contactShape(body, { x: x1, y, z: z1 }, IDENTITY, 0.1);
    if (contact) {
      let nx = -contact.normal1.x;
      let nz = -contact.normal1.z;
      const n = Math.hypot(nx, nz);
      if (n > 1e-3) {
        nx /= n;
        nz /= n;
        const into = dx * nx + dz * nz;
        const sx = x0 + dx - nx * Math.min(0, into);
        const sz = z0 + dz - nz * Math.min(0, into);
        if (into < 0 && !touching(sx, sz)) return [Math.fround(sx), Math.fround(sz)];
      }
    }
    if (!touching(x1, z0)) return [x1, z0];
    if (!touching(x0, z1)) return [x0, z1];
    return [x0, z0];
  }

  /** A body `height` tall (a ball when lying prone), cached by height. */
  private bodyShape(height: number): RAPIER.Shape {
    let shape = this.bodies.get(height);
    if (!shape) {
      const half = height / 2 - PLAYER_RADIUS;
      shape = half > 0.01 ? new RAPIER.Capsule(half, PLAYER_RADIUS) : new RAPIER.Ball(PLAYER_RADIUS);
      this.bodies.set(height, shape);
    }
    return shape;
  }

  /** Whether aircraft `id`'s hull, where it stands, touches nothing but the ground (parked clear of hangars and the rest). */
  hullClear(id: number): boolean {
    const hull = this.hulls.get(id);
    if (!hull) return true;
    this.unhold(id);
    this.flush();
    const own = hull.collider;
    const t = own.translation();
    let clear = true;
    const r = Math.max(hull.half.x, hull.half.y, hull.half.z);
    this.world.collidersWithAabbIntersectingAabb(t, { x: r, y: r, z: r }, (other) => {
      if (other.isEnabled() && this.airSolid(other, own) && (own.contactCollider(other, 0)?.distance ?? 1) < 0) clear = false;
      return clear;
    });
    return clear;
  }

  /** Whether someone standing with their feet at (x, feet, z) would be inside aircraft `id`'s hull (exits test it). */
  insideHull(id: number, x: number, feet: number, z: number): boolean {
    const hull = this.hulls.get(id);
    if (!hull) return false;
    this.unhold(id);
    return hull.collider.intersectsShape(new RAPIER.Capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS), { x, y: feet + CAPSULE_LIFT, z }, { x: 0, y: 0, z: 0, w: 1 });
  }

  /**
   * Stands box `id` at (x, y, z) turned by `q`: its collider, or for an aircraft its hull. A collider out of collision
   * (an aircraft's own box always, a sinking boat's, a ditched aircraft's hull) isn't moved until it's back in
   * (`unhold`): Rapier answers a moved disabled collider with a pass over the whole world at the next refresh, about
   * half a millisecond on the city at 11,000 colliders, which a flying aircraft paid every tick.
   */
  private pose(id: number, box: Box, x: number, y: number, z: number, q: Quat): void {
    box.x = x;
    box.y = y;
    box.z = z;
    box.q = q;
    const hull = this.hulls.get(id);
    const collider = hull?.collider ?? box.collider;
    if (!collider.isEnabled()) {
      box.held = true;
      return;
    }
    box.held = false;
    if (hull) this.placeHull(hull, x, y, z, q);
    else if (!this.decks.has(id)) {
      // A plain box's collider is set only once a query might meet it, where it was or where it is (lazy).
      if (!box.pending) {
        box.pending = true;
        this.lazy.push(box);
      }
      // Where it was set and where it is, across (flushNear's first test).
      const r = box.reach + MOVED_SLACK;
      box.ux0 = (x < box.ax ? x : box.ax) - r;
      box.ux1 = (x > box.ax ? x : box.ax) + r;
      box.uz0 = (z < box.az ? z : box.az) - r;
      box.uz1 = (z > box.az ? z : box.az) + r;
      return;
    } else {
      collider.setTranslation({ x, y, z });
      collider.setRotation(q);
    }
    this.placeDeck(id, x, y, z, q);
  }

  /** Sets a pending box's collider where the box stands (lazy), for the next refresh near it to take in (moved). */
  private apply(box: Box): void {
    box.pending = false;
    box.collider.setTranslation({ x: box.x, y: box.y, z: box.z });
    box.collider.setRotation(box.q);
    box.ax = box.x;
    box.ay = box.y;
    box.az = box.z;
    box.aq = box.q;
    if (!box.touched) {
      box.touched = true;
      this.touched.push(box);
    }
    // Still inside its broad-phase leaf (fattened by BOX_SKIN at the last refresh that took it in): every query that
    // could meet it finds it without a refresh, and Rapier tests it where it now stands.
    const e = boxExtents(box.shape.halfExtents, box.q);
    if (box.x - e.x >= box.lx0 && box.x + e.x <= box.lx1 && box.y - e.y >= box.ly0 && box.y + e.y <= box.ly1 && box.z - e.z >= box.lz0 && box.z + e.z <= box.lz1) return;
    const r = box.reach + MOVED_SLACK;
    this.moved.push(box.x - r, box.y - r, box.z - r, box.x + r, box.y + r, box.z + r, box.id);
  }

  /** After a refresh: the leaf each box set since the last one now has holds it, fattened by BOX_SKIN, where it was set. */
  private settleLeaves(): void {
    const t = this.touched;
    for (let i = 0; i < t.length; i++) {
      const box = t[i]!;
      if (!box.touched) continue;
      box.touched = false;
      const e = boxExtents(box.shape.halfExtents, box.aq);
      const m = BOX_SKIN - LEAF_TOLERANCE;
      box.lx0 = box.ax - e.x - m;
      box.lx1 = box.ax + e.x + m;
      box.ly0 = box.ay - e.y - m;
      box.ly1 = box.ay + e.y + m;
      box.lz0 = box.az - e.z - m;
      box.lz1 = box.az + e.z + m;
    }
    t.length = 0;
  }

  /** A box's collider was set some other way than apply(), or went out of collision: no leaf known to hold it. */
  private forgetLeaf(box: Box): void {
    box.lx0 = NaN;
    // Nor after the next refresh, if apply() set it before this.
    box.touched = false;
  }

  /** apply() for one box, out of the lazy list. */
  private applyNow(box: Box): void {
    if (!box.pending) return;
    this.lazy.splice(this.lazy.indexOf(box), 1);
    this.apply(box);
  }

  /** Sets every pending box's collider (lazy). */
  private applyAll(): void {
    const l = this.lazy;
    for (let i = 0; i < l.length; i++) this.apply(l[i]!);
    l.length = 0;
  }

  /** A vehicle's collider other than a ship's deck: walkers in the air pass vehicles but land on a deck. */
  private vehicleNotDeck(handle: number): boolean {
    return this.boxByHandle.has(handle) && !this.deckOwner.has(handle);
  }

  /**
   * A ship's deck where its box stands at (x, y, z) turned by `q`. Afloat that's a yaw (the deck at its own height); a
   * wreck on the bottom (pitched and rolled, placeBoxAt) carries it down and over with her.
   */
  private placeDeck(id: number, x: number, y: number, z: number, q: Quat): void {
    const deck = this.decks.get(id);
    if (!deck) return;
    if (q.x !== 0 || q.z !== 0) {
      const o = quatRotate(q, deck.cx, deck.dy, deck.cz);
      deck.collider.setTranslation({ x: x + o.x, y: y + o.y, z: z + o.z });
      deck.collider.setRotation(q);
      return;
    }
    // The deck's centre, turned by the yaw in q: cos and sin of the yaw from the half-angle's w and y.
    const c = q.w * q.w - q.y * q.y;
    const s = 2 * q.w * q.y;
    deck.collider.setTranslation({ x: x + deck.cx * c + deck.cz * s, y: deck.y, z: z - deck.cx * s + deck.cz * c });
    deck.collider.setRotation(q);
  }

  /**
   * Gives ship `id` a walkable deck (destroyer-deck.ts): a height field of `columns` (x, to starboard) by `rows` (z, aft)
   * samples `cell` metres apart, `heights[row * columns + column]` over `y`, centred at (cx, cz) in the hull frame. It
   * rides with the box, turns with it, and goes in and out of collision with it. Walkers stand on it, aircraft land on
   * it, and shots and other hulls meet it as the ship; the ship's own sweeps pass it.
   */
  addDeck(id: number, deck: { columns: number; rows: number; cell: number; heights: Float32Array; cx: number; cz: number; y: number }): void {
    const { columns, rows } = deck;
    // Rapier's height field is column-major, rows along z and columns along x, centred on its origin.
    const field = new Float32Array(columns * rows);
    for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) field[c * rows + r] = deck.heights[r * columns + c]!;
    const collider = this.world.createCollider(RAPIER.ColliderDesc.heightfield(rows - 1, columns - 1, field, { x: (columns - 1) * deck.cell, y: 1, z: (rows - 1) * deck.cell }));
    // The deck's height over the box's centre as she floats, for a wreck's pose (placeDeck).
    const rest = this.boxes.get(id);
    this.decks.set(id, { collider, cx: deck.cx, cz: deck.cz, y: deck.y, dy: deck.y - (rest ? rest.centre : deck.y) });
    this.deckOwner.set(collider.handle, id);
    this.boxByHandle.set(collider.handle, id);
    const box = this.boxes.get(id);
    if (box) {
      // A ship's box is set as it moves from now on (pose), so first where it stands.
      this.applyNow(box);
      collider.setEnabled(box.collider.isEnabled() || box.held);
      this.placeDeck(id, box.x, box.y, box.z, box.q);
    }
    this.dirty = true;
  }

  /** The height of box `id`'s centre as it rests (a boat's afloat), or 0 if there's no such box. */
  boxRestHeight(id: number): number {
    return this.boxes.get(id)?.centre ?? 0;
  }

  /** Ship `id` is a wreck lying on the bottom (true) or afloat (false): a wreck's hull and deck stop swimmers. */
  setSolidWreck(id: number, solid: boolean): void {
    if (solid) this.solidWrecks.add(id);
    else this.solidWrecks.delete(id);
  }

  /** A collider swimmers pass: any vehicle's but a sunk ship's on the bottom. */
  private swimmerPasses(handle: number): boolean {
    const owner = this.boxByHandle.get(handle);
    return owner !== undefined && !this.solidWrecks.has(owner);
  }

  /**
   * An aircraft's hull at its box's pose, exactly as when it was copied from the box's collider: the translation is
   * float32 either way, and the rotation goes through Rapier twice (normalised as the box stored it, then again as the
   * hull did).
   */
  private placeHull(hull: Hull, x: number, y: number, z: number, q: Quat): void {
    this.poser.collider.setRotation(q);
    hull.collider.setTranslation({ x, y, z });
    hull.collider.setRotation(this.poser.collider.rotation());
    hull.x = Math.fround(x);
    hull.y = Math.fround(y);
    hull.z = Math.fround(z);
  }

  /** Box `id`'s collider (or hull) where the box now stands, if it was held back while out of collision. */
  private unhold(id: number): void {
    const box = this.boxes.get(id);
    if (!box?.held) return;
    box.held = false;
    this.forgetLeaf(box);
    const hull = this.hulls.get(id);
    if (hull) this.placeHull(hull, box.x, box.y, box.z, box.q);
    else {
      box.collider.setTranslation({ x: box.x, y: box.y, z: box.z });
      box.collider.setRotation(box.q);
    }
    this.placeDeck(id, box.x, box.y, box.z, box.q);
    this.dirty = true;
  }

  /** A box's centre height at (x, z): a car's rides on the ground there. */
  private boxY(box: { centre: number; road: boolean; lift: number; level: number }, x: number, z: number): number {
    return box.road ? box.centre + box.lift + this.carGround(x, z, box.level).y : box.centre;
  }

  /** Which road a car's box rides where several stand at one spot: the height its wheels are at (viaduct.ts). */
  setBoxLevel(id: number, y: number): void {
    const box = this.boxes.get(id);
    if (box) box.level = y;
  }

  /**
   * Raises a car's box over the ground under it (m): a car thrown into the air meets what is at its height (a first
   * floor's windows, another car's roof) and passes over what is below it. 0 puts it back on the road.
   */
  setBoxLift(id: number, lift: number): void {
    const box = this.boxes.get(id);
    if (box) box.lift = lift;
  }

  /** What a car's wheels stand on at (x, z): a bridge's deck, else water.ts carGround (a beach, or the street). */
  carGround(x: number, z: number, ref = Infinity): CarGround {
    // Most asks repeat one from a tick or two before to the bit (someone standing still, a car stopped at a light): the
    // answer is a pure function of the spot while the drawbridges hold still, so it's kept in a small direct-mapped cache.
    const slot = (((Math.floor(x * 8) * 73856093) ^ (Math.floor(z * 8) * 19349663)) >>> 0) & (GROUND_CACHE - 1);
    const keys = this.groundKeys;
    const k = slot * 3;
    const sand = this.groundSand[slot]!;
    if (sand !== 0 && keys[k] === x && keys[k + 1] === z && keys[k + 2] === ref) return { y: this.groundY[slot]!, sand: sand === 2 };
    const g = this.groundUncached(x, z, ref);
    keys[k] = x;
    keys[k + 1] = z;
    keys[k + 2] = ref;
    this.groundY[slot] = g.y;
    this.groundSand[slot] = g.sand ? 2 : 1;
    return g;
  }

  private groundUncached(x: number, z: number, ref: number): CarGround {
    // Inside the Mudshark Tunnel the road is under the ground (or the sea): it's what the wheels are on.
    const road = this.tunnel ? tunnelRoadAt(x, z, ref) : undefined;
    if (road !== undefined) return { y: road, sand: false };
    const base = this.baseGround(x, z);
    if (this.viaducts.empty) return base;
    const v = this.viaducts.surfaceAt(x, z, ref);
    return v && v.h > base.y && !this.viaducts.viaducts[v.viaduct]!.tunnel ? { y: v.h, sand: false } : base;
  }

  /** carGround's cache, by slot: the spot asked (x, z, ref), the answer's height, and its sand (0 empty, 1 no, 2 yes). */
  private readonly groundKeys = new Float64Array(3 * GROUND_CACHE);
  private readonly groundY = new Float64Array(GROUND_CACHE);
  private readonly groundSand = new Uint8Array(GROUND_CACHE);

  /** The road under something at height `ref` at (x, z), if it's a viaduct's and above the ground there (or a tunnel's, inside it). */
  viaductUnder(x: number, z: number, ref = Infinity): ViaductSurface | undefined {
    if (this.viaducts.empty) return undefined;
    const v = this.viaducts.surfaceAt(x, z, ref);
    if (v && this.viaducts.viaducts[v.viaduct]!.tunnel) return tunnelRoadAt(x, z, ref) !== undefined ? v : undefined;
    return v && v.h > this.baseGround(x, z).y ? v : undefined;
  }

  /** The ground under a car leaving the viaducts out: a bridge's deck, else water.ts carGround. */
  private baseGround(x: number, z: number): CarGround {
    // The Beach Club's deck, its stage's step, or down into its pool.
    const club = this.club ? beachClubFloor(x, z) : undefined;
    if (club !== undefined) return { y: club, sand: false };
    // The casino terrace: a turntable's top, or down in the pool.
    if (this.quay) {
      if (turntableAt(x, z)) return { y: TURNTABLE.height, sand: false };
      const P = TERRACE_PIT;
      if (x > P.west && x < P.east && z > P.north && z < P.south) return { y: terracePoolFloor(x), sand: false };
    }
    const ramp = this.ramps.length ? rampSurface(this.ramps, x, z) : undefined;
    if (ramp) return { y: ramp.h, sand: false };
    const deck = deckHeight(this.bridges, x, z, this.bridgeAngles);
    // Over the gap between raised leaves: the water, or the seabed under it.
    if (deck === null) return { y: seabedY(this.lands, x, z), sand: true };
    return deck === undefined ? carGround(this.lands, x, z) : { y: deck ?? 0, sand: false };
  }

  removeBox(id: number): void {
    const box = this.boxes.get(id);
    if (!box) return;
    if (box.pending) {
      box.pending = false;
      this.lazy.splice(this.lazy.indexOf(box), 1);
    }
    this.boxByHandle.delete(box.collider.handle);
    const hull = this.hulls.get(id);
    if (hull) {
      this.boxByHandle.delete(hull.collider.handle);
      this.hullHandles.delete(hull.collider.handle);
      this.world.removeCollider(hull.collider, false);
      this.hulls.delete(id);
    }
    const deck = this.decks.get(id);
    if (deck) {
      this.boxByHandle.delete(deck.collider.handle);
      this.deckOwner.delete(deck.collider.handle);
      this.world.removeCollider(deck.collider, false);
      this.decks.delete(id);
    }
    this.solidWrecks.delete(id);
    this.flat.delete(box.collider.handle);
    this.rollers.delete(id);
    this.world.removeCollider(box.collider, false);
    this.boxes.delete(id);
    this.dirty = true;
  }

  /** Marks a car crushed flat (a tank's box passes over it) or whole again. */
  setBoxFlat(id: number, flat: boolean): void {
    const box = this.boxes.get(id);
    if (!box || this.flat.has(box.collider.handle) === flat) return;
    if (flat) this.flat.add(box.collider.handle);
    else this.flat.delete(box.collider.handle);
  }

  /** Lets a vehicle's box roll over crushed cars (the tank: it climbs onto a car and flattens it). */
  setBoxRoller(id: number, rolls: boolean): void {
    if (rolls) this.rollers.add(id);
    else this.rollers.delete(id);
  }

  /** Takes a box out of collision (a sinking wreck) or puts it back. */
  setBoxEnabled(id: number, enabled: boolean): void {
    const hull = this.hulls.get(id);
    const collider = hull?.collider ?? this.boxes.get(id)?.collider;
    if (!collider || collider.isEnabled() === enabled) return;
    // Back in collision where it stands now (moves while it was out were held back: pose).
    const own = this.boxes.get(id);
    if (own) this.forgetLeaf(own);
    if (enabled) this.unhold(id);
    else {
      // A move not set yet waits, as one made while out would (held), so Rapier never sees a disabled collider move.
      const box = this.boxes.get(id)!;
      if (box.pending) {
        box.pending = false;
        this.lazy.splice(this.lazy.indexOf(box), 1);
        box.held = true;
      }
    }
    collider.setEnabled(enabled);
    this.decks.get(id)?.collider.setEnabled(enabled);
    this.dirty = true;
  }

  /** `ground`: roadAt(x, z), when the caller has it already (a road box rides on it; saves looking it up twice). */
  placeBox(id: number, x: number, z: number, yaw: number, ground?: number): void {
    const box = this.boxes.get(id);
    if (!box) return;
    if (ground !== undefined) box.level = ground;
    const y = ground !== undefined && box.road ? box.centre + box.lift + ground : this.boxY(box, x, z);
    // Put back exactly where it already is (a car waiting at a light, one parked): nothing for the queries to update.
    if (box.px === x && box.py === y && box.pz === z && box.pyaw === yaw) return;
    box.px = x;
    box.py = y;
    box.pz = z;
    box.pyaw = yaw;
    this.pose(id, box, x, y, z, yawQuat(yaw));
    this.markMoved(id, box);
  }

  /** After pose(): box `id` moved, for the next query near it to refresh first (moved). A ship's deck is a hard change. */
  private markMoved(id: number, box: Box): void {
    if (box.held || box.pending) return;
    if (this.decks.has(id)) {
      this.dirty = true;
      return;
    }
    const r = box.reach + MOVED_SLACK;
    this.moved.push(box.x - r, box.y - r, box.z - r, box.x + r, box.y + r, box.z + r, id);
  }

  /**
   * Puts a box anywhere in 3D with a full attitude (an aircraft in the air): `q` from attitudeQuat. Bullets, rockets
   * and cars meet it where it is drawn. Ground boxes go back on the ground with placeBox.
   */
  placeBoxAt(id: number, x: number, y: number, z: number, q: { x: number; y: number; z: number; w: number }): void {
    const box = this.boxes.get(id);
    if (!box) return;
    this.pose(id, box, x, y, z, q);
    box.px = NaN;
    this.markMoved(id, box);
  }

  /**
   * Sweeps a box of `half` extents from (x, y, z) by (dx, dy, dz) in 3D, turned by `q`: what an aircraft flies into.
   * It meets the static world (not the ground's own slabs: aircraft land on the floor below them) and vehicles other
   * than `skip`, never people. Returns the fraction of the move to the hit and the hit's normal (facing back at the
   * box), or null for a clear move.
   */
  sweepAir(skip: number, half: { x: number; y: number; z: number }, x: number, y: number, z: number, q: { x: number; y: number; z: number; w: number }, dx: number, dy: number, dz: number): { fraction: number; nx: number; ny: number; nz: number; vehicle?: number; chunk?: number } | null {
    this.flush();
    const hull = this.hulls.get(skip);
    const own = hull?.collider ?? this.boxes.get(skip)?.collider;
    // The pair casts move the hull and put it back where it was: where it really is, if that was held back.
    if (hull) this.unhold(skip);
    let hit: { collider: RAPIER.Collider; time_of_impact: number; normal: RAPIER.Vector } | null = null;
    if (hull) {
      hit = this.sweepHull(hull, x, y, z, q, dx, dy, dz);
    } else {
      const cast = this.world.castShape({ x, y, z }, q, { x: dx, y: dy, z: dz }, new RAPIER.Cuboid(half.x, half.y, half.z), 0.01, 1, false, undefined, undefined, own, undefined, (other) => this.airSolid(other, own));
      if (cast) hit = { collider: cast.collider, time_of_impact: cast.time_of_impact, normal: cast.normal1 };
    }
    if (!hit) return null;
    const n = hit.normal;
    const length = Math.hypot(n.x, n.y, n.z) || 1;
    const out: { fraction: number; nx: number; ny: number; nz: number; vehicle?: number; chunk?: number } = { fraction: Math.max(0, hit.time_of_impact), nx: n.x / length, ny: n.y / length, nz: n.z / length };
    // Coming down onto a ship's deck (addDeck): the floor check takes it as it takes the ground, so it lands. A sweep
    // that stopped it on the deck's face left it a hair over the deck, bounced up a little every tick, never landed.
    if (out.ny > 0.7 && dy <= 0 && this.deckOwner.has(hit.collider.handle)) return null;
    const vehicle = this.boxByHandle.get(hit.collider.handle);
    if (vehicle !== undefined) out.vehicle = vehicle;
    const chunk = this.chunkByHandle.get(hit.collider.handle);
    if (chunk !== undefined) out.chunk = chunk;
    return out;
  }

  /**
   * An aircraft's hull swept from (x, y, z) turned by `q` by (dx, dy, dz): the first thing it meets, with the normal on
   * that thing (facing back at the hull). Each candidate in the swept bounds is cast against the hull pair by pair:
   * Rapier's world-wide shape cast would rebuild the compound's hulls on every call (about a millisecond).
   */
  private sweepHull(hull: Hull, x: number, y: number, z: number, q: { x: number; y: number; z: number; w: number }, dx: number, dy: number, dz: number): { collider: RAPIER.Collider; time_of_impact: number; normal: RAPIER.Vector } | null {
    const own = hull.collider;
    const move = { x: dx, y: dy, z: dz };
    // The box around the hull first (one cheap cast): clear air or an open apron needs nothing more.
    if (!this.world.castShape({ x, y, z }, q, move, hull.bounds, 0.01, 1, false, undefined, undefined, own, undefined, (other) => this.airSolid(other, own))) return null;
    // The pair casts read the hull where it is now, so it goes to the start of the move for them and back after: the
    // query structures never see it move, and need no refresh for it.
    const was = own.translation();
    const wasQ = own.rotation();
    own.setTranslation({ x, y, z });
    own.setRotation(q);
    // The swept bounds: the box around the turned hull, stretched along the move.
    const { x: hx, y: hy, z: hz } = hull.half;
    const [qx, qy, qz, qw] = [q.x, q.y, q.z, q.w];
    const m = [
      1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
      2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
      2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy),
    ];
    const ex = Math.abs(m[0]!) * hx + Math.abs(m[1]!) * hy + Math.abs(m[2]!) * hz + Math.abs(dx) / 2 + 0.05;
    const ey = Math.abs(m[3]!) * hx + Math.abs(m[4]!) * hy + Math.abs(m[5]!) * hz + Math.abs(dy) / 2 + 0.05;
    const ez = Math.abs(m[6]!) * hx + Math.abs(m[7]!) * hy + Math.abs(m[8]!) * hz + Math.abs(dz) / 2 + 0.05;
    let best: { collider: RAPIER.Collider; time_of_impact: number; normal: RAPIER.Vector } | null = null;
    const still = { x: 0, y: 0, z: 0 };
    this.world.collidersWithAabbIntersectingAabb({ x: x + dx / 2, y: y + dy / 2, z: z + dz / 2 }, { x: ex, y: ey, z: ez }, (other) => {
      if (!other.isEnabled() || !this.airSolid(other, own)) return true;
      const h = own.castCollider(move, other, still, 0.01, best ? best.time_of_impact : 1, false);
      if (!h || (best && h.time_of_impact >= best.time_of_impact)) return true;
      // Already well inside it (another aircraft parked into this one, a respawn on top): it doesn't hold this one
      // there; it moves out through it. A hull's parts can each be on their way in while the whole leaves.
      if (h.time_of_impact < 1e-4 && (own.contactCollider(other, 0)?.distance ?? 0) < -HULL_OVERLAP) return true;
      best = { collider: other, time_of_impact: h.time_of_impact, normal: h.normal2 };
      return true;
    });
    own.setTranslation(was);
    own.setRotation(wasQ);
    return best;
  }

  /** Whether a box of `half` extents at (x, y, z) turned by `q` overlaps the static world or a vehicle other than `skip` (a rotor disc in a wall). */
  airBlocked(skip: number, half: { x: number; y: number; z: number }, x: number, y: number, z: number, q: { x: number; y: number; z: number; w: number }): boolean {
    this.flush();
    const own = this.hulls.get(skip)?.collider ?? this.boxes.get(skip)?.collider;
    return this.world.intersectionWithShape({ x, y, z }, q, new RAPIER.Cuboid(half.x, half.y, half.z), undefined, undefined, own, undefined, (other) => this.airSolid(other, own)) !== null;
  }

  private airSolid(other: RAPIER.Collider, own: RAPIER.Collider | undefined): boolean {
    return other.handle !== own?.handle && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && !this.vehicleWalls.has(other.handle) && !this.bayWalls.has(other.handle) && !this.rails.has(other.handle) && !this.poolFloors.has(other.handle) && !this.thickets.has(other.handle);
  }

  /**
   * Sweeps a vehicle box by `dx, dz`. Hits only the static world and other
   * vehicles, never characters (running people over is gameplay, not collision).
   */
  sweepBox(id: number, x: number, z: number, yaw: number, dx: number, dz: number): SweepHit | null {
    const box = this.boxes.get(id);
    if (!box) return null;
    {
      const y = this.boxY(box, x, z);
      const r = box.reach + MOVED_SLACK;
      this.flushNear(Math.min(x, x + dx) - r, y - r - 0.05, Math.min(z, z + dz) - r, Math.max(x, x + dx) + r, y + r + 0.05, Math.max(z, z + dz) + r, this.hulls.has(id) ? -1 : id);
    }
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) return null;
    const own = box.collider;
    // A touching surface the move runs along or away from doesn't stop it (a car scraping a wall,
    // or backing off one it's flush against): skip it and look for the next thing in the way.
    let skip: number | undefined;
    let skip2: number | undefined;
    let hit: RAPIER.ColliderShapeCastHit | null = null;
    let nx = 0;
    let nz = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      hit = this.world.castShape(
        { x, y: this.boxY(box, x, z) + 0.05, z },
        yawQuat(yaw),
        { x: dx, y: -0.05, z: dz },
        box.shape,
        0.01,
        1,
        false,
        undefined,
        undefined,
        own,
        undefined,
        (other) => other.handle !== own.handle && this.deckOwner.get(other.handle) !== id && other.handle !== skip && other.handle !== skip2 && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && ((this.vehicleWalls.has(other.handle) && !this.carBlocks.has(other.handle)) || this.carSkips.has(other.handle))) && !(this.flat.has(other.handle) && this.rollers.has(id)),
      );
      if (!hit) return null;
      // World.castShape gives normal1 on the hit collider, in world space: it faces back at us.
      nx = hit.normal1.x;
      nz = hit.normal1.z;
      const n = Math.hypot(nx, nz) || 1;
      nx /= n;
      nz /= n;
      const joined = this.joinedWalls.get(hit.collider.handle);
      let graze = 1e-4;
      if (joined !== undefined) {
        const at = joinedWallNormal(hit.collider, joined, hit.witness1.x, hit.witness1.z, nx, nz);
        [nx, nz] = at;
        // At a joint, a move that runs along the face to within JOINT_GRAZE carries on: a car pressed on a bend's
        // barrier touches the piece behind and the one ahead at a slight inside angle, and its two slides would
        // otherwise spend themselves one on each (it can sink JOINT_GRAZE x JOINT_REACH, about a centimetre, at most).
        if (at[2]) graze = JOINT_GRAZE;
      }
      if (nx * dx + nz * dz < -graze * length) break;
      if (attempt === 0) skip = hit.collider.handle;
      else skip2 = hit.collider.handle;
      hit = null;
    }
    if (!hit) return null;
    const out: SweepHit = { fraction: Math.max(0, hit.time_of_impact), nx, nz, px: hit.witness1.x, pz: hit.witness1.z };
    const chunk = this.chunkByHandle.get(hit.collider.handle);
    if (chunk !== undefined) out.chunk = chunk;
    const vehicle = this.boxByHandle.get(hit.collider.handle);
    if (vehicle !== undefined) out.vehicle = vehicle;
    const prop = this.propByHandle.get(hit.collider.handle);
    if (prop !== undefined) out.prop = prop;
    const wall = this.wallByHandle.get(hit.collider.handle);
    if (wall !== undefined) out.wall = wall;
    if (this.zoneMeshHandles.size && this.zoneMeshHandles.has(hit.collider.handle)) out.mesh = true;
    return out;
  }

  /**
   * How far to move a vehicle box so none of its corners is inside something: the push out of
   * the deepest one (0, 0 when it's clear). Cars use it when a turn has left them a little inside
   * a wall, so they can never creep into one.
   */
  boxPushOut(id: number, x: number, z: number, yaw: number): { x: number; z: number } {
    const box = this.boxes.get(id);
    if (!box) return { x: 0, z: 0 };
    this.flush();
    const own = box.collider;
    const e = box.shape.halfExtents;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let best = { x: 0, z: 0 };
    let depth = 0;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      // Local x is the car's right, local z its rear (forward is -Z at yaw 0).
      const lx = a * e.x;
      const lz = b * e.z;
      const px = x + lx * c + lz * s;
      const pz = z - lx * s + lz * c;
      const hit = this.world.projectPoint({ x: px, y: this.boxY(box, x, z) + 0.05, z: pz }, false, undefined, undefined, own, undefined, (other) => other.handle !== own.handle && this.deckOwner.get(other.handle) !== id && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && ((this.vehicleWalls.has(other.handle) && !this.carBlocks.has(other.handle)) || this.carSkips.has(other.handle))) && !(this.flat.has(other.handle) && this.rollers.has(id)));
      if (!hit || !hit.isInside) continue;
      const dx = hit.point.x - px;
      const dz = hit.point.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > depth && d < 1) {
        depth = d;
        // A hair past the surface, so the next sweep starts clear.
        best = { x: (dx / d) * (d + 0.005), z: (dz / d) * (d + 0.005) };
      }
    }
    return best;
  }

  /**
   * True when a vehicle box at this pose would overlap the static world or another vehicle (what a
   * sweep stops at). Cars check it before turning in place, so they never rotate into a wall.
   * `inset` shrinks the box first (tests use it to allow contact-depth slop).
   */
  boxBlocked(id: number, x: number, z: number, yaw: number, inset = 0): boolean {
    const box = this.boxes.get(id);
    if (!box) return false;
    {
      const y = this.boxY(box, x, z) + 0.05;
      const r = box.reach + MOVED_SLACK;
      this.flushNear(x - r, y - r, z - r, x + r, y + r, z + r, this.hulls.has(id) ? -1 : id);
    }
    const own = box.collider;
    const e = box.shape.halfExtents;
    const shape = inset > 0 ? new RAPIER.Cuboid(e.x - inset, e.y - inset, e.z - inset) : box.shape;
    const found = this.world.intersectionWithShape(
      { x, y: this.boxY(box, x, z) + 0.05, z },
      yawQuat(yaw),
      shape,
      undefined,
      undefined,
      own,
      undefined,
      (other) => other.handle !== own.handle && this.deckOwner.get(other.handle) !== id && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && ((this.vehicleWalls.has(other.handle) && !this.carBlocks.has(other.handle)) || this.carSkips.has(other.handle))) && !(this.flat.has(other.handle) && this.rollers.has(id)),
    );
    return found !== null;
  }

  /**
   * The first static thing (ground, building, wall chunk, rubble or vehicle) along a unit ray,
   * ignoring characters. Bullets use it to stop at walls; players are traced separately.
   */
  /**
   * `skip` leaves out one vehicle (a shot fired from it, from inside), or every vehicle it returns true for. `air`: a ray
   * from an aircraft, which the bay's invisible edge walls don't stop (they are there for boats and swimmers).
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, skip?: number | ((vehicle: number) => boolean), air = false): RayHit | null {
    if (!Number.isFinite(max)) this.flush();
    else {
      const ex = ox + dx * max;
      const ey = oy + dy * max;
      const ez = oz + dz * max;
      this.flushNear(Math.min(ox, ex) - MOVED_SLACK, Math.min(oy, ey) - MOVED_SLACK, Math.min(oz, ez) - MOVED_SLACK, Math.max(ox, ex) + MOVED_SLACK, Math.max(oy, ey) + MOVED_SLACK, Math.max(oz, ez) + MOVED_SLACK);
    }
    const skips = (c: RAPIER.Collider): boolean => {
      if (skip === undefined) return false;
      const box = this.boxByHandle.get(c.handle);
      return box !== undefined && (typeof skip === 'number' ? box === skip : skip(box));
    };
    const hit = this.world.castRay(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !this.rails.has(c.handle) && !this.vehicleWalls.has(c.handle) && !this.thickets.has(c.handle) && !(air && this.bayWalls.has(c.handle)) && !skips(c));
    if (!hit) return null;
    const chunk = this.chunkByHandle.get(hit.collider.handle);
    if (chunk !== undefined) return { t: hit.timeOfImpact, chunk };
    const vehicle = this.boxByHandle.get(hit.collider.handle);
    if (vehicle !== undefined) return { t: hit.timeOfImpact, vehicle };
    const prop = this.propByHandle.get(hit.collider.handle);
    if (prop !== undefined) return { t: hit.timeOfImpact, prop };
    const wall = this.wallByHandle.get(hit.collider.handle);
    return wall === undefined ? { t: hit.timeOfImpact } : { t: hit.timeOfImpact, wall };
  }

  /**
   * How far a ball of `radius` can travel from `o` along the unit direction `d` (at most `max`) before it touches
   * something solid you can see: ground, buildings, wall chunks, slabs, furniture, glass and rubble. Never people,
   * vehicles (they come and go, and a camera popping in for every passing car is worse than one clipping a bumper),
   * railings, the invisible walls that keep cars and boats in, or anything thinner than THIN (posts, poles, trunks: a
   * camera pumping in every time a lamp post passes behind is worse than one that slips past it). The third-person camera rides on it, so it stops
   * short of a wall instead of seeing through it. A ball that starts in something can still move out of it.
   */
  /** `decks`: ships' decks stop it too (a walker's camera on the destroyer; her stations' cameras pass through her). */
  sphereCast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, radius: number, decks = false): number {
    this.flush();
    if (nearArches(ox, oz, ARCH_REACH)) this.ensureArches();
    if (nearCaves(ox, oz, ARCH_REACH)) this.ensureCaves();
    this.ensureSunbreak(ox, oz);
    let ball = this.balls.get(radius);
    if (!ball) this.balls.set(radius, (ball = new RAPIER.Ball(radius)));
    const hit = this.world.castShape({ x: ox, y: oy, z: oz }, IDENTITY, { x: dx, y: dy, z: dz }, ball, 0, max, false, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !(decks ? this.vehicleNotDeck(c.handle) : this.boxByHandle.has(c.handle)) && !this.rails.has(c.handle) && !this.vehicleWalls.has(c.handle) && !this.bayWalls.has(c.handle) && !this.thickets.has(c.handle) && !thin(c));
    return hit ? Math.max(0, Math.min(max, hit.time_of_impact)) : max;
  }

  /** Ball shapes for sphereCast, by radius (made once). */
  private balls = new Map<number, RAPIER.Ball>();

  /**
   * Where a place link (world/places.ts) could start someone at (x, z): `feet` on top of whatever stands there (the
   * ground, a deck stood on through slopeAt, a roof: never under anything, so never in a sealed room or under the map),
   * null over open water with nothing under it in reach; and whether a standing capsule there is `clear` of every
   * solid (walls, trunks, thickets, railings, vehicles). Builds the lazily built rock near the spot first.
   */
  standingAt(x: number, z: number): { feet: number | null; clear: boolean } {
    this.flush();
    if (nearArches(x, z, ARCH_REACH)) this.ensureArches();
    if (nearCaves(x, z, ARCH_REACH)) this.ensureCaves();
    this.ensureSunbreak(x, z);
    const top = 400;
    const hit = this.world.castRay(new RAPIER.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), top + 200, true, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !this.vehicleWalls.has(c.handle) && !this.bayWalls.has(c.handle));
    const ray = hit ? top - hit.timeOfImpact : undefined;
    const slope = this.slopeAt(x, z, ray);
    const feet = ray === undefined ? slope ?? null : Math.max(ray, slope ?? -Infinity);
    if (feet === null) return { feet, clear: true };
    const touching = this.world.intersectionWithShape({ x, y: feet + CAPSULE_LIFT + 0.05, z }, IDENTITY, this.standBody, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !this.vehicleWalls.has(c.handle));
    return { feet, clear: touching === null };
  }

  /**
   * The first fixed surface along a unit ray, with its outward normal: ground, buildings, walls, props and rubble, but
   * never characters, cars or railings (they move or are open, so nothing should be painted on them). Null if the ray
   * misses; t 0 if it starts inside something. Blood uses it so a mark always lies on the real world.
   */
  surfaceRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { t: number; nx: number; ny: number; nz: number } | null {
    this.flush();
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !this.boxByHandle.has(c.handle) && !this.rails.has(c.handle) && !this.vehicleWalls.has(c.handle) && !this.thickets.has(c.handle));
    if (!hit) return null;
    if (hit.timeOfImpact < 1e-4) return { t: 0, nx: 0, ny: 0, nz: 0 };
    return { t: hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
  }

  /**
   * Sets each bridge's leaf angle (rad, 0 closed), turning the leaves' slabs about their hinges so shots meet the
   * road where it's drawn. People and cars stand on the profile itself (slopeAt, carGround), which reads these angles.
   */
  setBridgeAngles(angles: readonly number[]): void {
    let moved = false;
    for (let i = 0; i < this.bridgeAngles.length; i++) {
      const a = angles[i] ?? 0;
      if (a === this.bridgeAngles[i]) continue;
      this.bridgeAngles[i] = a;
      moved = true;
    }
    if (!moved) return;
    for (const l of this.leaves) {
      const turn = l.sense * this.bridgeAngles[l.bridge]!;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [dy, dz] = [l.y - BRIDGE_RISE, l.z - l.hinge];
      const pose = framePose(this.bridges[l.bridge]!, BRIDGE_RISE + dy * c - dz * s, l.hinge + dy * s + dz * c, l.x, l.phi + turn);
      l.collider.setTranslation(pose);
      l.collider.setRotation(pose.q);
    }
    // The ground under a leaf moved with it (carGround's cache).
    this.groundSand.fill(0);
    this.dirty = true;
  }

  /**
   * Brings the query structures up to date: one step of the physics pipeline (a few microseconds; the world has no
   * rigid bodies, only colliders). It calls the pipeline directly rather than `World.step`, which follows every step
   * with `mapNewSoftBodies`: a pass in JS over every collider (1,300 on the city) to wrap whatever soft-body tears
   * created. This world never has soft bodies, and every collider it holds is made and removed through the JS API, so
   * that pass found nothing and cost about 95% of each refresh, which runs a few times a tick.
   */
  refresh(): void {
    const w = this.world;
    if (!this.inserted) this.insertSorted();
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
    this.dirty = false;
    this.moved.length = 0;
    if (this.touched.length) this.settleLeaves();
  }

  /**
   * flush() for a query that passes every vehicle but a ship's deck (whose moves are hard changes, `dirty`): the boxes
   * moved since the last refresh, set or not yet (lazy), are nothing to it.
   */
  private flushStatics(): void {
    if (this.dirty) this.refresh();
  }

  private inserted = false;

  /**
   * The first refresh puts every collider made so far into the broad phase in a spatial order (large ones first, then
   * along a Z-order curve), not the order they were made in. Rapier builds its tree by inserting them one by one, and
   * the order the world's code happens to make them in left far-off structures stretching the city's branches (#1129,
   * Cayo Pilar, the Mudshark Tunnel): every query near the spawn then walked more of the tree. Handles don't change.
   * Only the colliders the constructor made (the ground, seawalls, viaducts, the island's fields): sorting the buildings'
   * chunks and props too measured slower (tick replay 1.52 ms against 1.43), so they go in as they are added.
   */
  private insertSorted(): void {
    this.inserted = true;
    const w = this.world;
    const all: { c: RAPIER.Collider; key: number }[] = [];
    w.forEachCollider((c) => {
      if (!c.isEnabled()) return;
      const t = c.translation();
      const he = (c.shape as { halfExtents?: { x: number; z: number } }).halfExtents;
      const big = he ? Math.max(he.x, he.z) > 150 : c.shape.type === RAPIER.ShapeType.HeightField;
      all.push({ c, key: big ? -1 : morton(t.x, t.z) });
    });
    if (all.length < 2) return;
    for (const { c } of all) c.setEnabled(false);
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
    all.sort((a, b) => a.key - b.key);
    for (const { c } of all) c.setEnabled(true);
  }

  private flush(): void {
    if (this.lazy.length) this.applyAll();
    if (this.dirty || this.moved.length) this.refresh();
  }

  /**
   * flush() for a query that reaches no further than the box (x0, y0, z0)..(x1, y1, z1) and never meets vehicle `skip`'s
   * colliders: a box moved since the last refresh that it can't touch needs no refresh yet (moved).
   */
  private flushNear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = -1): void {
    // Pending boxes the query could meet, where Rapier holds them or where they now stand, are set first (lazy). One
    // set only where it was (moved away from the query) needs no refresh: Rapier tests a collider where it stands.
    const l = this.lazy;
    let kept = 0;
    for (let i = 0; i < l.length; i++) {
      const b = l[i]!;
      const r = b.reach + MOVED_SLACK;
      if (b.id !== skip && b.ux0 <= x1 && b.ux1 >= x0 && b.uz0 <= z1 && b.uz1 >= z0 && ((b.x - r <= x1 && b.x + r >= x0 && b.y - r <= y1 && b.y + r >= y0 && b.z - r <= z1 && b.z + r >= z0) || (b.ax - r <= x1 && b.ax + r >= x0 && b.ay - r <= y1 && b.ay + r >= y0 && b.az - r <= z1 && b.az + r >= z0))) this.apply(b);
      else l[kept++] = b;
    }
    l.length = kept;
    if (this.dirty) return this.refresh();
    const m = this.moved;
    for (let i = 0; i < m.length; i += 7) {
      if (m[i + 6] !== skip && m[i]! <= x1 && m[i + 3]! >= x0 && m[i + 1]! <= y1 && m[i + 4]! >= y0 && m[i + 2]! <= z1 && m[i + 5]! >= z0) return this.refresh();
    }
  }

  /**
   * Calls `fn` for every static collider (ground, edge walls, buildings, wall chunks, rubble)
   * whose bounds touch the box around (x, y, z). Characters and vehicles are left out. The
   * client copies these into its cosmetic ragdoll world; nothing in the simulation uses it.
   */
  forEachStaticNear(x: number, y: number, z: number, hx: number, hy: number, hz: number, fn: (collider: RAPIER.Collider) => void): void {
    this.flush();
    this.world.collidersWithAabbIntersectingAabb({ x, y, z }, { x: hx, y: hy, z: hz }, (c) => {
      if (!this.isCharacter(c) && !this.boxByHandle.has(c.handle) && !this.vehicleWalls.has(c.handle) && c.isEnabled()) fn(c);
      return true;
    });
  }

  /** Whether a collider handle from `forEachStaticNear` is still in the world (a chunk that fell is not). */
  hasCollider(handle: number): boolean {
    return !!this.world.getCollider(handle);
  }

  private isCharacter(collider: RAPIER.Collider): boolean {
    return collider.handle === this.probe.handle;
  }

  /**
   * The Arches' rock (sea-arches.ts) as a trimesh: built the first time anyone (a swimmer, the camera, a floor query)
   * comes near, since it takes a few hundred milliseconds and most sessions never go there. It stops swimmers, shots
   * and the camera; swim.ts asks archFloorY / archCeilingY for its floors and roofs.
   */
  private ensureArches(): RAPIER.Collider {
    if (this.arches) return this.arches;
    const mesh = archMesh(ARCH_COLLISION_CELL);
    this.arches = this.world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices));
    return this.arches;
  }

  /**
   * The Sunbreak Caves' rock (world/sunbreak.ts) round (x, z), a tile at a time, each the first time anyone comes near
   * it: two trimeshes per tile, the walls and roof, which walkers slide along, and the floor, a ground (the walk stands
   * people on it through slopeAt; falls, bodies and things dropped land on it). The labyrinth is big, so tiles nobody
   * has wanted for a while go again once more than SUNBREAK_TILE_CAP are up (only ever ones away from everyone: a tile
   * is wanted every move of everyone in or by it).
   */
  private ensureSunbreak(x: number, z: number, reach = SUNBREAK_REACH): void {
    if (!this.sunbreakLand || !nearSunbreak(x, z, reach)) return;
    const cell = SUNBREAK_COLLISION_CELL;
    const known = (this.sunbreakKnown ??= new Set(sunbreakTiles(cell).map((t) => t.tk * 4096 + t.ti)));
    const a = sunbreakTileAt(cell, x - reach, z - reach);
    const b = sunbreakTileAt(cell, x + reach, z + reach);
    const use = ++this.sunbreakUse;
    let added = false;
    const missing: { ti: number; tk: number; d: number }[] = [];
    for (let tk = a.tk; tk <= b.tk; tk++) {
      for (let ti = a.ti; ti <= b.ti; ti++) {
        const key = tk * 4096 + ti;
        if (!known.has(key)) continue;
        const have = this.sunbreakTiles.get(key);
        if (have) {
          have.used = use;
          continue;
        }
        const t = sunbreakTileBox(cell, ti, tk);
        missing.push({ ti, tk, d: Math.hypot(Math.max(0, t.x0 - x, x - t.x1), Math.max(0, t.z0 - z, z - t.z1)) });
      }
    }
    // Nearest first: the tiles within a few metres now, and one more of the rest a call (a tile with the flooded level
    // in it takes tens of milliseconds, so they're spread over the ticks it takes to swim up to them).
    missing.sort((p, q) => p.d - q.d);
    for (let i = 0; i < missing.length; i++) {
      const { ti, tk, d } = missing[i]!;
      if (i > 0 && d > SUNBREAK_NOW) break;
      // (No rim round the openings: that's drawing only.)
      const m = sunbreakTileMesh(cell, ti, tk, naturalPalm, 0, false);
      const walls = m.walls.indices.length ? this.world.createCollider(RAPIER.ColliderDesc.trimesh(m.walls.positions, m.walls.indices)) : null;
      const floor = m.floor.indices.length ? this.world.createCollider(RAPIER.ColliderDesc.trimesh(m.floor.positions, m.floor.indices)) : null;
      if (floor) this.addGround(floor.handle);
      if (walls) this.sunbreakRock.add(walls.handle);
      if (floor) this.sunbreakRock.add(floor.handle);
      // The fallen blocks, flowstone and stalagmites standing in the tile (world/sunbreak-props.ts): walkers go round.
      const props: RAPIER.Collider[] = [];
      for (const box of sunbreakPropBoxes(naturalPalm, sunbreakTileBox(cell, ti, tk))) {
        const desc = RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz).setTranslation(box.x, box.y, box.z).setRotation({ x: 0, y: Math.sin(box.yaw / 2), z: 0, w: Math.cos(box.yaw / 2) });
        props.push(this.world.createCollider(desc));
      }
      this.sunbreakTiles.set(tk * 4096 + ti, { walls, floor, props, used: use });
      added = true;
    }
    if (!added) return;
    if (this.sunbreakTiles.size > SUNBREAK_TILE_CAP) {
      const old = [...this.sunbreakTiles].filter(([, t]) => t.used !== use).sort((p, q) => p[1].used - q[1].used);
      for (const [key, t] of old.slice(0, this.sunbreakTiles.size - SUNBREAK_TILE_CAP)) {
        if (t.walls) {
          this.sunbreakRock.delete(t.walls.handle);
          this.world.removeCollider(t.walls, false);
        }
        if (t.floor) {
          this.sunbreakRock.delete(t.floor.handle);
          this.ground.delete(t.floor.handle);
          this.world.removeCollider(t.floor, false);
        }
        for (const c of t.props) this.world.removeCollider(c, false);
        this.sunbreakTiles.delete(key);
      }
    }
    this.refresh();
  }

  /** Blackwater Caves' tunnel walls (sea-caves.ts) as a trimesh, built the first time anyone comes near, like the Arches. */
  private ensureCaves(): RAPIER.Collider {
    if (this.caves) return this.caves;
    const mesh = caveMesh(CAVE_COLLISION_CELL);
    this.caves = this.world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices));
    // Into the query pipeline now: the first floor probe or sweep is usually this same tick.
    this.refresh();
    return this.caves;
  }

  /** The caves' stone along a vertical ray from (x, from, z), up or down (a face looking back at the ray), or undefined. */
  private caveRay(x: number, from: number, z: number, up: boolean): number | undefined {
    const rock = this.ensureCaves();
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray({ x, y: from, z }, { x: 0, y: up ? 1 : -1, z: 0 }), ARCH_RAY, true, undefined, undefined, undefined, undefined, (c) => c.handle === rock.handle);
    if (!hit) return undefined;
    if (up ? hit.normal.y > 0 : hit.normal.y < 0) return undefined;
    return from + (up ? hit.timeOfImpact : -hit.timeOfImpact);
  }

  /** The highest of the caves' stone at or under `from` for a body of radius `r` at (x, z). -Infinity away from them. */
  caveFloorY(x: number, z: number, from: number, r: number): number {
    if (nearSunbreakFlood(x, z, r) && from < WATER_LEVEL + 1) return this.floodRays(x, z, from, r, false);
    if (!nearCaves(x, z, r)) return -Infinity;
    let best = -Infinity;
    for (const [ox, oz] of ARCH_PROBES) {
      const y = this.caveRay(x + ox * r, from, z + oz * r, false);
      if (y !== undefined && y > best) best = y;
    }
    return best;
  }

  /**
   * The Sunbreak Caves' flooded level's rock (its tiles) over or under (x, from, z) for a body of radius r: the highest
   * floor under, or the lowest roof over (-Infinity / Infinity where none).
   */
  private floodRays(x: number, z: number, from: number, r: number, up: boolean): number {
    this.ensureSunbreak(x, z);
    let best = up ? Infinity : -Infinity;
    for (const [ox, oz] of ARCH_PROBES) {
      const hit = this.world.castRayAndGetNormal(new RAPIER.Ray({ x: x + ox * r, y: from, z: z + oz * r }, { x: 0, y: up ? 1 : -1, z: 0 }), FLOOD_RAY, true, undefined, undefined, undefined, undefined, (c) => this.sunbreakRock.has(c.handle));
      if (!hit || (up ? hit.normal.y > 0 : hit.normal.y < 0)) continue;
      const y = from + (up ? hit.timeOfImpact : -hit.timeOfImpact);
      best = up ? Math.min(best, y) : Math.max(best, y);
    }
    return best;
  }

  /** The lowest of the caves' stone at or over `from` for a body of radius `r` at (x, z). Infinity away from them. */
  caveCeilingY(x: number, z: number, from: number, r: number): number {
    if (nearSunbreakFlood(x, z, r) && from < WATER_LEVEL + 1) return this.floodRays(x, z, from, r, true);
    if (!nearCaves(x, z, r)) return Infinity;
    let best = Infinity;
    for (const [ox, oz] of ARCH_PROBES) {
      const y = this.caveRay(x + ox * r, from, z + oz * r, true);
      if (y !== undefined && y < best) best = y;
    }
    return best;
  }

  /** The Arches' rock along a vertical ray from (x, from, z), up or down: the height it meets the stone, or undefined. */
  private archRay(x: number, from: number, z: number, up: boolean): number | undefined {
    const rock = this.ensureArches();
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray({ x, y: from, z }, { x: 0, y: up ? 1 : -1, z: 0 }), ARCH_RAY, true, undefined, undefined, undefined, undefined, (c) => c.handle === rock.handle);
    if (!hit) return undefined;
    // Only a face that looks the ray's way back at it: a floor faces up, a roof down (not the far side of the stone).
    if (up ? hit.normal.y > 0 : hit.normal.y < 0) return undefined;
    return from + (up ? hit.timeOfImpact : -hit.timeOfImpact);
  }

  /** The highest of the Arches' stone at or under `from` for a body of radius `r` at (x, z): its middle and four sides. -Infinity away from it. */
  archFloorY(x: number, z: number, from: number, r: number): number {
    if (!nearArches(x, z, r)) return -Infinity;
    let best = -Infinity;
    for (const [ox, oz] of ARCH_PROBES) {
      const y = this.archRay(x + ox * r, from, z + oz * r, false);
      if (y !== undefined && y > best) best = y;
    }
    return best;
  }

  /** The lowest of the Arches' stone at or over `from` for a body of radius `r` at (x, z). Infinity away from it. */
  archCeilingY(x: number, z: number, from: number, r: number): number {
    if (!nearArches(x, z, r)) return Infinity;
    let best = Infinity;
    for (const [ox, oz] of ARCH_PROBES) {
      const y = this.archRay(x + ox * r, from, z + oz * r, true);
      if (y !== undefined && y < best) best = y;
    }
    return best;
  }

  dispose(): void {
    this.probeDelta?.free();
    this.probeDelta = undefined;
    this.stepCentre?.free();
    this.stepHalf?.free();
    this.stepCentre = this.stepHalf = undefined;
    this.world.free();
    this.poser.world.free();
  }
}

/** Vector (x, y, z) turned by unit quaternion `q`. */
export function quatRotate(q: Quat, x: number, y: number, z: number): { x: number; y: number; z: number } {
  // v' = v + 2w (u x v) + 2 u x (u x v), u the vector part.
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  return { x: x + q.w * tx + (q.y * tz - q.z * ty), y: y + q.w * ty + (q.z * tx - q.x * tz), z: z + q.w * tz + (q.x * ty - q.y * tx) };
}

/** Half extents of the world-axis box round a box of half extents `h` turned by `q`. */
function boxExtents(h: { x: number; y: number; z: number }, q: Quat): { x: number; y: number; z: number } {
  const { x: qx, y: qy, z: qz, w: qw } = q;
  const m00 = 1 - 2 * (qy * qy + qz * qz), m01 = 2 * (qx * qy - qz * qw), m02 = 2 * (qx * qz + qy * qw);
  const m10 = 2 * (qx * qy + qz * qw), m11 = 1 - 2 * (qx * qx + qz * qz), m12 = 2 * (qy * qz - qx * qw);
  const m20 = 2 * (qx * qz - qy * qw), m21 = 2 * (qy * qz + qx * qw), m22 = 1 - 2 * (qx * qx + qy * qy);
  return {
    x: Math.abs(m00) * h.x + Math.abs(m01) * h.y + Math.abs(m02) * h.z,
    y: Math.abs(m10) * h.x + Math.abs(m11) * h.y + Math.abs(m12) * h.z,
    z: Math.abs(m20) * h.x + Math.abs(m21) * h.y + Math.abs(m22) * h.z,
  };
}

function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  // Rotation about +Y. Our yaw is 0 facing -Z, positive turning toward -X (counter-clockwise from above).
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

type Quat = { x: number; y: number; z: number; w: number };

interface Box {
  collider: RAPIER.Collider;
  shape: RAPIER.Cuboid;
  centre: number;
  road: boolean;
  lift: number;
  /** The height its wheels were last at: which of several roads at one spot it rides (viaduct.ts). */
  level: number;
  px: number;
  py: number;
  pz: number;
  pyaw: number;
  x: number;
  y: number;
  z: number;
  q: Quat;
  held: boolean;
  /** A sphere round its centre holding its collider (or its hull) at any attitude (m): what a move can touch (moved). */
  reach: number;
  /** Its vehicle id (a query's `skip`). */
  id: number;
  /** Moved since its collider was last set (`lazy`): Rapier still holds it at (ax, ay, az). */
  pending: boolean;
  ax: number;
  ay: number;
  az: number;
  /** The pose its collider was last set at (apply). */
  aq: Quat;
  /** Set since the last refresh (touched). */
  touched: boolean;
  /**
   * Bounds its broad-phase leaf is known to hold (settleLeaves; NaN for none): a move that stays inside needs no refresh.
   */
  lx0: number;
  lx1: number;
  ly0: number;
  ly1: number;
  lz0: number;
  lz1: number;
  /** While pending: the bounds across (x, z) of both where it was set and where it is. */
  ux0: number;
  ux1: number;
  uz0: number;
  uz1: number;
}

/** An aircraft's body (see `hulls`), and where it stands while enabled (float32, as Rapier holds it). */
interface Hull {
  collider: RAPIER.Collider;
  half: { x: number; y: number; z: number };
  bounds: RAPIER.Cuboid;
  x: number;
  y: number;
  z: number;
}

/**
 * A shore edge's seawall in pieces: the whole edge (reaching SEAWALL_THICKNESS past each end, round the corner) from
 * `foot` up, except where a tunnel's tube passes through it, where it stands only over the tube's roof.
 */
export function seawallPieces(e: ShoreEdge, gaps: readonly { at: number; from: number; to: number; top: number }[], foot: number): (ShoreEdge & { foot: number; padFrom: number; padTo: number })[] {
  const cut = e.axis === 'x' ? gaps.filter((g) => Math.abs(g.at - e.at) < 1e-6 && g.to > e.from && g.from < e.to).sort((a, b) => a.from - b.from) : [];
  const out: (ShoreEdge & { foot: number; padFrom: number; padTo: number })[] = [];
  let x = e.from;
  for (const g of cut) {
    const [g0, g1] = [Math.max(e.from, g.from), Math.min(e.to, g.to)];
    if (g0 > x) out.push({ ...e, from: x, to: g0, foot, padFrom: x === e.from ? SEAWALL_THICKNESS : 0, padTo: 0 });
    out.push({ ...e, from: g0, to: g1, foot: Math.max(foot, g.top), padFrom: g0 === e.from ? SEAWALL_THICKNESS : 0, padTo: g1 === e.to ? SEAWALL_THICKNESS : 0 });
    x = g1;
  }
  if (x < e.to || !out.length) out.push({ ...e, from: x, to: e.to, foot, padFrom: x === e.from ? SEAWALL_THICKNESS : 0, padTo: SEAWALL_THICKNESS });
  return out;
}

/**
 * A piece of a zone's ground (Physics.fillZone): one outlined land's flat ground, the seawalls of one ZONE_WALL_BIN
 * square of its coast, or the zone's plain rectangles. Worked out once a process (zonePieces), made as often as the zone
 * wakes.
 */
export interface ZonePiece {
  /** Its box (nearest first, and the `now` reach). */
  west: number;
  east: number;
  north: number;
  south: number;
  /** About how many colliders' work it is: what fillZone's budget counts. */
  cost: number;
  /** A land's polygon as one triangle mesh, flat at street level, its vertices from (x, z). */
  ground?: { x: number; z: number; vertices: Float32Array; indices: Uint32Array };
  /** Seawalls, five numbers each: centre x and z, half length, yaw, and 1 if the invisible rail stands over the parapet (Physics.makePiece). */
  walls?: Float32Array;
  /** Boxes (a crossing's stretch, crossings-physics.ts crossingPieces), CROSSING_BOX numbers each: centre, half sizes, rotation quaternion, flags (1 ground, ViaductCollider.joined << 1). */
  boxes?: Float32Array;
  /** Plain rectangles (a zone land without an outline): slab and seawalls, as the city's lands have them. */
  slabs?: Land[];
  /**
   * The 256 m tile it loads and frees with (world/miami/grid.ts tileKey); without one, the tile holding its box's
   * centre (zonePieceTile).
   */
  tile?: number;
}

/** The Miami tile (grid.ts tileKey) holding a point. */
const tileKeyAt = (x: number, z: number): number => {
  const t = tileAt(x, z);
  return tileKey(t.tx, t.tz);
};

/** The tile a zone piece belongs to: its own, or the one holding its box's centre. */
export const zonePieceTile = (p: ZonePiece): number => p.tile ?? tileKeyAt((p.west + p.east) / 2, (p.north + p.south) / 2);

/** An open zone (Physics.openZone): its tiles' pieces and residency, the colliders each tile has made, what's waiting. */
interface OpenZone {
  readonly epoch: number;
  readonly residency: TileResidency;
  /** Each tile's pieces. */
  readonly byTile: ReadonlyMap<number, readonly ZonePiece[]>;
  /** Each piece's tile. */
  readonly tileOf: ReadonlyMap<ZonePiece, number>;
  /** Each tile's colliders made so far (empty while it isn't loaded). */
  readonly made: Map<number, RAPIER.Collider[]>;
  /** Pieces of loaded tiles not made yet. */
  readonly waiting: ZonePiece[];
  /** Colliders made, over every tile. */
  count: number;
}

const ZONE_TILES = new WeakMap<readonly ZonePiece[], { byTile: Map<number, ZonePiece[]>; tileOf: Map<ZonePiece, number>; boxes: Map<number, TileBox> }>();

/** A zone's opening state over its pieces (their grouping by tile worked out once a pieces list, then shared). */
function openZoneState(pieces: readonly ZonePiece[], epoch: number): OpenZone {
  let g = ZONE_TILES.get(pieces);
  if (!g) {
    g = { byTile: new Map(), tileOf: new Map(), boxes: new Map() };
    for (const p of pieces) {
      const tile = zonePieceTile(p);
      g.tileOf.set(p, tile);
      (g.byTile.get(tile) ?? g.byTile.set(tile, []).get(tile)!).push(p);
      const b = g.boxes.get(tile);
      if (!b) g.boxes.set(tile, { west: p.west, east: p.east, north: p.north, south: p.south });
      else {
        b.west = Math.min(b.west, p.west);
        b.east = Math.max(b.east, p.east);
        b.north = Math.min(b.north, p.north);
        b.south = Math.max(b.south, p.south);
      }
    }
    ZONE_TILES.set(pieces, g);
  }
  return { epoch, residency: new TileResidency(g.boxes), byTile: g.byTile, tileOf: g.tileOf, made: new Map([...g.byTile.keys()].map((k) => [k, []])), waiting: [], count: 0 };
}

/** The squares (m) a zone's coast walls are grouped in: a few dozen walls each, a fraction of a millisecond to make. */
const ZONE_WALL_BIN = 128;
/** A ground mesh's cost per triangle (Rapier's tree over it), in colliders: measured, ~1/10 of a cuboid's. */
const GROUND_TRIANGLE_COST = 0.1;

const ZONE_PIECES = new WeakMap<readonly Land[], Map<string, { rings: readonly Land['outline'][]; pieces: readonly ZonePiece[] }>>();

/**
 * A zone's pieces (cached per layout's lands and zone: pure functions of constants, so a process works them out once,
 * and every room and wake after reuses them; Rapier copies what it's given). Made again if an outline changed (Miami's
 * stand-in hulls giving way to their rings, coast-provide.ts provideMiamiCoast).
 */
export function zonePieces(all: readonly Land[], zone: NonNullable<Land['zone']>): readonly ZonePiece[] {
  let byZone = ZONE_PIECES.get(all);
  if (!byZone) ZONE_PIECES.set(all, (byZone = new Map()));
  const lands = all.filter((l) => l.zone === zone);
  const known = byZone.get(zone);
  if (known && lands.every((l, i) => known.rings[i] === l.outline)) return known.pieces;
  const pieces = makeZonePieces(all, lands);
  byZone.set(zone, { rings: lands.map((l) => l.outline), pieces });
  return pieces;
}

function makeZonePieces(all: readonly Land[], lands: readonly Land[]): ZonePiece[] {
  const out: ZonePiece[] = [];
  const rects = lands.filter((l) => l.kind !== 'bridge' && !l.outline);
  if (rects.length) out.push({ ...boundsOf(rects), cost: rects.length * 9, slabs: rects });
  const field = groundFieldOf(lands);
  for (const l of lands) {
    if (l.kind === 'bridge' || !l.outline) continue;
    // Its polygon, one triangle mesh on Miami's one ground (world/miami/ground.ts): flat at the datum where no height
    // data lies under it (no isle heightfield: kilometres of it at 2 m would cost tens of megabytes), cut along the
    // field's samples where some does. Cut along Miami's 256 m tiles (grid.ts), a piece a tile, so a tile's ground loads
    // and frees on its own (F4).
    out.push(...groundTilePieces(l.outline, triangulate(l.outline), field));
    out.push(...coastWallPieces(all, l));
  }
  return out;
}

/**
 * A land's flat ground (its polygon's triangles) cut along Miami's tiles (grid.ts): each triangle clipped to every tile
 * square it crosses, the pieces of a tile one triangle mesh at its centre, vertices shared within it. The clipped
 * polygons are convex, so a fan keeps each one's winding.
 */
function groundTilePieces(ring: readonly (readonly [number, number])[], tris: Uint32Array, field: MiamiGroundField | null): ZonePiece[] {
  const tiles = new Map<number, { tx: number; tz: number; pos: number[]; idx: number[]; at: Map<string, number> }>();
  const poly: [number, number][] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!];
    const lo = tileAt(Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]));
    const hi = tileAt(Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]));
    for (let tx = lo.tx; tx <= hi.tx; tx++) {
      for (let tz = lo.tz; tz <= hi.tz; tz++) {
        const { x: cx, z: cz } = tileCentre(tileKey(tx, tz));
        const h = MIAMI_TILE / 2;
        poly.length = 0;
        poly.push([a[0], a[1]], [b[0], b[1]], [c[0], c[1]]);
        const clipped = clipToSquare(poly, cx - h, cx + h, cz - h, cz + h);
        if (clipped.length < 3 || Math.abs(polygonArea(clipped)) < 1e-4) continue;
        const key = tileKey(tx, tz);
        let tile = tiles.get(key);
        if (!tile) tiles.set(key, (tile = { tx, tz, pos: [], idx: [], at: new Map() }));
        const ids = clipped.map(([x, z]) => {
          const k = `${x.toFixed(3)},${z.toFixed(3)}`;
          let i = tile!.at.get(k);
          if (i === undefined) {
            tile!.at.set(k, (i = tile!.pos.length / 2));
            tile!.pos.push(x, z);
          }
          return i;
        });
        for (let k = 1; k + 1 < ids.length; k++) if (ids[0] !== ids[k] && ids[k] !== ids[k + 1] && ids[0] !== ids[k + 1]) tile.idx.push(ids[0]!, ids[k]!, ids[k + 1]!);
      }
    }
  }
  const out: ZonePiece[] = [];
  for (const [key, t] of tiles) {
    if (!t.idx.length) continue;
    const { x: cx, z: cz } = tileCentre(key);
    const pts: [number, number][] = [];
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < t.pos.length; i += 2) {
      const [x, z] = [t.pos[i]!, t.pos[i + 1]!];
      pts.push([x, z]);
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, z);
      south = Math.max(south, z);
    }
    // On Miami's one ground: flat at the datum, or cut along the field's samples where height data lies under it.
    const { vertices, indices } = groundMesh(field, pts, Uint32Array.from(t.idx), cx, cz);
    out.push({ west, east, north, south, cost: 1 + (indices.length / 3) * GROUND_TRIANGLE_COST, ground: { x: cx, z: cz, vertices, indices }, tile: key });
  }
  return out;
}

/** A convex or simple polygon clipped to an axis-aligned square (Sutherland-Hodgman): convex in, convex out. */
function clipToSquare(poly: readonly [number, number][], west: number, east: number, north: number, south: number): [number, number][] {
  let pts: [number, number][] = poly.slice();
  const edge = (inside: (p: [number, number]) => boolean, cut: (p: [number, number], q: [number, number]) => [number, number]) => {
    const out: [number, number][] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      const [pi, qi] = [inside(p), inside(q)];
      if (pi) out.push(p);
      if (pi !== qi) out.push(cut(p, q));
    }
    pts = out;
  };
  const atX = (x: number) => (p: [number, number], q: [number, number]): [number, number] => [x, p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0])];
  const atZ = (z: number) => (p: [number, number], q: [number, number]): [number, number] => [p[0] + ((q[0] - p[0]) * (z - p[1])) / (q[1] - p[1]), z];
  edge((p) => p[0] >= west, atX(west));
  if (pts.length) edge((p) => p[0] <= east, atX(east));
  if (pts.length) edge((p) => p[1] >= north, atZ(north));
  if (pts.length) edge((p) => p[1] <= south, atZ(south));
  return pts;
}

/** A polygon's signed area (shoelace). */
function polygonArea(poly: readonly [number, number][]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return a / 2;
}

/** The union of lands' boxes. */
function boundsOf(lands: readonly Land[]): Bounds {
  return { west: Math.min(...lands.map((l) => l.west)), east: Math.max(...lands.map((l) => l.east)), north: Math.min(...lands.map((l) => l.north)), south: Math.max(...lands.map((l) => l.south)) };
}

/**
 * The seawall along each edge of an outlined land's coast that meets the water (water.ts coastWalls), grouped in
 * ZONE_WALL_BIN squares by each wall's middle: the parapet and the invisible rail over it, as addSeawalls makes them, each
 * a box turned to its edge. At a corner that turns away from the land (where the two walls' outer faces part) each runs on
 * past the corner far enough to close the gap.
 */
function coastWallPieces(all: readonly Land[], l: Land): ZonePiece[] {
  const walls = coastWalls(all, l);
  const g = coastGrid(l.outline!);
  const n = walls.length;
  const t = SEAWALL_THICKNESS / 2;
  // How far past corner k (the end of edge `into`, the start of edge `out`) the walls must reach: their full thickness
  // times the tangent of half the turn, where the coast turns away from the land and the wall carries on round it.
  const pad = (into: number, out: number): number => {
    if (!walls[into] || !walls[out]) return 0;
    const turn = g.nxs[into]! * g.nzs[out]! - g.nzs[into]! * g.nxs[out]!;
    const along = g.nxs[into]! * g.nxs[out]! + g.nzs[into]! * g.nzs[out]!;
    const angle = Math.atan2(Math.abs(turn), along);
    // Which way the coast turns: at an outer corner (round which the land's edge bends away) the outward normal swings
    // forward, the way the first edge runs.
    const [ex, ez] = [g.ax[into]! - g.bx[into]!, g.az[into]! - g.bz[into]!];
    const outer = (g.nxs[out]! - g.nxs[into]!) * ex + (g.nzs[out]! - g.nzs[into]!) * ez > 0;
    return outer ? Math.min(1, (SEAWALL_THICKNESS + RAIL_PROUD) * Math.tan(Math.min(angle, 2.6) / 2)) : 0;
  };
  const bins = new Map<number, { nums: number[]; west: number; east: number; north: number; south: number }>();
  for (let i = 0; i < n; i++) {
    if (!walls[i]) continue;
    const [bx, bz, ax, az] = [g.bx[i]!, g.bz[i]!, g.ax[i]!, g.az[i]!];
    const len = Math.hypot(ax - bx, az - bz);
    if (len < 1e-6) continue;
    const [dx, dz] = [(ax - bx) / len, (az - bz) / len];
    const [nx, nz] = [g.nxs[i]!, g.nzs[i]!];
    // Edge i runs from vertex i - 1 to vertex i: the corner before it ends edge i - 1, the one after starts edge i + 1.
    const padFrom = pad((i + n - 1) % n, i);
    const padTo = pad(i, (i + 1) % n);
    const half = len / 2 + (padFrom + padTo) / 2;
    const mid = (padTo - padFrom) / 2;
    const [cx, cz] = [(ax + bx) / 2 + dx * mid + nx * t, (az + bz) / 2 + dz * mid + nz * t];
    const key = Math.floor(cx / ZONE_WALL_BIN) * 65536 + Math.floor(cz / ZONE_WALL_BIN);
    let bin = bins.get(key);
    if (!bin) bins.set(key, (bin = { nums: [], west: Infinity, east: -Infinity, north: Infinity, south: -Infinity }));
    bin.nums.push(cx, cz, half, Math.atan2(-dz, dx), walls[i] === 1 ? 1 : 0);
    bin.west = Math.min(bin.west, ax, bx);
    bin.east = Math.max(bin.east, ax, bx);
    bin.north = Math.min(bin.north, az, bz);
    bin.south = Math.max(bin.south, az, bz);
  }
  return [...bins.values()].map((b) => ({ west: b.west, east: b.east, north: b.north, south: b.south, cost: (b.nums.length / 5) * 2, walls: Float32Array.from(b.nums), tile: tileKeyAt(b.nums[0]!, b.nums[1]!) }));
}

/** Numbers a crossing box takes in ZonePiece.boxes: centre x y z, half sizes, quaternion x y z w, ground flag. */
/** How near a barrier piece's joined end (m, along it) a hit takes the face's normal (joinedWallNormal). */
const JOINT_REACH = 0.6;
/** How far into a joined wall's face (the sine of the angle) a move at its joint may run and still slide on (sweepBox). */
const JOINT_GRAZE = 0.02;

/**
 * A sweep's hit normal (nx, nz) on a viaduct barrier piece (ViaductCollider.joined): within JOINT_REACH of an end that
 * meets the next piece's face, the normal of the face the hit is on (square to the piece, its side from the hit's
 * own normal), so a car sliding along the barrier past the joint's corner glances on as it would along one wall; and
 * whether it was near a joint.
 */
export function joinedWallNormal(c: RAPIER.Collider, joined: number, px: number, pz: number, nx: number, nz: number): [number, number, boolean] {
  const r = c.rotation();
  // The box's +x in plan: yaw about +y (viaduct-physics runQuat's yaw then pitch; pitch keeps it in its vertical plane).
  const ax = 1 - 2 * (r.y * r.y + r.z * r.z);
  const az = 2 * (r.x * r.z - r.w * r.y);
  const al = Math.hypot(ax, az) || 1;
  const [dx, dz] = [ax / al, az / al];
  const t = c.translation();
  const along = (px - t.x) * dx + (pz - t.z) * dz;
  // Its half length in plan (al is the cosine of its pitch).
  const half = (c.halfExtents()?.x ?? 0) * al;
  const nearStart = (joined & 1) !== 0 && along < -half + JOINT_REACH;
  const nearEnd = (joined & 2) !== 0 && along > half - JOINT_REACH;
  if (!nearStart && !nearEnd) return [nx, nz, false];
  const side = nx * -dz + nz * dx >= 0 ? 1 : -1;
  return [-dz * side, dx * side, true];
}

/** Numbers a crossing box takes in ZonePiece.boxes. */
export const CROSSING_BOX = 11;

/**
 * A zone's crossings as Physics.openZone takes them (world/miami/crossings-physics.ts zoneCrossings, from the lazy
 * crossings module, so the crossings' code stays out of the client's entry chunk): their collider pieces and roads.
 * Made once a process per crossings list; the index built over its roads is cached on this object.
 */
export interface ZoneCrossings {
  pieces: readonly ZonePiece[];
  viaducts: readonly Viaduct[];
}

const INDEXES = new WeakMap<readonly Viaduct[], WeakMap<ZoneCrossings, ViaductIndex>>();

/**
 * The layout's viaduct index with a zone's crossings' roads after its own (so the layout's keep their numbers): built
 * once a process per layout viaducts and crossings (an index is read-only once made), shared by every room (each room's
 * core index holds the layout's own viaducts array).
 */
function indexWith(core: ViaductIndex, crossings: ZoneCrossings): ViaductIndex {
  let byCore = INDEXES.get(core.viaducts);
  if (!byCore) INDEXES.set(core.viaducts, (byCore = new WeakMap()));
  let index = byCore.get(crossings);
  if (!index) byCore.set(crossings, (index = buildViaductIndex([...core.viaducts, ...crossings.viaducts])));
  return index;
}

const WITH_CROSSINGS = new WeakMap<readonly ZonePiece[], WeakMap<ZoneCrossings, readonly ZonePiece[]>>();

/** A zone's own pieces then its crossings' (one list a process per pair, so openZoneState's tile grouping is kept too). */
function withCrossings(own: readonly ZonePiece[], crossings: ZoneCrossings): readonly ZonePiece[] {
  let byOwn = WITH_CROSSINGS.get(own);
  if (!byOwn) WITH_CROSSINGS.set(own, (byOwn = new WeakMap()));
  let all = byOwn.get(crossings);
  if (!all) byOwn.set(crossings, (all = [...own, ...crossings.pieces]));
  return all;
}
