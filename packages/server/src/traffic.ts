import {
  isBoat,
  buildLanes,
  onFarIsland,
  onTownLand,
  ISLA_PARKING,
  CHEETAH,
  CITY,
  createRng,
  createVehicle,
  settleBody,
  isDead,
  routableLanes,
  signalAt,
  gateLines,
  localYaw,
  toLocal,
  gatesDown,
  LeafPhase,
  TICK_DT,
  turnPose,
  VEHICLE_HEALTH,
  WRECK_RESPAWN_TICKS,
  type BlockLayout,
  type Lane,
  type TurnPath,
  type Rng,
  type Simulation,
  type Target,
  type VehicleState,
  POLICE_LOOK,
  carOverlap,
  landShape,
  ARMORED_TRUCK_SHAPE,
  isAircraft,
  airborne,
  CROSSING_Z,
  HIGHWAY_EAST,
  HIGHWAY_WEST,
  viaductPose,
  tunnelSigns,
  buildCsr,
  distToRun,
  Landmarks,
  rimNodes,
  SearchHeap,
  SegmentGrid,
  type Csr,
} from '@game/shared';
import { PED_LOOKS } from './pedestrians';
import { POLICE_LOOKS } from './police';
import { RoadRubble, RUBBLE_LEFT } from './road-rubble';

/** Traffic vehicle ids start here, clear of the layout's parked cars. */
export const TRAFFIC_ID_BASE = 100;
/** Traffic ids wrap below here; police cruisers use the range above. */
export const TRAFFIC_ID_END = 0xe000;

/** Another road network for a Traffic instance, and the vehicle ids it gives out ([base, end)). */
export interface TrafficNet {
  lanes?: Lane[];
  ids?: readonly [number, number];
}

/**
 * A search back from one goal lane, kept part-run: settled lanes are final, the heap holds the frontier. In the city
 * it is Dijkstra; on a Miami-size network it is A* aimed at the lane last asked about (`target`), the frontier re-keyed
 * when another lane asks (A* with a consistent bound settles every lane at its true cost, whatever lane it aims at).
 */
interface GoalField {
  cost: Float64Array;
  done: Uint8Array;
  heap: SearchHeap;
  seq: number;
  target: number;
}

/** Lanes from which goal searches aim by landmarks (Miami's network); the city's 600 lanes take whole Dijkstra fields. */
const LANDMARK_LANES = 4096;
/** Dropped goal fields kept to reuse. */
const SPARE_FIELDS = 4;

/** Bytes of goal fields a Traffic keeps before dropping the least recently used (the city's 600 lanes never get there). */
const GOAL_FIELD_BYTES = 16 * 1024 * 1024;
/**
 * Metres of drivable lane per traffic car, so the count follows the road network as it grows. At 85 m
 * the mainland's 2.9 km of lanes carry 34 cars, and a car passes the spawn every few seconds (at 10
 * cars there were gaps of 25 s with none in sight).
 */
export const TRAFFIC_SPACING = 85;
/**
 * The most traffic cars at once, whatever the road length. Each car costs about 4 µs of server tick
 * (60 cars measured at 0.5 ms a tick for traffic at full CPU, so double that on the 0.5 CPU server)
 * and 40 bytes in every snapshot (15 a second to every client), and the snapshot's vehicle count is one byte.
 */
export const TRAFFIC_MAX = 48;

/** Cell size (m) of the grid ahead() finds people in, and how many buckets its cells hash into (a power of two). */
const PEOPLE_CELL = 16;
const PEOPLE_BUCKETS = 512;
/** People grid cell (cx, cz)'s bucket. */
function peopleBucket(cx: number, cz: number): number {
  return (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) & (PEOPLE_BUCKETS - 1);
}

/**
 * Cell size (m) of the grid ahead() finds vehicles in (they hash into PEOPLE_BUCKETS buckets as people do), and how far
 * (m) a vehicle may have gone from where the grid put it by the time ahead() looks: traffic moves its own cars, a
 * lane's step at a time (under a metre a tick), while it drives them.
 */
const CAR_CELL = 32;
const CAR_DRIFT = 4;

/** Not the city's: a far island's streets, or the highway's network (its carriageways, ramps and the airport island). */
const farLane = (layout: BlockLayout, l: Lane): boolean => l.highway === true || onFarIsland(layout, (l.ax + l.bx) / 2, (l.az + l.bz) / 2);

/**
 * Each tunnel bore's first lane piece under the roof (its road below the sea), and the mouth of the portal where its
 * cars come out. A layout without the tunnel has none.
 */
function tunnelStarts(layout: BlockLayout, lanes: readonly Lane[]): { lane: Lane; x: number; z: number }[] {
  const out: { lane: Lane; x: number; z: number }[] = [];
  for (const ramp of layout.ramps ?? []) {
    if (!ramp.viaduct.tunnel) continue;
    const a = viaductPose(ramp.viaduct, ramp.laneFrom);
    const head = lanes.find((l) => l.highway && Math.abs(l.ax - a.x) < 1e-6 && Math.abs(l.az - a.z) < 1e-6);
    if (!head) continue;
    let lane: Lane | undefined = head;
    while (lane && (lane.ya ?? 0) > -8) lane = lane.turns.length === 1 ? lanes[lane.turns[0]!.to] : undefined;
    // The portal it comes out at: that portal's mouth (where the other bore goes in under its sign).
    const end = viaductPose(ramp.viaduct, ramp.laneTo);
    const mouth = tunnelSigns().reduce((m, s) => (Math.hypot(s.x - end.x, s.z - end.z) < Math.hypot(m.x - end.x, m.z - end.z) ? s : m));
    if (lane) out.push({ lane, x: mouth.x, z: mouth.z });
  }
  return out;
}

/** Traffic cars for a layout: one per TRAFFIC_SPACING metres of lane a driver can keep going on, up to TRAFFIC_MAX. */
export function trafficFor(layout: BlockLayout): number {
  const lanes = buildLanes(layout);
  const routable = routableLanes(lanes);
  // The far islands' streets don't count: their traffic comes with a player who goes there, not out of the city's.
  const length = lanes.reduce((n, l) => n + (routable[l.id] && !farLane(layout, l) ? l.length : 0), 0);
  return Math.min(TRAFFIC_MAX, Math.round(length / TRAFFIC_SPACING));
}

/** Cars on the mainland grid at once. */
export const TRAFFIC_COUNT = trafficFor(CITY);
/** Town cruising speed, m/s (about 40 km/h); each driver keeps their own pace around it. */
export const CRUISE_SPEED = 11;
/** Fastest any turn is taken, m/s. Tighter turns go slower (see turnSpeed). */
export const TURN_SPEED = 6;
/** Sideways acceleration a calm driver allows in a turn, m/s² (about 0.3 g). */
export const TURN_LATERAL = 3;
/** The slowest a turn is ever taken, so a tight corner doesn't become a crawl. */
const TURN_SPEED_MIN = 3.2;
const ACCELERATION = 2.6;
const COMFORT_BRAKE = 3.5;
const MAX_BRAKE = 8;
/** Bumper-to-bumper gap a car keeps when queued. */
const STANDING_GAP = 2.2;
/** Two car footprints may touch by this much (m) before a traffic car stops short of moving further in. */
const OVERLAP_SLOP = 0.02;
/** Out in the other lane, passing something or not yet back. */
const outOfLane = (d: { passing: number; offset: number }): boolean => !!d.passing || Math.abs(d.offset) > 0.5;
/** Held nose to nose with another car this long (ticks), a driver backs up a little to let one of them through. */
const BACK_UP_AFTER_TICKS = 45;
/** How long (ticks) and how fast (m/s) they back up. */
const BACK_UP_TICKS = 30;
const BACK_UP_SPEED = 1.2;
/** Still tangled after this long (ticks) with nobody near enough to see: the car drives off the map (it's replaced elsewhere). */
const TANGLE_CLEAR_TICKS = 30 * 20;
/** Stopped this long (ticks, longer than any red light) for any reason, out of sight: the car is cleared away. */
const STALLED_TICKS = 30 * 45;
/** How far from the stop line a driver looks round the corner for a parked car blocking the way they meant to go (m). */
const REROUTE_AT = 25;
/** A parked car this close to the start of a lane (m) leaves too little room to queue behind it clear of the junction. */
const OBSTRUCTED_REACH = 15;
/** Metres a car must cover to count as getting somewhere, for STALLED_TICKS. */
const STALL_HEADWAY = 6;
/** Having backed off for a car, hold back this long (ticks) while it's still close by. */
const GIVE_WAY_TICKS = 30 * 4;
/** Traffic heeds a bridge's gates from this far off either end of the bridge (m). */
const GATE_REACH = 60;
/** A car stopped this long behind other traffic (gridlock in a box) ignores traffic briefly. */
const STUCK_TICKS = 300;
/** Stopped this long behind a parked car near a junction, a car goes round it anyway. */
const WAIT_TO_PASS_TICKS = 90;
/** A driver held up this long (1.5 s) by something that isn't the traffic (a person in the road, a stopped player's car) sounds the horn. */
export const HONK_AFTER_TICKS = 45;
/** A blast of the horn lasts 0.4 to 0.8 s, and the driver waits 3 to 6 s before the next. */
const HONK_MIN_TICKS = 12;
const HONK_SPREAD_TICKS = 12;
const HONK_WAIT_MIN_TICKS = 90;
const HONK_WAIT_SPREAD_TICKS = 90;
/** Someone stepping out this close ahead of a car doing more than STARTLE_SPEED gets a horn at once. */
const STARTLE_GAP = 6;
const STARTLE_SPEED = 6;
const UNSTICK_TICKS = 45;
/** Cars a player took and left are cleared after this long with nobody near. */
const ABANDONED_TICKS = 60 * 30;
const ABANDONED_CLEAR_RADIUS = 40;
/** New traffic enters only where no player is this close (it would pop in under their nose). */
const SPAWN_CLEAR_OF_PLAYERS = 30;
/** Top-up traffic appears at least this far from every player, mid-block, so nobody sees it pop in. */
const SPAWN_OUT_OF_VIEW = 45;
const SPAWN_CLEAR_OF_CARS = 12;
/** The highway's own cars at most (highwayTraffic), how near a player must be for them, and when they're cleared away (m). */
export const HIGHWAY_CARS = 6;
const HIGHWAY_NEAR = 450;
/** Only players out on the crossing (this far from either end of it, m) bring its cars: round the towns at its ends they'd
 * only drive off it into the streets, to be retired and made again (churn the 0.5 CPU tick can't afford). */
const HIGHWAY_SHORE = 150;
const HIGHWAY_FORGET = 700;
/** A highway car that has driven off the highway into a town is retired once no player is this close (m): out of sight. */
const HIGHWAY_OFF_FORGET = 120;
/**
 * The far islands' own traffic (Isla Larga's town, #914): city traffic stays in the city and the highway's cars only
 * come round players out on the crossing, so a far island's streets have cars of their own, only while a player is
 * near. Up to ISLE_CARS appear on its streets once a player is within ISLE_CAR_NEAR (out of everyone's view, as the
 * city's top-up), on top of the city's count, and are cleared away once no player is within ISLE_CAR_FORGET.
 */
export const ISLE_CARS = 5;
export const ISLE_CAR_NEAR = 450;
export const ISLE_CAR_FORGET = 650;
/** A parked car (ISLA_PARKING) counts as taken once it has been driven or pushed this far from its bay (m). */
const PARKED_MOVED = 2;
/** A bay gets its car back only with nothing standing in it (m), and only out of every player's sight (m). */
const PARKED_CLEAR = 3.5;
const PARKED_OUT_OF_VIEW = 60;
/**
* The Mudshark Tunnel's cars (tunnelTraffic): a player at a portal (within TUNNEL_NEAR of its mouth, down in its cut or
 * by it, which is well out of the city's streets) brings them, made under the roof in the bore heading out towards them, at least
 * TUNNEL_HIDDEN from every player, with a chance each check so they come out spaced, not in a train. Round the streets
 * further off they would only drive into the city to be retired (churn the 0.5 CPU tick can't afford). They are the
 * highway's own cars and count towards HIGHWAY_CARS.
 */
