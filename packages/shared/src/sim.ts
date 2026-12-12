import { WindowHoles } from './window-holes';
import type { GlassMap } from './glass';
import { Buttons, MoveMode, RUN_SPEED, stepPlayer, type PlayerState } from './movement';
import { boatActive, boatExitPoint, boatSpec, createBoat, hullDistance, isBoat, isDestroyer, isSub, stepBoat, VehicleModel } from './boat';
import { isDestroyerGunner, stepMk45 } from './warship-guns';
import { hasAirport } from './world/airport';
import { AIRPORT_BUSES, AIRPORT_PARKED_CARS } from './world/airport-car-park';
import { COASTAL_GUN_ID_BASE, coastalGunnerAt, isCoastalGun, stepCoastalGun } from './coastal-guns';
import { batteryGuns } from './world/turtle-battery';
import { TURTLE_ROCKS } from './world/cays';
import { shipMount, stepMount } from './warship-mounts';
import { SUB_KEEL, SUB_TOP, subRise, subSubmerged } from './sub';
import { aircraftActive, aircraftDistance, aircraftExit, aircraftSpec, aircraftSubmerged, airborne, attitudeQuat, createAircraft, flyInput, isAircraft, NO_PILOT, stepAircraft } from './aircraft';
import { isJumping, stepJump, tryJump, vaultAhead } from './jump';
import { endLedge, onLedge, stepLedge, tryLadder, tryLedge } from './ledge';
import { canDeploy, deployChute, isChute } from './chute';
import { chargeScooter } from './scooter';
import { canIgnite, cutToFall, ignite, isJetting, refillJet, stepJet } from './jetpack';
import { checkFall, endThrow, HARD_LANDING, isFalling, startThrow, stepFall } from './fall';
import type { Ejection } from './eject';
import { foldWing, isWing, spreadWing, wantsWing, WING, WING_MIN_CLEARANCE } from './wingsuit';
import { lightJetWing, wantsJetWing } from './jet-wing';
import { sawgrassDrag } from './world/glades-bank';
import { cayScrubDrag } from './world/cay-scrub';
import { breathe, inWater, isSwimming, resetSwim, startSwimming, SWIM_REST_Y, stepClimb, stepSwim, stepVault, stick, tryVault, wadeIntoSwim, wadeSpeed, type Hull, type SwimWorld } from './swim';
import { nearestShore, onLandOrWall, SEA_BOUNDS, WATER_LEVEL } from './water';
import { tunnelDryAt } from './world/mudshark-tunnel';
import { poolSurfaceAt } from './pools';
import { onLand } from './world/block';
import { dockLadders } from './world/dock-ladders';
import { buildingLadders, type BuildingLadder } from './world/building-ladders';
import { snapPlayerToWire } from './net/codec';
import { KNOCKBACK_DECEL } from './combat';
import type { InputCommand } from './input';
import { Destruction, POLY_INDEX, type DestructibleBuilding, type LazyDistrict, type Mound } from './destruction';
import type { BlockoutColliders } from './world/miami/blockout-physics';
import type { PolySource } from './world/miami/poly-source';

import { PhysicsWorld, PLAYER_RADIUS, quatRotate } from './physics';
import { shaped, unset, type Fields } from './shape';
import { initialBridgeStates, leafAngle, type BridgeState } from './bridge';
import { TICK_DT } from './constants';
import { stepFuel } from './fuel';
import { isDiving, stepDive, tryDive } from './dive';
import { dismountRide, isRiding, mountRide, resetRide, rideInReach, stepRide, type Ride, type RideEvent } from './ride';
import { skateParkFloor } from './leisure/skate-park';
import { SHOWROOM_CARS, TURNTABLE, turnOnTable, turntableAt } from './casino/terrace';
import { supercarSpots } from './world/supercar-spots';
import { PALMA_QUAY } from './world/resort';
import { isTank } from './armor';
import { AIRPORT_BAGGAGE_TRUCKS } from './world/airport-ground-vehicles';
import { BAGGAGE_LOAD, isBaggageTruck } from './baggage-truck';
import { isLandModel } from './bus';
import { himarsElevation, isHimars, podUp, stepPod } from './himars';
import { stepTank } from './tank';
import type { SlamHandler } from './tumble';
import { BREAK_MOMENTUM, carSpec, carSubmerged, CHEETAH, createVehicle, exitPoint, landShape, stepVehicle, vehicleActive, type BumpHandler, type CrashHandler, type ImpactHandler, type KnockHandler, type VehicleHooks, type WallHandler, type VehicleState, VEHICLE_FIELDS } from './vehicle';
import { bailVelocity } from './bail';
import { JACK_EJECT_TICKS, JACK_SPOTS, JACK_TICKS, jackSpot } from './carjack';
import { WallField, wallBreak, type WallBreak } from './breakable-walls';
import { houseWalls, housesIn } from './estates/houses';
import { preferredSeat, seatCount, seatExit, seatKeys, seatPoint, seatWorld } from './seats';
import { DECK_BOX_TOP, deckExit, destroyerDeckField, destroyerStopped, fromHull, onDeck, STATION_REACH, toHull } from './warship-deck';
import { doorGun } from './door-guns';
import { bodyHeight, clearStance, stanceBusy, stepStance } from './stance';
import { knockPush, PROP_KINDS, PROP_MAX_LAUNCH, PROP_RESPAWN_VEHICLE_CLEAR, propColliders, PropField, type Knock, PropKind } from './props';
import type { BlockLayout, Pose } from './world/block';
import { shoveBoatFromWhales } from './whale-boats';
import { newWhalePose } from './whales';

/** The physics key of a toppled building's debris field (its own mound beside the footprint's). */
const fieldKey = (building: string): string => `${building}|field`;

/** Boats take ids from here (cars count up from 1, traffic from 100). */
export const BOAT_ID_BASE = 50;
/** Aircraft (the military base's) take ids from here. */
export const AIRCRAFT_ID_BASE = 80;
/**
 * Warships' ids (warship.ts): one per anchorage a room has, after the aircraft's and under the traffic's (100 up, which
 * the traffic clears away once abandoned).
 */
export const WARSHIP_ID_BASE = 96;
/** The pilot's keys: Space climbs, C descends, Q swings the jet's nozzle, R works its gear. */
const FLY_BUTTONS = { rise: Buttons.Rise, dive: Buttons.Dive, nozzle: Buttons.Switch, gear: Buttons.Reload } as const;

/**
 * A cut Miami polygon building's chunk colliders go into the physics this many a tick, over every building being
 * handed over (Simulation's hand-over, below `setMiamiPoly`). Measured: about 7 microseconds a collider here, so a
 * slice is under 2 ms, where a thousand-chunk tower's all at once was 4 to 10 ms in the tick of its first hit.
 */
export const POLY_COLLIDERS_A_TICK = 250;

/** Impact speed (m/s, into the wall) that breaks a wall panel. A parked-speed nudge doesn't. */
export const BREAK_SPEED = 6;
/** A tank breaks walls from this speed (m/s): it pushes through them at a crawl. */
export const TANK_BREAK_SPEED = 1.2;
/**
 * A vehicle that snaps trees (the tank) knocks over any knockable prop it presses into at this speed (m/s) or more:
 * any push at all, even its first tick of throttle from a standstill nose to the pole (about 0.1 m/s), puts a lamp
 * post, a signal or a palm over in front of 60 t of steel.
 */
export const TANK_KNOCK_SPEED = 0.01;
/** Share of its speed the tank keeps through a prop: next to its mass a pole or a palm is nothing. */
export const TANK_KNOCK_KEEP = 0.97;

/**
 * The push the tank gives a prop: a car's knock, but never too soft to put it down. A pole on a hinge (a lamp, a
 * signal, a meter, a palm) is driven over to its full lean at any speed, short of snapping off and flying (the tank
 * leans on it, it doesn't hit it); anything loose is shoved off at least at a jog.
 */
export function tankPush(kind: PropKind, cvx: number, cvz: number, nx: number, nz: number, into: number): { vx: number; vz: number } {
  const push = knockPush(kind, cvx, cvz, nx, nz, into);
  const hinge = PROP_KINDS[kind].hinge;
  // simulateBend leans a pole to min(maxLean, minLean + 0.1 per m/s of push).
  const floor = hinge ? Math.min((hinge.maxLean - hinge.minLean) / 0.1, hinge.snap - 0.05) : TANK_SHOVE;
  const s = Math.hypot(push.vx, push.vz);
  if (s >= floor) return push;
  // Along the push if it has one, else straight ahead of the tank.
  let [dx, dz] = s > 1e-6 ? [push.vx / s, push.vz / s] : [-nx, -nz];
  const n = Math.hypot(dx, dz) || 1;
  dx /= n;
  dz /= n;
  return { vx: Math.round(dx * floor * 100) / 100, vz: Math.round(dz * floor * 100) / 100 };
}
/** The least push (m/s) the tank gives a loose prop (a bin, a bench, a chair). */
const TANK_SHOVE = 3;

/** A land vehicle parked at a pose: a car, or the Humvee, tank, HIMARS, coastal gun or bus its pose names. */
/** The floor of the battery gun pit nearest (x, z) (world/turtle-battery.ts). */
function coastalGunFloor(x: number, z: number): number {
  let best = { d: Infinity, y: 0 };
  for (const g of batteryGuns()) {
    const d = Math.hypot(g.x - x, g.z - z);
    if (d < best.d) best = { d, y: g.y };
  }
  return best.y;
}

function createLand(id: number, pose: Pose & { model?: number }): VehicleState {
  const v = createVehicle(id, pose.x, pose.z, pose.yaw);
  if (pose.model && (isLandModel(pose) || isCoastalGun(pose))) v.model = pose.model;
  // A baggage truck comes loaded.
  if (isBaggageTruck(v)) v.bags = BAGGAGE_LOAD;
  if (isTank(v) || isHimars(v) || isCoastalGun(v)) {
    v.turret = 0;
    v.gun = 0;
  }
  return v;
}

const IDLE = { throttle: 0, steer: 0 } as const;
/** Below this with the stick let go, a walker has stopped (the exponential slow-down never quite reaches zero). */
const REST_SPEED = 0.05;

export interface SimPlayer extends PlayerState {
  /** Vehicle id they're in (at the wheel, or riding along), 0 on foot. */
  vehicle: number;
  /** Riding along in this passenger seat (seats.ts, 1 up). Left out at the wheel and on foot. */
  seat?: number;
  /** 0 while dead (the server owns damage and respawn). Missing means full health. */
  health?: number;
  /** Knocked down (server-owned, in the snapshot): alive but can't move, drive or fire until they get up. */
  down?: boolean;
  /**
   * Carjacking: the car whose driver they are pulling out, and ticks left. Above JACK_TICKS they are still walking
   * round to the driver's door (see JACK_APPROACH_TICKS); from JACK_TICKS down they are at it, pulling.
   */
  jack?: number;
  jackTicks?: number;
  /**
   * Flying a drone (drones.ts): its id. Its inputs steer the drone and the body stands still with the remote in its
   * hands. Server-owned; the pilot's client sets it from the snapshot's drones before replaying.
   */
  pilot?: number;
}

/** Every SimPlayer field, in one order: the simulation's players start from this so they share one shape (shape.ts). */
export const PLAYER_FIELDS: Fields<SimPlayer> = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, mode: undefined, air: undefined, surfacing: undefined, scuba: undefined, tank: undefined, scooter: undefined, battery: undefined, motor: undefined, move: undefined, side: undefined, push: undefined, ride: undefined, speed: undefined, steer: undefined, airborne: undefined, vy: undefined, fakie: undefined, grind: undefined, trick: undefined, trickTicks: undefined, takeoff: undefined, stance: undefined, stanceTicks: undefined, ledge: undefined, jetpack: undefined, jetFuel: undefined, jetCut: undefined, jetThrust: undefined, wingPitch: undefined, wingBank: undefined, vehicle: 0, seat: undefined, health: undefined, down: undefined, jack: undefined, jackTicks: undefined, pilot: undefined, wingThrottle: undefined, wingFuel: undefined };

/** Longest walk round to the driver's door (2 s) before the carjack is called off (blocked, or the car got away). */
export const JACK_APPROACH_TICKS = 60;
/** Walking pace round the car to its door, m/s (a brisk jog). */
const JACK_WALK = 3.5;
/** Close enough to the door to start pulling, m. */
const JACK_AT_DOOR = 0.2;
/** Mid-pull, the door moves away further than this (the car drove off) and the carjack is off. */
const JACK_SLIP = 2.5;
/** How far a body stays off the car's sides and bumpers while walking round it, m. */
const JACK_CLEAR = 0.4;

/** 0..1 through the pull at the door for a snapshot's carjack fields, or null when not pulling (none, or still walking up). */
export function jackPull(p: { jack?: number; jackTicks?: number }): number | null {
  if (!p.jack || p.jackTicks === undefined || p.jackTicks > JACK_TICKS) return null;
  return 1 - p.jackTicks / JACK_TICKS;
}

/**
 * Where someone walking round a car to its driver's door heads next: straight to the door from the driver's side,
 * via the near corner from in front or behind, and via the near end from the passenger side, so the path never
 * cuts through the body.
 */
export function jackWaypoint(v: VehicleState, x: number, z: number): { x: number; z: number } {
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const lx = (x - v.x) * rx + (z - v.z) * rz;
  const lz = (x - v.x) * fx + (z - v.z) * fz;
  const side = CHEETAH.halfWidth + CHEETAH.exitSide * 0.5;
  const end = CHEETAH.halfLength + JACK_CLEAR + 0.3;
  const toWorld = (ax: number, az: number) => ({ x: v.x + rx * ax + fx * az, z: v.z + rz * ax + fz * az });
  // Beside the driver's door: to where the thief stands to haul (clear of the door's swing).
  if (lx <= -(CHEETAH.halfWidth + JACK_CLEAR)) return jackSpot(v, JACK_SPOTS.haul);
  const s = lz < 0 ? -1 : 1;
  if (Math.abs(lz) >= CHEETAH.halfLength + JACK_CLEAR) return toWorld(-side, s * end);
  return toWorld(side, s * end);
}

export const isDead = (p: SimPlayer): boolean => p.health !== undefined && p.health <= 0;
export const isDown = (p: SimPlayer): boolean => p.down === true && !isDead(p);

/** Cell size for the loose seats' lookup (m), and how close a stepping player's body must come to knock one (m). */
const FOOT_CELL = 8;
const FOOT_REACH = 0.1;
const footCell = (x: number, z: number): number => Math.floor(x / FOOT_CELL) * 100003 + Math.floor(z / FOOT_CELL);

/**
 * The shared gameplay simulation: players on foot or driving, vehicles, and
 * collision. The server runs it authoritatively; the client runs a copy to
 * predict its own player (and the car it drives).
 */
export class Simulation {
  readonly physics: PhysicsWorld;
  readonly players = new Map<number, SimPlayer>();
  readonly vehicles = new Map<number, VehicleState>();
  /** Vehicles nobody can get into (the cash truck on its run). The client fills it from the truck's state, so prediction agrees. */
  readonly locked = new Set<number>();
  readonly destruction: Destruction;
  /** Server only: vehicle crash impacts, for damage. The client's prediction leaves it unset. */
  onCrash?: CrashHandler;
  /** Chunks fell: `fallen` is all of them, `broken` the ones hit directly (the rest lost their support), `by` who did it. */
  onChunksFallen?: (fallen: readonly number[], broken: readonly number[], by: number) => void;
  /** Server only: one car hitting another (traffic lets go of a car that's knocked hard). */
  onBump?: BumpHandler;
  /** Server only: a thrown car slamming into the ground on a corner (tumble.ts), for damage and dents. */
  onSlam?: SlamHandler;
  /** Skateboards and bicycles, by id. The server owns them; the client mirrors them to predict getting on. */
  readonly rides = new Map<number, Ride>();
  /** Server only: a rider's landings, grinds and bails, for the skate park's scoring and knockdowns. */
  onRide?: (id: number, event: RideEvent) => void;
  /** Server only: someone landed hard after a drop of `drop` metres (they're down; the server hurts them and holds them down). */
  onHardLanding?: (id: number, drop: number) => void;
  /** A wingsuit flight ended hard against the ground or a wall (wingsuit.ts) at `speed` m/s: the sim has them down. */
  onWingCrash?: (id: number, speed: number) => void;
  /** Server only: a driver bailed out of a car moving at `speed` m/s (they're down and sliding; the server hurts them and holds them down). */
  onBail?: (id: number, speed: number) => void;
  /** A carjacker has hauled the driver of `v` out of their seat and thrown them (shared carjack.ts JACK_EJECT): the server lets go of them here. */
  onJackEject?: (id: number, v: VehicleState) => void;
  /** Knockable props (sunbeds, umbrellas, lamp posts, the hoop and the net): which stand and which were knocked over. */
  readonly props: PropField;
  /** Breakable walls (the mansions' street walls): which panels stand and which a vehicle has smashed. */
  readonly walls: WallField;
  /** Told whenever a vehicle smashes wall panels (the server bumps the walls' state; the client throws the blocks early). */
  onWallBreak?: (ids: readonly number[], v: VehicleState, incoming: number) => void;
  /** The tick a knock is stamped with: the server's tick, or the client's estimate of it. */
  clock: () => number = () => 0;
  /** Scratch pose for the whale-boat shove (whale-boats.ts). */
  private readonly whaleScratch = newWhalePose();
  /** Told whenever a car knocks a prop over (the server bumps the props' state; the client starts the tumble early). */
  onKnock?: (id: number, knock: Knock, v: VehicleState | null, incoming: number) => void;
  /** What every driving step may touch: breakable walls, knockable props, crash reports and the other cars. */
  private hooks: VehicleHooks = {
    impact: (v, hit, incoming) => this.impact(v, hit, incoming),
    knock: (v, hit, vx, vz, incoming) => this.knock(v, hit, vx, vz, incoming),
    wall: (v, hit, vx, vz, incoming) => this.breakWall(v, hit, vx, vz, incoming),
    crash: (v, incoming, nx, nz, contact) => this.onCrash?.(v, incoming, nx, nz, contact),
    vehicle: (id) => this.vehicles.get(id),
    bump: (v, other, closing, nx, nz, contact) => this.onBump?.(v, other, closing, nx, nz, contact),
    slam: (v, speed, corner) => this.onSlam?.(v, speed, corner),
    propWall: (id) => PROP_KINDS[this.props.props[id]?.kind ?? PropKind.Lounger].wallHit ?? 1,
  };

  /**
   * Whether a vehicle drives through every knockable prop (palms, lamps, signals) at any speed (TANK_KNOCK_SPEED), knocking them flat instead of stopping at them.
   * The tank's CarSpec sets `snapsTrees`; a vehicle whose spec doesn't come from carSpec can be told here instead.
   */
  snapsTrees: (v: VehicleState) => boolean = (v) => carSpec(v).snapsTrees === true;

  /**
   * Each bridge's leaf cycle (bridge.ts), by index into physics.bridges: the server's controller moves it on, and
   * snapshots bring it to the client, which works out the leaves' angle at every tick it predicts.
   */
  readonly bridgeStates: BridgeState[];
  /** The tick the leaves stand at (setBridgeTick). */
  bridgeTick = 0;
  /** The leaves moved this tick: parked cars on them ride up or down with them. */
  private leavesMoving = false;

  /** Where each spawned vehicle belongs (wrecks go back there), and what it is. */
  readonly spawns = new Map<number, Pose & { model?: number; runway?: boolean }>();
  /** The ladders up buildings' walls (world/building-ladders.ts). */
  private buildingLadders: readonly BuildingLadder[] = [];
  /** What a swimmer meets: the seawalls (through physics) and the hulls of boats afloat. */
  private water: SwimWorld = {
    physics: undefined as unknown as PhysicsWorld,
    lands: [],
    ladders: [],
    hulls: () => this.hulls(),
  };

  /**
   * Whether real Miami's polygon buildings can be destroyed in this world (docs/miami/ARCHITECTURE.md §9): the room's
   * option on the server (the Hello carries it), the Hello's word on a client. False: setMiamiPoly does nothing, so
   * every Miami building stays the solid prism it is. A client's world is made before its room's Hello comes: it sets
   * this from the Hello, before it gives a source (and takes the source away first if the word turns to false).
   */
  miamiDestruction: boolean;