const TUNNEL_NEAR = 60;
const TUNNEL_HIDDEN = 150;
const TUNNEL_CHANCE = 0.3;
/** Cars spawnLocal put on a far street are cleared once this far from every player (m). */
const LOCAL_FORGET = 300;
/** Police patrol cars among the traffic when the police are on. */
export const PATROL_COUNT = 2;
/** A siren closing in within this range makes drivers pull over to the kerb and stop. */
export const YIELD_RANGE = 45;
/** Any moving siren this close keeps drivers pulled over, closing or not. */
const YIELD_CLOSE = 12;
/** How far right of the lane centre a driver pulls over: to the kerb, leaving the middle of the road clear. */
export const YIELD_SHIFT = 1.3;
/** Drivers stay pulled over this long after the last siren goes by. */
const YIELD_HOLD_TICKS = 30;
/** Rubble across the lane this far ahead (m, bumper to its foot) is looked at: edged round, or turned back from. */
const RUBBLE_REACH = 40;
/** A car turning back from rubble that closes its lane comes to a stop no nearer than this (m), room for the turn. */
const UTURN_ROOM = 7;
/** Slow enough to start turning round (m/s), and the pace through the turn. */
const UTURN_START_SPEED = 3.5;
const UTURN_SPEED = 2.6;
/** How far ahead the turn's curve reaches out (m, its cubic's control arms): about 0.75 of this forward. */
const UTURN_ARM = 5.5;
/** Nearer than this (m, bumper to rubble) there's no room to swing round. */
const UTURN_NEAR = 3.5;
/** The oncoming lane must be clear this far back (m) before a car swings across it. */
const UTURN_CLEAR = 35;
/** The lane the other way runs about this far to the left (two lane offsets), give or take UTURN_SLACK. */
const UTURN_LANE_GAP = 5;
const UTURN_SLACK = 1.6;
/** Within this much (m) of the offset that clears rubble, a car is round it. */
const DODGE_DONE = 0.15;

interface Driver {
  lane: number;
  /** Distance along the lane, or along the turn when `turn` >= 0. */
  s: number;
  /** Index into the lane's turns while crossing an intersection, else -1. */
  turn: number;
  /** The turn already picked for the end of this lane. */
  next: number;
  stopped: number;
  unstick: number;
  /** Sideways shift to the left of the lane centre, for passing a stopped car. */
  offset: number;
  /** How much of the offset changed this tick (m, left positive), so the car can point along the way it's moving. */
  dOffset: number;
  /** Heading added to the lane's: eased toward the angle of the sideways path, so the car turns into a pass instead of sliding. */
  tilt: number;
  /** The stopped vehicle being passed, 0 when not passing. */
  passing: number;
  /** This pass started after waiting behind the car near a junction: see it through. */
  committed: boolean;
  /** This driver's cruising speed as a share of CRUISE_SPEED: some people drive a little faster. */
  pace: number;
  /** Ticks left pulled over for a siren, 0 when not yielding. */
  yielding: number;
  /** A police patrol car: drives with the traffic, never yields, and can be called to a chase. */
  patrol: boolean;
  /** One of the highway's own cars (highwayTraffic): it lives only round players out there, on top of the city's count. */
  highway: boolean;
  /** One of a far island's own cars (isleTraffic): likewise, round players near the island. */
  isle: boolean;
  /** Ticks the horn has left to sound, and ticks before this driver will sound it again. */
  honk?: number | undefined;
  honkWait?: number | undefined;
  /** Ticks in a row this car has stopped short of driving into another (see advance). */
  blockedTicks?: number | undefined;
  /** Where the car was when it last made real headway, and ticks since (see untangle): shuffling back and forth isn't progress. */
  markX?: number | undefined;
  markZ?: number | undefined;
  stalled?: number | undefined;
  /** The lane whose exit was last checked for a parked car in the way (avoidObstructed). */
  rerouted?: number | undefined;
  /** Ticks left backing up out of a tangle, 0 when not. */
  backing?: number | undefined;
  /** After backing off, the car being let through, and ticks left holding back for it. */
  giveWay?: number | undefined;
  giveWayTicks?: number | undefined;
  /** Tried to back up and couldn't (the start of its lane, or a car behind): the other car of a tangle backs instead. */
  cornered?: boolean | undefined;
  /** A lane this driver is heading for (the cash truck's next stop): turns follow the shortest way there, not chance. */
  goal?: number | undefined;
  /** Offset (m, left positive) that takes the car round rubble in its lane ahead, 0 when there's none (road-rubble.ts). */
  dodge: number;
  /** Turning round in the road from rubble that closes the lane: the curve onto the lane the other way, while `s` runs along it. */
  uturn: UTurn | undefined;
}

/** A U-turn across the road: a cubic from the car to the lane the other way, both ends along the road. */
interface UTurn {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  x3: number;
  z3: number;
  length: number;
  /** The lane it ends on, and how far along it. */
  to: number;
  s: number;
}

/** A point on a U-turn at parameter t, and the way it heads there. */
function uturnPose(u: UTurn, t: number, out: { x: number; z: number; yaw: number }): void {
  const m = 1 - t;
  const a = m * m * m;
  const b = 3 * m * m * t;
  const c = 3 * m * t * t;
  const e = t * t * t;
  out.x = a * u.x0 + b * u.x1 + c * u.x2 + e * u.x3;
  out.z = a * u.z0 + b * u.z1 + c * u.z2 + e * u.z3;
  const tx = 3 * m * m * (u.x1 - u.x0) + 6 * m * t * (u.x2 - u.x1) + 3 * t * t * (u.x3 - u.x2);
  const tz = 3 * m * m * (u.z1 - u.z0) + 6 * m * t * (u.z2 - u.z1) + 3 * t * t * (u.z3 - u.z2);
  out.yaw = Math.atan2(-tx, -tz);
}

/** How fast a calm driver takes `turn`: a sideways-acceleration limit on its tightest curve. */
export function turnSpeed(turn: TurnPath): number {
  if (turn.kind === 'straight') return Infinity;
  return Math.max(TURN_SPEED_MIN, Math.min(TURN_SPEED, Math.sqrt(TURN_LATERAL * turn.radius)));
}

/** How far left a car moves to pass a parked or stopped car: into the oncoming lane. */
const PASS_OFFSET = 3.3;
/**
 * A car moves sideways only as it moves forward: at most this much lateral per metre travelled (about 16 degrees,
 * a lane change), and it points along that path. A stopped car doesn't shift.
 */
const MAX_LATERAL_SLOPE = 0.28;
/** How fast the heading eases into and out of the angle of a lane change (rad/s). */
const TILT_RATE = 4;
/** A car pulling out round a blocker still creeps at least this fast (m/s), so it can steer clear instead of waiting for room it can't make. */
const PASS_CREEP_SPEED = 1.6;
/** Oncoming lane that must be clear ahead before pulling out. */
const PASS_CLEAR = 35;

/**
 * Server-side traffic: cars that follow the lane graph, stop at red and amber lights, queue
 * behind whatever is ahead (cars, people, wrecks), and turn at random. They are ordinary
 * vehicles in the simulation, so players collide with them, shoot them, and can take one by
 * getting in (that ends its AI for good). Kinematic and cheap: no physics stepping, one
 * O(cars × (cars + players)) look-ahead per tick.
 */
export class Traffic {
  readonly lanes: Lane[];
  readonly drivers = new Map<number, Driver>();
  /** Scratch: this tick's cars (not boats), for advance. */
  private cars: VehicleState[] = [];
  /**
   * Scratch: this tick's people a car must stop for (players on foot, then pedestrians), as x, z pairs. Nobody walks
   * while the traffic moves, so they are gathered once a tick rather than walked (and filtered) for every car.
   */
  private people: number[] = [];
  /**
   * `people` by grid cell, for ahead(): the first person in each bucket (cells hashed into PEOPLE_BUCKETS) and the next
   * after each person, -1 ending a list. `peopleSeen` marks the buckets one look has been through (`peopleStamp`).
   */
  private readonly peopleHead = new Int32Array(PEOPLE_BUCKETS).fill(-1);
  private peopleNext = new Int32Array(64);
  private readonly peopleSeen = new Uint32Array(PEOPLE_BUCKETS);
  private peopleStamp = 0;
  /**
   * The vehicles by grid cell for ahead(), built on the first look of a tick (carGridSize -1 until then, or when the
   * vehicles have come or gone since): `carList` in the vehicles' map order, the first in each bucket and the next after
   * each, -1 ending a list. A car that has gone since is passed over (it's no longer in the map).
   */
  private carList: VehicleState[] = [];
  private readonly carHead = new Int32Array(PEOPLE_BUCKETS).fill(-1);
  private carNext = new Int32Array(128);
  private carGridSize = -1;
  /** Scratch: the cars someone is pulling their driver out of this tick. */
  private jacked = new Set<number>();
  /** Scratch: this tick's police cars with sirens on, for sirenNear. */
  private sirens: VehicleState[] = [];
  /** Lanes a driver can keep going from forever (see routableLanes): turns never lead anywhere else. */
  readonly routable: boolean[];
  /** Where top-up traffic appears: routable lanes away from the map edge, long enough to pull in on. */
  private spawnLanes: Lane[];
  /** The highway's long lanes, where its own cars appear round players (highwayTraffic). */
  private highwayLanes: Lane[];
  /** Each tunnel bore's first lane piece under its roof, and the portal its traffic comes out of (tunnelTraffic). */
  private tunnelStarts: { lane: Lane; x: number; z: number }[];
  private rng: Rng;
  /** The highway's own picks (where its cars appear), apart from the city's: its checks round players out of reach of the
   * crossing must leave the city's traffic exactly as it is without the highway. */
  private highwayRng: Rng;
  /** The far islands' streets, where their own cars appear (isleTraffic), the box round them, and their own picks. */
  private isleLanes: Lane[];
  /** isleTraffic's pick list, kept between checks. */
  private readonly isleNear: Lane[] = [];
  private readonly isleBox = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
  private isleRng: Rng;
  /** The far islands' own cars on the road now. */
  private isleCars = 0;
  /**
   * Isla Larga's parked cars (ISLA_PARKING), there only while a player is near: each bay's car id, 0 for an empty bay.
   * A car taken from its bay (driven, pushed or wrecked) is let go, to be cleared up like any traffic car left behind.
   */
  private readonly parkedIn: number[];
  private nextId: number;
  private abandonedSince = new Map<number, number>();
  /** Cars another system owns (the cash truck): driven like traffic, never cleared away by it. */
  readonly owned = new Set<number>();
  /**
   * Per goal lane, a Dijkstra back from it over the lane graph, run only as far as a question needs (goalCost) and
   * kept, least recently used first out past goalCap (so a Miami-size network can't pile up a field per goal).
   */
  private goalCosts = new Map<number, GoalField>();
  private readonly goalCap: number;
  private readonly spareFields: GoalField[] = [];
  /** The lane graph backwards (each lane's edges are the lanes that turn into it), built on first use. */
  private into: Csr | undefined;
  /** On a Miami-size network, landmark bounds over the lane graph that aim the goal searches. */
  private readonly landmarks: Landmarks | null = null;
  /** Lanes by cell, for laneNear and streetLane. */
  private readonly laneGrid: SegmentGrid;
  /** isleLanes by cell, for isleTraffic's streets near a player. */
  private readonly isleGrid: SegmentGrid;
  private readonly isleReach: number;
  private readonly isleSeen: Uint8Array;
  private readonly isleIdx: number[] = [];
  private readonly scratch: number[] = [];
  /** Vehicle ids this instance gives out: [idBase, idEnd). */
  private readonly idBase: number;
  private readonly idEnd: number;
  /** The car each driver last stopped short of driving into (advance), for as long as it holds them up. */
  readonly blocked = new Map<number, number>();
  /** The car each driver is stopped against inside a junction, nose to it, for as long as it holds them up. */
  private heldUp = new Map<number, number>();
  /** Collapse rubble lying across the roads: lanes it narrows or closes, and the turns it blocks. */
  readonly rubble: RoadRubble;
  /** Scratch for rubbleAhead: the gap to the rubble (m, bumper to its foot, Infinity for none) and its block's dodge. */
  private rubbleGap = Infinity;
  private rubbleDodge = 0;
  private readonly pose = { x: 0, z: 0, yaw: 0 };
  /** Per lane, the lanes running the other way beside it (startUturn), worked out the first time a car turns round there. */
  private against: (Lane[] | undefined)[] = [];