  /**
   * `deferIsles`: the client's prediction world builds far isles' ground on approach (PhysicsWorld). `miamiDestruction`
   * (default true): false switches Miami's polygon destruction off (setMiamiPoly does nothing).
   */
  constructor(readonly layout: BlockLayout, options: { deferIsles?: boolean; miamiDestruction?: boolean } = {}) {
    this.physics = new PhysicsWorld(layout, options);
    this.miamiDestruction = options.miamiDestruction ?? true;
    this.bridgeStates = initialBridgeStates(this.physics.bridges.length);
    this.destruction = new Destruction(layout);
    this.addBuildings(this.destruction.buildings);
    // A lazy district's collision comes with its table, whoever builds it (a player near, its first hit, the server's word).
    this.destruction.onWake = (buildings, district) => {
      this.addBuildings(buildings);
      this.onDistrictWake?.(buildings, district);
    };
    // A polygon building's too, a slice a tick: its own chunks in, then out of its tile's shared part (handOver).
    this.destruction.onPolyWake = (building, at) => {
      this.handOver(building, at);
      this.onPolyWake?.(building);
    };
    this.props = new PropField(layout);
    for (const p of this.props.props) {
      this.physics.addProp(p.id, propColliders(p));
      // Chairs and stools a person walking into goes over: bucketed into 8 m cells so each step looks only nearby.
      if (PROP_KINDS[p.kind].foot) {
        const box = propColliders(p)[0]!;
        this.footBoxes.set(p.id, box);
        const key = footCell(p.x, p.z);
        this.footGrid.set(key, [...(this.footGrid.get(key) ?? []), p.id]);
        // Every cell a step from a seat, so most steps (anyone outside a room with chairs) stop at one lookup.
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) this.footNear.add(footCell(p.x + i * FOOT_CELL, p.z + j * FOOT_CELL));
      }
    }
    this.walls = new WallField(houseWalls(housesIn(layout.buildings)));
    for (const p of this.walls.panels) this.physics.addWallPanel(p.id, p);
    this.water = { physics: this.physics, lands: layout.lands, ladders: dockLadders(layout.lands), hulls: () => this.hulls() };
    this.buildingLadders = buildingLadders(layout.lands);
  }

  /** The props people knock over on foot (PropKindSpec.foot): their collider boxes, and their ids by 8 m cell. */
  private readonly footBoxes = new Map<number, ReturnType<typeof propColliders>[number]>();
  private readonly footGrid = new Map<number, number[]>();
  private readonly footNear = new Set<number>();

  /**
   * Someone on foot walking into a loose chair or stool knocks it over: moving at least its `foot.minSpeed` towards it
   * and about to touch it, they push it off at `launch` times their speed, and walk on through where it stood. Called
   * with the step they're about to take, before it's resolved against the world.
   */
  private footKnock(p: PlayerState, dx: number, dz: number, dt: number): void {
    const speed = Math.hypot(dx, dz) / dt;
    if (speed < 0.5 || !this.footNear.has(footCell(p.x, p.z))) return;
    const [ux, uz] = [dx / (speed * dt), dz / (speed * dt)];
    const [ex, ez] = [p.x + dx, p.z + dz];
    const [cx, cz] = [Math.floor(p.x / FOOT_CELL), Math.floor(p.z / FOOT_CELL)];
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const id of this.footGrid.get(footCell(i * FOOT_CELL, j * FOOT_CELL)) ?? []) {
          if (!this.props.isStanding(id)) continue;
          const foot = PROP_KINDS[this.props.props[id]!.kind].foot!;
          if (speed < foot.minSpeed) continue;
          const b = this.footBoxes.get(id)!;
          // Feet over its top (a jump): no knock.
          if (p.y > b.y + b.hy - 0.15) continue;
          // The end of the step against its box, in the box's own frame.
          const [c, sn] = [Math.cos(b.yaw), Math.sin(b.yaw)];
          const [rx, rz] = [ex - b.x, ez - b.z];
          const [lx, lz] = [rx * c - rz * sn, rx * sn + rz * c];
          const [gx, gz] = [lx - Math.max(-b.hx, Math.min(b.hx, lx)), lz - Math.max(-b.hz, Math.min(b.hz, lz))];
          if (Math.hypot(gx, gz) > PLAYER_RADIUS + FOOT_REACH) continue;
          // Heading towards it, not sliding past.
          const away = Math.hypot(b.x - p.x, b.z - p.z) || 1;
          if (((b.x - p.x) * ux + (b.z - p.z) * uz) / away < 0.3) continue;
          const knock = { at: this.clock(), vx: Math.round(ux * speed * foot.launch * 100) / 100, vz: Math.round(uz * speed * foot.launch * 100) / 100 };
          if (this.props.knock(id, knock)) {
            this.physics.setPropStanding(id, false);
            this.onKnock?.(id, knock, null, speed);
          }
        }
      }
    }
  }

  private *hulls(): Iterable<Hull> {
    for (const v of this.vehicles.values()) {
      if (!isBoat(v) || v.wrecked) continue;
      const s = boatSpec(v);
      // A sub's keel goes down with it.
      yield { x: v.x, z: v.z, yaw: v.yaw, halfWidth: s.halfWidth, halfLength: s.halfLength, keel: isSub(v) ? s.keel + (v.y - WATER_LEVEL) : s.keel };
    }
  }

  /** A car hitting a wall fast enough breaks the panels around the impact (and whatever they held up). */
  private impact: ImpactHandler = (v, hit, incoming) => {
    // A tank rolls through walls at a walking pace.
    if (isTank(v) ? incoming < TANK_BREAK_SPEED : incoming < BREAK_SPEED || incoming * carSpec(v).mass < BREAK_MOMENTUM) return false;
    const reach = landShape(v).halfLength * 0.9;
    const radius = 0.8 + incoming * 0.06;
    const cx = v.x - hit.nx * reach;
    const cz = v.z - hit.nz * reach;
    const near = this.destruction.near(cx, 0.9, cz, radius);
    // A car is through the hole in the tick it makes it: a polygon building still being handed over here (just cut by
    // this hit, or by a blast a tick or two ago) gets the rest of its colliders now and leaves its shared part.
    const opened = this.polyHandover.length > 0 && this.finishHandoverAt(cx, cz, radius);
    if (hit.chunk === undefined) {
      // A zone's building mesh (SweepHit.mesh): `near` has just cut the polygon building behind it, if it is one that
      // can be destroyed. Its wall pieces at the contact break; nothing there (a hero, destruction off) is a plain crash.
      // (Nothing standing at the contact of a building just taken out of its part: its wall is already down there.)
      if (!near.length) return opened;
      this.breakChunks(near, v.driver ?? 0);
      return true;
    }
    this.breakChunks([hit.chunk, ...near], v.driver ?? 0);
    return true;
  };

  /**
   * A car running into a sunbed knocks it flying (any real push does) and keeps most of its speed. A lamp post or the
   * hoop takes a proper hit to go over, and costs the car more of its speed; slower, it's a wall.
   */
  private knock: KnockHandler = (v, hit, vx, vz, incoming) => {
    const prop = this.props.props[hit.prop];
    if (!prop) return null;
    const spec = PROP_KINDS[prop.kind];
    const tank = this.snapsTrees(v);
    if (incoming < (tank ? Math.min(TANK_KNOCK_SPEED, spec.minSpeed) : spec.minSpeed)) return null;
    const push = tank ? tankPush(prop.kind, vx, vz, hit.nx, hit.nz, incoming) : knockPush(prop.kind, vx, vz, hit.nx, hit.nz, incoming);
    const knock = { at: this.clock(), vx: push.vx, vz: push.vz };
    if (this.props.knock(prop.id, knock)) {
      this.physics.setPropStanding(prop.id, false);
      this.onKnock?.(prop.id, knock, v, incoming);
    }
    return tank ? Math.max(spec.keep, TANK_KNOCK_KEEP) : spec.keep;
  };

  /**
   * A vehicle bringing enough momentum into a wall panel smashes it, with the panels beside it that its bumper spans,
   * and keeps some of its speed (breakable-walls.ts wallBreak). Below that the wall holds and it's an ordinary crash.
   */
  private breakWall: WallHandler = (v, hit, vx, vz, incoming) => {
    const field = this.walls;
    const panel = field.panels[hit.wall];
    if (!panel || !field.isStanding(panel.id)) return null;
    const run = field.runs[panel.run]!;
    const keep = wallBreak(run.strength, carSpec(v).mass, incoming, isTank(v));
    if (keep === null) return null;
    // The hole is the vehicle's front, across the run: its bumper's span along it, and a little more for a car hitting
    // at an angle, whose front corner goes in first.
    const shape = landShape(v);
    const [fx, fz] = [-Math.sin(v.yaw), -Math.cos(v.yaw)];
    const [rx, rz] = [Math.cos(v.yaw), -Math.sin(v.yaw)];
    const front = run.alongX ? v.x + fx * shape.halfLength : v.z + fz * shape.halfLength;
    const reach = shape.halfWidth * Math.abs(run.alongX ? rx : rz) + Math.min(shape.halfLength, 1) * Math.abs(run.alongX ? fx : fz);
    const ids = [panel.id, ...field.besides(panel.id, front, reach * 0.9)];
    // The blocks go on along the car's path at most of its speed, on the wire's centimetre grid.
    const k = Math.min(1, 0.75 * (1 + keep) / 2);
    const hitAt: WallBreak = { at: this.clock(), vx: Math.round(vx * k * 100) / 100, vz: Math.round(vz * k * 100) / 100 };
    const broke: number[] = [];
    for (const id of ids) {
      if (!field.break(id, hitAt)) continue;
      this.physics.setWallStanding(id, false);
      broke.push(id);
    }
    if (broke.length) this.onWallBreak?.(broke, v, incoming);
    return keep;
  };

  /**
   * A blast at (x, y, z) of `power` (1 a rocket, more a tank shell) breaks the wall panels and piers within its reach
   * (WallField.inBlast). Server only: clients see it in the next walls state. Returns the panels it broke.
   */
  blastWalls(x: number, y: number, z: number, power: number): number[] {
    const broke: number[] = [];
    for (const { id, ...hit } of this.walls.inBlast(x, y, z, power, this.clock())) {
      if (!this.walls.break(id, hit)) continue;
      this.physics.setWallStanding(id, false);
      broke.push(id);
    }
    return broke;
  }

  /** Stands a broken wall panel again (the server's rebuild). */
  restoreWall(id: number): boolean {
    if (!this.walls.restore(id)) return false;
    this.physics.setWallStanding(id, true);
    return true;
  }

  /** Client: takes the server's walls state (see WallField.applyServer). Returns the panels that fell or stood up here. */
  applyWalls(broken: readonly ({ id: number } & WallBreak)[], now: number, grace: number): { down: number[]; up: number[] } {
    const changed = this.walls.applyServer(broken, now, grace);
    for (const id of changed.down) this.physics.setWallStanding(id, false);
    for (const id of changed.up) this.physics.setWallStanding(id, true);
    return changed;
  }

  /**
   * A blast at (x, z) throws over every standing prop within `radius`, away from the centre at up to `speed` m/s
   * (less further out). Returns the props it knocked.
   */
  blastProps(x: number, z: number, radius: number, speed: number): number[] {
    const thrown: number[] = [];
    for (const prop of this.props.props) {
      const dx = prop.x - x;
      const dz = prop.z - z;
      if (Math.abs(dx) > radius || Math.abs(dz) > radius || !this.props.isStanding(prop.id)) continue;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const k = Math.min(PROP_MAX_LAUNCH, Math.max(2, speed * (1 - d / radius))) / (d || 1);
      // On the wire's centimetre grid, like a car's knock.
      const knock = { at: this.clock(), vx: Math.round((d ? dx : 1) * k * 100) / 100, vz: Math.round(dz * k * 100) / 100 };
      if (this.props.knock(prop.id, knock)) {
        this.physics.setPropStanding(prop.id, false);
        thrown.push(prop.id);
      }
    }
    return thrown;
  }

  /** Stands a knocked prop up again (the server's respawn). */
  restoreProp(id: number): boolean {
    if (!this.props.restore(id)) return false;
    this.physics.setPropStanding(id, true);
    return true;
  }

  /** Stands up every knocked prop of `kind` that no vehicle is parked over (the hoop and the net before a point). */
  restoreKind(kind: PropKind): number[] {
    const up: number[] = [];
    for (const id of [...this.props.knocked.keys()]) {
      const p = this.props.props[id]!;
      if (p.kind !== kind) continue;
      let blocked = false;
      for (const v of this.vehicles.values()) if (Math.hypot(v.x - p.x, v.z - p.z) < PROP_RESPAWN_VEHICLE_CLEAR) blocked = true;
      if (!blocked && this.restoreProp(id)) up.push(id);
    }
    return up;
  }

  /** Client: takes the server's props state (see PropField.applyServer). Returns the props that fell or stood up here. */
  applyProps(knocked: readonly ({ id: number } & Knock)[], now: number, grace: number): { down: number[]; up: number[] } {
    const changed = this.props.applyServer(knocked, now, grace);
    for (const id of changed.down) this.physics.setPropStanding(id, false);
    for (const id of changed.up) this.physics.setPropStanding(id, true);
    return changed;
  }

  /** Adds destructible buildings' collision: their chunks, furniture, balconies and static boxes. */
  private addBuildings(buildings: readonly DestructibleBuilding[]): void {
    for (const b of buildings) {
      for (let i = 0; i < b.count; i++) this.physics.addChunk(this.destruction.chunk(b.first + i)!);
    }
    for (const b of buildings) {
      for (const f of b.fixtures) this.physics.addFixture(f);
      for (const f of b.balconies ?? []) this.physics.addFixture(f);
      for (const box of b.statics ?? []) this.physics.addStatic(box, b.district === undefined ? undefined : b.id);
    }
  }

  /** Told when a lazy district's table is built (whatever built it) and when it is freed: the client's views. */
  onDistrictWake: ((buildings: readonly DestructibleBuilding[], district: LazyDistrict) => void) | null = null;
  onDistrictFree: ((buildings: readonly DestructibleBuilding[], district: LazyDistrict) => void) | null = null;

  /** Builds a lazy district's chunk table and its collision (destruction.ts wake). Returns its buildings, or null if it was built. */
  wakeDistrict(name: string): DestructibleBuilding[] | null {
    return this.destruction.wake(name);
  }

  /**
   * Drops a lazy district's chunk table and every collider it had. It must stand whole (its damaged buildings
   * restored first: the server's rebuild, the client's Rebuild message). Returns whether it was freed.
   */
  freeDistrict(name: string): boolean {
    const buildings = this.destruction.free(name);
    if (!buildings) return false;
    for (const b of buildings) {
      const ids: number[] = [];
      for (let i = 0; i < b.count; i++) ids.push(b.first + i);
      this.physics.removeBuilding(b.id, ids, fieldKey(b.id));
    }
    this.onDistrictFree?.(buildings, this.destruction.district(name)!);
    return true;
  }

  /** The source and the collider parts of Miami's polygon buildings, while they are given (setMiamiPoly). */
  private miamiPoly: { source: PolySource; colliders: Pick<BlockoutColliders, 'exclude' | 'include'> } | null = null;
  /**
   * Told when a polygon building is cut into chunks (whatever cut it: a blast's `near`, a vehicle, the server's chunk
   * ids), after its collision is in and before anything of it breaks, and when it goes back to its prism (its rebuild,
   * a free, the source taken away): the client's views.
   */
  onPolyWake: ((building: DestructibleBuilding) => void) | null = null;
  onPolyFree: ((building: DestructibleBuilding) => void) | null = null;

  /**
   * Gives the simulation Miami's polygon buildings (the zone awake with the blockout loaded: `source` from
   * world/miami/poly-source.ts polySource, `colliders` the BlockoutColliders that fills this physics world), or with
   * null takes them away. Does nothing when `miamiDestruction` is off.
   *
   * Given: `Destruction.near`, `breakChunks`, `applyDestroyed` and vehicles' hard hits cut a building at its first hit
   * (its chunks' colliders go in a slice a tick, `stepPolyHandover`, and it stays in its shared part until the last);
   * chunk ids kept aside while there was no source (a client far from Miami) are applied now, their buildings cut, and
   * returned as `applyDestroyed` returns them (the caller's views show them), landed topples' debris fields with them.
   *
   * Taken away: every cut building's collision goes and it is put back in its shared part (`colliders.include`, which
   * makes nothing when the zone is already freed or the building's tile isn't loaded), `onPolyFree` told. What was down is kept aside in `Destruction` for
   * the next source. **A server calls `freeAllPoly()` first**, so everything stands and clients are told. Call this
   * before the colliders object is dropped: it is what empties its exclusion set.
   */
  setMiamiPoly(poly: { source: PolySource; colliders: Pick<BlockoutColliders, 'exclude' | 'include'> } | null): number[] {
    if (!this.miamiDestruction) return [];
    const old = this.miamiPoly;
    if (poly && old && poly.source === old.source && poly.colliders === old.colliders) return [];
    if (old) for (const b of this.destruction.polyBuilt()) this.dropPoly(b);
    this.destruction.setPolySource(null);
    this.miamiPoly = poly;
    if (!poly) return [];
    const fallen = this.destruction.setPolySource(poly.source);
    this.chunksFell(fallen);
    for (const [index, t] of this.destruction.topples) {
      const b = index >= POLY_INDEX && t.landed ? this.destruction.building(index) : undefined;
      if (b) this.physics.setMound(fieldKey(b.id), this.destruction.field(b));
    }
    return fallen;
  }

  /** Whether Miami's polygon buildings are given now (setMiamiPoly). */
  get miamiPolyOn(): boolean {
    return this.miamiPoly !== null;
  }

  /**
   * The hand-over of a cut polygon building from its tile's shared collider part to its own chunks' colliders.
   *
   * A big building is a thousand chunks, and making their colliders in the tick of its first hit cost 4 to 10 ms here
   * (three times that on the production box). So they go in POLY_COLLIDERS_A_TICK a tick over every building being
   * handed over (oldest first; a building's own nearest the hit that cut it first), the first slice in the tick of the
   * hit itself: a building of up to 250 chunks (the median is 120) is handed over at once, as before. **Until its last
   * chunk is in, the building stays in its shared part**: it is still its whole solid prism, so nothing is walk-through
   * at any tick, and a hole blown in it opens only when the hand-over ends (at most `ceil(chunks / 250) - 1` ticks
   * late: four ticks, 133 ms, for the biggest). Meanwhile the chunk colliders already in lie inside the prism or on
   * its faces, solid twice over there, which no query here can tell from solid once (a ray or a sweep meets the prism
   * or a chunk at the same wall face; the chunk a ray names, if any, is one standing). A chunk that falls before its
   * turn gets no collider (only its rubble). When the last is in, the part is made again without the building, and
   * from then on its collision is its standing chunks alone (test: poly-handover.test.ts). One exception to the pace:
   * a vehicle's hard hit ends the hand-over of the building it hits in that tick (`finishHandoverAt`), because the car
   * goes through the hole it makes in the same tick and would meet the prism in the next.
   *
   * The shared parts follow per-tile residency (world/miami/residency.ts, BlockoutColliders): a building cut in a tile
   * that isn't loaded has no prism behind it, and one whose tile is freed half way loses it. Either way the hand-over
   * goes on at the same pace and ends by excluding the building, which makes no part of a tile that is out; the tile
   * comes back without it. Its chunk colliders are never a tile's to free.
   *
   * The pace is the simulation's clock (`clock`, the room's tick on the server and the server's tick as a client
   * reckons it): each of its ticks allows POLY_COLLIDERS_A_TICK colliders. `stepPolyHandover()` and `applyInput` both
   * move it on, and neither twice in a tick (the server's Miami zone calls the first once a tick, so the hand-over
   * doesn't wait for anyone's input; a client's prediction has the second).
   */
  private polyHandover: { building: DestructibleBuilding; ids: number[]; next: number }[] = [];
  /** Chunk ids of the buildings being handed over whose collider isn't in yet. */
  private polyWaiting = new Set<number>();
  /** The clock's tick the hand-over's budget was last set in, and what is left of it. */
  private polyTick = NaN;
  private polyBudget = 0;

  /** Chunk colliders still to go in for the buildings being handed over (0: every cut building is its chunks alone). */
  get polyPending(): number {
    return this.polyWaiting.size;
  }

  /** How many cut polygon buildings are still being handed over (0: none is its prism any more). */
  get polyHandovers(): number {
    return this.polyHandover.length;
  }

  /** Whether a cut polygon building is still being handed over (its prism is still in its shared part). */
  polyHandingOver(index: number): boolean {
    return this.polyHandover.some((h) => h.building.index === index);
  }

  /** Starts a cut polygon building's hand-over: its chunks queued nearest `at` first, and this tick's share made now. */
  private handOver(building: DestructibleBuilding, at?: { x: number; y: number; z: number }): void {
    const ids: number[] = [];
    for (let i = 0; i < building.count; i++) ids.push(building.first + i);
    if (at) {
      const d = this.destruction;
      const far = new Float64Array(building.count);
      for (let i = 0; i < building.count; i++) {
        const c = d.chunk(building.first + i)!;
        far[i] = (c.x - at.x) ** 2 + (c.y - at.y) ** 2 + (c.z - at.z) ** 2;
      }
      ids.sort((p, q) => far[p - building.first]! - far[q - building.first]! || p - q);
    }
    for (const id of ids) this.polyWaiting.add(id);
    this.polyHandover.push({ building, ids, next: 0 });
    this.pumpPoly();
  }

  /**
   * Moves the polygon buildings' hand-over on: what this tick of the clock still allows of its POLY_COLLIDERS_A_TICK
   * chunk colliders, and each building whose last is in leaves its shared part. Call once a tick while Miami's polygon
   * buildings are given (the server's Miami zone does); with nothing to do it costs a length check. `all` puts in
   * everything still waiting at once, whatever the clock says (tests, tools, the server's warm-up).
   */
  stepPolyHandover(all = false): void {
    if (this.polyHandover.length) this.pumpPoly(all);
  }

  /**
   * Puts in up to `count` more chunk colliders now, beyond what the clock allows (a client's prediction catching up on
   * old damage, `PolySession.catchUp`): in the same order as the hand-over's slices, nearest `polyFocus` first.
   */
  rushPolyHandover(count: number): void {
    if (!this.polyHandover.length) return;
    // This tick's own share first, so the rush doesn't eat it.
    this.pumpPoly();
    const left = this.polyBudget;
    this.polyBudget = count;
    this.pumpPoly();
    this.polyBudget = left;
  }

  /**
   * Where the hand-over goes first, or null (the server: oldest first). A client sets it to its own player, so the
   * building it stands at is the first whose prism leaves: what it predicts walking into is what the server has.
   */
  polyFocus: { x: number; z: number } | null = null;

  /** The building the hand-over goes on with: the oldest, or the one nearest polyFocus (its box in plan). */
  private nextHandover(): number {
    const focus = this.polyFocus;
    const bounds = this.miamiPoly?.source.bounds;
    if (!focus || !bounds || this.polyHandover.length < 2) return 0;
    let best = 0;
    let bestGap = Infinity;
    for (let k = 0; k < this.polyHandover.length; k++) {
      const at = this.polyHandover[k]!.building.poly!.b * 4;
      const gx = Math.max(0, bounds[at]! - focus.x, focus.x - bounds[at + 2]!);
      const gz = Math.max(0, bounds[at + 1]! - focus.z, focus.z - bounds[at + 3]!);
      const gap = gx * gx + gz * gz;
      if (gap < bestGap) {
        bestGap = gap;
        best = k;
      }
    }
    return best;
  }

  private pumpPoly(all = false): void {
    const now = this.clock();
    if (now !== this.polyTick) {
      this.polyTick = now;
      this.polyBudget = POLY_COLLIDERS_A_TICK;
    }
    if (all) this.polyBudget = Infinity;
    const d = this.destruction;
    while (this.polyHandover.length) {
      const k = this.nextHandover();
      const h = this.polyHandover[k]!;
      while (h.next < h.ids.length && this.polyBudget > 0) {
        const id = h.ids[h.next++]!;
        // (One that fell meanwhile has left the set: no collider.)
        if (!this.polyWaiting.delete(id)) continue;
        this.physics.addChunk(d.chunk(id)!);
        this.polyBudget--;
      }
      if (h.next < h.ids.length) return;
      // Its last chunk is in: out of its shared part (made again without it), and its collision is its chunks alone.
      this.polyHandover.splice(k, 1);
      this.miamiPoly?.colliders.exclude(this.physics, h.building.poly!.b);
    }
    if (all) this.polyBudget = 0;
  }

  /**
   * Ends the hand-over of every building within `reach` of (x, z) (its box in plan) at once, whatever the tick's
   * budget: a vehicle's hit, which must find the hole it makes open this tick. Returns whether any was ended.
   */
  private finishHandoverAt(x: number, z: number, reach: number): boolean {
    const bounds = this.miamiPoly?.source.bounds;
    if (!bounds) return false;
    let any = false;
    for (let k = this.polyHandover.length - 1; k >= 0; k--) {
      const h = this.polyHandover[k]!;
      const at = h.building.poly!.b * 4;
      if (x < bounds[at]! - reach || z < bounds[at + 1]! - reach || x > bounds[at + 2]! + reach || z > bounds[at + 3]! + reach) continue;
      for (; h.next < h.ids.length; h.next++) {
        const id = h.ids[h.next]!;
        if (this.polyWaiting.delete(id)) this.physics.addChunk(this.destruction.chunk(id)!);
      }
      this.polyHandover.splice(k, 1);
      this.miamiPoly!.colliders.exclude(this.physics, h.building.poly!.b);
      any = true;
    }
    return any;
  }

  /** A cut polygon building's collision out (chunks, rubble, mound, field), its prism back in its shared part, the views told. */
  private dropPoly(b: DestructibleBuilding): void {
    const ids: number[] = [];
    for (let i = 0; i < b.count; i++) ids.push(b.first + i);
    // Mid hand-over: what was still to come is forgotten (it never left its shared part).
    const k = this.polyHandover.findIndex((h) => h.building.index === b.index);
    if (k >= 0) {
      this.polyHandover.splice(k, 1);
      for (const id of ids) this.polyWaiting.delete(id);
    }
    this.physics.removeBuilding(b.id, ids, fieldKey(b.id));
    this.miamiPoly?.colliders.include(this.physics, b.poly!.b);
    this.onPolyFree?.(b);
  }

  /**
   * Frees a polygon building (by building index) that stands whole with no topple: its table and chunk colliders go
   * and it is its prism in the shared part again (`onPolyFree`). False if it isn't cut, or is damaged (restoreBuilding
   * stands it up and frees it). For the zone's sweep over `destruction.polyBuilt()`: a building a blast reached but
   * didn't break.
   */
  freePolyBuilding(index: number): boolean {
    const b = this.destruction.freePoly(index);
    if (!b) return false;
    this.dropPoly(b);
    return true;
  }

  /**
   * Stands up and frees every cut polygon building (the zone going to sleep). `restored`: the indices of the ones that
   * were damaged or toppled, in the order they were cut, for a Rebuild message; `remap` moves a cursor into the old
   * destruction order to its place in the new one (every restore's remap, one after the other). Free the physics zone
   * first (`physics.freeZone`) and no shared part is made again for nothing.
   */
  freeAllPoly(): { restored: number[]; remap: (cursor: number) => number } {
    const restored: number[] = [];
    const remaps: ((cursor: number) => number)[] = [];
    for (const b of this.destruction.polyBuilt()) {
      const toppled = this.destruction.topples.has(b.index);
      const r = this.restoreBuilding(b.index);
      if (r.ids.length || toppled) restored.push(b.index);
      if (r.ids.length) remaps.push(r.remap);
    }
    return { restored, remap: (cursor) => remaps.reduce((c, f) => f(c), cursor) };
  }

  /**
   * Breaks chunks (with collapse) and removes their collision. Returns every chunk that fell. `by` is the player who
   * did it (0 for nobody), for the crush damage and the police (onChunksFallen).
   */
  breakChunks(ids: readonly number[], by = 0): number[] {
    const fallen = this.destruction.destroy(ids);
    this.chunksFell(fallen);
    if (fallen.length) this.onChunksFallen?.(fallen, ids, by);
    return fallen;
  }

  /**
   * Takes fallen chunks out of the physics and sets their buildings' collapse mounds (destruction.ts moundOf). A
   * piece that lands inside a mound's base leaves no rubble slab of its own: the mound covers it.
   */
  private chunksFell(fallen: readonly number[]): void {
    const mounds = new Map<number, Mound | null>();
    for (const id of fallen) {
      const b = this.destruction.buildingOf(id);
      let m = mounds.get(b.index);
      if (m === undefined) mounds.set(b.index, (m = this.destruction.mound(b)));
      const buried = !!m && this.destruction.inMound(id, m);
      const rubble = !buried && !this.destruction.toppled(id);
      // A polygon building's chunk whose collider wasn't in yet (its hand-over): made only if it leaves rubble, which is cut from it.
      if (this.polyWaiting.delete(id) && rubble) this.physics.addChunk(this.destruction.chunk(id)!);
      // A toppled block's pieces land in its field, not where they stood.
      this.physics.removeChunk(id, rubble);
    }
    for (const [index, m] of mounds) this.physics.setMound(this.destruction.building(index)!.id, m);
  }

  /**
   * Stands a destructible building up again (its rebuild): its chunks and furniture come back and its rubble goes.
   * `remap` moves a cursor into the old destruction order to the same place in the new one.
   *
   * A Miami polygon building is stood up and then freed, on the server and the client alike: its table and its chunks'
   * collision go, it is its prism in its tile's shared part again, and `onPolyFree` is told (`freed`). After this
   * `destruction.building(index)` is undefined for it: `building` is the record it had (its id, its frame). One that
   * isn't cut here (a client far from Miami) only forgets what was kept aside for it.
   */
  restoreBuilding(index: number): { ids: number[]; remap: (cursor: number) => number; building?: DestructibleBuilding; freed?: boolean } {
    const restored = this.destruction.restore(index);
    const b = this.destruction.building(index);
    if (b?.poly) return { ...restored, building: b, freed: this.freePolyBuilding(index) };
    if (!b || restored.ids.length === 0) return restored;
    this.physics.clearRubble(b.id);
    this.physics.setMound(b.id, null);
    this.physics.setMound(fieldKey(b.id), null);
    for (const id of restored.ids) this.physics.addChunk(this.destruction.chunk(id)!);
    return restored;
  }

  /** Shot-out windows cut through the walk-ins' wall panels (window-holes.ts); set once glass is tracked (useGlass). */
  private windows: WindowHoles | null = null;

  /** Starts cutting gone windows out of the wall panels' collision, from the room's (or the client's) glass map. */
  useGlass(map: GlassMap): void {
    this.windows = new WindowHoles(map, this.destruction.chunks);
  }

  /** A pane's glass went (or came back): its wall panels are recut so a person climbs through the hole. Returns how many. */
  setPaneGone(id: number, gone: boolean): number {
    if (!this.windows) return 0;
    const changed = this.windows.set(id, gone);
    for (const c of changed) this.physics.setChunkHoles(c, this.windows.holesIn(c));
    return changed.length;
  }

  /** Whether any shot-out window of a building has been cut through its walls. */
  windowOpenIn(building: string): boolean {
    return this.windows?.openIn(building) ?? false;
  }

  /**
   * A toppled building's block has landed: its debris field (destruction.ts field) blocks cars from now on. Returns
   * whether it changed anything.
   */
  landTopple(index: number): boolean {
    if (!this.destruction.landTopple(index)) return false;
    const b = this.destruction.building(index)!;
    this.physics.setMound(fieldKey(b.id), this.destruction.field(b));
    return true;
  }

  /** Applies chunk losses the server already resolved. Returns the ones that were still standing here. */
  applyDestroyed(ids: readonly number[]): number[] {
    const fallen = this.destruction.apply(ids);
    this.chunksFell(fallen);
    return fallen;
  }

  spawnVehicles(): void {
    this.layout.vehicles.forEach((pose, i) => {
      this.spawns.set(i + 1, pose);
      this.setVehicle(createLand(i + 1, pose));
    });
    (this.layout.boats ?? []).forEach((pose, i) => {
      const id = BOAT_ID_BASE + i;
      const boat = createBoat(id, pose.x, pose.z, pose.yaw, pose.model);
      this.spawns.set(id, { ...pose, model: boat.model ?? 0 });
      this.setVehicle(boat);
    });
    (this.layout.aircraft ?? []).forEach((pose, i) => {
      const id = AIRCRAFT_ID_BASE + i;
      this.spawns.set(id, { ...pose, model: pose.model ?? 0 });
      this.setVehicle(createAircraft(id, pose.x, pose.z, pose.yaw, pose.model ?? 0, this.physics.carGround(pose.x, pose.z).y, pose.runway));
    });
    // The airport car park's cars, where the layout has the airport (ids of their own: world/airport-car-park.ts).
    if (hasAirport(this.layout)) {
      for (const c of AIRPORT_PARKED_CARS) {
        const pose = { x: c.x, z: c.z, yaw: c.yaw };
        this.spawns.set(c.id, pose);
        this.setVehicle(createLand(c.id, pose));
      }
      for (const b of [...AIRPORT_BUSES, ...AIRPORT_BAGGAGE_TRUCKS]) {
        const pose = { x: b.x, z: b.z, yaw: b.yaw, model: b.model };
        this.spawns.set(b.id, pose);
        this.setVehicle(createLand(b.id, pose));
      }
    }
    // A supercar by each place link's start (world/supercar-spots.ts), free to take and back when abandoned (server/supercar-spots).
    for (const c of supercarSpots(this.layout)) {
      this.spawns.set(c.id, { x: c.x, z: c.z, yaw: c.yaw });
      this.setVehicle(createVehicle(c.id, c.x, c.z, c.yaw));
    }
    // The casino terrace's turntable supercars, where the layout has the resort quay.
    if (this.layout.lands.some((l) => l.name === PALMA_QUAY.name)) {
      for (const c of SHOWROOM_CARS) {
        this.spawns.set(c.id, { x: c.x, z: c.z, yaw: c.yaw });
        this.setVehicle(createVehicle(c.id, c.x, c.z, c.yaw));
      }
    }
  }

  /**
   * The room's warships (warship.ts), one at each anchorage given: free to take, back at their anchorage when abandoned
   * (the marina's return) and a fresh one there after a sinking (the wreck respawn). Ids WARSHIP_ID_BASE on.
   */
  spawnWarships(anchorages: readonly Pose[]): void {
    anchorages.forEach((pose, i) => {
      const id = WARSHIP_ID_BASE + i;
      this.spawns.set(id, { ...pose, model: VehicleModel.Destroyer });
      this.setVehicle(createBoat(id, pose.x, pose.z, pose.yaw, VehicleModel.Destroyer));
    });
  }

  /**
   * Turtle Rocks battery's guns (coastal-guns.ts), one in each gun pit, where the layout has the key: manned like a
   * vehicle, they never move. Ids COASTAL_GUN_ID_BASE on.
   */
  spawnCoastalGuns(): void {
    if (!this.layout.lands.some((l) => l.name === TURTLE_ROCKS.name)) return;
    batteryGuns().forEach((g, i) => {
      const id = COASTAL_GUN_ID_BASE + i;
      this.spawns.set(id, { x: g.x, z: g.z, yaw: g.yaw, model: VehicleModel.CoastalGun });
      this.setVehicle(createLand(id, { x: g.x, z: g.z, yaw: g.yaw, model: VehicleModel.CoastalGun }));
    });
  }

  /** One more car parked at `pose`, after the layout's (it respawns there like theirs). Returns its id. */
  parkVehicle(pose: Pose & { model?: number }): number {
    let id = 1;
    while (this.spawns.has(id)) id++;
    if (id >= BOAT_ID_BASE) throw new Error('no car ids left');
    this.spawns.set(id, pose);
    // A hull afloat where a model says boat (an e2e server's CAR_AT=x,z,yaw,2 parks a jet ski), else on its wheels.
    // An aircraft model (CAR_AT=x,z,yaw,7 an Apache) is a parked aircraft.
    this.setVehicle(pose.model && isBoat(pose) ? createBoat(id, pose.x, pose.z, pose.yaw, pose.model) : pose.model && isAircraft(pose) ? createAircraft(id, pose.x, pose.z, pose.yaw, pose.model) : createLand(id, pose));
    return id;
  }

  /** A fresh vehicle at its spawn (a wreck's replacement), or undefined for one that has none (traffic). */
  respawnVehicle(id: number): VehicleState | undefined {
    const at = this.spawns.get(id);
    if (!at) return undefined;
    if (at.model && isAircraft(at)) return createAircraft(id, at.x, at.z, at.yaw, at.model, this.physics.carGround(at.x, at.z).y, at.runway);
    return at.model && !isLandModel(at) && !isCoastalGun(at) ? createBoat(id, at.x, at.z, at.yaw, at.model) : createLand(id, at);
  }

  /** Adds or overwrites a vehicle (spawn, or a snapshot on the client). */
  setVehicle(v: VehicleState): void {
    const existing = this.vehicles.get(v.id);
    if (existing) {
      Object.assign(existing, v);
      // On the ground in this copy (the wire leaves vy out then).
      if (v.vy === undefined) unset(existing, 'vy');
    }
    else {
      this.vehicles.set(v.id, shaped(VEHICLE_FIELDS, v));
      if (isAircraft(v)) {
        const spec = aircraftSpec(v);
        this.physics.addBox(v.id, spec, v.x, v.z, v.yaw, spec.centre, spec.hull);
      } else if (isDestroyer(v)) {
        // The destroyer: her box is the hull under the water, and her walkable deck (warship-deck.ts) is all above it.
        const spec = boatSpec(v);
        const halfHeight = (DECK_BOX_TOP - (spec.keel - WATER_LEVEL)) / 2;
        this.physics.addBox(v.id, { ...spec, halfHeight }, v.x, v.z, v.yaw, spec.keel + halfHeight);
        this.physics.addDeck(v.id, destroyerDeckField());
      } else if (isBoat(v)) {
        const spec = boatSpec(v);
        this.physics.addBox(v.id, spec, v.x, v.z, v.yaw, spec.centre);
      } else if (isCoastalGun(v)) {
        // A battery gun: on its pit's floor (coastal-guns.ts), which the cars' ground doesn't know.
        this.physics.addBox(v.id, landShape(v), v.x, v.z, v.yaw);
        const gun = this.vehicles.get(v.id)!;
        gun.y = coastalGunFloor(v.x, v.z);
        this.physics.setBoxLevel(v.id, gun.y);
      } else {
        this.physics.addBox(v.id, landShape(v), v.x, v.z, v.yaw);
        // Spawned on a bridge or a beach: on its deck or the sand (on a viaduct, the road at the height it came with).
        const car = this.vehicles.get(v.id)!;
        car.y = Math.fround(this.physics.carGround(v.x, v.z, car.y).y);
        this.physics.setBoxLevel(v.id, car.y);
      }
    }
    if (isAircraft(v)) this.physics.placeBoxAt(v.id, v.x, v.y + aircraftSpec(v).centre, v.z, attitudeQuat(v.yaw, v.pitch, v.roll));
    else if (isDestroyer(v) && v.wrecked) this.poseWreck(this.vehicles.get(v.id)!);
    else this.physics.placeBox(v.id, v.x, v.z, v.yaw);
    // A wrecked boat is sinking: nothing bumps into it. The destroyer's hull is too big to pass through: solid as she
    // goes down and on the bottom.
    if (isBoat(v)) this.physics.setBoxEnabled(v.id, !v.wrecked || isDestroyer(v));
    if (isDestroyer(v)) this.physics.setSolidWreck(v.id, !!v.wrecked);
    this.syncFlat(this.vehicles.get(v.id)!);
  }

  /**
   * Puts `v` in place of a vehicle's whole state: a respawn at its spot. Unlike setVehicle (which only overwrites what
   * it's given, as a snapshot does), nothing the old one had is kept: not a ditched aircraft's sinking (which went on
   * sinking it into its pad, nose down and listing, and read as airborne so nobody could board it), its lean, a box
   * lift, damage or glass.
   */
  replaceVehicle(v: VehicleState): void {
    const existing = this.vehicles.get(v.id);
    if (!existing) {
      this.setVehicle(v);
      return;
    }
    Object.assign(existing, VEHICLE_FIELDS, v);
    this.physics.setBoxLift(v.id, 0);
    // On a bridge or a beach: on its deck or the sand, as when it first spawned.
    if (!isAircraft(existing) && !isBoat(existing) && !isCoastalGun(existing)) existing.y = Math.fround(this.physics.carGround(existing.x, existing.z, existing.y).y);
    this.setVehicle(existing);
  }

  /** A tank rolls over cars crushed flat (its box passes over theirs); call after `crushed` changes. */
  syncFlat(v: VehicleState): void {
    this.physics.setBoxRoller(v.id, isTank(v));
    this.physics.setBoxFlat(v.id, !!v.crushed);
  }

  /** Removes a vehicle (traffic leaving the map, a cleared wreck). Its driver, if any, is put out first. */
  /** Server only: one driving step for a car or boat an AI controls (police cruisers and patrol boats), with the same physics and contacts as a player's. */
  driveAI(v: VehicleState, input: { throttle: number; steer: number; handbrake?: boolean }, dt: number): void {
    if (isBoat(v)) stepBoat(v, { throttle: input.throttle, steer: input.steer }, dt, this.physics, this.hooks);
    else if (isTank(v)) stepTank(v, { throttle: input.throttle, steer: input.steer }, dt, this.physics, this.hooks);
    else stepVehicle(v, { throttle: input.throttle, steer: input.steer, handbrake: !!input.handbrake }, dt, this.physics, this.hooks);
  }

  removeVehicle(id: number): void {
    const v = this.vehicles.get(id);
    if (!v) return;
    if (v.driver) this.exitVehicle(v.driver);
    for (const pid of this.passengers(id)) this.exitVehicle(pid);
    this.vehicles.delete(id);
    this.physics.removeBox(id);
  }

  /** Adds or overwrites a player (join, or a snapshot on the client). */
  setPlayer(id: number, state: SimPlayer): void {
    const existing = this.players.get(id);
    if (existing) {
      // An overwrite: swim, ride, carjack and stance fields the new state leaves out are gone (a respawn, a snapshot on dry land).
      resetSwim(existing);
      resetRide(existing);
      unset(existing, 'jack');
      unset(existing, 'jackTicks');
      unset(existing, 'seat');
      clearStance(existing);
      unset(existing, 'ledge');
      // A wingsuit's attitude rides only in a glide's snapshot.
      unset(existing, 'wingPitch');
      unset(existing, 'wingBank');
      // The wire carries the scuba flag only when set, so a snapshot of someone out of the water must clear it.
      unset(existing, 'scuba');
      // So is the tank's level: left out when full.
      unset(existing, 'tank');
      unset(existing, 'scooter');
      unset(existing, 'battery');
      unset(existing, 'motor');
      unset(existing, 'pilot');
      // The same for the jetpack's fields: the wire leaves each out when it's off, empty or full.
      unset(existing, 'jetpack');
      unset(existing, 'jetFuel');
      unset(existing, 'jetCut');
      unset(existing, 'jetThrust');
      unset(existing, 'vy');
      Object.assign(existing, state);
    } else {
      this.players.set(id, shaped(PLAYER_FIELDS, state));
      this.physics.addCharacter(id, state.x, state.y, state.z);
    }
    this.physics.placeCharacter(id, state.x, state.y, state.z);
  }

  removePlayer(id: number): void {
    const p = this.players.get(id);
    const v = p?.vehicle ? this.vehicles.get(p.vehicle) : undefined;
    if (v && v.driver === id) {
      v.driver = 0;
      if (isDestroyer(v)) v.horn = false;
    }
    if (p && isRiding(p)) dismountRide(p, this.rides);
    this.players.delete(id);
    this.physics.removeCharacter(id);
  }

  /** Applies one input for one player: getting in or out, then walking or driving. */
  applyInput(id: number, input: InputCommand, dt: number): void {
    // Cut polygon buildings' colliders still going in: the next slice once the clock has moved on (handOver).
    if (this.polyHandover.length) this.pumpPoly();
    const p = this.players.get(id);
    if (!p) return;
    this.step(id, p, input, dt);
    snapPlayerToWire(p);
  }

  private step(id: number, p: SimPlayer, input: InputCommand, dt: number): void {
    // Flying a drone: the inputs are the drone's (drones.ts), and the body stands where it is, facing the way it was.
    if (p.pilot) input = { seq: input.seq, moveX: 0, moveZ: 0, yaw: p.yaw, pitch: 0, buttons: 0 };
    // Knocked down or killed on a ride: it's dropped where they fell.
    if (isRiding(p) && (isDead(p) || p.down)) dismountRide(p, this.rides);
    // Only plain walking keeps a crouch or prone: a car, a ride, the water, the air or a knockdown stands them up.
    if ((p.stance !== undefined || p.stanceTicks !== undefined) && (isDead(p) || p.down || p.vehicle || p.jack || isRiding(p) || p.mode)) clearStance(p);
    // The dead don't move or drive; both sides know from the health in the snapshot.
    if (isDead(p)) {
      p.vx = 0;
      p.vz = 0;
      // Killed in the air (a throw through a windscreen into a wall): the body drops to the ground rather than hang there.
      if (isFalling(p) && !isChute(p) && !isWing(p) && !isJetting(p)) this.fall(id, p, dt);
      return;
    }
    // Knocked down: no control, just the knockback slide (same on the server and in prediction).
    if (p.down) {
      // Knocked out of the air: on the ground from here (the slide below snaps to it).
      if (isJumping(p)) {
        unset(p, 'mode');
        unset(p, 'move');
        unset(p, 'side');
      }
      // Knocked off a wall they were climbing: they drop from where they were.
      if (onLedge(p)) {
        endLedge(p);
        p.mode = MoveMode.Fall;
        p.move = 0;
        p.side = 0;
      }
      // Knocked out of the sky on the pack: the thrust cuts and they fall.
      if (isJetting(p)) cutToFall(p);
      // Knocked off a ledge, or down while falling: the fall carries on (out of a wingsuit's glide, limp).
      if (isWing(p)) foldWing(p);
      if (isFalling(p)) return this.fall(id, p, dt);
      const speed = Math.hypot(p.vx, p.vz);
      if (speed === 0) return;
      const k = Math.max(0, speed - KNOCKBACK_DECEL * dt) / speed;
      if (k === 0) {
        p.vx = p.vz = 0;
        return;
      }
      const resolved = this.physics.moveCharacter(id, p.vx * k * dt, p.vz * k * dt);
      p.vx = (resolved.x - p.x) / dt;
      p.vz = (resolved.z - p.z) / dt;
      if (Math.hypot(p.vx, p.vz) < 0.01) p.vx = p.vz = 0;
      p.x = resolved.x;
      p.y = resolved.y;
      p.z = resolved.z;
      checkFall(id, p, this.physics);
      return;
    }
    if (p.jack) return this.stepJack(id, p);
    // The high-dive: up the ladder, out on the board, and off (scripted, so prediction matches).
    if (isDiving(p)) return stepDive(id, p, input, this.layout.lands, this.physics);
    if (!p.vehicle && tryDive(p, input, this.layout.lands)) return stepDive(id, p, input, this.layout.lands, this.physics);
    // The jetpack (jetpack.ts): Jump lights it from a jump or a fall, and flying is its own step until it lands or runs dry.
    if ((isJumping(p) || (isFalling(p) && !isJetting(p) && !isChute(p) && !isWing(p))) && canIgnite(p, input)) ignite(p);
    if (isJetting(p)) return this.jet(id, p, dt, input);
    // In the air: no getting into cars, no new jumps, until the landing.
    if (isJumping(p)) return stepJump(id, p, this.layout.lands, this.physics, dt);
    if (isFalling(p)) return this.fall(id, p, dt, input);
    // Climbing or vaulting a ledge: scripted to the end (ledge.ts).
    if (onLedge(p)) return stepLedge(id, p, this.physics, dt);
    if (input.buttons & Buttons.Use) {
      if (isRiding(p)) {
        // Off only with the wheels on the ground (not in the air, not on a rail).
        if (!p.airborne && !p.grind) dismountRide(p, this.rides);
      } else {
        const ride = !p.vehicle && !inWater(p) && !p.mode ? rideInReach(this.rides, id, p.x, p.y, p.z) : undefined;
        if (ride) {
          mountRide(id, p, ride);
          this.physics.placeCharacter(id, p.x, p.y, p.z);
        }
        else this.toggleVehicle(id, p);
      }
    }
    if (p.jack) return;
    if (isRiding(p)) {
      const event = stepRide(id, p, input, { physics: this.physics, rides: this.rides }, dt);
      if (event?.kind === 'bail') dismountRide(p, this.rides);
      if (event) this.onRide?.(id, event);
      return;
    }
    const v = p.vehicle ? this.vehicles.get(p.vehicle) : undefined;
    // A number key in the Black Hawk: over to that seat if it's free (1 the pilot's, 2 and 3 the door guns, 4 on the cabin).
    if (v && input.select !== undefined && seatKeys(v)) this.switchSeat(id, p, v, input.select);
    // Riding along: carried in the seat (Use, above, gets them out). In an aircraft, Q moves along to the next free
    // seat; a door gunner faces where they aim.
    // Aboard the destroyer Q (SEAT on a phone) moves along to her next free station, the helm included.
    if (v && isDestroyer(v) && input.buttons & Buttons.Switch && (p.seat || v.driver === id)) {
      const from = p.seat ?? 0;
      const count = seatCount(v);
      for (let k = 1; k < count; k++) {
        const seat = (from + k) % count;
        if (seat === 0 ? v.driver === 0 : !this.seatTaken(v, seat)) {
          this.switchSeat(id, p, v, seat);
          break;
        }
      }
    }
    if (p.seat) {
      if (v && isAircraft(v) && input.buttons & Buttons.Switch) {
        const next = this.nextSeat(v, p.seat);
        if (next) p.seat = next;
      }
      // At the destroyer's 5-inch: the mount slews after the gunner's view (warship-guns.ts).
      if (v && isDestroyerGunner(v, p.seat) && !v.wrecked) stepMk45(v, input.yaw, input.pitch ?? 0, dt);
      // At the Phalanx or a 25 mm: the mount slews after the gunner's view (warship-mounts.ts).
      const mount = v && !v.wrecked ? shipMount(v, p.seat) : null;
      if (v && mount) stepMount(v, mount, input.yaw, input.pitch ?? 0, dt);
      if (v) this.seatPassenger(p, v, doorGun(v, p.seat) ? input.yaw : undefined);
      else this.unseat(p);
      return;
    }
    if (v && v.driver === id && isAircraft(v)) {
      stepAircraft(v, flyInput(input, FLY_BUTTONS), dt, true, this.physics, this.hooks, SEA_BOUNDS);
      // Ditched and gone under: out, and swimming.
      if (aircraftSubmerged(v)) return this.toggleVehicle(id, p);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
      p.vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
      p.yaw = v.yaw;
      return;
    }
    if (v && v.driver === id && isBoat(v)) {
      // An empty tank: the helm still answers, the screw doesn't.
      const throttle = v.fuel === 0 ? 0 : -input.moveZ;
      // The sub's ballast answers the swim buttons (Space up, C down); it runs on batteries, not the tank.
      const rise = isSub(v) ? subRise(!!(input.buttons & Buttons.Rise), !!(input.buttons & Buttons.Dive)) : 0;
      stepBoat(v, { throttle, steer: input.moveX, ...(rise ? { rise } : {}) }, dt, this.physics, this.hooks);
      shoveBoatFromWhales(v, this.clock() * TICK_DT, this.whaleScratch);
      // At the destroyer's helm the handbrake (Space, the HORN button) sounds her horn while held; a wreck's is silent.
      if (isDestroyer(v)) v.horn = !v.wrecked && (input.buttons & Buttons.Handbrake) !== 0;
      // The sub runs on batteries and the destroyer on her own bunkers: neither on the tank.
      if (!isSub(v) && !isDestroyer(v)) stepFuel(v, throttle, dt, true);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
      p.vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
      p.yaw = v.yaw;
      return;
    }
    if (v && v.driver === id && isTank(v)) {
      stepTank(v, { throttle: -input.moveZ, steer: input.moveX, aimYaw: input.yaw, aimPitch: input.pitch ?? 0 }, dt, this.physics, this.hooks);
      stepFuel(v, -input.moveZ, dt);
      if (carSubmerged(v)) return this.toggleVehicle(id, p);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed;
      p.vz = -Math.cos(v.yaw) * v.speed;
      p.yaw = v.yaw;
      return;
    }
    if (v && v.driver === id && isCoastalGun(v)) {
      // At a battery gun (coastal-guns.ts): it turns after the gunner's view; nothing moves.
      stepCoastalGun(v, input.yaw, input.pitch ?? 0, dt);
      // The gunner stands at the breech, behind the barrel, and turns with it.
      const at = coastalGunnerAt(v);
      p.x = at.x;
      p.y = v.y;
      p.z = at.z;
      p.vx = p.vz = 0;
      p.yaw = at.yaw;
      return;
    }
    if (v && v.driver === id && isHimars(v)) {
      // The pod's up: the truck sits on its brakes until it's stowed again.
      const up = podUp(v);
      stepVehicle(v, { throttle: up ? 0 : -input.moveZ, steer: input.moveX, handbrake: up || (input.buttons & Buttons.Handbrake) !== 0 }, dt, this.physics, this.hooks);
      stepPod(v, { deploy: (input.buttons & Buttons.Sights) !== 0, aimYaw: input.yaw, elevation: himarsElevation(input.pitch ?? 0) }, dt);
      stepFuel(v, up ? 0 : -input.moveZ, dt);
      if (carSubmerged(v)) return this.toggleVehicle(id, p);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
      p.vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
      p.yaw = v.yaw;
      return;
    }
    if (v && v.driver === id) {
      stepVehicle(v, { throttle: -input.moveZ, steer: input.moveX, handbrake: (input.buttons & Buttons.Handbrake) !== 0 }, dt, this.physics, this.hooks);
      stepFuel(v, -input.moveZ, dt);
      // Gone under: the driver bails out and swims for the surface.
      if (carSubmerged(v)) return this.toggleVehicle(id, p);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed;
      p.vz = -Math.cos(v.yaw) * v.speed;
      p.yaw = v.yaw;
      return;
    }
    if (p.mode === MoveMode.Vault) return stepVault(id, p, this.water, dt);
    if (p.mode === MoveMode.Climb) return stepClimb(id, p, this.water, dt);
    if (isSwimming(p)) return stepSwim(id, p, input, this.water, dt);
    // Crouch and prone (C and Z): a jump or sprint from a crouch stands them up instead, and low bodies go slower.
    const low = stepStance(p, input);
    const walk = low.buttons === input.buttons ? input : { ...input, buttons: low.buttons };
    // Walking into a building's ladder (or Use at it) climbs it; at its top on the roof, out over the edge climbs down.
    if (tryLadder(p, walk, this.buildingLadders)) return stepLedge(id, p, this.physics, dt);
    // Jump facing a ledge in reach grabs it instead (not a seawall over the water: that's the vault in).
    if (!vaultAhead(p, walk, this.layout.lands) && tryLedge(p, walk, this.physics)) return stepLedge(id, p, this.physics, dt);
    // At a raised leaf's tip pushing for the gap: the walk's edge has held them still, but the jump carries them over it.
    if (walk.buttons & Buttons.Jump && !p.mode && !p.vehicle && Math.hypot(p.vx, p.vz) < 0.5) {
      const s = stick(walk);
      if (s.amount > 0.3 && this.physics.gapAhead(p.x, p.z, s.dx, s.dz)) {
        [p.vx, p.vz] = [s.dx * RUN_SPEED, s.dz * RUN_SPEED];
      }
    }
    // Jump with the jetpack on lifts off instead (a walker on dry land, not crouched: a crouch's jump stands them up first).
    if (!p.mode && !p.vehicle && !p.stance && canIgnite(p, walk)) {
      ignite(p);
      return this.jet(id, p, dt, walk);
    }
    if (tryJump(p, walk, this.layout.lands)) return isJumping(p) ? stepJump(id, p, this.layout.lands, this.physics, dt) : stepVault(id, p, this.water, dt);
    if (!p.stance && !stanceBusy(p) && tryVault(p, walk, this.water)) return stepVault(id, p, this.water, dt);
    breathe(p, dt);
    refillJet(p);
    chargeScooter(p, true);
    // Wading on a beach or in the Beach Club's pool: slower the deeper the water.
    // Sawgrass Island's prairie holds a walker back on top of the water's drag, and so do the tropical keys' thickets.
    const next = stepPlayer(p, walk, dt, wadeSpeed(p.y, poolSurfaceAt(p.x, p.z) ?? WATER_LEVEL) * sawgrassDrag(p.x, p.z, p.y) * cayScrubDrag(p.x, p.z, p.y), low.speed);
    // Standing on a casino turntable: carried round with it (the walk is on top of the turn).
    const table = Math.abs(p.y - TURNTABLE.height) < 0.05 ? turntableAt(p.x, p.z) : undefined;
    const carried = table ? turnOnTable(table, p.x, p.z, dt) : undefined;
    this.footKnock(p, next.x - p.x, next.z - p.z, dt);
    const resolved = this.physics.moveCharacter(id, next.x - p.x + (carried ? carried.x - p.x : 0), next.z - p.z + (carried ? carried.z - p.z : 0), bodyHeight(p));
    // Velocity follows what actually happened, so walking into a wall doesn't build speed. (Less the turntable's carry,
    // which isn't their own speed and would otherwise feed back into the next step.)
    p.vx = (resolved.x - p.x - (carried ? carried.x - p.x : 0)) / dt;
    p.vz = (resolved.z - p.z - (carried ? carried.z - p.z : 0)) / dt;
    // Coming to rest: settle at once. Otherwise the controller's few millimetres of skin and ground snap read back as
    // speed and feed the next step, and an idle player creeps along for good (out of reach of a safe dial mid-crack).
    if (!input.moveX && !input.moveZ && Math.hypot(p.vx, p.vz) < REST_SPEED) p.vx = p.vz = 0;
    p.x = resolved.x;
    p.y = resolved.y;
    p.z = resolved.z;
    p.yaw = next.yaw;
    // Down a beach until it's deep enough to swim.
    if (wadeIntoSwim(p, this.layout.lands)) {
      this.physics.placeCharacter(id, p.x, p.y, p.z);
      return;
    }
    // The skate park's fun boxes have no colliders: walkers stand on its surface.
    const park = skateParkFloor(p.x, p.z);
    if (park !== undefined) {
      p.y = Math.fround(park);
      this.physics.placeCharacter(id, p.x, p.y, p.z);
    } else checkFall(id, p, this.physics);
  }

  /** Puts the bridges' leaves where they stand at `tick` (once a tick, before anyone moves). */
  setBridgeTick(tick: number): void {
    this.bridgeTick = tick;
    const angles = this.bridgeStates.map((s) => leafAngle(s, tick));
    this.leavesMoving = angles.some((a, i) => a !== this.physics.bridgeAngles[i]);
    this.physics.setBridgeAngles(angles);
  }

  /** Takes the bridges' states from a snapshot taken at `tick`. */
  setBridges(states: readonly BridgeState[], tick: number): void {
    states.forEach((s, i) => {
      if (this.bridgeStates[i]) Object.assign(this.bridgeStates[i]!, s);
    });
    this.setBridgeTick(tick);
  }

  /** Coasts empty vehicles (a car abandoned at speed rolls to a stop). */
  stepUnoccupied(dt: number): void {
    for (const v of this.vehicles.values()) {
      if (isBoat(v)) this.physics.setBoxEnabled(v.id, !v.wrecked || isDestroyer(v));
      this.syncFlat(v);
      if (isAircraft(v)) {
        if (v.driver === 0 && aircraftActive(v)) stepAircraft(v, NO_PILOT, dt, false, this.physics, this.hooks, SEA_BOUNDS);
        continue;
      }
      if (v.driver !== 0 || v.ai || isCoastalGun(v)) continue;
      // A HIMARS left with its pod up stows it.
      if (isHimars(v) && !v.wrecked && (v.gun || v.turret)) stepPod(v, { deploy: false, aimYaw: v.yaw, elevation: 0 }, dt);
      // A wreck lies where it fell, but one a blast threw (or that hopped as it blew up) flies and lands first.
      if (v.wrecked && (isBoat(v) || !vehicleActive(v))) continue;
      if (isBoat(v)) {
        // Nobody at the destroyer's helm (left, dropped or killed there): Stop, rudder amidships, and she coasts down.
        if (isDestroyer(v) && (v.pitchRate !== 0 || v.steer !== 0)) {
          v.pitchRate = 0;
          v.steer = 0;
        }
        if (boatActive(v)) {
          stepBoat(v, IDLE, dt, this.physics, this.hooks);
          shoveBoatFromWhales(v, this.clock() * TICK_DT, this.whaleScratch);
        }
      } else if (vehicleActive(v) || (this.leavesMoving && this.physics.carGround(v.x, v.z, v.y).y !== v.y)) {
        if (isTank(v)) stepTank(v, IDLE, dt, this.physics, this.hooks);
        else stepVehicle(v, IDLE, dt, this.physics, this.hooks);
      } else if (!v.wrecked) this.turnParked(v, dt);
    }
  }

  /**
   * A car parked on a casino turntable turns with it. Only one standing near the middle: a car left across the rim
   * would swing its tail through whatever is beside the table.
   */
  private turnParked(v: VehicleState, dt: number): void {
    const t = turntableAt(v.x, v.z);
    if (!t || Math.hypot(v.x - t.x, v.z - t.z) > t.radius * 0.4) return;
    const at = turnOnTable(t, v.x, v.z, dt);
    v.x = at.x;
    v.z = at.z;
    v.yaw += TURNTABLE.spin * dt;
    if (v.yaw > Math.PI) v.yaw -= Math.PI * 2;
    v.y = this.physics.carGround(v.x, v.z, v.y).y;
    this.physics.placeBox(v.id, v.x, v.z, v.yaw);
  }

  /**
   * One tick of a fall. A hard landing on the ground knocks them down (here, so prediction agrees) and tells the
   * server, which hurts them by the drop; coming down in the bay is soft.
   */
  private fall(id: number, p: SimPlayer, dt: number, input?: InputCommand): void {
    // Back in control partway through a throw (eject.ts): a plain fall from here, which a canopy or a wingsuit can take.
    if (input) endThrow(p);
    // Jump in a fall opens the parachute (chute.ts); Sprint with room below spreads the wingsuit (wingsuit.ts).
    if (input && canDeploy(p, input)) deployChute(p);
    else if (input && wantsWing(p, input) && this.roomToFly(id, p)) spreadWing(p);
    // X lights the jet wing (jet-wing.ts): out of a free fall with the same room below, or straight out of a wingsuit glide.
    else if (input && wantsJetWing(p, input) && (p.side === WING || this.roomToFly(id, p))) lightJetWing(p);
    const landing = stepFall(id, p, this.physics, dt, input);
    if (landing?.crash !== undefined) {
      p.down = true;
      this.onWingCrash?.(id, landing.crash);
      return;
    }
    if (!landing || landing.drop < HARD_LANDING) return;
    if (landing.floor && !onLand(this.layout, p.x, p.z)) return;
    p.vx *= 0.5;
    p.vz *= 0.5;
    p.down = true;
    this.onHardLanding?.(id, landing.drop);
  }

  /** Air enough under a faller for a wingsuit to fly in: nothing to land on within WING_MIN_CLEARANCE. */
  private roomToFly(id: number, p: SimPlayer): boolean {
    return p.y - this.physics.floorAt(p.x, p.z) > WING_MIN_CLEARANCE && this.physics.groundBelow(id, WING_MIN_CLEARANCE) === null;
  }

  /**
   * One tick on the jetpack. Running dry drops them into a fall this same tick (Space then opens the canopy); a landing
   * at speed (a flinch close to the ground) hurts as a fall would.
   */
  private jet(id: number, p: SimPlayer, dt: number, input: InputCommand): void {
    const out = stepJet(id, p, input, this.physics, dt);
    if (out.kind === 'empty') return this.fall(id, p, dt, input);
    if (out.kind !== 'landed' || out.landing.drop < HARD_LANDING) return;
    if (out.landing.floor && !onLand(this.layout, p.x, p.z)) return;
    p.down = true;
    this.onHardLanding?.(id, out.landing.drop);
  }

  /** Puts a driver out beside their car (the dead can't drive). */
  exitVehicle(id: number): void {
    const p = this.players.get(id);
    if (p?.vehicle) this.toggleVehicle(id, p);
  }

  /**
   * The vehicle the player would get into if they pressed Use now (the nearest within its boarding reach), or null.
   * Used by toggleVehicle, and by the touch controls to show their ENTER button only when there's something to enter.
   */
  boardableVehicle(p: SimPlayer): VehicleState | null {
    // Halfway over a seawall, there's nothing to get into.
    if (inWater(p) && !isSwimming(p)) return null;
    let best: VehicleState | null = null;
    let bestDistance = Infinity;
    for (const v of this.vehicles.values()) {
      // Someone at the controls already: in beside them if there's a free seat.
      if (v.wrecked || (v.driver !== 0 && !this.freeSeat(v, p.x, p.z))) continue;
      // The cash truck on its run: the crew keep the cab locked (armored-truck.ts).
      if (this.locked.has(v.id)) continue;
      // Boats board from the water or from the seawall beside them, within reach of the hull. Cars only from the street,
      // aircraft only standing on the ground beside them.
      const air = isAircraft(v);
      if (air && (airborne(v) || Math.abs(v.y - p.y) > 1.5)) continue;
      // A sub under the water: a diver beside its hull, at its depth.
      if (isSub(v) && (p.y < v.y - SUB_KEEL - 2 || p.y > v.y + SUB_TOP + 0.6)) continue;
      const d = isBoat(v) ? hullDistance(v, p.x, p.z) : air ? aircraftDistance(v, p.x, p.z) : Math.hypot(v.x - p.x, v.z - p.z) - landShape(v).halfLength;
      const reach = isBoat(v) ? boatSpec(v).boardRange : air ? aircraftSpec(v).boardRange : landShape(v).boardRange;
      if (d > reach || (!isBoat(v) && inWater(p))) continue;
      // Standing on the destroyer's deck, anything else in reach there comes first (a helicopter on her flight deck).
      const score = isDestroyer(v) && d === 0 && onDeck(v, p.x, p.y, p.z) ? reach : d;
      if (score < bestDistance) {
        best = v;
        bestDistance = score;
      }
    }
    return best;
  }

  private toggleVehicle(id: number, p: SimPlayer): void {
    if (p.vehicle) {
      const v = this.vehicles.get(p.vehicle);
      const seat = p.seat ?? 0;
      this.unseat(p);
      if (v) {
        if (v.driver === id && !seat) v.driver = 0;
        if (isBoat(v)) this.leaveBoat(p, v, seat);
        else if (isAircraft(v)) this.leaveAircraft(id, p, v, seat);
        else {
          const out = seat ? seatExit(v, seat) : exitPoint(v);
          p.x = out.x;
          p.z = out.z;
          // Out onto the street, a bridge's deck, or the sand (or into the shallows) where the car stands on a beach.
          p.y = isCoastalGun(v) ? v.y : Math.fround(this.physics.carGround(out.x, out.z, v.y).y);
          // Out of a car in deep water: swimming (not in the Mudshark Tunnel's dry bores).
          if (p.y < SWIM_REST_Y && !tunnelDryAt(out.x, p.y + 0.1, out.z)) startSwimming(p, out.x, out.z);
        }
        // Out of a moving car onto the ground: thrown down with part of its momentum, tumbling along the road.
        const bail = !isBoat(v) && !isAircraft(v) && !inWater(p) ? bailVelocity(v) : null;
        if (bail) {
          p.vx = bail.vx;
          p.vz = bail.vz;
          p.down = true;
          this.onBail?.(id, bail.speed);
        } else p.vx = p.vz = 0;
      } else p.vx = p.vz = 0;
      this.physics.placeCharacter(id, p.x, p.y, p.z);
      return;
    }
    const best = this.boardableVehicle(p);
    if (!best) return;
    // On the destroyer's deck: the station they stand by, if it's free (warship-deck.ts).
    const station = isDestroyer(best) ? this.deckStation(best, p) : -1;
    if (station === 0) return this.board(id, p, best);
    if (station > 0) return this.boardSeat(p, best, station);
    if (best.driver !== 0) return this.boardSeat(p, best, this.freeSeat(best, p.x, p.z));
    // Someone at the wheel (traffic or police): get the door open and drag them out first.
    if (best.occupant && !isBoat(best)) {
      p.jack = best.id;
      p.jackTicks = JACK_TICKS + JACK_APPROACH_TICKS;
      p.vx = p.vz = 0;
      return;
    }
    this.board(id, p, best);
  }

  /**
   * One tick of a carjack (the car is braking to a stop: the server's traffic sees `jack`). First a walk round to the
   * driver's door, then held there facing it for the pull, then into the seat. Off if the car is gone, taken by
   * someone else or wrecked, if the walk takes too long, or if the car drives off mid-pull.
   */
  private stepJack(id: number, p: SimPlayer): void {
    const v = this.vehicles.get(p.jack!);
    const ticks = p.jackTicks ?? 0;
    const door = v ? jackSpot(v, JACK_SPOTS.haul) : null;
    const away = door ? Math.hypot(door.x - p.x, door.z - p.z) : Infinity;
    const walking = ticks > JACK_TICKS && away > JACK_AT_DOOR;
    if (!v || !door || v.driver !== 0 || v.wrecked || (walking && ticks === JACK_TICKS + 1) || (!walking && away > JACK_SLIP)) {
      p.jack = 0;
      p.jackTicks = 0;
      p.vx = p.vz = 0;
      return;
    }
    if (walking) {
      const to = jackWaypoint(v, p.x, p.z);
      const dx = to.x - p.x;
      const dz = to.z - p.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, JACK_WALK * TICK_DT);
      const moved = this.physics.moveCharacter(id, d > 0 ? (dx / d) * step : 0, d > 0 ? (dz / d) * step : 0);
      p.vx = (moved.x - p.x) / TICK_DT;
      p.vz = (moved.z - p.z) / TICK_DT;
      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      if (d > 0.01) p.yaw = Math.atan2(-dx, -dz);
      p.jackTicks = ticks - 1;
      return;
    }
    // At the door: the pull starts from the top whenever the walk got here.
    if (ticks > JACK_TICKS) p.jackTicks = JACK_TICKS;
    const moved = this.physics.moveCharacter(id, door.x - p.x, door.z - p.z);
    p.x = moved.x;
    p.y = moved.y;
    p.z = moved.z;
    p.vx = p.vz = 0;
    // Face the car's side: its left door looks out along the car's left, so face its right.
    p.yaw = v.yaw - Math.PI / 2;
    p.jackTicks = (p.jackTicks ?? 0) - 1;
    if (p.jackTicks === JACK_EJECT_TICKS) this.onJackEject?.(id, v);
    if (p.jackTicks > 0) return;
    p.jack = 0;
    p.jackTicks = 0;
    this.board(id, p, v);
  }

  private board(id: number, p: SimPlayer, best: VehicleState): void {
    best.driver = id;
    best.ai = false;
    p.vehicle = best.id;
    resetSwim(p);
  }

  /** In as a passenger, in seat `seat` (0: none free, nothing happens). */
  private boardSeat(p: SimPlayer, v: VehicleState, seat: number): void {
    if (!seat) return;
    p.vehicle = v.id;
    p.seat = seat;
    resetSwim(p);
    this.seatPassenger(p, v);
  }

  /**
   * Over to seat `seat` of the vehicle they're in, if it's free: seat 0 is the controls (the pilot's), the rest
   * passengers' (seats.ts). A pilot who moves back leaves the cockpit empty, as getting out would: an aircraft in the
   * air goes down without them. The dead stay put. True when they moved.
   */
  switchSeat(id: number, p: SimPlayer, v: VehicleState, seat: number): boolean {
    if (isDead(p) || v.wrecked || seat < 0 || seat >= seatCount(v)) return false;
    const pilot = v.driver === id && !p.seat;
    if (seat === 0) {
      if (pilot || v.driver !== 0) return false;
      unset(p, 'seat');
      v.driver = id;
      v.ai = false;
      return true;
    }
    if (p.seat === seat || this.seatTaken(v, seat)) return false;
    if (pilot) {
      v.driver = 0;
      // Off the destroyer's helm: her horn stops with no one at the cord.
      if (isDestroyer(v)) v.horn = false;
    }
    p.seat = seat;
    this.seatPassenger(p, v);
    return true;
  }

  /**
   * Server only: throws a seated player out through the windscreen (eject.ts): out of the seat, at the start point just
   * outside the glass, knocked down and flying with the launch. The fall step carries them from here, on both sides.
   */
  throwOut(id: number, e: Ejection): void {
    const p = this.players.get(id);
    if (!p?.vehicle) return;
    const v = this.vehicles.get(p.vehicle);
    const seat = p.seat ?? 0;
    this.unseat(p);
    if (v && v.driver === id && !seat) v.driver = 0;
    p.x = Math.fround(e.x);
    p.y = Math.fround(e.y);
    p.z = Math.fround(e.z);
    p.vx = Math.round(e.vx * 100) / 100;
    p.vz = Math.round(e.vz * 100) / 100;
    startThrow(p, e.vy);
    p.down = true;
    this.physics.placeCharacter(id, p.x, p.y, p.z);
  }

  /** Out of whatever seat they had (the car's own state is the caller's). */
  private unseat(p: SimPlayer): void {
    p.vehicle = 0;
    unset(p, 'seat');
  }

  /** Everyone riding along in vehicle `vid` (not its driver), the dead included. */
  *passengers(vid: number): Generator<number> {
    for (const [id, p] of this.players) if (p.seat && p.vehicle === vid) yield id;
  }

  /**
   * The free passenger seat nearest (x, z), or 0 when every one is taken (the dead keep theirs until they respawn). A
   * free door gunner's seat goes before any other (seats.ts preferredSeat).
   */
  freeSeat(v: VehicleState, x: number, z: number): number {
    let best = 0;
    let bestScore = Infinity;
    const count = seatCount(v);
    for (let seat = 1; seat < count; seat++) {
      if (this.seatTaken(v, seat)) continue;
      const at = seatWorld(v, seat);
      const score = Math.hypot(at.x - x, at.z - z) + (preferredSeat(v, seat) ? 0 : 1000);
      if (score < bestScore) {
        best = seat;
        bestScore = score;
      }
    }
    return best;
  }

  private seatTaken(v: VehicleState, seat: number): boolean {
    for (const p of this.players.values()) if (p.vehicle === v.id && p.seat === seat) return true;
    return false;
  }

  /** The next free passenger seat after `from`, round the cabin (0 when there's none): Q moves an aircraft's passenger along. */
  nextSeat(v: VehicleState, from: number): number {
    const count = seatCount(v);
    for (let k = 1; k < count - 1; k++) {
      const seat = 1 + ((from - 1 + k) % (count - 1));
      if (!this.seatTaken(v, seat)) return seat;
    }
    return 0;
  }

  /** A passenger's place this tick: on their seat, moving and facing with the vehicle. */
  private seatPassenger(p: SimPlayer, v: VehicleState, aim?: number): void {
    const at = seatWorld(v, p.seat!);
    p.x = Math.fround(at.x);
    p.y = v.y;
    p.z = Math.fround(at.z);
    p.vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
    p.vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
    // A door gunner faces their aim (set from their input; carried along between inputs), everyone else the nose.
    p.yaw = aim ?? (doorGun(v, p.seat) ? p.yaw : v.yaw);
  }

  /**
   * Server only, once a tick after every vehicle has moved: passengers ride on with theirs (alive or dead). A car
   * gone under puts them out to swim; a vehicle gone puts them where they were.
   */
  carryPassengers(): void {
    for (const [id, p] of this.players) {
      if (!p.seat) continue;
      const v = this.vehicles.get(p.vehicle);
      if (!v) {
        this.unseat(p);
        this.physics.placeCharacter(id, p.x, p.y, p.z);
        continue;
      }
      if (!isBoat(v) && (isAircraft(v) ? aircraftSubmerged(v) : carSubmerged(v)) && !isDead(p)) {
        this.toggleVehicle(id, p);
        continue;
      }
      this.seatPassenger(p, v);
      snapPlayerToWire(p);
    }
  }

  /**
   * Out of an aircraft: beside the cockpit (a passenger beside their cabin door) on the ground; in the air, out of the
   * door and falling (Jump opens a parachute); over the sea, into it.
   */
  private leaveAircraft(id: number, p: SimPlayer, v: VehicleState, seat = 0): void {
    // A passenger jumps from the cabin door on their own side.
    const out = seat ? seatExit(v, seat) : aircraftExit(v);
    p.x = out.x;
    p.z = out.z;
    if (airborne(v) || v.sinking) {
      const ground = this.physics.carGround(out.x, out.z, v.y).y;
      p.y = Math.max(v.y, ground);
      if (p.y < SWIM_REST_Y + 0.5 && ground < SWIM_REST_Y) {
        startSwimming(p, out.x, out.z);
        return;
      }
      this.physics.placeCharacter(id, p.x, p.y, p.z);
      checkFall(id, p, this.physics);
      return;
    }
    // Out onto what it stands on: the ground, or a deck or roof it landed on (the destroyer's flight deck).
    const ground = this.physics.carGround(out.x, out.z, v.y).y;
    const hit = this.physics.raycast(out.x, v.y + 1.5, out.z, 0, -1, 0, 3, v.id, true);
    const floor = hit ? v.y + 1.5 - hit.t : -Infinity;
    p.y = Math.fround(floor > ground + 0.05 ? floor : ground);
    if (p.y < SWIM_REST_Y) startSwimming(p, out.x, out.z);
  }

  /**
   * The destroyer's station someone standing on her deck is by (where its crew steps out within STATION_REACH, flat), and free:
   * 0 the helm, a seat, or -1 for none (Use then boards as from the water).
   */
  private deckStation(v: VehicleState, p: SimPlayer): number {
    if (!onDeck(v, p.x, p.y, p.z)) return -1;
    const l = toHull(v, p.x, p.z);
    let best = -1;
    let bestD = STATION_REACH;
    for (let seat = 0; seat < seatCount(v); seat++) {
      if (seat === 0 ? v.driver !== 0 : this.seatTaken(v, seat)) continue;
      // Measured to where its crew steps out onto the deck (several stations are inside the bridge).
      const [sx, , sz] = seatPoint(v, seat).at;
      const out = deckExit(sx, sz) ?? { x: sx, z: sz };
      const d = Math.hypot(out.x - l.x, out.z - l.z);
      if (d < bestD) {
        best = seat;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * The destroyer's hull and deck where her wreck lies (warship-wrecks.ts sets her y, pitch and roll as she goes down):
   * pitched and rolled like the model (marine.ts), so the sub, divers and shots meet her where she's drawn.
   */
  poseWreck(v: VehicleState): void {
    const q = attitudeQuat(v.yaw, v.pitch, v.roll);
    // The box's centre over her waterline afloat, turned with her.
    const o = quatRotate(q, 0, this.physics.boxRestHeight(v.id) - WATER_LEVEL, 0);
    this.physics.placeBoxAt(v.id, v.x + o.x, (v.y ?? WATER_LEVEL) + o.y, v.z + o.z, q);
    this.physics.setSolidWreck(v.id, true);
  }

  /**
   * Server only, once a tick after every vehicle has moved: what's on a destroyer's deck when she moves (warship-deck.ts).
   * A helicopter resting there is carried with her; anyone walking it goes to a free rider's place, or into the water
   * when there's none. `poses` is the room's record of where each ship was last tick (kept by the caller).
   */
  carryOnDecks(poses: Map<number, { x: number; z: number; yaw: number }>): void {
    for (const ship of this.vehicles.values()) {
      if (!isDestroyer(ship)) continue;
      const was = poses.get(ship.id);
      poses.set(ship.id, { x: ship.x, z: ship.z, yaw: ship.yaw });
      if (!was || (was.x === ship.x && was.z === ship.z && was.yaw === ship.yaw)) continue;
      for (const a of this.vehicles.values()) {
        if (!isAircraft(a) || airborne(a) || a.wrecked || !onDeck(was, a.x, a.y, a.z)) continue;
        const l = toHull(was, a.x, a.z);
        const at = fromHull(ship, l.x, l.z);
        a.x = Math.fround(at.x);
        a.z = Math.fround(at.z);
        const yaw = a.yaw + ship.yaw - was.yaw;
        a.yaw = Math.fround(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
        a.speed = 0;
        a.lateral = 0;
        this.physics.placeBoxAt(a.id, a.x, a.y + aircraftSpec(a).centre, a.z, attitudeQuat(a.yaw, a.pitch, a.roll));
      }
      for (const [id, p] of this.players) {
        if (p.vehicle || isDead(p) || isSwimming(p) || !onDeck(was, p.x, p.y, p.z)) continue;
        const seat = this.freeSeat(ship, p.x, p.z);
        if (seat) {
          this.boardSeat(p, ship, seat);
          continue;
        }
        const out = boatExitPoint(ship);
        startSwimming(p, out.x, out.z);
        this.physics.placeCharacter(id, p.x, p.y, p.z);
      }
    }
  }

  /** Off a boat: onto the promenade when she's alongside it, otherwise into the water. A passenger goes over their own side. */
  private leaveBoat(p: SimPlayer, v: VehicleState, seat = 0): void {
    const out = seat ? seatExit(v, seat) : boatExitPoint(v);
    // Leaving the destroyer's helm rings Stop and puts the rudder amidships: she coasts to a stop on her own.
    if (!seat && isDestroyer(v)) {
      v.pitchRate = 0;
      v.steer = 0;
      v.horn = false;
    }
    // Off a station of the destroyer lying stopped: out onto the open deck beside it (warship-deck.ts).
    if (isDestroyer(v) && destroyerStopped(v)) {
      const [lx, , lz] = seatPoint(v, seat).at;
      const deck = deckExit(lx, lz);
      if (deck) {
        const at = fromHull(v, deck.x, deck.z);
        p.x = Math.fround(at.x);
        p.z = Math.fround(at.z);
        p.y = Math.fround(WATER_LEVEL + deck.y);
        return;
      }
    }
    // Out of a sub under the water: locked out beside the hull at its depth, swimming, with a full breath.
    if (isSub(v) && subSubmerged(v)) {
      startSwimming(p, out.x, out.z);
      p.y = Math.fround(Math.min(p.y, v.y - SUB_KEEL * 0.5));
      return;
    }
    const lands = this.layout.lands;
    if (onLand(this.layout, out.x, out.z, 0) || onLandOrWall(lands, out.x, out.z)) {
      // On (or over) the seawall: step down onto the land behind it, clear of the wall.
      const shore = nearestShore(lands, out.x, out.z, 1.2);
      const inset = shore ? Math.max(0, shore.distance + 0.45) : 0;
      p.x = out.x - (shore?.nx ?? 0) * inset;
      p.z = out.z - (shore?.nz ?? 0) * inset;
      p.y = 0;
      return;
    }
    startSwimming(p, out.x, out.z);
  }

  dispose(): void {
    this.physics.dispose();
  }
}