  constructor(
    private sim: Simulation,
    private wrecks: Map<number, number>,
    seed = 1,
    readonly count = TRAFFIC_COUNT,
    private peds?: { targets(): readonly Target[] },
    /** How many of the cars are police patrols. */
    readonly patrols = 0,
    /** Another road network than the layout's, and the vehicle ids to give out (a Miami zone's own instance). */
    net: TrafficNet = {},
  ) {
    this.lanes = net.lanes ?? buildLanes(sim.layout);
    [this.idBase, this.idEnd] = net.ids ?? [TRAFFIC_ID_BASE, TRAFFIC_ID_END];
    this.nextId = this.idBase;
    this.goalCap = Math.max(32, Math.floor(GOAL_FIELD_BYTES / Math.max(1, this.lanes.length * 9)));
    if (this.lanes.length >= LANDMARK_LANES) {
      // Forward lane graph, weighted as goal costs are: from the start of a lane to the start of the next.
      const from: number[] = [];
      const to: number[] = [];
      const w: number[] = [];
      for (const l of this.lanes) for (const t of l.turns) { from.push(l.id); to.push(t.to); w.push(l.length + t.length); }
      const lanes = this.lanes;
      this.landmarks = new Landmarks(buildCsr(lanes.length, from, to, w), rimNodes(lanes.length, (i) => lanes[i]!.ax, (i) => lanes[i]!.az, 8));
    }
    this.laneGrid = new SegmentGrid(this.lanes.length, (i, o) => {
      const l = this.lanes[i]!;
      o[0] = l.ax; o[1] = l.az; o[2] = l.bx; o[3] = l.bz;
    });
    this.routable = routableLanes(this.lanes);
    // Only where traffic can drive to: a routable lane no routable lane turns into (the military island's base road
    // out of the gate, which traffic never drives in by) isn't a place for a car to appear.
    const reached = new Set(this.lanes.flatMap((l) => (this.routable[l.id] ? l.turns.map((t) => t.to) : [])));
    this.highwayLanes = this.lanes.filter((l) => l.highway && this.routable[l.id] && l.length > 400 && l.ya === undefined);
    this.tunnelStarts = tunnelStarts(sim.layout, this.lanes);
    this.spawnLanes = this.lanes.filter((l) => this.routable[l.id] && reached.has(l.id) && !l.entry && l.length >= 10 && !farLane(sim.layout, l));
    this.rng = createRng(seed);
    this.highwayRng = createRng(seed ^ 0x5bd1e995);
    this.isleLanes = this.lanes.filter((l) => this.routable[l.id] && reached.has(l.id) && !l.entry && !l.highway && l.length >= 20 && onFarIsland(sim.layout, (l.ax + l.bx) / 2, (l.az + l.bz) / 2));
    for (const l of this.isleLanes) this.growIsleBox(l.ax, l.az, l.bx, l.bz);
    this.isleGrid = new SegmentGrid(this.isleLanes.length, (i, o) => {
      const l = this.isleLanes[i]!;
      o[0] = l.ax; o[1] = l.az; o[2] = l.bx; o[3] = l.bz;
    });
    this.isleReach = ISLE_CAR_NEAR + this.isleLanes.reduce((m, l) => Math.max(m, l.length / 2), 0);
    this.isleSeen = new Uint8Array(this.isleLanes.length);
    // Only a layout with Isla Larga's streets parks cars along them.
    const parking = this.isleLanes.length ? ISLA_PARKING.filter((b) => onFarIsland(sim.layout, b.x, b.z)) : [];
    for (const b of parking) this.growIsleBox(b.x, b.z, b.x, b.z);
    this.parking = parking;
    this.parkedIn = parking.map(() => 0);
    this.isleRng = createRng(seed ^ 0x15_1a_ca);
    this.rubble = new RoadRubble(this.lanes, this.routable);
  }

  /** Isla Larga's parking bays this layout has (ISLA_PARKING). */
  readonly parking: readonly { x: number; z: number; yaw: number }[];

  private growIsleBox(ax: number, az: number, bx: number, bz: number): void {
    const b = this.isleBox;
    b.west = Math.min(b.west, ax, bx);
    b.east = Math.max(b.east, ax, bx);
    b.north = Math.min(b.north, az, bz);
    b.south = Math.max(b.south, az, bz);
  }

  /** Players out of town (onTownLand): only they bring a far island's own cars (isleTraffic finds them each pass). */
  private readonly visitors: { x: number; z: number }[] = [];
  private visitorCount = 0;
  private findVisitors(): void {
    let n = 0;
    for (const p of this.sim.players.values()) {
      if (onTownLand(this.sim.layout, p.x, p.z)) continue;
      const v = (this.visitors[n++] ??= { x: 0, z: 0 });
      v.x = p.x;
      v.z = p.z;
    }
    this.visitorCount = n;
  }

  private nearestVisitor(x: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i < this.visitorCount; i++) best = Math.min(best, Math.hypot(this.visitors[i]!.x - x, this.visitors[i]!.z - z));
    return best;
  }

  /** Whether any player out of town is within `range` of the far islands' streets (their box). */
  private nearIsles(range: number): boolean {
    const b = this.isleBox;
    for (let i = 0; i < this.visitorCount; i++) {
      const p = this.visitors[i]!;
      if (p.x > b.west - range && p.x < b.east + range && p.z > b.north - range && p.z < b.south + range) return true;
    }
    return false;
  }

  /**
   * The far islands' own cars (ISLE_CARS) and Isla Larga's parked cars, every 15 ticks: those no player is within
   * ISLE_CAR_FORGET of are cleared away, and while a player is within ISLE_CAR_NEAR, cars appear on the island's
   * streets out of everyone's view, and parked cars in their bays. With nobody out there: one pass over the players,
   * one over the drivers. A room with no traffic (`count` 0) has none.
   */
  private isleTraffic(tick: number): void {
    if (tick % 15 !== 0 || this.count <= 0 || (!this.isleLanes.length && !this.parking.length)) return;
    this.findVisitors();
    let count = 0;
    for (const [id, d] of this.drivers) {
      if (!d.isle) continue;
      const v = this.sim.vehicles.get(id);
      if (v && this.nearestPlayer(v.x, v.z) > ISLE_CAR_FORGET) {
        this.remove(id);
        continue;
      }
      count++;
    }
    this.isleCars = count;
    this.parkedCars();
    if (count >= ISLE_CARS || !this.isleLanes.length || !this.nearIsles(ISLE_CAR_NEAR)) return;
    // Picked among the streets near a player, so one island's streets don't thin out another's (Cayo Pilar's many
    // streets, by the city, against Isla Larga's town 4 km out).
    const near = this.isleNear;
    near.length = 0;
    // Only the island streets in cells round a visitor can be near one; kept in isleLanes order for the pick below.
    const idx = this.isleIdx;
    idx.length = 0;
    for (let v = 0; v < this.visitorCount; v++) {
      for (const i of this.isleGrid.around(this.visitors[v]!.x, this.visitors[v]!.z, this.isleReach, this.scratch)) {
        if (this.isleSeen[i]) continue;
        this.isleSeen[i] = 1;
        idx.push(i);
      }
    }
    for (const i of idx) this.isleSeen[i] = 0;
    idx.sort((a, b) => a - b);
    for (const i of idx) {
      const l = this.isleLanes[i]!;
      if (this.nearestVisitor((l.ax + l.bx) / 2, (l.az + l.bz) / 2) < ISLE_CAR_NEAR + l.length / 2) near.push(l);
    }
    if (!near.length) return;
    const lane = near[this.isleRng.int(0, near.length)]!;
    const s = 4 + this.isleRng.next() * (lane.length - 8);
    if (this.nearestVisitor(lane.ax + lane.dx * s, lane.az + lane.dz * s) > ISLE_CAR_NEAR) return;
    if (this.spawn(lane, s, false, SPAWN_OUT_OF_VIEW, this.isleRng)) this.isleCars++;
  }

  /** Isla Larga's parked cars (ISLA_PARKING): let go once taken, cleared once nobody's near, parked again while someone is. */
  private parkedCars(): void {
    if (!this.parking.length) return;
    const near = this.nearIsles(ISLE_CAR_NEAR);
    for (let i = 0; i < this.parking.length; i++) {
      const bay = this.parking[i]!;
      const id = this.parkedIn[i]!;
      if (id) {
        const v = this.sim.vehicles.get(id);
        if (!v || v.driver || v.wrecked || this.wrecks.has(id) || Math.hypot(v.x - bay.x, v.z - bay.z) > PARKED_MOVED) {
          // Taken, pushed out or burnt: no longer the bay's. Traffic's clear-up deals with it as with any car left about.
          this.parkedIn[i] = 0;
        } else if (this.nearestPlayer(bay.x, bay.z) > ISLE_CAR_FORGET) {
          this.parkedIn[i] = 0;
          this.remove(id);
        }
        continue;
      }
      if (!near || this.nearestPlayer(bay.x, bay.z) < PARKED_OUT_OF_VIEW || this.nearestVisitor(bay.x, bay.z) > ISLE_CAR_NEAR) continue;
      let clear = true;
      for (const v of this.sim.vehicles.values()) if (Math.abs(v.x - bay.x) < PARKED_CLEAR + 2 && Math.abs(v.z - bay.z) < PARKED_CLEAR) clear = false;
      if (!clear) continue;
      const nid = this.nextId++;
      if (this.nextId >= this.idEnd) this.nextId = this.idBase;
      this.sim.setVehicle({ ...createVehicle(nid, bay.x, bay.z, bay.yaw), health: VEHICLE_HEALTH });
      this.parkedIn[i] = nid;
    }
  }

  /** Whether `id` is one of Isla Larga's parked cars, still in its bay. */
  isParked(id: number): boolean {
    return id !== 0 && this.parkedIn.includes(id);
  }

  /** The far islands' own cars on the road now (isleTraffic). */
  isleCarIds(): number[] {
    const out: number[] = [];
    for (const [id, d] of this.drivers) if (d.isle) out.push(id);
    return out;
  }

  /** The highway's own cars on the road now. */
  private highwayCars = 0;

  /**
   * The Isla Larga highway's traffic (docs/PLAN.md): 4.5 km of lanes would swallow the city's cars, so city traffic
   * never turns onto it and it has cars of its own instead, only round players out there. Up to HIGHWAY_CARS appear
   * 350 to 550 m from a player out on the crossing (not in the towns at its ends), already at speed, and any that end up more than HIGHWAY_FORGET from
   * every player are cleared away. One that drives off the highway's end into a town is retired once out of sight, so
   * the town keeps its own count. A room with no traffic (`count` 0, the e2e rooms' empty streets) has none either.
   */
  private highwayTraffic(tick: number): void {
    if (tick % 15 !== 0 || !this.highwayLanes.length || this.count <= 0) return;
    let count = 0;
    for (const [id, d] of this.drivers) {
      if (!d.highway) continue;
      const v = this.sim.vehicles.get(id);
      const off = !this.lanes[d.lane]!.highway;
      if (v && this.nearestPlayer(v.x, v.z) > (off ? HIGHWAY_OFF_FORGET : HIGHWAY_FORGET)) {
        this.remove(id);
        continue;
      }
      count++;
    }
    this.highwayCars = count;
    if (count >= HIGHWAY_CARS) return;
    if (this.tunnelTraffic()) return;
    for (const p of this.sim.players.values()) {
      // Out on the crossing: past its ends (the towns there) and within reach of it.
      if (isDead(p) || p.x < HIGHWAY_WEST + HIGHWAY_SHORE || p.x > HIGHWAY_EAST - HIGHWAY_SHORE || Math.abs(p.z - CROSSING_Z) > HIGHWAY_NEAR) continue;
      const lane = this.highwayLanes[this.highwayRng.int(0, this.highwayLanes.length)]!;
      // Along the lane, how far the player is (clamped to it), then a spot ahead of or behind them.
      const along = (p.x - lane.ax) * lane.dx + (p.z - lane.az) * lane.dz;
      const off = Math.abs((p.x - lane.ax) * -lane.dz + (p.z - lane.az) * lane.dx);
      if (off > HIGHWAY_NEAR || along < -HIGHWAY_NEAR || along > lane.length + HIGHWAY_NEAR) continue;
      const s = along + (this.highwayRng.next() < 0.5 ? -1 : 1) * (350 + this.highwayRng.next() * 200);
      if (s < 20 || s > lane.length - 20) continue;
      const x = lane.ax + lane.dx * s;
      const z = lane.az + lane.dz * s;
      if (this.nearestPlayer(x, z) < 300) continue;
      if (this.spawn(lane, s, false, 300)) {
        this.highwayCars++;
        return;
      }
    }
  }

  /** One car into the Mudshark Tunnel for a player near a portal, heading out of it towards them. Whether one was made. */
  private tunnelTraffic(): boolean {
    for (const t of this.tunnelStarts) {
      if (this.nearestPlayer(t.x, t.z) > TUNNEL_NEAR || this.highwayRng.next() > TUNNEL_CHANCE) continue;
      const s = 1;
      if (this.nearestPlayer(t.lane.ax + t.lane.dx * s, t.lane.az + t.lane.dz * s) < TUNNEL_HIDDEN) continue;
      if (this.spawn(t.lane, s, false, TUNNEL_HIDDEN)) {
        this.highwayCars++;
        return true;
      }
    }
    return false;
  }

  private nearestPlayer(x: number, z: number): number {
    let best = Infinity;
    for (const p of this.sim.players.values()) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  }

  /** Fills the grid at start-up: cars spread along random lanes, clear of each other. */
  populate(): void {
    for (let tries = 0; this.drivers.size < this.count && tries < this.count * 20; tries++) {
      const lane = this.spawnLanes[this.rng.int(0, this.spawnLanes.length)];
      if (!lane) break;
      this.spawn(lane, 4 + this.rng.next() * (lane.length - 8), false);
    }
  }

  /** One of the highway's own cars (highwayTraffic). */
  isHighwayCar(id: number): boolean {
    return this.drivers.get(id)?.highway === true;
  }

  /** Traffic vehicles still in the world, AI or not. */
  isTraffic(id: number): boolean {
    // The city's instance counts every id from its base up (police cruisers' too), as it always has.
    return id >= this.idBase && (this.idEnd === TRAFFIC_ID_END || id < this.idEnd);
  }

  /** Puts a traffic car on `lane`, `s` metres along. Returns its id, or 0 when the spot isn't clear (`force` skips that check). */
  spawn(lane: Lane, s: number, force: boolean, clearOfPlayers = SPAWN_CLEAR_OF_PLAYERS, rng = this.rng): number {
    const x = lane.ax + lane.dx * s;
    const z = lane.az + lane.dz * s;
    if (!force) for (const v of this.sim.vehicles.values()) if (Math.hypot(v.x - x, v.z - z) < SPAWN_CLEAR_OF_CARS) return 0;
    if (!force) for (const p of this.sim.players.values()) if (Math.hypot(p.x - x, p.z - z) < clearOfPlayers) return 0;
    // Never into collapse rubble lying across the road.
    if (!force && this.rubble.any && this.rubble.gapAhead(x - lane.dx * CHEETAH.halfLength * 2, z - lane.dz * CHEETAH.halfLength * 2, lane.yaw, CHEETAH.halfWidth + 1, CHEETAH.halfLength * 4) < Infinity) return 0;
    const id = this.nextId++;
    if (this.nextId >= this.idEnd) this.nextId = this.idBase;
    let patrols = 0;
    for (const d of this.drivers.values()) if (d.patrol) patrols++;
    const patrol = patrols < this.patrols && !lane.highway;
    // Somebody from the street cast at the wheel: pulled out, they become a pedestrian with the same
    // body. A patrol car has an officer from the police cast.
    const occupant = patrol ? 1 + POLICE_LOOK + rng.int(0, POLICE_LOOKS) : 1 + rng.int(0, PED_LOOKS);
    const pace = patrol ? 0.92 : 0.88 + rng.next() * 0.22;
    // A highway car joins at its cruising speed, up on the deck (the topmost road there).
    // On a ramp the plan alone doesn't say which road it is (the spur runs under the highway): its own height does.
    const ref = lane.ya !== undefined ? lane.ya + ((lane.yb ?? lane.ya) - lane.ya) * (s / lane.length) + 0.2 : undefined;
    const start = lane.highway ? { y: this.sim.physics.roadAt(x, z, ref), speed: (lane.speed ?? CRUISE_SPEED) * pace } : { speed: CRUISE_SPEED * pace * 0.6 };
    this.sim.setVehicle({ ...createVehicle(id, x, z, lane.yaw), ...start, health: VEHICLE_HEALTH, ai: true, occupant, police: patrol });
    this.drivers.set(id, { lane: lane.id, s, turn: -1, next: this.pickTurn(lane, undefined, rng === this.isleRng ? rng : this.rng), stopped: 0, unstick: 0, offset: 0, dOffset: 0, tilt: 0, passing: 0, committed: false, pace, yielding: 0, patrol, highway: lane.highway === true, isle: rng === this.isleRng,
      // Every field from the start, so all drivers share one shape (fields added later, in whatever order each driver
      // happened to need them, left the hot loops reading dozens of shapes).
      honk: undefined, honkWait: undefined, blockedTicks: undefined, markX: undefined, markZ: undefined, stalled: undefined, rerouted: undefined,
      backing: undefined, giveWay: undefined, giveWayTicks: undefined, cornered: undefined, goal: undefined, dodge: 0, uturn: undefined });
    return id;
  }

  /**
   * The turn to take at the end of `lane`: never into a dead end (a road that runs off into the
   * bay), and mostly straight on, like real traffic. -1 only on a lane that already dead-ends.
   */
  private pickTurn(lane: Lane, goal?: number, rng = this.rng): number {
    if (goal !== undefined) {
      const turn = this.turnToward(lane, goal);
      if (turn >= 0) return turn;
    }
    const options: number[] = [];
    // City traffic stays in the city: the highway's cars are its own, kept round players who go out on it. Never into
    // rubble, or onto a road rubble has cut off, while there is another way.
    lane.turns.forEach((t, i) => { if (this.routable[t.to] && (lane.highway || !this.lanes[t.to]!.highway) && !this.rubble.avoid(lane.id, i)) options.push(i); });
    if (!options.length) lane.turns.forEach((t, i) => { if (this.routable[t.to] && (lane.highway || !this.lanes[t.to]!.highway)) options.push(i); });
    if (!options.length) lane.turns.forEach((t, i) => { if (this.routable[t.to]) options.push(i); });
    if (!options.length) return -1;
    const straight = options.find((i) => lane.turns[i]!.kind === 'straight');
    if (straight !== undefined && rng.next() < 0.55) return straight;
    return options[rng.int(0, options.length)]!;
  }

  /** Swaps the driver's planned turn for another when a stopped car nobody's driving sits near the start of its exit. */
  private avoidObstructed(lane: Lane, d: Driver): void {
    const planned = lane.turns[d.next];
    if (!planned || !this.exitObstructed(planned)) return;
    const options: number[] = [];
    lane.turns.forEach((t, i) => { if (i !== d.next && this.routable[t.to] && !this.exitObstructed(t)) options.push(i); });
    if (options.length) d.next = options[this.turnRng(d).int(0, options.length)]!;
  }

  /**
   * The stream a driver's turns draw from: a far island's own cars have theirs, so the city's traffic runs exactly as
   * it would without them (Cayo Pilar's cars come round players at the mainland's spawn).
   */
  private turnRng(d: Driver): Rng {
    return d.isle ? this.isleRng : this.rng;
  }

  /** A stopped car with no traffic driver within OBSTRUCTED_REACH of the start of the turn's exit lane, in the lane. */
  private exitObstructed(turn: TurnPath): boolean {
    const exit = this.lanes[turn.to]!;
    for (const o of this.sim.vehicles.values()) {
      if (this.drivers.has(o.id) || Math.abs(o.speed) > 0.5 || isBoat(o)) continue;
      const dx = o.x - exit.ax;
      const dz = o.z - exit.az;
      const along = dx * exit.dx + dz * exit.dz;
      if (along < -CHEETAH.halfLength || along > OBSTRUCTED_REACH) continue;
      if (Math.abs(dx * exit.dz - dz * exit.dx) < CHEETAH.halfWidth * 2) return true;
    }
    return false;
  }

  /**
   * The turn at the end of `lane` on the shortest way to `goal` (a lane id), or -1 when no routable turn leads there.
   * Costs to each goal are worked out once (Dijkstra back from it over the lane graph) and kept.
   */
  private turnToward(lane: Lane, goal: number): number {
    let best = -1;
    let bestCost = Infinity;
    lane.turns.forEach((t, i) => {
      if (!this.routable[t.to] || (this.rubble.any && this.rubble.turnBlocked[lane.id]![i])) return;
      const c = t.length + this.goalCost(goal, t.to);
      if (c < bestCost) {
        bestCost = c;
        best = i;
      }
    });
    return best;
  }

  /** Metres from the start of every lane to the end of `goal`, driving: Infinity where it can't be reached. */
  costTo(goal: number): Float64Array {
    const f = this.field(goal);
    this.settleField(f, -1);
    return f.cost;
  }

  /** Metres from the start of `lane` to the end of `goal`, driving (Infinity when it can't get there). */
  goalCost(goal: number, lane: number): number {
    const f = this.field(goal);
    if (!f.done[lane]) this.settleField(f, lane);
    return f.done[lane] ? f.cost[lane]! : Infinity;
  }

  private field(goal: number): GoalField {
    let f = this.goalCosts.get(goal);
    if (f) {
      // Most recently used last, so the cap drops the stalest.
      this.goalCosts.delete(goal);
      this.goalCosts.set(goal, f);
      return f;
    }
    if (!this.into) {
      const from: number[] = [];
      const to: number[] = [];
      const w: number[] = [];
      for (const l of this.lanes) for (const t of l.turns) { from.push(t.to); to.push(l.id); w.push(l.length + t.length); }
      this.into = buildCsr(this.lanes.length, from, to, w);
    }
    if (this.goalCosts.size >= this.goalCap) {
      const stalest = this.goalCosts.keys().next().value!;
      this.spareField(this.goalCosts.get(stalest)!);
      this.goalCosts.delete(stalest);
    }
    // A dropped field's arrays, cleared, before new ones (a Miami-size field is a third of a megabyte).
    f = this.spareFields.pop() ?? { cost: new Float64Array(this.lanes.length), done: new Uint8Array(this.lanes.length), heap: new SearchHeap(), seq: 0, target: -1 };
    f.cost.fill(Infinity);
    f.done.fill(0);
    f.heap.clear();
    f.seq = 0;
    f.target = -1;
    const cost = f.cost;
    cost[goal] = this.lanes[goal]!.length;
    f.heap.push(goal, cost[goal]!, f.seq++);
    this.goalCosts.set(goal, f);
    return f;
  }

  /** Keeps a few dropped fields' arrays for the next goals. */
  private spareField(f: GoalField): void {
    if (this.spareFields.length < SPARE_FIELDS) this.spareFields.push(f);
  }

  /** Drops every goal field (keeping a few to reuse). */
  private dropFields(): void {
    for (const f of this.goalCosts.values()) this.spareField(f);
    this.goalCosts.clear();
  }

  /** Runs the goal's search on until `lane` is settled (-1: until every lane is). */
  private settleField(f: GoalField, lane: number): void {
    const into = this.into!;
    const { cost, done, heap } = f;
    const lm = this.landmarks;
    if (lm && f.target !== lane) {
      // Aim at the lane asking now: the frontier's keys become its costs plus the bound from that lane.
      f.target = lane;
      heap.rekey((id) => (done[id] ? NaN : cost[id]! + (lane < 0 ? 0 : lm.bound(lane, id))));
    }
    const target = f.target;
    const h = (id: number): number => (lm && target >= 0 ? lm.bound(target, id) : 0);
    while (heap.length && (lane < 0 || !done[lane])) {
      const at = heap.pop();
      if (done[at] || heap.key !== cost[at]! + h(at)) continue;
      // Nothing left that the asking lane can reach: keep the frontier for other lanes and stop.
      if (heap.key === Infinity) {
        heap.push(at, heap.key, heap.tie);
        break;
      }
      done[at] = 1;
      const low = cost[at]!;
      for (let k = into.start[at]!, e = into.start[at + 1]!; k < e; k++) {
        const from = into.to[k]!;
        // A lane rubble closes is no way there (the costs are worked out again when the rubble changes).
        if (this.rubble.any && this.rubble.closed(from)) continue;
        const c = low + into.weight[k]!;
        if (c < cost[from]!) {
          cost[from] = c;
          heap.push(from, c + h(from), f.seq++);
        }
      }
    }
  }

  /** The lanes a car on `from` can drive to (as goalCost finds them, rubble included): a search forward from it. */
  private reachFrom(from: number): Uint8Array {
    const seen = new Uint8Array(this.lanes.length);
    if (this.rubble.any && this.rubble.closed(from)) return seen;
    const queue = [from];
    for (let q = 0; q < queue.length; q++) {
      for (const t of this.lanes[queue[q]!]!.turns) {
        if (seen[t.to]) continue;
        seen[t.to] = 1;
        if (!(this.rubble.any && this.rubble.closed(t.to))) queue.push(t.to);
      }
    }
    return seen;
  }

  /** The routable lane nearest (x, z), for a goal; with `from`, only lanes a car on lane `from` can drive to. */
  laneNear(x: number, z: number, from?: number): Lane | undefined {
    const reach = from === undefined ? null : this.reachFrom(from);
    const i = this.laneGrid.nearest(x, z, (i) => {
      if (!this.routable[i] || (reach && i !== from && !reach[i])) return Infinity;
      const l = this.lanes[i]!;
      return distToRun(x, z, l.ax, l.az, l.dx, l.dz, l.length);
    });
    return i < 0 ? undefined : this.lanes[i];
  }

  /**
   * Puts a car that another system owns (the cash truck) on `lane`, `s` metres along, under id `id`, driven like traffic
   * toward `goal`. Traffic never clears it away; the owner removes it with `drop`.
   */
  spawnOwned(id: number, lane: Lane, s: number, goal: number, occupant: number): VehicleState {
    const x = lane.ax + lane.dx * s;
    const z = lane.az + lane.dz * s;
    this.owned.add(id);
    const v: VehicleState = { ...createVehicle(id, x, z, lane.yaw), speed: 0, health: VEHICLE_HEALTH, ai: true, occupant };
    this.sim.setVehicle(v);
    this.drivers.set(id, { lane: lane.id, s, turn: -1, next: this.pickTurn(lane, goal), stopped: 0, unstick: 0, offset: 0, dOffset: 0, tilt: 0, passing: 0, committed: false, pace: 0.85, yielding: 0, patrol: false, highway: false, isle: false,
      honk: undefined, honkWait: undefined, blockedTicks: undefined, markX: undefined, markZ: undefined, stalled: undefined, rerouted: undefined,
      backing: undefined, giveWay: undefined, giveWayTicks: undefined, cornered: undefined, goal, dodge: 0, uturn: undefined });
    return this.sim.vehicles.get(id)!;
  }

  /** Sends an owned car on to a new goal lane, replanning its next turn. */
  setGoal(id: number, goal: number): void {
    const d = this.drivers.get(id);
    if (!d) return;
    d.goal = goal;
    if (d.turn < 0) d.next = this.pickTurn(this.lanes[d.lane]!, goal);
  }

  /** The lane an owned car's driver is on, or -1 when nobody drives it. */
  laneOf(id: number): number {
    return this.drivers.get(id)?.lane ?? -1;
  }

  /** Takes an owned car out of the world. */
  drop(id: number): void {
    this.owned.delete(id);
    this.remove(id);
  }

  /** Patrol cars still driving with the traffic. */
  patrolCars(): VehicleState[] {
    const out: VehicleState[] = [];
    for (const [id, d] of this.drivers) {
      const v = d.patrol ? this.sim.vehicles.get(id) : undefined;
      if (v) out.push(v);
    }
    return out;
  }

  /** Hands a patrol car over (to the pursuit): traffic stops driving it. */
  release(id: number): void {
    this.drivers.delete(id);
    const v = this.sim.vehicles.get(id);
    if (v) v.horn = false;
  }

  /**
   * Cars put on streets the city's traffic never drives (Cayo Pilar's march: spawnLocal), counted apart from the city's
   * so its own count isn't eaten, and cleared once more than LOCAL_FORGET from every player.
   */
  private readonly localCars = new Set<number>();

  /**
   * A car on the street lane through (x, z) heading about `yaw`, out of every player's sight (SPAWN_OUT_OF_VIEW). It
   * drives on like any traffic car from there. Returns its id, or 0 when there's no such lane or the spot isn't clear.
   */
  spawnLocal(x: number, z: number, yaw: number, follow?: { x: number; z: number; yaw: number }): number {
    if (this.count <= 0) return 0;
    const at = this.streetLane(x, z, yaw);
    if (!at) return 0;
    const id = this.spawn(at.lane, at.along, false, SPAWN_OUT_OF_VIEW);
    if (!id) return 0;
    this.localCars.add(id);
    if (follow) this.followLocal(id, follow.x, follow.z, follow.yaw);
    return id;
  }

  /** Sends a car from spawnLocal on toward the street lane through (x, z) heading about `yaw` (it turns that way at junctions). */
  followLocal(id: number, x: number, z: number, yaw: number): void {
    if (!this.localCars.has(id)) return;
    const at = this.streetLane(x, z, yaw);
    if (at) this.setGoal(id, at.lane.id);
  }

  /** The routable street lane (not the highway's) through (x, z), within 4 m, heading within 0.4 rad of `yaw`, and how far along it the spot is. */
  private streetLane(x: number, z: number, yaw: number): { lane: Lane; along: number } | null {
    let best: Lane | null = null;
    let bestOff = 4;
    let bestAlong = 0;
    for (const i of this.laneGrid.around(x, z, 4, this.scratch)) {
      const lane = this.lanes[i]!;
      if (lane.highway || !this.routable[lane.id]) continue;
      let turn = lane.yaw - yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (Math.abs(turn) > 0.4) continue;
      const along = (x - lane.ax) * lane.dx + (z - lane.az) * lane.dz;
      if (along < 4 || along > lane.length - 4) continue;
      const off = Math.abs((x - lane.ax) * -lane.dz + (z - lane.az) * lane.dx);
      if (off < bestOff) {
        best = lane;
        bestOff = off;
        bestAlong = along;
      }
    }
    return best ? { lane: best, along: bestAlong } : null;
  }

  /** Whether a car from spawnLocal is still driven by traffic. */
  isLocalCar(id: number): boolean {
    return this.localCars.has(id) && this.drivers.has(id);
  }

  /** Forgets local cars traffic no longer drives, and clears those far from everyone. */
  private localTraffic(tick: number): void {
    if (tick % 15 !== 0 || !this.localCars.size) return;
    for (const id of [...this.localCars]) {
      const v = this.sim.vehicles.get(id);
      if (!v || !this.drivers.has(id)) this.localCars.delete(id);
      else if (this.nearestPlayer(v.x, v.z) > LOCAL_FORGET) this.remove(id);
    }
  }

  private remove(id: number): void {
    this.localCars.delete(id);
    this.drivers.delete(id);
    this.blocked.delete(id);
    this.heldUp.delete(id);
    this.abandonedSince.delete(id);
    this.wrecks.delete(id);
    this.sim.removeVehicle(id);
  }

  /**
   * Takes every car this instance put in the world back out and lets go of its routes (a Miami zone's instance when the
   * zone sleeps). Cars a player has taken stay, as theirs.
   */
  dispose(): void {
    for (const id of [...this.drivers.keys(), ...this.parkedIn.filter((id) => id > 0)]) {
      const v = this.sim.vehicles.get(id);
      if (v && v.driver && this.sim.players.has(v.driver)) continue;
      this.remove(id);
    }
    this.parkedIn.fill(0);
    this.owned.clear();
    this.goalCosts.clear();
    this.spareFields.length = 0;
    this.into = undefined;
  }

  step(tick: number): void {
    const seconds = tick * TICK_DT;
    if (this.rubble.update(this.sim.physics.moundsVersion, () => this.sim.physics.moundList())) this.rubbleChanged();
    // The cars a traffic move is checked against (advance), gathered once a tick rather than walked per car.
    const cars = this.cars;
    cars.length = 0;
    const sirens = this.sirens;
    sirens.length = 0;
    for (const o of this.sim.vehicles.values()) {
      if (!o.model) cars.push(o);
      if (o.siren) sirens.push(o);
    }
    const people = this.people;
    people.length = 0;
    this.jacked.clear();
    for (const p of this.sim.players.values()) {
      if (p.jack) this.jacked.add(p.jack);
      if (!p.vehicle && !isDead(p)) people.push(p.x, p.z);
    }
    for (const p of this.peds?.targets() ?? []) people.push(p.x, p.z);
    this.gridPeople();
    this.carGridSize = -1;
    for (const [id, d] of this.drivers) {
      const v = this.sim.vehicles.get(id);
      // Taken by a player, burning or blown up: no longer traffic's to drive.
      if (!v || !v.ai || v.wrecked || (v.health ?? VEHICLE_HEALTH) <= 0) {
        this.drivers.delete(id);
        // A burning car rolls to a stop under the normal coasting physics.
        if (v) {
          v.ai = false;
          v.horn = false;
        }
        continue;
      }
      this.drive(v, d, seconds);
    }
    this.clearUp(tick);
    this.highwayTraffic(tick);
    this.isleTraffic(tick);
    this.localTraffic(tick);
    // Keep the grid topped up, out of everyone's sight: mid-block and well away from every player.
    if (this.drivers.size - this.highwayCars - this.isleCars - this.localCars.size < this.count && this.spawnLanes.length && tick % 15 === 0) {
      const lane = this.spawnLanes[this.rng.int(0, this.spawnLanes.length)]!;
      this.spawn(lane, 4 + this.rng.next() * (lane.length - 8), false, SPAWN_OUT_OF_VIEW);
    }
  }

  /**
   * Rubble came down across a road, or went with a rebuild: routes to goals are worked out again, and each driver whose
   * planned turn now runs into it picks another.
   */
  private rubbleChanged(): void {
    this.dropFields();
    for (const d of this.drivers.values()) {
      if (d.turn >= 0 || d.uturn) continue;
      if (d.next >= 0 && this.rubble.avoid(d.lane, d.next)) d.next = this.pickTurn(this.lanes[d.lane]!, d.goal);
    }
  }

  private drive(v: VehicleState, d: Driver, seconds: number): void {
    const yaw0 = v.yaw;
    const wx0 = -Math.sin(yaw0) * v.speed;
    const wz0 = -Math.cos(yaw0) * v.speed;
    if (d.backing) this.backUp(v, d);
    else this.steerLane(v, d, seconds);
    if (!d.backing && v.speed > 0.2) d.cornered = false;
    if (!this.sim.vehicles.has(v.id)) return;
    this.untangle(v, d);
    settleBody(v, wx0, wz0, yaw0, TICK_DT);
    // On a flat, pulled over and stopped: the driver sits it out, and the traffic drives round it.
    if (v.flats && d.turn < 0 && v.speed < 0.05) {
      this.release(v.id);
      v.ai = false;
    }
  }

  /**
   * Two cars that have met nose to nose (crossing paths in a junction, or pulling out round a parked car too close
   * behind it) would wait for each other for ever. After a moment one of them backs up a car's length or so: of two
   * cars holding each other up, the one with the higher id, so they don't both back off and meet again. A tangle that
   * still won't clear, out of everyone's sight, is cleared away (traffic refills elsewhere).
   */
  private untangle(v: VehicleState, d: Driver): void {
    const by = this.blocked.get(v.id) ?? this.heldUp.get(v.id);
    if (d.markX === undefined || Math.hypot(v.x - d.markX, v.z - (d.markZ ?? 0)) > STALL_HEADWAY) {
      d.markX = v.x;
      d.markZ = v.z;
      d.stalled = 0;
    } else d.stalled = (d.stalled ?? 0) + 1;
    // Stopped far longer than any light: whatever the jam, out of everyone's sight it's cleared away. In sight, a car
    // stuck in a tangle (or out in the other lane) is given up by its driver: it stays put as a parked car, which the
    // rest of the traffic drives round, and is cleared once nobody is near (clearUp).
    if ((d.stalled ?? 0) > STALLED_TICKS) {
      if (this.unseen(v)) {
        this.remove(v.id);
        return;
      }
    }
    d.blockedTicks = by === undefined ? 0 : (d.blockedTicks ?? 0) + 1;
    if (by === undefined || d.backing) return;
    if (d.blockedTicks >= TANGLE_CLEAR_TICKS && this.unseen(v)) {
      this.remove(v.id);
      return;
    }
    if (d.blockedTicks % BACK_UP_AFTER_TICKS !== 0) return;
    const mutual = (this.blocked.get(by) ?? this.heldUp.get(by)) === v.id;
    // Of two cars holding each other up, one backs off: the one out of its lane passing something, else the higher id.
    const other = this.drivers.get(by);
    const mine = outOfLane(d);
    const theirs = !!other && outOfLane(other);
    // The one that should back off can't (it's at the very start of its lane): the other does instead.
    const yields = !mutual || (other?.cornered ? true : d.cornered ? false : mine !== theirs ? mine : v.id > by);
    if (yields) {
      d.backing = BACK_UP_TICKS;
      d.giveWay = by;
      d.giveWayTicks = GIVE_WAY_TICKS;
      // The latest to give way wins: the other stops waiting for this one, or both would wait for ever.
      if (other?.giveWay === v.id) other.giveWayTicks = 0;
      // Met by traffic coming the other way: give up a pass. Stuck on a parked car's corner: back up and keep at it.
      if (other && d.passing) d.passing = 0;
    }
  }

  /** Backs slowly along the way the car came (not past the start of the lane or turn it's on). */
  private backUp(v: VehicleState, d: Driver): void {
    d.backing = (d.backing ?? 1) - 1;
    const step = Math.min(BACK_UP_SPEED * TICK_DT, Math.max(0, d.s - 0.5));
    v.speed = 0;
    // Backing out of a pass given up: ease back into the lane.
    if (!d.passing && Math.abs(d.offset) > 0.01 && this.laneFree(v, d.offset)) d.offset -= Math.sign(d.offset) * Math.min(Math.abs(d.offset), step * MAX_LATERAL_SLOPE);
    if (step > 0) this.advance(v, d, -step);
    d.cornered = step <= 0 || this.blocked.has(v.id);
    if (d.cornered) d.backing = 0;
    v.horn = false;
  }

  /**
   * Room to take `turn` without stopping in the junction: a car's length free at the start of the lane it leads to.
   */
  private boxClear(v: VehicleState, turn: TurnPath): boolean {
    const exit = this.lanes[turn.to]!;
    const room = CHEETAH.halfLength * 2 + STANDING_GAP + 1;
    // Traffic only: a parked car or one a player left there is driven round, not waited for.
    for (const id of this.drivers.keys()) {
      const o = this.sim.vehicles.get(id);
      if (!o || o.id === v.id) continue;
      const dx = o.x - exit.ax;
      const dz = o.z - exit.az;
      const along = dx * exit.dx + dz * exit.dz;
      const side = Math.abs(dx * exit.dz - dz * exit.dx);
      if (along > -CHEETAH.halfLength && along < room + CHEETAH.halfLength && side < CHEETAH.halfWidth + 0.6 && Math.abs(o.speed) < 3) return false;
    }
    return true;
  }

  /** Nobody on foot or at a wheel is close enough to see this car. */
  private unseen(v: VehicleState): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - v.x, p.z - v.z) < SPAWN_OUT_OF_VIEW) return false;
    return true;
  }

  private steerLane(v: VehicleState, d: Driver, seconds: number): void {
    if (d.uturn) {
      this.steerUturn(v, d);
      return;
    }
    const lane = this.lanes[d.lane]!;
    const turn = d.turn >= 0 ? lane.turns[d.turn]! : null;
    const cruise = (this.lanes[d.lane]!.speed ?? CRUISE_SPEED) * d.pace;
    let target = turn ? Math.min(cruise, turnSpeed(turn)) : cruise;
    // Slow for the coming turn, and stop for the light.
    if (!turn && lane.turns.length) {
      const toStop = lane.length - d.s;
      // Coming up to the junction: a parked car or wreck just round the corner means taking another way.
      if (toStop < REROUTE_AT && d.rerouted !== d.lane) {
        d.rerouted = d.lane;
        this.avoidObstructed(lane, d);
      }
      const next = lane.turns[d.next];
      if (next && next.kind !== 'straight') target = Math.min(target, Math.sqrt(turnSpeed(next) ** 2 + 2 * COMFORT_BRAKE * toStop));
      // A free-flowing node (a ramp's diverge or merge, a joint along a ramp) has no signal: drive on through.
      const light = lane.free ? 'green' : signalAt(lane.junction, lane.group, seconds);
      const canStop = v.speed * v.speed <= 2 * MAX_BRAKE * 0.6 * Math.max(0, toStop);
      if (lane.free) {
        // Nothing to wait for at a merge but the car ahead (below).
      } else if (light === 'red' || (light === 'amber' && canStop)) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, toStop - 0.3)));
      // Turning left across oncoming traffic: wait at the line until the other side is clear.
      else if (next?.kind === 'left' && toStop < 6 && this.oncoming(v)) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, toStop - 0.3)));
      // Don't block the box: wait at the line unless there's room on the far side.
      else if (next && toStop < 8 && !this.boxClear(v, next)) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, toStop - 0.3)));
    }
    // A bridge's gates coming down or down: stop at them (just too close to stop as they start down, carry on across).
    const gate = this.gateAhead(v);
    if (gate < Infinity) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, gate - 0.3)));
    // A siren coming: pull over to the kerb and stop until it has gone by (not in the middle of a junction).
    // A tyre shot out: pull over to the kerb and stop for good (drive() then leaves the car there).
    if (v.flats) d.yielding = YIELD_HOLD_TICKS;
    else if (!d.patrol && this.sirenNear(v)) d.yielding = YIELD_HOLD_TICKS;
    else if (d.yielding > 0) d.yielding--;
    // Easing off at a comfortable 4 m/s², not an emergency stop.
    if (d.yielding > 0 && !turn) target = Math.min(target, Math.max(0, v.speed - 4 * TICK_DT));
    // Whatever is ahead: cars, wrecks, people in the road.
    const ahead = this.ahead(v.x, v.z, v.yaw, v.id, d.unstick > 0, d.passing);
    // Stopped right up against another car in a junction, or nose to nose with one while passing: that car is
    // holding this one up (see untangle). A queue in a lane keeps a standing gap, so it never counts.
    const ahd = this.drivers.get(ahead.id);
    const passer = outOfLane(d) || (!!ahd && outOfLane(ahd));
    if (v.speed < 0.1 && ahead.id && ((turn && ahead.gap < 0.5) || (passer && ahead.gap < STANDING_GAP))) this.heldUp.set(v.id, ahead.id);
    else this.heldUp.delete(v.id);
    // Rubble across the road ahead: edge round it, or, where it closes the lane, stop short and turn round.
    let rubbleStop = Infinity;
    let edging = false;
    d.dodge = 0;
    this.rubbleAhead(d, lane, turn);
    if (this.rubbleGap < RUBBLE_REACH) {
      const rgap = this.rubbleGap;
      const dodge = this.rubbleDodge;
      if (Number.isNaN(dodge)) {
        rubbleStop = rgap - UTURN_ROOM + STANDING_GAP;
        // The turn swings about a car's length forward: too close for it (pushed up to the rubble), back off first.
        if (!turn && rgap < UTURN_NEAR) {
          if (v.speed < 0.1 && !d.backing) d.backing = BACK_UP_TICKS;
        } else if (!turn && v.speed <= UTURN_START_SPEED && this.startUturn(v, d, lane)) {
          this.steerUturn(v, d);
          return;
        }
      } else {
        const shifted = Math.abs(d.offset - dodge) < DODGE_DONE;
        // Edging out into the oncoming lane waits for it to be clear, as pulling out to pass does; a move already under
        // way is seen through.
        const under = Math.sign(d.offset) === Math.sign(dodge) && Math.abs(d.offset) > 0.3;
        const lx = -Math.cos(v.yaw) * dodge;
        const lz = Math.sin(v.yaw) * dodge;
        if (shifted || under || dodge < 0.6 || this.ahead(v.x + lx, v.z + lz, v.yaw, v.id, false, 0, PASS_CLEAR).gap === Infinity) d.dodge = dodge;
        if (!shifted) {
          rubbleStop = rgap + STANDING_GAP - 0.5;
          edging = d.dodge !== 0 && rgap > 1;
        }
      }
    }
    const carGap = this.overtake(v, d, lane, turn, ahead);
    const gap = Math.min(carGap, rubbleStop);
    if (gap < Infinity) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, gap - STANDING_GAP)));
    if (edging && carGap > STANDING_GAP * 1.5 && target < PASS_CREEP_SPEED && !d.yielding) target = PASS_CREEP_SPEED;
    this.horn(v, d, ahead, carGap);
    // Backed off to let a car through: hold back while it's still close by.
    if (d.giveWayTicks) {
      d.giveWayTicks--;
      const o = this.sim.vehicles.get(d.giveWay ?? 0);
      if (o && Math.hypot(o.x - v.x, o.z - v.z) < CHEETAH.halfLength * 2 + 4) target = 0;
      else d.giveWayTicks = 0;
    }
    // Someone has the driver's door open and is dragging them out: stand on the brake.
    if (this.jacked.has(v.id)) target = 0;
    // Rolling out round a blocker needs forward motion to steer into the next lane.
    if (d.passing && gap > STANDING_GAP * 0.5 && Math.abs(d.offset) < PASS_OFFSET * 0.7 && target < PASS_CREEP_SPEED && !d.yielding) target = PASS_CREEP_SPEED;
    const dv = target - v.speed;
    v.speed = Math.max(0, v.speed + Math.max(-MAX_BRAKE * TICK_DT, Math.min(ACCELERATION * TICK_DT, dv)));
    if (v.speed < 0.1) d.stopped++;
    else d.stopped = 0;
    if (d.unstick > 0) d.unstick--;
    // Only gridlock inside a junction box: a queue at a red light waits its turn (ignoring it rammed the car in front).
    else if (d.stopped > STUCK_TICKS && gap < Infinity && d.turn >= 0) d.unstick = UNSTICK_TICKS;
    this.advance(v, d, v.speed * TICK_DT);
  }

  /**
   * The rubble ahead on this car's way (road-rubble.ts): into rubbleGap the gap from its front bumper to the rubble's
   * foot (negative alongside it, Infinity for none in reach) and into rubbleDodge the offset that gets round it (NaN
   * when nothing does). Looks along its lane, then through the junction onto the lane it's turning into. A turn whose
   * way through the junction is under rubble (taken only when there was no other) closes the lane at the stop line.
   */
  private rubbleAhead(d: Driver, lane: Lane, turn: TurnPath | null): void {
    this.rubbleGap = Infinity;
    this.rubbleDodge = 0;
    if (!this.rubble.any) return;
    const half = CHEETAH.halfLength;
    let toExit: number;
    let exit: number;
    if (!turn) {
      const b = this.rubble.next(lane.id, d.s);
      if (b) {
        this.rubbleGap = b.s0 - d.s - half;
        this.rubbleDodge = b.dodge;
        return;
      }
      const t = lane.turns[d.next];
      if (!t) return;
      if (this.rubble.turnBlocked[lane.id]![d.next]) {
        this.rubbleGap = lane.length - d.s - half;
        this.rubbleDodge = NaN;
        return;
      }
      toExit = lane.length - d.s + t.length;
      exit = t.to;
    } else {
      toExit = turn.length - d.s;
      exit = turn.to;
    }
    if (toExit > RUBBLE_REACH + half) return;
    const e = this.rubble.next(exit, -Infinity);
    if (!e) return;
    this.rubbleGap = toExit + e.s0 - half;
    this.rubbleDodge = e.dodge;
  }

  /**
   * Starts turning round in the road, from rubble that closes the lane: across onto the lane the other way, once that
   * lane is clear behind and nothing stands where the turn swings. False when there's no lane the other way (a one-way
   * street) or it isn't clear yet: the car waits.
   */
  private startUturn(v: VehicleState, d: Driver, lane: Lane): boolean {
    if (d.yielding > 0 || this.jacked.has(v.id)) return false;
    let back: Lane | undefined;
    let bs = 0;
    // The lanes running the other way alongside this one, found once per lane.
    let others = this.against[lane.id];
    if (!others) {
      others = this.against[lane.id] = [];
      for (const r of this.lanes) {
        if (r.highway || !this.routable[r.id] || r.dx * lane.dx + r.dz * lane.dz > -0.99) continue;
        const left = (r.ax - lane.ax) * lane.dz - (r.az - lane.az) * lane.dx;
        if (Math.abs(left - UTURN_LANE_GAP) < UTURN_SLACK + RUBBLE_LEFT) others.push(r);
      }
    }
    for (const r of others) {
      const ox = v.x - r.ax;
      const oz = v.z - r.az;
      const s = ox * r.dx + oz * r.dz;
      if (s < 2 || s > r.length - 2) continue;
      // Two lanes of one road each have the other on their left.
      const left = ox * r.dz - oz * r.dx;
      if (Math.abs(left - UTURN_LANE_GAP) > UTURN_SLACK + Math.abs(d.offset)) continue;
      back = r;
      bs = s;
      break;
    }
    if (!back) return false;
    const x3 = back.ax + back.dx * bs;
    const z3 = back.az + back.dz * bs;
    // Where the turn swings out to: forward and halfway across.
    const mx = (v.x + x3) / 2 + lane.dx * UTURN_ARM * 0.75;
    const mz = (v.z + z3) / 2 + lane.dz * UTURN_ARM * 0.75;
    for (const o of this.sim.vehicles.values()) {
      if (o.id === v.id || isBoat(o) || (isAircraft(o) && airborne(o))) continue;
      if (Math.hypot(o.x - mx, o.z - mz) < 9) return false;
      // Coming down the lane the other way toward where the turn ends.
      const a = (o.x - x3) * back.dx + (o.z - z3) * back.dz;
      if (o.speed > 0.5 && a < 0 && a > -UTURN_CLEAR && Math.abs((o.x - x3) * back.dz - (o.z - z3) * back.dx) < 3) return false;
    }
    const people = this.people;
    for (let i = 0; i < people.length; i += 2) if (Math.hypot(people[i]! - mx, people[i + 1]! - mz) < 6) return false;
    const u: UTurn = {
      x0: v.x, z0: v.z,
      x1: v.x + lane.dx * UTURN_ARM, z1: v.z + lane.dz * UTURN_ARM,
      x2: x3 + lane.dx * UTURN_ARM, z2: z3 + lane.dz * UTURN_ARM,
      x3, z3, length: 0, to: back.id, s: bs,
    };
    let px = u.x0;
    let pz = u.z0;
    for (let i = 1; i <= 16; i++) {
      uturnPose(u, i / 16, this.pose);
      u.length += Math.hypot(this.pose.x - px, this.pose.z - pz);
      px = this.pose.x;
      pz = this.pose.z;
    }
    d.uturn = u;
    d.s = 0;
    d.turn = -1;
    d.passing = 0;
    d.dodge = 0;
    d.offset = 0;
    d.tilt = 0;
    return true;
  }

  /** Drives a U-turn at a walking pace, stopping for anything in its way. */
  private steerUturn(v: VehicleState, d: Driver): void {
    const ahead = this.ahead(v.x, v.z, v.yaw, v.id, false, 0, 6);
    let target = UTURN_SPEED;
    if (ahead.gap < Infinity) target = Math.min(target, Math.sqrt(2 * COMFORT_BRAKE * Math.max(0, ahead.gap - 1)));
    if (this.jacked.has(v.id)) target = 0;
    this.horn(v, d, ahead, ahead.gap);
    const dv = target - v.speed;
    v.speed = Math.max(0, v.speed + Math.max(-MAX_BRAKE * TICK_DT, Math.min(ACCELERATION * TICK_DT, dv)));
    if (v.speed < 0.1) d.stopped++;
    else d.stopped = 0;
    this.advance(v, d, v.speed * TICK_DT);
  }

  /**
   * Distance (m) to a bridge's gate line ahead this car must stop at, or Infinity: on a bridge's approach heading for
   * its opening with the gates down, unless the gates have only just started down and it couldn't stop in time.
   */
  private gateAhead(v: VehicleState): number {
    const bridges = this.sim.physics.bridges;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i]!;
      const s = this.sim.bridgeStates[i];
      if (!s || !gatesDown(s)) continue;
      // In the bridge's own frame (bridge.ts), where it runs north to south.
      const [x, z] = toLocal(b, v.x, v.z);
      if (Math.abs(x - b.x) > b.width / 2 || z > b.south + GATE_REACH || z < b.north - GATE_REACH) continue;
      const north = -Math.cos(localYaw(b, v.yaw));
      const lines = gateLines(b);
      const d = north < -0.5 ? z - lines.south : north > 0.5 ? lines.north - z : -1;
      if (d < 0) continue;
      if (s.phase === LeafPhase.Warning && v.speed * v.speed > 2 * MAX_BRAKE * 0.6 * d) continue;
      return d;
    }
    return Infinity;
  }

  /**
   * Sounds the horn at whatever is holding this driver up that isn't the traffic itself (a person in the road, a
   * car a player left or stopped in the lane), once they've waited HONK_AFTER_TICKS, and at once at someone who
   * steps out right in front at speed. Never while pulled over for a siren, and never at a queue at the lights.
   */
  private horn(v: VehicleState, d: Driver, ahead: { gap: number; id: number }, gap: number): void {
    if (d.honk) d.honk--;
    if (d.honkWait) d.honkWait--;
    const person = ahead.gap < Infinity && ahead.id === 0;
    const holdUp = gap < STANDING_GAP + 4 && ahead.gap < Infinity && (person || !this.drivers.has(ahead.id));
    const startled = person && ahead.gap < STARTLE_GAP && v.speed > STARTLE_SPEED;
    if (!d.honkWait && !d.yielding && ((holdUp && d.stopped > HONK_AFTER_TICKS) || startled)) {
      d.honk = HONK_MIN_TICKS + this.rng.int(0, HONK_SPREAD_TICKS);
      d.honkWait = d.honk + HONK_WAIT_MIN_TICKS + this.rng.int(0, HONK_WAIT_SPREAD_TICKS);
    }
    v.horn = !!d.honk;
  }

  /**
   * Pulls out round a stopped car that isn't traffic (a parked car, a wreck, a player's car left in
   * the road) when the oncoming lane is clear, and back in once past it. Returns the gap to use.
   */
  private overtake(v: VehicleState, d: Driver, lane: Lane, turn: TurnPath | null, ahead: { gap: number; id: number }): number {
    const turning = !!turn;
    const toStop = turning ? 0 : lane.length - d.s;
    const along = (o: VehicleState) => (o.x - v.x) * -Math.sin(v.yaw) + (o.z - v.z) * -Math.cos(v.yaw);
    // Room to get round before the next stop line, or going straight through a junction with the
    // car parked just beyond it (waiting there would block the junction for good).
    // After waiting a while, go round anyway: a car left by the stop line would jam the lane for good.
    const waited = d.stopped > WAIT_TO_PASS_TICKS;
    const room = turn ? turn.kind === 'straight' : toStop > 12 || waited;
    if (!d.passing && room && ahead.id && !this.drivers.has(ahead.id) && ahead.gap < 10) {
      const blocker = this.sim.vehicles.get(ahead.id);
      const lx = lane.dz * PASS_OFFSET;
      const lz = -lane.dx * PASS_OFFSET;
      if (blocker && Math.abs(blocker.speed) < 0.5 && this.ahead(v.x + lx, v.z + lz, v.yaw, v.id, false, ahead.id, PASS_CLEAR).gap === Infinity) {
        d.passing = ahead.id;
        d.committed = !turning && toStop <= 12;
      }
    }
    if (d.passing) {
      const blocker = this.sim.vehicles.get(d.passing);
      const past = !blocker || along(blocker) < -(CHEETAH.halfLength * 2 + 1.5);
      // Too close to the junction, or something coming the other way: wait behind it instead
      // (only while it's still ahead, so we never swing back into its side).
      const stillAhead = !!blocker && along(blocker) > CHEETAH.halfLength * 2;
      const headOn = ahead.id !== 0 && ahead.id !== d.passing && ahead.gap < 14;
      if (past || (stillAhead && ((toStop < 8 && !turning && !d.committed) || headOn))) d.passing = 0;
    }
    let want = d.passing ? PASS_OFFSET : d.dodge ? d.dodge : d.yielding > 0 && !turning ? -YIELD_SHIFT : 0;
    // Pull back in only where our own lane is free beside us.
    if (!d.passing && !d.dodge && !d.yielding && Math.abs(d.offset) > 0.01 && !this.laneFree(v, d.offset)) want = d.offset;
    // Sideways only by driving forward: a wheel-base of travel per lane-change slope, never at a standstill.
    const rate = Math.max(0, v.speed) * TICK_DT * MAX_LATERAL_SLOPE;
    const before = d.offset;
    d.offset += Math.max(-rate, Math.min(rate, want - d.offset));
    d.dOffset = d.offset - before;
    // Creep while pulling out, so the car doesn't nose into what it's passing, but keep rolling so it can steer clear.
    if (d.passing && d.offset < PASS_OFFSET * 0.7) return Math.min(ahead.gap, STANDING_GAP + 0.6);
    return ahead.gap;
  }

  /** A police car with its siren on, closing on this car within YIELD_RANGE, or right by it. */
  private sirenNear(v: VehicleState): boolean {
    const vx = -Math.sin(v.yaw) * v.speed;
    const vz = -Math.cos(v.yaw) * v.speed;
    for (const o of this.sirens) {
      // Gathered at the start of the tick: one the traffic has since cleared away is gone.
      if (!o.siren || o.id === v.id || o.wrecked || this.sim.vehicles.get(o.id) !== o) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d > YIELD_RANGE) continue;
      // A cruiser parked at a scene is passed like any stopped car, not waited for.
      if (Math.abs(o.speed) < 2) continue;
      if (d < YIELD_CLOSE) return true;
      // Closing: the gap is shrinking.
      const closing = -(dx * (-Math.sin(o.yaw) * o.speed - vx) + dz * (-Math.cos(o.yaw) * o.speed - vz)) / d;
      if (closing > 1) return true;
    }
    return false;
  }

  /** No other vehicle overlapping the spot in our lane that we'd move back into. */
  private laneFree(v: VehicleState, offset: number): boolean {
    const x = v.x + Math.cos(v.yaw) * offset;
    const z = v.z - Math.sin(v.yaw) * offset;
    for (const o of this.sim.vehicles.values()) if (o.id !== v.id && Math.hypot(o.x - x, o.z - z) < CHEETAH.halfLength * 2 + 0.6) return false;
    return true;
  }

  /** A car coming the other way within reach of the junction ahead (in the oncoming lane, not yet past us). */
  private oncoming(v: VehicleState): boolean {
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    for (const o of this.sim.vehicles.values()) {
      if (o.id === v.id || o.speed < 1 || Math.cos(o.yaw - v.yaw) > -0.9) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const along = dx * fx + dz * fz;
      const left = -(dx * -fz + dz * fx);
      if (along > 0 && along < 34 && left > 2 && left < 8) return true;
    }
    return false;
  }

  /** The heading added for the way the car is moving sideways this tick (a lane change turns it, then it straightens). */
  private easeTilt(d: Driver, step: number): number {
    const want = step > 1e-4 ? Math.atan2(d.dOffset, step) : 0;
    const max = TILT_RATE * TICK_DT;
    d.tilt += Math.max(-max, Math.min(max, want - d.tilt));
    d.dOffset = 0;
    return d.tilt;
  }

  /**
   * Moves a car `step` metres along its lane or turn, unless that would push it into another car: then it holds
   * where it is, stopped. Traffic is placed on its lanes rather than simulated, so this is what keeps two AI cars
   * (or an AI car and a parked one) from driving into each other at a junction, in a queue or pulling out to pass.
   * A car already touching another may still move, as long as it doesn't press further in.
   */
  private advance(v: VehicleState, d: Driver, step: number): void {
    const bx = v.x;
    const bz = v.z;
    const byaw = v.yaw;
    // What place() changes, to put back if the move is refused.
    const { s, lane, turn, next, tilt, offset, uturn } = d;
    this.blocked.delete(v.id);
    this.place(v, d, step);
    if (!this.sim.vehicles.has(v.id)) return;
    // Standing still (a queue, a red light) can't press into anything.
    if (Math.abs(v.x - bx) < 1e-6 && Math.abs(v.z - bz) < 1e-6 && Math.abs(v.yaw - byaw) < 1e-6) return;
    const vs = landShape(v);
    const reach = vs.halfLength + ARMORED_TRUCK_SHAPE.halfLength + 0.5;
    for (const o of this.cars) {
      if (o.id === v.id || Math.abs(o.x - v.x) > reach || Math.abs(o.z - v.z) > reach) continue;
      const os = landShape(o);
      const now = carOverlap(v.x, v.z, v.yaw, o.x, o.z, o.yaw, vs, os);
      if (now <= OVERLAP_SLOP) continue;
      const then = carOverlap(bx, bz, byaw, o.x, o.z, o.yaw, vs, os);
      if (now <= then + 1e-6) continue;
      d.s = s;
      d.lane = lane;
      d.turn = turn;
      d.next = next;
      d.tilt = tilt;
      d.offset = offset;
      d.uturn = uturn;
      d.dOffset = 0;
      this.blocked.set(v.id, o.id);
      v.x = bx;
      v.z = bz;
      v.yaw = byaw;
      v.speed = 0;
      this.sim.physics.placeBox(v.id, v.x, v.z, v.yaw);
      return;
    }
  }

  /** Moves a car `step` metres along its lane or turn, handing over to the next piece at the end. */
  private place(v: VehicleState, d: Driver, step: number): void {
    d.s += step;
    const u = d.uturn;
    if (u) {
      if (d.s < u.length) {
        uturnPose(u, Math.max(0, d.s) / u.length, this.pose);
        v.x = this.pose.x;
        v.z = this.pose.z;
        v.yaw = this.pose.yaw;
        this.settle(v);
        return;
      }
      // Round: on along the lane the other way.
      d.s = u.s + (d.s - u.length);
      d.lane = u.to;
      d.turn = -1;
      d.uturn = undefined;
      d.offset = 0;
      d.tilt = 0;
      d.rerouted = undefined;
      d.next = this.pickTurn(this.lanes[u.to]!, d.goal, this.turnRng(d));
    }
    for (let guard = 0; guard < 3; guard++) {
      const lane = this.lanes[d.lane]!;
      if (d.turn < 0) {
        if (d.s < lane.length) break;
        if (d.next < 0) {
          // Off the edge of the map: gone (a new car will enter elsewhere).
          this.remove(v.id);
          return;
        }
        d.s -= lane.length;
        d.turn = d.next;
        continue;
      }
      const turn = lane.turns[d.turn]!;
      if (d.s < turn.length) break;
      d.s -= turn.length;
      d.lane = turn.to;
      d.turn = -1;
      d.next = this.pickTurn(this.lanes[d.lane]!, d.goal, this.turnRng(d));
    }
    const lane = this.lanes[d.lane]!;
    if (d.turn >= 0) {
      const pose = turnPose(lane.turns[d.turn]!, d.s);
      // A pass that ran into the junction eases back in through the turn; left of yaw is (-cos, sin).
      v.x = pose.x - Math.cos(pose.yaw) * d.offset;
      v.z = pose.z + Math.sin(pose.yaw) * d.offset;
      v.yaw = pose.yaw + this.easeTilt(d, step);
    } else {
      // The lane's left is (dz, -dx) in this frame.
      v.x = lane.ax + lane.dx * d.s + lane.dz * d.offset;
      v.z = lane.az + lane.dz * d.s - lane.dx * d.offset;
      v.yaw = lane.yaw + this.easeTilt(d, step);
    }
    this.settle(v);
  }

  /** Sets a placed car on the road and its collision box where it now is. */
  private settle(v: VehicleState): void {
    v.lateral = 0;
    v.spin = 0;
    v.steer = 0;
    const ground = this.sim.physics.roadAt(v.x, v.z, v.y);
    this.sim.physics.placeBox(v.id, v.x, v.z, v.yaw, ground);
    v.y = Math.fround(ground);
  }

  /**
   * The nearest thing in a car-wide corridor ahead of a pose: its bumper-to-bumper gap and vehicle
   * id (0 for a person), or Infinity. `skip` leaves out one vehicle (the one being passed).
   */
  /** Buckets this tick's `people` by cell (peopleHead). */
  private gridPeople(): void {
    const people = this.people;
    const n = people.length >> 1;
    if (this.peopleNext.length < n) this.peopleNext = new Int32Array(n * 2);
    const head = this.peopleHead;
    const next = this.peopleNext;
    head.fill(-1);
    for (let i = 0; i < n; i++) {
      const b = peopleBucket(Math.floor(people[i * 2]! / PEOPLE_CELL), Math.floor(people[i * 2 + 1]! / PEOPLE_CELL));
      next[i] = head[b]!;
      head[b] = i;
    }
  }

  /** A fresh mark for peopleSeen (ahead's buckets looked through), clearing the marks when they run out. */
  private nextStamp(): number {
    let stamp = ++this.peopleStamp;
    if (stamp > 0xffff_fff0) {
      this.peopleSeen.fill(0);
      stamp = this.peopleStamp = 1;
    }
    return stamp;
  }

  /** Buckets the vehicles by cell where they stand now (carList, carHead, carNext). */
  private gridCars(): void {
    const list = this.carList;
    list.length = 0;
    for (const o of this.sim.vehicles.values()) list.push(o);
    if (this.carNext.length < list.length) this.carNext = new Int32Array(list.length * 2);
    const head = this.carHead;
    const next = this.carNext;
    head.fill(-1);
    // Last to first, so each bucket's list runs in map order.
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i]!;
      const b = peopleBucket(Math.floor(o.x / CAR_CELL), Math.floor(o.z / CAR_CELL));
      next[i] = head[b]!;
      head[b] = i;
    }
    this.carGridSize = this.sim.vehicles.size;
  }

  private ahead(x: number, z: number, yaw: number, self: number, ignoreTraffic: boolean, skip: number, reach?: number): { gap: number; id: number } {
    const v = this.sim.vehicles.get(self)!;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // The pickup and the cash truck are longer than the Cheetah box every other car shares.
    const own = landShape(v).halfLength;
    const range = reach ?? 6 + v.speed * 2.2 + CHEETAH.halfLength;
    let best = Infinity;
    let id = 0;
    // Anything further than this on either axis is out of the corridor (beyond its reach or wider than its side
    // limit), so it is passed over before the projections; a metre's margin keeps rounding from cutting anything.
    const carFar = range + ARMORED_TRUCK_SHAPE.halfLength + CHEETAH.halfWidth * 2 + 1.3;
    const carSide = CHEETAH.halfWidth * 2 + 0.3;
    // Only the grid cells the corridor's square can reach, with room for a car's drift since the grid was made. Of
    // equal gaps the first in the vehicles' map order wins (`first`), as it did when every vehicle was walked in turn.
    const vehicles = this.sim.vehicles;
    if (this.carGridSize !== vehicles.size) this.gridCars();
    const list = this.carList;
    const head = this.carHead;
    const nextCar = this.carNext;
    const seen = this.peopleSeen;
    let stamp = this.nextStamp();
    let first = -1;
    const near = carFar + CAR_DRIFT;
    const ax0 = Math.floor((x - near) / CAR_CELL);
    const ax1 = Math.floor((x + near) / CAR_CELL);
    const az0 = Math.floor((z - near) / CAR_CELL);
    const az1 = Math.floor((z + near) / CAR_CELL);
    for (let cx = ax0; cx <= ax1; cx++) {
      for (let cz = az0; cz <= az1; cz++) {
        const b = peopleBucket(cx, cz);
        if (seen[b] === stamp) continue;
        seen[b] = stamp;
        for (let k = head[b]!; k >= 0; k = nextCar[k]!) {
          const o = list[k]!;
          const dx = o.x - x;
          const dz = o.z - z;
          if (dx > carFar || dx < -carFar || dz > carFar || dz < -carFar) continue;
          // Aircraft in the sky are no obstacle on the road.
          if (o.id === self || o.id === skip || (ignoreTraffic && this.drivers.has(o.id)) || (isAircraft(o) && airborne(o))) continue;
          const along = dx * fx + dz * fz;
          if (along <= 0 || along > range + ARMORED_TRUCK_SHAPE.halfLength) continue;
          if (Math.abs(dx * -fz + dz * fx) > carSide) continue;
          const gap = along - own - landShape(o).halfLength;
          if ((gap < best || (gap === best && k < first)) && vehicles.get(o.id) === o) {
            best = gap;
            id = o.id;
            first = k;
          }
        }
      }
    }
    // People are 0.4 m long and 0.5 m wide.
    const people = this.people;
    const personFar = range + 0.4 + CHEETAH.halfWidth + 0.5 + 1.3;
    const personSide = CHEETAH.halfWidth + 0.5 + 0.3;
    // Only the cells the corridor's square can reach (a person's gap is all that counts, so the order seen is no matter).
    const cx0 = Math.floor((x - personFar) / PEOPLE_CELL);
    const cx1 = Math.floor((x + personFar) / PEOPLE_CELL);
    const cz0 = Math.floor((z - personFar) / PEOPLE_CELL);
    const cz1 = Math.floor((z + personFar) / PEOPLE_CELL);
    const pHead = this.peopleHead;
    const next = this.peopleNext;
    stamp = this.nextStamp();
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const b = peopleBucket(cx, cz);
        if (seen[b] === stamp) continue;
        seen[b] = stamp;
        for (let k = pHead[b]!; k >= 0; k = next[k]!) {
          const dx = people[k * 2]! - x;
          const dz = people[k * 2 + 1]! - z;
          if (dx > personFar || dx < -personFar || dz > personFar || dz < -personFar) continue;
          const along = dx * fx + dz * fz;
          if (along <= 0 || along > range + 0.4) continue;
          if (Math.abs(dx * -fz + dz * fx) > personSide) continue;
          const gap = along - own - 0.4;
          if (gap < best) {
            best = gap;
            id = 0;
          }
        }
      }
    }
    return { gap: best, id };
  }

  /** Clears traffic wrecks after the usual wreck time, and cars players took and left far behind. */
  private clearUp(tick: number): void {
    for (const v of [...this.sim.vehicles.values()]) {
      // (A vehicle with a home spot, Miami Beach Marina's boats for one, is put back there by the marina's return.)
      if (!this.isTraffic(v.id) || this.drivers.has(v.id) || this.owned.has(v.id) || this.isParked(v.id) || this.sim.spawns.has(v.id)) continue;
      const wreckedAt = this.wrecks.get(v.id);
      if (wreckedAt !== undefined) {
        if (tick - wreckedAt >= WRECK_RESPAWN_TICKS) this.remove(v.id);
        continue;
      }
      if (v.driver) {
        this.abandonedSince.delete(v.id);
        continue;
      }
      let near = false;
      for (const p of this.sim.players.values()) if (Math.hypot(p.x - v.x, p.z - v.z) < ABANDONED_CLEAR_RADIUS) near = true;
      if (near) {
        this.abandonedSince.set(v.id, tick);
        continue;
      }
      const since = this.abandonedSince.get(v.id) ?? tick;
      this.abandonedSince.set(v.id, since);
      if (tick - since >= ABANDONED_TICKS) this.remove(v.id);
    }
  }
}
