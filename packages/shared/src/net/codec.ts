import { PROTOCOL_VERSION } from '../constants';
import { fuelTenths } from '../fuel';
import { JET_FUEL_FULL, JET_SIDE } from '../jetpack';
import { WING } from '../wingsuit';
import { MOUNTS_AT_REST } from '../warship-mounts';
import { ALL_WHEELS } from '../tyres';
import { CRUSH_BYTES, crushBytes, crushFromBytes } from '../crush';
import { LeafPhase, type BridgeState } from '../bridge';
import type { InputCommand } from '../input';
import type { Ledge } from '../ledge';
import { HIT_ZONES, MAX_BURNING, STARTING_WEAPONS, type HitZone } from '../combat';
import { CASINO_ACTION_TYPE, CASINO_STATE_TYPE, casinoSize, CasinoCodecError, readCasino, writeCasino, type CasinoActionMessage, type CasinoStateMessage } from './casino-codec';

import { BANK_ACTION_TYPE, BANK_STATE_TYPE, bankSize, BankCodecError, readBank, writeBank, type BankActionMessage, type BankStateMessage } from './bank-codec';
import { readZombie, readZombieAction, writeZombie, zombieSize, ZOMBIE_ACTION_TYPE, ZOMBIE_STATE_TYPE, ZombieCodecError, type ZombieActionMessage, type ZombieStateMessage } from './zombie-codec';
import { STUNT_EVENT_TYPE, stuntSize, StuntCodecError, readStunt, writeStunt, type StuntEventMessage } from './stunt-codec';
import { SKYDIVE_STATE_TYPE, skydiveSize, SkydiveCodecError, readSkydive, writeSkydive, type SkydiveStateMessage } from './skydive-codec';
import { RACE_ACTION_TYPE, RACE_STATE_TYPE, raceActionSize, raceStateSize, RaceCodecError, readRaceAction, readRaceState, writeRaceAction, writeRaceState, type RaceActionMessage, type RaceStateMessage } from './race-codec';
import { ESTATE_ACTION_TYPE, ESTATE_STATE_TYPE, estateSize, EstateCodecError, readEstate, writeEstate, type EstateActionMessage, type EstateStateMessage } from './estate-codec';
import { COURT_STATE_TYPE, courtSize, CourtCodecError, readCourt, writeCourt, type CourtStateMessage } from './court-codec';
import { RIDES_TYPE, SKATE_RUN_TYPE, SkateCodecError, readRides, readSkateRun, ridesSize, skateRunSize, writeRides, writeSkateRun, type RidesMessage, type SkateRunMessage } from './skate-codec';
import { VOLLEY_STATE_TYPE, VolleyCodecError, readVolley, volleySize, writeVolley, type VolleyStateMessage } from './volley-codec';
import { readSpear, SPEAR_STATE_TYPE, SpearCodecError, spearSize, writeSpear, type SpearStateMessage } from './spear-codec';
import { BIRD_STATE_TYPE, BirdCodecError, birdSize, readBirds, writeBirds, type BirdStateMessage } from './bird-codec';
import { PROP_STATE_TYPE, PropCodecError, propSize, readProps, writeProps, type PropStateMessage } from './prop-codec';
import { FISH_MARKET_ACTION_TYPE, FISH_MARKET_STATE_TYPE, FishMarketCodecError, fishMarketSize, readFishMarket, writeFishMarket, type FishMarketActionMessage, type FishMarketStateMessage } from './fish-market-codec';
import { FISHING_ACTION_TYPE, FISHING_LINES_TYPE, FISHING_STATE_TYPE, FishingCodecError, fishingSize, readFishing, writeFishing, type FishingActionMessage, type FishingLinesMessage, type FishingStateMessage } from './fishing-codec';
import { DRINK_ACTION_TYPE, DRINK_STATE_TYPE, DrinkCodecError, drinkSize, readDrink, writeDrink, type DrinkActionMessage, type DrinkStateMessage } from './drink-codec';
import { FORT_GUNS_TYPE, FortGunCodecError, fortGunsSize, readFortGuns, writeFortGuns, type FortGunsMessage } from './fort-gun-codec';
import { TRUCK_ACTION_TYPE, TRUCK_STATE_TYPE, TruckCodecError, truckSize, readTruck, writeTruck, type TruckActionMessage, type TruckStateMessage } from './truck-codec';
import { LOOKS_TYPE, OWNER_UNLOCK_TYPE, SET_LOOK_TYPE, LookCodecError, lookSize, readLookMessage, writeLookMessage, type LooksMessage, type OwnerUnlockMessage, type SetLookMessage } from './look-codec';
import { WALL_STATE_TYPE, WallCodecError, wallSize, readWalls, writeWalls, type WallStateMessage } from './wall-codec';
import { REBUILD_TYPE, RebuildCodecError, rebuildSize, readRebuild, writeRebuild, type RebuildMessage } from './rebuild-codec';
import { DEATH_TYPE, DeathCodecError, deathSize, readDeath, writeDeath, type DeathMessage } from './death-codec';
import { TOPPLE_TYPE, ToppleCodecError, toppleSize, readTopple, writeTopple, type ToppleMessage } from './topple-codec';
import { BUILDING_FIRE_TYPE, FireCodecError, buildingFireSize, readBuildingFire, writeBuildingFire, type BuildingFireMessage } from './fire-codec';
import { BOUNTY_STATE_TYPE, BountyCodecError, bountySize, readBounty, writeBounty, type BountyStateMessage } from './bounty-codec';
import { SMUGGLE_STATE_TYPE, SmuggleCodecError, smuggleStateSize, readSmuggleState, writeSmuggleState, type SmuggleStateMessage } from './smuggle-codec';
import { GEAR_ACTION_TYPE, GEAR_STATE_TYPE, GearCodecError, gearSize, readGear, writeGear, type GearActionMessage, type GearStateMessage } from './gear-codec';
import { GUN_STORE_ACTION_TYPE, GUN_STORE_STATE_TYPE, GunStoreCodecError, gunStoreSize, readGunStore, writeGunStore, type GunStoreActionMessage, type GunStoreStateMessage } from './gun-store-codec';
import { HELLO_TYPE, helloSize, JOIN_TYPE, joinSize, readHello, readJoin, SessionCodecError, writeHello, writeJoin, type HelloMessage, type JoinMessage } from './session-codec';
import { MARKET_ACTION_TYPE, MARKET_STATE_TYPE, marketSize, MarketCodecError, readMarket, writeMarket, type MarketActionMessage, type MarketStateMessage } from './market-codec';

export * from './casino-codec';
export * from './bank-codec';
export * from './market-codec';
export * from './skydive-codec';
export * from './stunt-codec';
export * from './zombie-codec';
export * from './race-codec';
export * from './estate-codec';
export * from './court-codec';
export * from './volley-codec';
export * from './skate-codec';
export * from './spear-codec';
export * from './bird-codec';
export * from './prop-codec';
export * from './drink-codec';
export * from './fish-market-codec';
export * from './truck-codec';
export * from './look-codec';
export * from './wall-codec';
export * from './rebuild-codec';
export * from './topple-codec';
export * from './death-codec';
export * from './fire-codec';
export * from './smuggle-codec';
export * from './throw-codec';
export * from './gear-codec';
export * from './gun-store-codec';
export * from './fishing-codec';
export * from './fort-gun-codec';
export * from './session-codec';
import { WANTED_OFF, type HeatPhase, type WantedView } from '../heat';
import { MAX_PICKUPS_PER_SNAPSHOT, type WeaponPickup } from '../pickups';
import { MAX_ROCKETS, rocketDirection, type Rocket } from '../rockets';
import { MAX_SALVOS, type FlareSalvo } from '../flares';
import { MAX_THREATS, type Threat } from '../homing';
import { MAX_SMOKE, type SmokeSalvo } from '../smoke';
import { decodeThrows, encodeThrows, throwBytes, type ThrowSnapshot } from './throw-codec';
import { decodeDrones, droneBytes, encodeDrones } from './drone-codec';
import { decodeMags, encodeMags, magBytes, type Mag } from './mag-codec';
import type { Drone } from '../drones';
import { MAX_CHARGES, ChargeHold, type Charge, type ChargeKind } from '../charges';
import { DOG_COATS, MAX_DOGS_PER_SNAPSHOT, type DogAct, type DogSnapshot } from '../dogs';
import { isBoat, VehicleModel } from '../boat';
import { HELI_HEALTH, MAX_HELIS, type HeliSnapshot } from '../heli';
import { MAX_TREASURES_PER_SNAPSHOT, type Treasure } from '../reef';
import { MAX_MARINE_PER_SNAPSHOT, type MarinePhase, type MarineSnapshot, type Species } from '../marine';
import { MAX_DROPS_PER_SNAPSHOT, type CashDrop } from '../economy';

export const MessageType = {
  Hello: HELLO_TYPE,
  Input: 2,
  Snapshot: 3,
  CasinoAction: CASINO_ACTION_TYPE,
  CasinoState: CASINO_STATE_TYPE,
  BankAction: BANK_ACTION_TYPE,
  BankState: BANK_STATE_TYPE,
  MarketAction: MARKET_ACTION_TYPE,
  MarketState: MARKET_STATE_TYPE,
  EstateAction: ESTATE_ACTION_TYPE,
  EstateState: ESTATE_STATE_TYPE,
  CourtState: COURT_STATE_TYPE,
  VolleyState: VOLLEY_STATE_TYPE,
  SkydiveState: SKYDIVE_STATE_TYPE,
  StuntEvent: STUNT_EVENT_TYPE,
  RaceState: RACE_STATE_TYPE,
  RaceAction: RACE_ACTION_TYPE,
  BirdState: BIRD_STATE_TYPE,
  PropState: PROP_STATE_TYPE,
  WallState: WALL_STATE_TYPE,
  Rebuild: REBUILD_TYPE,
  Topple: TOPPLE_TYPE,
  BuildingFire: BUILDING_FIRE_TYPE,
  SmuggleState: SMUGGLE_STATE_TYPE,
  ZombieState: ZOMBIE_STATE_TYPE,
  ZombieAction: ZOMBIE_ACTION_TYPE,
  SpearState: SPEAR_STATE_TYPE,
  Rides: RIDES_TYPE,
  SkateRun: SKATE_RUN_TYPE,
  GearAction: GEAR_ACTION_TYPE,
  GearState: GEAR_STATE_TYPE,
  GunStoreAction: GUN_STORE_ACTION_TYPE,
  GunStoreState: GUN_STORE_STATE_TYPE,
  DrinkAction: DRINK_ACTION_TYPE,
  DrinkState: DRINK_STATE_TYPE,
  FishMarketAction: FISH_MARKET_ACTION_TYPE,
  FishMarketState: FISH_MARKET_STATE_TYPE,
  TruckState: TRUCK_STATE_TYPE,
  FortGuns: FORT_GUNS_TYPE,
  TruckAction: TRUCK_ACTION_TYPE,
  FishingAction: FISHING_ACTION_TYPE,
  FishingState: FISHING_STATE_TYPE,
  FishingLines: FISHING_LINES_TYPE,
  SetLook: SET_LOOK_TYPE,
  Looks: LOOKS_TYPE,
  OwnerUnlock: OWNER_UNLOCK_TYPE,
  BountyState: BOUNTY_STATE_TYPE,
  Death: DEATH_TYPE,
  Join: JOIN_TYPE,
} as const;

/** Client → server: a batch of the most recent inputs (redundant, so a lost packet costs nothing). */
export interface InputMessage {
  type: typeof MessageType.Input;
  inputs: InputCommand[];
}

export interface PlayerSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  /** Vehicle they're in (driving, or riding along in `seat`), 0 on foot. */
  vehicle: number;
  /** Riding along in this passenger seat (seats.ts, 1 up). Left out at the wheel and on foot. */
  seat?: number;
  /** 0..100; 0 is dead. */
  health: number;
  /** Index into WEAPONS. */
  weapon: number;
  /** Rounds in the magazine. */
  ammo: number;
  reloading: boolean;
  /** Weapons they carry, a bit per WEAPONS index (weaponBit), 16 bits on the wire. Left out when sending means the starting set. */
  owned?: number;
  /** Knocked down: alive but on the ground, can't move or fire. */
  down: boolean;
  /** Police heat as this player's HUD shows it. Left out when sending means off. */
  wanted?: WantedView;
  /** Swimming (PlayerState's fields of the same names). Left out on foot. */
  mode?: number;
  air?: number;
  surfacing?: boolean;
  /** Wearing a scuba set: everyone draws the tank and mask; under water the tank breathes while it has air. */
  scuba?: boolean;
  /** Seconds of air left in the scuba tank (swim.ts SCUBA_TANK). Left out when full. */
  tank?: number;
  move?: number;
  side?: number;
  push?: number;
  /** Cash in their wallet, in whole dollars. Left out when sending means $0. */
  cash?: number;
  /** On a skateboard or bicycle (PlayerState's fields of the same names, ride.ts). Left out on foot. */
  ride?: number;
  speed?: number;
  steer?: number;
  airborne?: boolean;
  vy?: number;
  fakie?: boolean;
  grind?: number;
  trick?: number;
  trickTicks?: number;
  takeoff?: number;
  /** Pulling the driver out of this car (sim.ts carjack), and ticks until they're in. Left out when not. */
  jack?: number;
  jackTicks?: number;
  /** Where they aim, rad up positive (their view pitch), so everyone draws the gun pointing there. Left out means level. */
  aim?: number;
  /** Crouching or prone (stance.ts), and ticks left getting down or up. Left out standing. */
  stance?: number;
  stanceTicks?: number;
  /** Climbing or vaulting a ledge (ledge.ts): where the move ends. Sent only while mode is MoveMode.Ledge. */
  ledge?: Ledge;
  /** Flying a wingsuit (wingsuit.ts): the body's held pitch and bank. Sent (with `vy`) only in a glide. */
  wingPitch?: number;
  wingBank?: number;
  /** Flying the jet wing (jet-wing.ts): the turbines' throttle in spool steps and the fuel in ticks. Sent only then. */
  wingThrottle?: number;
  wingFuel?: number;
  /** At the wheel with the sidearm out of the window (drive-by.ts): the yaw they aim along. Left out otherwise. */
  driveBy?: number;
  /** Aiming down their gun's sights (Buttons.Sights): everyone draws the gun up at the eye. Left out when not. */
  sights?: boolean;
  /** Drunkenness 0..100 (drink.ts): everyone sees the sway, the drinker's own controls drift by it. Left out when sober. */
  drunk?: number;
  /** A drink in hand, just served (drink.ts): everyone draws the glass and the drinking pose. Left out when not. */
  drinking?: boolean;
  /** Wearing the jetpack (jetpack.ts), its fuel (units, left out when full), a flinch's ticks and the exhaust's thrust. */
  jetpack?: boolean;
  jetFuel?: number;
  jetCut?: number;
  jetThrust?: number;
  /** The diver scooter (scooter.ts): out, its motor turning, and its battery in ticks (left out when full). */
  scooter?: boolean;
  motor?: boolean;
  battery?: number;
}

/** A shot fired since the last snapshot, for tracers and hit effects. `target` is the player hit, 0 for none. */
export interface ShotEvent {
  shooter: number;
  from: [number, number, number];
  to: [number, number, number];
  target: number;
  head: boolean;
  /** The part hit (combat.ts HitZone), left out for the torso or a miss. */
  zone?: HitZone;
  /** The round killed and took that part off (a limb flies, a head bursts). Left out otherwise. */
  sever?: boolean;
  /** The car whose glass the round went in through (car-glass.ts): the pane cracks there. Left out otherwise. */
  car?: number;
  /** The round hit the person at that car's wheel (`target` is them if a player, 0 for a traffic driver). */
  seated?: boolean;
}

export interface VehicleSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  lateral: number;
  /** Yaw rate, rad/s (positive turns right). */
  spin: number;
  steer: number;
  /** Body attitude (rad) and its rates (rad/s): the suspension's state, so prediction replays it exactly. */
  pitch: number;
  pitchRate: number;
  roll: number;
  rollRate: number;
  driver: number;
  shift: number;
  /** 0..VEHICLE_HEALTH (250). */
  health: number;
  wrecked: boolean;
  /** Flattened under a tank (shared VehicleState.crushed); left out otherwise. */
  crushed?: boolean;
  /** Where the tank went over it (crush.ts), sent with `crushed`. */
  crush?: number;
  /** VehicleModel; left out for the Cheetah. */
  model?: number;
  /** Who sits at the wheel when no player does (a traffic driver): 0 nobody, else 1 + a street-cast look. */
  occupant: number;
  /** A police cruiser, and whether its lights and siren are on. */
  police: boolean;
  siren: boolean;
  /** Its horn is sounding. */
  horn?: boolean;
  /** Driven wheels spinning on the road, 0..1 in sixteenths (a burnout or power oversteer): smoke and squeal. */
  wheelspin?: number;
  /** Tank, 0..100 in tenths (fuel.ts). */
  fuel: number;
  /** In the air (off a raised leaf): vertical speed, m/s, float32. Left out on the ground. */
  vy?: number;
  /** Crumple zones (dents.ts), 0..255 each; left out while the car is untouched. */
  dents?: number[];
  /** Shot-out tyres (tyres.ts); left out with none. */
  flats?: number;
  /** Cracked and broken windows, two bits a pane (car-glass.ts); left out while every pane is whole. */
  glass?: number;
  /** The traffic driver (`occupant`) is dead, slumped at the wheel. */
  slumped?: boolean;
  /** A wrecked boat: seconds since it went up (quarter seconds, to WRECK_AGE_MAX), so a late joiner sees it as far gone as everyone else. Boats only. */
  wreckAge?: number;
  /** A tank's turret (rad from the hull's heading) and gun elevation (rad), or a HIMARS's pod traverse and elevation; sent for those only. */
  turret?: number;
  /** The destroyer's close-in mounts: traverse and elevation from her hull, a pair per mount slot (warship-mounts.ts). Model 12 only. */
  mounts?: number[];
  /** The destroyer's missile magazine: rounds left by mode, then re-arming 0..1 (warship-missiles.ts). Model 12 only. */
  magazine?: number[];
  gun?: number;
  /** Countermeasures left: an aircraft's flares (flares.ts) or a tank's smoke salvos (smoke.ts); sent for those only. */
  flares?: number;
  /** The baggage truck's suitcases aboard (baggage-truck.ts); sent for it only. */
  bags?: number;
}

/** A pedestrian (server NPC). `y` is always 0 on the wire. */
/** The protesters outside Ephue Bank (shared/world/ephue-protest.ts) have `look` from here (PROTEST_LOOK + their index), below the camp's 96. */
export const PROTEST_LOOK = 80;
/**
 * The people who live in the camp under the highway on Cayo Pilar (world/pilar-camp-people.ts) have `look` from here
 * up to LUCERO_LOOK: CAMP_LOOK + the street body they wear (an index into the street cast, below PED_LOOKS), drawn in
 * clothes worn by living outdoors.
 */
export const CAMP_LOOK = 96;
/** Whether a pedestrian's `look` is a camp resident's; their street body is `look - CAMP_LOOK`. */
export const isCampLook = (look: number): boolean => look >= CAMP_LOOK && look < LUCERO_LOOK;
/** Club Lucero's people (staff, queue, dancers, patrons) have `look` from here up to POLICE_LOOK (an index into LUCERO_BODIES). */
export const LUCERO_LOOK = 112;
export { LUCERO_ATHLETE_BODY } from '../leisure/athlete-look';
/** Officers ride in the pedestrian list with `look` from here up (an index into the police cast above it). */
export const POLICE_LOOK = 128;
/**
 * The cash truck's guards (and its driver) are officers to every rule, but wear the security firm's uniform: their
 * `look` runs from here, GUARD_LOOK + the body (below the infected's 192, so they're officers everywhere).
 */
export const GUARD_LOOK = 160;
const GUARD_LOOK_END = 192;
/** Whether an officer's `look` is a cash truck guard's. */
export const isGuardLook = (look: number): boolean => look >= GUARD_LOOK && look < GUARD_LOOK_END;
/** An officer's body (police or guard): the index into that cast. */
export const officerBody = (look: number): number => look - (isGuardLook(look) ? GUARD_LOOK : POLICE_LOOK);

export interface PedSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** 0..PED_HEALTH; 0 is dead (the body stays a while). */
  health: number;
  running: boolean;
  /** Knocked down: alive but on the ground (the client plays a ragdoll). */
  down: boolean;
  /** Cowering from danger: crouched where they stand, hands over their head. */
  cower?: boolean;
  /** One of the infected with its legs gone, dragging itself along. */
  crawl?: boolean;
  /** One of the infected lunging to bite (from the lunge's start until it lands). */
  bite?: boolean;
  /** At the Beach Club's party: what they're doing (shared/leisure/club-party.ts PartyAct), 0 or missing for anyone else. */
  act?: number;
  /** Which body: an index into the client's street cast, or POLICE_LOOK and up for officers. */
  look: number;
}

/** A traffic driver just thrown out through a windscreen: the person (a pedestrian id) and the throw's velocity, m/s, for their ragdoll. */
export interface EjectEvent {
  id: number;
  vx: number;
  vy: number;
  vz: number;
}
/** id, then vx, vy, vz in cm/s. */
const EJECT_BYTES = 2 + 2 + 2 + 2;
export const MAX_EJECTED = 255;

/**
 * A melee swing since the last snapshot. 'swing' is sent as it starts (so others see the wind-up);
 * 'person' and 'vehicle' when it lands, with what it hit. Misses send no second event. 'stomp' starts the head-stomp
 * finisher (dogs.ts): `target` is the pinned dog, the stomper is held in place for STOMP_TICKS, and the killing blow comes as a
 * 'person' swing with `sever` set to the head.
 */
export type SwingKind = 'swing' | 'person' | 'vehicle' | 'stomp';
export interface SwingEvent {
  attacker: number;
  kind: SwingKind;
  /** The person or vehicle hit, 0 for a 'swing'. */
  target: number;
  /** A killing cut that took a part off (combat.ts HitZone; a sword). Left out otherwise. */
  sever?: HitZone;
}

/** An explosion since the last snapshot, for the fireball, flash and shake. */
export interface BlastEvent {
  x: number;
  y: number;
  z: number;
}

/** Server → client. `ack` is the last input seq the server applied for the receiving player. */
export interface SnapshotMessage {
  type: typeof MessageType.Snapshot;
  tick: number;
  ack: number;
  players: PlayerSnapshot[];
  vehicles: VehicleSnapshot[];
  /**
   * Destroyed chunk ids this client hasn't been sent yet, in the order they fell. The server
   * tracks what each client has received, so a skipped snapshot never loses one.
   */
  chunks: number[];
  shots: ShotEvent[];
  blasts: BlastEvent[];
  peds: PedSnapshot[];
  /** Sea life near the receiving player (marine.ts). Missing encodes as none. */
  marine?: MarineSnapshot[];
  /** Bags of cash near this client (each client gets its own). Left out when sending means none. */
  drops?: CashDrop[];
  /** Melee swings and their hits. Left out when sending means none. */
  swings?: SwingEvent[];
  /** Every weapon lying on the ground (few, and small). Left out when sending means none. */
  pickups?: WeaponPickup[];
  /** Police helicopters in the air (or coming down). Left out when sending means none. */
  helis?: HeliSnapshot[];
  /** Treasure on the reef near this client. Left out when sending means none. */
  treasures?: Treasure[];
  /** Each bridge's leaf cycle by layout index (bridge.ts): phase and the tick it began. Left out when sending means none. */
  bridges?: BridgeState[];
  /** Window panes whose level changed that this client hasn't been sent (glass.ts glassEntry: the id with its level in the top two bits; level 0 is mended). A joiner gets every damaged pane, in pieces. Left out means none. */
  glass?: number[];
  /** Rockets in the air (rockets.ts): each one's launch, from which everyone works out where it is. Left out means none. */
  rockets?: readonly Rocket[];
  /** Everyone on fire (players and pedestrians by id), for the flames on their bodies. Left out means none. */
  burning?: readonly number[];
  /** Players spraying the flamethrower this tick, so everyone draws the stream. Left out means none. */
  flaming?: readonly number[];
  /** People falling rubble crushed since the last snapshot (players, pedestrians, officers, the infected, dogs, by id), for the gore. Left out means none. */
  squashed?: readonly number[];
  /** People a fall killed since the last snapshot (ids, as `squashed`): the body flattens on impact in a burst of blood and a spreading pool. Left out means none. */
  splatted?: readonly number[];
  /** Traffic drivers thrown out through a windscreen since the last snapshot (ejections.ts): the person and their launch. Left out means none. */
  ejected?: readonly EjectEvent[];
  /** Flare salvos still burning (flares.ts): each one's launch, from which everyone works out its flares. Left out means none. */
  flares?: readonly FlareSalvo[];
  /** Vehicles someone's seeker is on, has locked, or a homing missile is tracking (homing.ts Threat). Left out means none. */
  threats?: readonly Threat[];
  /** Tank smoke screens still standing (smoke.ts): each one's launch. Left out means none. */
  smoke?: readonly SmokeSalvo[];
  /** Thrown weapons in the air, fire on the ground, and who is winding up a throw (throw-codec.ts). */
  thrown?: ThrowSnapshot['thrown'];
  fires?: ThrowSnapshot['fires'];
  winding?: ThrowSnapshot['winding'];
  /** C4 and landmines out in the room (charges.ts). Left out means none. */
  charges?: readonly Charge[];
  /** Dogs (dogs.ts), every one in the room: there are few. Left out means none. */
  dogs?: readonly DogSnapshot[];
  /** Drones in the room (drones.ts), flying, landed, falling or wrecked. Left out means none. */
  drones?: readonly Drone[];
  /** The recipient's own magazine counts that changed since their last snapshot (mag-codec.ts). Left out means none. */
  mags?: readonly Mag[];
}

export type Message = HelloMessage | JoinMessage | InputMessage | SnapshotMessage | CasinoActionMessage | CasinoStateMessage | BankActionMessage | BankStateMessage | MarketActionMessage | MarketStateMessage | CourtStateMessage | EstateActionMessage | EstateStateMessage | VolleyStateMessage | SpearStateMessage | RidesMessage | SkateRunMessage | SkydiveStateMessage | GearActionMessage | GearStateMessage | GunStoreActionMessage | GunStoreStateMessage | DrinkActionMessage | DrinkStateMessage | ZombieStateMessage | ZombieActionMessage | SetLookMessage | LooksMessage | BirdStateMessage | PropStateMessage | WallStateMessage | RebuildMessage | ToppleMessage | BuildingFireMessage | OwnerUnlockMessage | BountyStateMessage | DeathMessage | StuntEventMessage | RaceStateMessage | RaceActionMessage | FishMarketActionMessage | FishMarketStateMessage | TruckStateMessage | TruckActionMessage | SmuggleStateMessage | FishingActionMessage | FishingStateMessage | FishingLinesMessage | FortGunsMessage;

const HEADER = 2;
/** Swim state: mode and flags, vault/climb ticks, push ticks, and breath. */
const SWIM_BYTES = 1 + 1 + 1 + 2 + 2;
/** Riders only, after the swim fields: ride, bits, speed, vy, bars, trick ticks, takeoff. */
/** A drive-by shooter's aim yaw (flag 0x20 of the weapon byte). */
const DRIVE_BY_BYTES = 2;
/** A ledge move's end (mode Ledge only): x, z, the top's height and the reach past the face, float32 each. */
const LEDGE_BYTES = 4 * 4;
const LEDGE_MODE = 7;
/** A wingsuit flight (a fall, MoveMode 6, with `side` WING: wingsuit.ts): vertical speed in cm/s, body pitch and bank at 1/127. */
const WING_BYTES = 2 + 1 + 1;
const FALL_MODE = 6;
/** A wing's jets, after its block: 0 for a wingsuit, else the jet wing's throttle + 1 (spool steps), then its fuel (ticks, uint16). */
const WING_JET_FLAG_BYTES = 1;
const WING_JET_BYTES = 2;
const hasWing = (p: { mode?: number; side?: number }): boolean => p.mode === FALL_MODE && p.side === WING;
const hasJet = (p: { mode?: number; side?: number; wingFuel?: number }): boolean => hasWing(p) && p.wingFuel !== undefined;
const RIDE_BYTES = 1 + 1 + 2 + 2 + 1 + 1 + 2;
const RIDING = 0x40;
const SCUBA = 0x80;
const INPUT_BYTES = 4 + 1 + 1 + 2 + 2 + 4 + 2 + 1 + 1;
// Positions are float32: centimetre precision across the whole ~600 m map. Velocities are int16 cm/s.
/** Carjack: the car being pulled open (u16) and ticks left (u8). */
const JACK_BYTES = 2 + 1;
/** Stance in bits 0-1, its ticks left in bits 2-7. */
const STANCE_BYTES = 1;
/** Drunkenness in the low 7 bits (0..100), a drink in hand in the top one. */
const DRUNK_BYTES = 1;
/** Jetpack worn (bit 0), its thrust (bits 1-2) and a flinch's ticks (bits 3-7). */
const JET_BYTES = 1;
const PLAYER_BYTES = 2 + 4 * 3 + 2 * 2 + 2 + 2 + 1 + 1 + 1 + 1 + 1 + 4 + 4 + SWIM_BYTES + JACK_BYTES + 1 + STANCE_BYTES + DRUNK_BYTES + JET_BYTES;
/** The jetpack's fuel (worn only) and its vertical speed (flying only). */
const JET_FUEL_BYTES = 2;
/** The jet byte's top bit: a scooter block follows (out in bit 14, motor in bit 15, the battery's ticks below). */
const SCOOTER_FLAG = 0x80;
const SCOOTER_BYTES = 2;
const SCOOTER_OUT = 0x4000;
const SCOOTER_MOTOR = 0x8000;
const SCOOTER_TICKS = 0x3fff;
const hasScooter = (p: PlayerSnapshot): boolean => !!p.scooter || p.battery !== undefined;
const JET_VY_BYTES = 2;
/** Flying on the pack: MoveMode.Fall (6) with side JET_SIDE. */
const jetFlying = (p: PlayerSnapshot): boolean => p.mode === 6 && p.side === JET_SIDE && !p.ride;
/** A plain fall (MoveMode.Fall with no side) carries its vertical speed: set only for a throw through a windscreen (fall.ts isThrown), 0 otherwise. */
const THROW_VY_BYTES = 2;
const plainFall = (p: PlayerSnapshot): boolean => p.mode === 6 && !p.side && !p.ride;
/** Aim pitch on the wire: a signed byte at this many steps per radian (±1.57 rad fits; 1/80 rad is under a degree). */
const AIM_SCALE = 80;
const SWING_KINDS: readonly SwingKind[] = ['swing', 'person', 'vehicle', 'stomp'];
const SWING_BYTES = 2 + 1 + 2;
export const MAX_SWINGS_PER_SNAPSHOT = 255;
const PICKUP_BYTES = 2 + 1 + 4 * 3;
/** Id, position, yaw, pitch, roll, health, searchlight target, flags. */
const HELI_BYTES = 2 + 4 * 3 + 2 + 2 + 2 + 2 + 2 + 1;
const TREASURE_BYTES = 2 + 1 + 4 * 3;
const DROP_BYTES = 2 + 4 * 3;
const HEAT_PHASES: readonly HeatPhase[] = ['off', 'clear', 'pursuit', 'search'];
const SHOT_BYTES = 2 + 4 * 6 + 2 + 1;
export const MAX_SHOTS_PER_SNAPSHOT = 255;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const VEHICLE_BYTES = 2 + 4 * 3 + 2 + 2 * 2 + 2 + 1 + 2 * 4 + 2 + 1 + 1 + 1 + 1 + 1 + 2;
/** A dented car's crumple zones follow it (top bit of the model byte): one byte per zone. */
const DENT_BYTES = 5;
const DENTED_BIT = 0x80;
/** A car in the air: its vertical speed follows (after any dents). */
const AIRBORNE_BIT = 0x40;
const MODEL_MASK = 0x1f;
/** Broken glass or a dead driver: two bytes follow (after the vertical speed): 12 bits of panes, then the slumped bit. */
const GLASS_BIT = 0x20;
const SLUMPED_BIT = 0x1000;
const glazed = (v: { glass?: number; slumped?: boolean }): boolean => !!v.glass || !!v.slumped;
/** A shot through a car's glass: the car's id follows. */
const SHOT_CAR_BIT = 0x40;
const SHOT_SEATED_BIT = 0x80;
/** A tank's turret yaw and gun elevation, after its other fields. */
const TURRET_BYTES = 4;
/** The destroyer also sends her close-in mounts' traverse and elevation after the 5-inch's: the Phalanx, then the 25 mm port and starboard (warship-mounts.ts). */
const MOUNT_BYTES = 4 * MOUNTS_AT_REST.length / 2;
/** And her magazine: land attack, anti-air and torpedo rounds left, and how far along re-arming is (0..255). */
const MAGAZINE_BYTES = 4;
const FLATS_SHIFT = 12;
/** Fuel takes 10 bits (0..1000 tenths); bit 11 says the car was crushed flat under a tank. */
const FUEL_MASK = 0x03ff;
const CRUSHED_BIT = 0x0800;
const dented = (v: { dents?: number[] }): boolean => !!v.dents?.some((d) => d > 0);
const BLAST_BYTES = 4 * 3;
/** A bridge's leaf phase and the ticks since it began. */
const BRIDGE_BYTES = 1 + 2;
/** A rocket: id, shooter, origin, direction as yaw and pitch, ticks since launch, kind (rockets.ts RocketKind). */
const ROCKET_BYTES = 2 + 2 + 4 * 3 + 2 + 2 + 2 + 1;
/** A flare salvo: id, aircraft, origin, the aircraft's velocity (cm/s), heading, ticks since it left. */
const SALVO_BYTES = 2 + 2 + 4 * 3 + 2 * 3 + 2 + 1;
/** An aircraft's flares left, after its other fields. */
const FLARE_COUNT_BYTES = 1;
/** A tank's turret and gun, a HIMARS's pod traverse and elevation (himars.ts), the destroyer's 5-inch mount (warship-guns.ts) or a coastal gun's (coastal-guns.ts): the turret bytes follow its other fields. */
const aimed = (m: number | undefined): boolean => m === VehicleModel.Tank || m === VehicleModel.Himars || m === VehicleModel.Destroyer || m === VehicleModel.CoastalGun;
const flying = (m: number | undefined): boolean => m === VehicleModel.Apache || m === VehicleModel.BlackHawk || m === VehicleModel.F35B || m === VehicleModel.Tank;
/** The baggage truck's load: one byte of bags aboard, after its other fields. */
const BAG_COUNT_BYTES = 1;
const loaded = (m: number | undefined): boolean => m === VehicleModel.BaggageTruck;
/** A wrecked boat carries how long ago it went up, in quarter seconds (to WRECK_AGE_MAX), so every client sees its wreck at the same point. */
const WRECK_AGE_BYTES = 1;
const WRECK_AGE_STEP = 4;
export const WRECK_AGE_MAX = 255 / WRECK_AGE_STEP;
const boatWreck = (v: { wrecked: boolean; model?: number | undefined }): boolean => v.wrecked && isBoat({ model: v.model ?? 0 });
/** A threat: the vehicle, its level, and the missile tracking it (0 for none). */
const THREAT_BYTES = 2 + 1 + 2;
/** A smoke salvo: id, tank, origin, the turret's heading, ticks since it fired. */
const SMOKE_BYTES = 2 + 2 + 4 * 3 + 2 + 2;
/**
 * A charge: id, owner, flags (kind, hold, armed), what it's stuck to, its world position, then its place in that
 * frame (mm) or, flying, its throw velocity (cm/s), its face's normal (int8 each), and ticks since it was thrown or stuck.
 */
const CHARGE_BYTES = 2 + 2 + 1 + 2 + 4 * 3 + 2 * 3 + 3 + 2;
const CHARGE_ARMED = 0x10;
const int16 = (n: number): number => Math.max(-32768, Math.min(32767, Math.round(n)));
const int8 = (n: number): number => Math.max(-127, Math.min(127, Math.round(n * 127)));
/** id, x, z, y (cm), yaw, speed (1/20 m/s), act + down + coat, health, owner. */
const DOG_BYTES = 2 + 4 + 4 + 2 + 2 + 1 + 1 + 1 + 2;
export const MAX_BRIDGES = 8;
const PED_BYTES = 2 + 4 + 4 + 2 + 1 + 1 + 1;
export const MAX_PEDS_PER_SNAPSHOT = 255;
/** id, species and phase, x and z (float32), y (cm), yaw, pitch, target. */
const MARINE_BYTES = 1 + 1 + 4 + 4 + 2 + 2 + 1 + 2;
/** Pitch on the wire: int8 at 1/50 rad (±2.5 rad). */
const PITCH_SCALE = 50;
export const MAX_BLASTS_PER_SNAPSHOT = 255;
const TWO_PI = Math.PI * 2;
/** The server sends a long backlog (a late joiner after a lot of damage) over several snapshots. */
export const MAX_CHUNKS_PER_SNAPSHOT = 1024;
/** Broken panes sent in one snapshot at most; the rest follow in the next ones. */
export const MAX_GLASS_PER_SNAPSHOT = 512;

const quantAxis = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 127);
export const quantYaw = (yaw: number): number => Math.round((((yaw % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI * 65536) & 0xffff;
export const yawFrom = (q: number): number => {
  const yaw = (q / 65536) * TWO_PI;
  return yaw > Math.PI ? yaw - TWO_PI : yaw;
};
/** A weapon select on the wire: 0 for none, else the index + 1. */
const quantSelect = (w: number | undefined): number => (w === undefined || w < 0 || w > 254 || !Number.isInteger(w) ? 0 : w + 1);
const quantPitch = (p: number): number => Math.max(-15708, Math.min(15708, Math.round(p * 10000)));
export const quantVel = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 100)));
/** Signed 16-bit fixed point at `scale` steps per unit. */
const quant16 = (v: number, scale: number): number => Math.max(-32768, Math.min(32767, Math.round(v * scale)));
const SPIN_SCALE = 1000;
const ATTITUDE_SCALE = 10000;
const ATTITUDE_RATE_SCALE = 1000;

export class ProtocolError extends Error {}

/**
 * Puts a player's state on the snapshot's grid (float32 position, centimetre-per-second velocity,
 * the wire's yaw steps). The simulation does this after every step, so a snapshot carries the
 * server's state exactly and the client's replay starts from the very same numbers: walking along a
 * wall, a few micrometres' difference could otherwise turn into a different slide.
 */
/** A player whose snapshot carries a ledge move's end: mid-climb, with it known. */
const hasLedge = (p: PlayerSnapshot): boolean => p.mode === LEDGE_MODE && p.ledge !== undefined;

export function snapPlayerToWire(p: { x: number; y: number; z: number; vx: number; vz: number; yaw: number }): void {
  p.x = Math.fround(p.x);
  p.y = Math.fround(p.y);
  p.z = Math.fround(p.z);
  p.vx = quantVel(p.vx) / 100;
  p.vz = quantVel(p.vz) / 100;
  p.yaw = yawFrom(quantYaw(p.yaw));
}

/** The sim keeps breath on this grid (swim.ts), so it crosses the wire exactly. */
const AIR_SCALE = 1200;
const AIR_FULL = 0xffff;
/** The tank is on swim.ts's SCUBA_TANK_SCALE grid, so it crosses exactly too. */
const TANK_WIRE_SCALE = 90;

function writeSwim(view: DataView, o: number, p: PlayerSnapshot): number {
  // Mode in bits 0-1 and 5 (0..7), surfacing in bit 2, side (or the dive's phase) in bits 3-4, riding in bit 6, scuba worn in bit 7.
  const mode = p.mode ?? 0;
  view.setUint8(o++, (mode & 3) | ((mode & 4) << 3) | (p.surfacing ? 4 : 0) | (((p.side ?? 0) & 3) << 3) | (p.ride ? RIDING : 0) | (p.scuba ? SCUBA : 0));
  view.setUint8(o++, Math.max(0, Math.min(255, p.move ?? 0)));
  view.setUint8(o++, Math.max(0, Math.min(255, p.push ?? 0)));
  view.setUint16(o, p.air === undefined ? AIR_FULL : Math.max(0, Math.min(AIR_FULL - 1, Math.round(p.air * AIR_SCALE)))); o += 2;
  view.setUint16(o, p.tank === undefined ? AIR_FULL : Math.max(0, Math.min(AIR_FULL - 1, Math.round(p.tank * TANK_WIRE_SCALE)))); o += 2;
  if (!p.ride) return o;
  view.setUint8(o++, p.ride & 0xff);
  view.setUint8(o++, (p.airborne ? 1 : 0) | (p.fakie ? 2 : 0) | (((p.grind ?? 0) & 3) << 2) | (((p.trick ?? 0) & 3) << 4) | (p.takeoff !== undefined ? 0x40 : 0));
  view.setInt16(o, quantVel(p.speed ?? 0)); o += 2;
  view.setInt16(o, quantVel(p.vy ?? 0)); o += 2;
  view.setInt8(o++, quantAxis(p.steer ?? 0));
  view.setUint8(o++, Math.max(0, Math.min(255, p.trickTicks ?? 0)));
  view.setUint16(o, quantYaw(p.takeoff ?? 0)); o += 2;
  return o;
}

function readRide(view: DataView, o: number, p: PlayerSnapshot): number {
  p.ride = view.getUint8(o++);
  const bits = view.getUint8(o++);
  p.speed = view.getInt16(o) / 100; o += 2;
  const vy = view.getInt16(o) / 100; o += 2;
  p.steer = view.getInt8(o++) / 127;
  const ticks = view.getUint8(o++);
  const takeoff = yawFrom(view.getUint16(o)); o += 2;
  if (bits & 1) p.airborne = true;
  if (bits & 2) p.fakie = true;
  if ((bits >> 2) & 3) p.grind = (bits >> 2) & 3;
  if ((bits >> 4) & 3) p.trick = (bits >> 4) & 3;
  if (bits & 0x40) p.takeoff = takeoff;
  if (vy) p.vy = vy;
  if (ticks) p.trickTicks = ticks;
  return o;
}

/** Reads the swim fields; returns the new offset, and whether a ride block follows. */
function readSwim(view: DataView, o: number, p: PlayerSnapshot): [number, boolean] {
  const bits = view.getUint8(o++);
  const move = view.getUint8(o++);
  const push = view.getUint8(o++);
  const air = view.getUint16(o); o += 2;
  const tank = view.getUint16(o); o += 2;
  const mode = (bits & 3) | ((bits >> 3) & 4);
  if (mode) p.mode = mode;
  if (bits & 4) p.surfacing = true;
  if (bits & SCUBA) p.scuba = true;
  if (mode >= 2) p.side = (bits >> 3) & 3;
  if (move) p.move = move;
  if (push) p.push = push;
  if (air !== AIR_FULL) p.air = air / AIR_SCALE;
  if (tank !== AIR_FULL) p.tank = tank / TANK_WIRE_SCALE;
  return [o, (bits & RIDING) !== 0];
}

export function encode(message: Message): ArrayBuffer {
  let size = HEADER;
  if (message.type === MessageType.Hello) size += helloSize(message);
  else if (message.type === MessageType.Join) size += joinSize(message);
  else if (message.type === MessageType.Input) size += 1 + message.inputs.length * INPUT_BYTES;
  else if (message.type === MessageType.CasinoAction || message.type === MessageType.CasinoState) size += casinoSize(message);
  else if (message.type === MessageType.BankAction || message.type === MessageType.BankState) size += bankSize(message);
  else if (message.type === MessageType.MarketAction || message.type === MessageType.MarketState) size += marketSize(message);
  else if (message.type === MessageType.EstateAction || message.type === MessageType.EstateState) size += estateSize(message);
  else if (message.type === MessageType.SkydiveState) size += skydiveSize(message);
  else if (message.type === MessageType.StuntEvent) size += stuntSize();
  else if (message.type === MessageType.RaceState) size += raceStateSize(message);
  else if (message.type === MessageType.RaceAction) size += raceActionSize();
  else if (message.type === MessageType.ZombieState || message.type === MessageType.ZombieAction) size += zombieSize(message);
  else if (message.type === MessageType.CourtState) size += courtSize(message);
  else if (message.type === MessageType.VolleyState) size += volleySize(message);
  else if (message.type === MessageType.Rides) size += ridesSize(message);
  else if (message.type === MessageType.SkateRun) size += skateRunSize();
  else if (message.type === MessageType.SpearState) size += spearSize(message);
  else if (message.type === MessageType.BirdState) size += birdSize(message);
  else if (message.type === MessageType.PropState) size += propSize(message);
  else if (message.type === MessageType.WallState) size += wallSize(message);
  else if (message.type === MessageType.Rebuild) size += rebuildSize(message);
  else if (message.type === MessageType.Topple) size += toppleSize(message);
  else if (message.type === MessageType.Death) size += deathSize(message);
  else if (message.type === MessageType.BuildingFire) size += buildingFireSize(message);
  else if (message.type === MessageType.BountyState) size += bountySize(message);
  else if (message.type === MessageType.SmuggleState) size += smuggleStateSize(message);
  else if (message.type === MessageType.GearAction || message.type === MessageType.GearState) size += gearSize(message);
  else if (message.type === MessageType.GunStoreAction || message.type === MessageType.GunStoreState) size += gunStoreSize(message);
  else if (message.type === MessageType.DrinkAction || message.type === MessageType.DrinkState) size += drinkSize(message);
  else if (message.type === MessageType.FishMarketAction || message.type === MessageType.FishMarketState) size += fishMarketSize(message);
  else if (message.type === MessageType.TruckAction || message.type === MessageType.TruckState) size += truckSize(message);
  else if (message.type === MessageType.FortGuns) size += fortGunsSize(message);
  else if (message.type === MessageType.FishingAction || message.type === MessageType.FishingState || message.type === MessageType.FishingLines) size += fishingSize(message);
  else if (message.type === MessageType.SetLook || message.type === MessageType.Looks || message.type === MessageType.OwnerUnlock) size += lookSize(message);
  else size += 4 + 4 + 2 + message.players.length * PLAYER_BYTES + message.players.filter((p) => p.ride).length * RIDE_BYTES + message.players.filter((p) => p.driveBy !== undefined).length * DRIVE_BY_BYTES + message.players.filter(hasLedge).length * LEDGE_BYTES + message.players.filter((p) => p.jetpack).length * JET_FUEL_BYTES + message.players.filter(hasScooter).length * SCOOTER_BYTES + message.players.filter(jetFlying).length * JET_VY_BYTES + message.players.filter(plainFall).length * THROW_VY_BYTES + message.players.filter(hasWing).length * (WING_BYTES + WING_JET_FLAG_BYTES) + message.players.filter(hasJet).length * WING_JET_BYTES + 1 + message.vehicles.length * VEHICLE_BYTES + message.vehicles.filter(dented).length * DENT_BYTES + message.vehicles.filter((v) => v.vy !== undefined).length * 4 + message.vehicles.filter((v) => aimed(v.model)).length * TURRET_BYTES + message.vehicles.filter((v) => v.model === VehicleModel.Destroyer).length * (MOUNT_BYTES + MAGAZINE_BYTES) + message.vehicles.filter((v) => flying(v.model)).length * FLARE_COUNT_BYTES + message.vehicles.filter((v) => loaded(v.model)).length * BAG_COUNT_BYTES + message.vehicles.filter(boatWreck).length * WRECK_AGE_BYTES + message.vehicles.filter(glazed).length * 2 + message.vehicles.filter((v) => v.crushed).length * CRUSH_BYTES + 2 + message.chunks.length * 4 + 1 + message.shots.length * SHOT_BYTES + message.shots.filter((s) => s.car !== undefined).length * 2 + 1 + message.blasts.length * BLAST_BYTES + 1 + message.peds.length * PED_BYTES + 1 + (message.drops?.length ?? 0) * DROP_BYTES + 1 + (message.swings?.length ?? 0) * SWING_BYTES + 1 + (message.pickups?.length ?? 0) * PICKUP_BYTES + 1 + (message.marine?.length ?? 0) * MARINE_BYTES + 1 + (message.helis?.length ?? 0) * HELI_BYTES + 1 + (message.treasures?.length ?? 0) * TREASURE_BYTES + 1 + (message.bridges?.length ?? 0) * BRIDGE_BYTES + 2 + (message.glass?.length ?? 0) * 4 + 1 + (message.rockets?.length ?? 0) * ROCKET_BYTES + 1 + (message.burning?.length ?? 0) * 2 + 1 + (message.flaming?.length ?? 0) * 2 + 1 + (message.squashed?.length ?? 0) * 2 + 1 + (message.splatted?.length ?? 0) * 2 + 1 + (message.ejected?.length ?? 0) * EJECT_BYTES + 1 + (message.flares?.length ?? 0) * SALVO_BYTES + 1 + (message.threats?.length ?? 0) * THREAT_BYTES + 1 + (message.smoke?.length ?? 0) * SMOKE_BYTES + 1 + (message.charges?.length ?? 0) * CHARGE_BYTES + throwBytes(message) + 1 + (message.dogs?.length ?? 0) * DOG_BYTES + droneBytes(message.drones) + magBytes(message.mags);
  const buffer = new ArrayBuffer(size);
  const view = new DataView(buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, message.type);
  let o = HEADER;
  if (message.type === MessageType.Hello) {
    writeHello(message, view, o);
  } else if (message.type === MessageType.Join) {
    writeJoin(message, view, o);
  } else if (message.type === MessageType.Input) {
    if (message.inputs.length > 255) throw new ProtocolError('too many inputs in one message');
    view.setUint8(o++, message.inputs.length);
    for (const input of message.inputs) {
      view.setUint32(o, input.seq >>> 0); o += 4;
      view.setInt8(o++, quantAxis(input.moveX));
      view.setInt8(o++, quantAxis(input.moveZ));
      view.setUint16(o, quantYaw(input.yaw)); o += 2;
      view.setInt16(o, quantPitch(input.pitch ?? 0)); o += 2;
      view.setUint32(o, (input.view ?? 0) >>> 0); o += 4;
      view.setUint16(o, input.buttons & 0xffff); o += 2;
      view.setUint8(o++, quantSelect(input.select));
      view.setInt8(o++, quantAxis(input.stick ?? 0));
    }
  } else if (message.type === MessageType.CasinoAction || message.type === MessageType.CasinoState) {
    writeCasino(message, view, o);
  } else if (message.type === MessageType.BankAction || message.type === MessageType.BankState) {
    writeBank(message, view, o);
  } else if (message.type === MessageType.MarketAction || message.type === MessageType.MarketState) {
    writeMarket(message, view, o);
  } else if (message.type === MessageType.SkydiveState) {
    writeSkydive(message, view, o);
  } else if (message.type === MessageType.StuntEvent) {
    writeStunt(message, view, o);
  } else if (message.type === MessageType.RaceState) {
    writeRaceState(message, view, o);
  } else if (message.type === MessageType.RaceAction) {
    writeRaceAction(message, view, o);
  } else if (message.type === MessageType.ZombieState || message.type === MessageType.ZombieAction) {
    writeZombie(message, view, o);
  } else if (message.type === MessageType.EstateAction || message.type === MessageType.EstateState) {
    writeEstate(message, view, o);
  } else if (message.type === MessageType.CourtState) {
    writeCourt(message, view, o);
  } else if (message.type === MessageType.VolleyState) {
    writeVolley(message, view, o);
  } else if (message.type === MessageType.SpearState) {
    writeSpear(message, view, o);
  } else if (message.type === MessageType.BirdState) {
    writeBirds(message, view, o);
  } else if (message.type === MessageType.PropState) {
    writeProps(message, view, o);
  } else if (message.type === MessageType.WallState) {
    writeWalls(message, view, o);
  } else if (message.type === MessageType.Rebuild) {
    writeRebuild(message, view, o);
  } else if (message.type === MessageType.Topple) {
    writeTopple(message, view, o);
  } else if (message.type === MessageType.Death) {
    writeDeath(message, view, o);
  } else if (message.type === MessageType.BuildingFire) {
    writeBuildingFire(message, view, o);
  } else if (message.type === MessageType.BountyState) {
    writeBounty(message, view, o);
  } else if (message.type === MessageType.SmuggleState) {
    writeSmuggleState(message, view, o);
  } else if (message.type === MessageType.GearAction || message.type === MessageType.GearState) {
    writeGear(message, view, o);
  } else if (message.type === MessageType.GunStoreAction || message.type === MessageType.GunStoreState) {
    writeGunStore(message, view, o);
  } else if (message.type === MessageType.DrinkAction || message.type === MessageType.DrinkState) {
    writeDrink(message, view, o);
  } else if (message.type === MessageType.FishMarketAction || message.type === MessageType.FishMarketState) {
    writeFishMarket(message, view, o);
  } else if (message.type === MessageType.TruckAction || message.type === MessageType.TruckState) {
    writeTruck(message, view, o);
  } else if (message.type === MessageType.FortGuns) {
    writeFortGuns(message, view, o);
  } else if (message.type === MessageType.FishingAction || message.type === MessageType.FishingState || message.type === MessageType.FishingLines) {
    writeFishing(message, view, o);
  } else if (message.type === MessageType.SetLook || message.type === MessageType.Looks || message.type === MessageType.OwnerUnlock) {
    writeLookMessage(message, view, o);
  } else if (message.type === MessageType.Rides) {
    writeRides(message, view, o);
  } else if (message.type === MessageType.SkateRun) {
    writeSkateRun(message, view, o);
  } else {
    view.setUint32(o, message.tick); o += 4;
    view.setUint32(o, message.ack >>> 0); o += 4;
    view.setUint16(o, message.players.length); o += 2;
    for (const p of message.players) {
      view.setUint16(o, p.id); o += 2;
      view.setFloat32(o, p.x); o += 4;
      view.setFloat32(o, p.y); o += 4;
      view.setFloat32(o, p.z); o += 4;
      view.setInt16(o, quantVel(p.vx)); o += 2;
      view.setInt16(o, quantVel(p.vz)); o += 2;
      view.setUint16(o, quantYaw(p.yaw)); o += 2;
      view.setUint16(o, p.vehicle); o += 2;
      view.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(p.health))));
      view.setUint8(o++, (p.weapon & 0x1f) | (p.driveBy !== undefined ? 0x20 : 0) | (p.down ? 0x40 : 0) | (p.reloading ? 0x80 : 0));
      view.setUint8(o++, Math.max(0, Math.min(255, p.ammo)));
      const wanted = p.wanted ?? WANTED_OFF;
      view.setUint8(o++, (Math.max(0, Math.min(7, wanted.stars)) & 7) | (HEAT_PHASES.indexOf(wanted.phase) << 3));
      view.setUint8(o++, Math.max(0, Math.min(255, wanted.escape)));
      view.setUint32(o, Math.max(0, Math.min(0xffffffff, Math.floor(p.cash ?? 0)))); o += 4;
      view.setUint32(o, (p.owned ?? STARTING_WEAPONS) >>> 0); o += 4;
      o = writeSwim(view, o, p);
      view.setUint16(o, p.jack ?? 0); o += 2;
      view.setUint8(o++, Math.max(0, Math.min(255, p.jackTicks ?? 0)));
      view.setInt8(o++, Math.max(-127, Math.min(127, Math.round((p.aim ?? 0) * AIM_SCALE))));
      // Stance in the low 2 bits, ticks getting down or up (at most 18) in the next 5, aiming down the sights in the top one.
      // In a vehicle nobody crouches: the low 7 bits carry the passenger seat there instead.
      view.setUint8(o++, (p.vehicle ? Math.max(0, Math.min(0x7f, p.seat ?? 0)) : ((p.stance ?? 0) & 3) | (Math.max(0, Math.min(31, p.stanceTicks ?? 0)) << 2)) | (p.sights ? 0x80 : 0));
      view.setUint8(o++, (Math.max(0, Math.min(127, Math.round(p.drunk ?? 0)))) | (p.drinking ? 0x80 : 0));
      // The flinch is at most 15 ticks (JET_CUT_TICKS), so bits 3-6; bit 7 says a scooter block follows.
      view.setUint8(o++, (p.jetpack ? 1 : 0) | (((p.jetThrust ?? 0) & 3) << 1) | (Math.max(0, Math.min(15, p.jetCut ?? 0)) << 3) | (hasScooter(p) ? SCOOTER_FLAG : 0));
      if (p.driveBy !== undefined) {
        view.setUint16(o, quantYaw(p.driveBy)); o += 2;
      }
      if (hasLedge(p)) {
        view.setFloat32(o, p.ledge!.x); o += 4;
        view.setFloat32(o, p.ledge!.z); o += 4;
        view.setFloat32(o, p.ledge!.top); o += 4;
        view.setFloat32(o, p.ledge!.reach); o += 4;
      }
      if (p.jetpack) {
        view.setUint16(o, Math.max(0, Math.min(0xffff, p.jetFuel ?? JET_FUEL_FULL))); o += 2;
      }
      if (hasScooter(p)) {
        view.setUint16(o, Math.max(0, Math.min(SCOOTER_TICKS, Math.round(p.battery ?? SCOOTER_TICKS))) | (p.scooter ? SCOOTER_OUT : 0) | (p.motor ? SCOOTER_MOTOR : 0)); o += 2;
      }
      if (jetFlying(p)) {
        view.setInt16(o, quantVel(p.vy ?? 0)); o += 2;
      }
      if (plainFall(p)) {
        // A throw's vy is never exactly 0 on the wire's grid while it flies (0 means "no throw"): nudge a crossing of 0.
        const vy = p.vy === undefined ? 0 : quantVel(p.vy) || -1;
        view.setInt16(o, vy); o += 2;
      }
      if (hasWing(p)) {
        view.setInt16(o, quantVel(p.vy ?? 0)); o += 2;
        view.setInt8(o++, quantAxis(p.wingPitch ?? 0));
        view.setInt8(o++, quantAxis(p.wingBank ?? 0));
        view.setUint8(o++, hasJet(p) ? 1 + Math.max(0, Math.min(254, p.wingThrottle ?? 0)) : 0);
      }
      if (hasJet(p)) {
        view.setUint16(o, Math.max(0, Math.min(0xffff, p.wingFuel ?? 0))); o += 2;
      }
    }
    if (message.vehicles.length > 255) throw new ProtocolError('too many vehicles in one snapshot');
    view.setUint8(o++, message.vehicles.length);
    for (const v of message.vehicles) {
      view.setUint16(o, v.id); o += 2;
      view.setFloat32(o, v.x); o += 4;
      view.setFloat32(o, v.y); o += 4;
      view.setFloat32(o, v.z); o += 4;
      view.setUint16(o, quantYaw(v.yaw)); o += 2;
      view.setInt16(o, quantVel(v.speed)); o += 2;
      view.setInt16(o, quantVel(v.lateral)); o += 2;
      view.setInt16(o, quant16(v.spin, SPIN_SCALE)); o += 2;
      view.setInt8(o++, quantAxis(v.steer));
      view.setInt16(o, quant16(v.pitch, ATTITUDE_SCALE)); o += 2;
      view.setInt16(o, quant16(v.pitchRate, ATTITUDE_RATE_SCALE)); o += 2;
      view.setInt16(o, quant16(v.roll, ATTITUDE_SCALE)); o += 2;
      view.setInt16(o, quant16(v.rollRate, ATTITUDE_RATE_SCALE)); o += 2;
      view.setUint16(o, v.driver); o += 2;
      view.setUint8(o++, Math.min(255, Math.round(v.shift * 100)));
      view.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(v.health))));
      const dent = dented(v);
      view.setUint8(o++, (v.wrecked ? 1 : 0) | (v.police ? 2 : 0) | (v.siren ? 4 : 0) | (v.horn ? 8 : 0) | (Math.round(clamp01(v.wheelspin ?? 0) * 15) << 4));
      view.setUint8(o++, ((v.model ?? 0) & MODEL_MASK) | (dent ? DENTED_BIT : 0) | (v.vy !== undefined ? AIRBORNE_BIT : 0) | (glazed(v) ? GLASS_BIT : 0));
      view.setUint8(o++, Math.max(0, Math.min(255, v.occupant)));
      // Fuel needs 10 bits (0..1000 tenths); bit 11 is a crushed car, and the top 4 carry the flat tyres.
      view.setUint16(o, fuelTenths(v) | (v.crushed ? CRUSHED_BIT : 0) | (((v.flats ?? 0) & ALL_WHEELS) << FLATS_SHIFT)); o += 2;
      if (dent) for (let z = 0; z < DENT_BYTES; z++) view.setUint8(o++, Math.max(0, Math.min(255, Math.round(v.dents![z] ?? 0))));
      if (v.vy !== undefined) {
        view.setFloat32(o, v.vy); o += 4;
      }
      if (glazed(v)) {
        view.setUint16(o, ((v.glass ?? 0) & 0xfff) | (v.slumped ? SLUMPED_BIT : 0)); o += 2;
      }
      if (v.crushed) for (const b of crushBytes(v.crush)) view.setUint8(o++, b);
      if (aimed(v.model)) {
        view.setUint16(o, quantYaw(v.turret ?? 0)); o += 2;
        view.setInt16(o, quantPitch(v.gun ?? 0)); o += 2;
      }
      if (v.model === VehicleModel.Destroyer) {
        for (let k = 0; k < MOUNTS_AT_REST.length; k += 2) {
          view.setUint16(o, quantYaw(v.mounts?.[k] ?? MOUNTS_AT_REST[k]!)); o += 2;
          view.setInt16(o, quantPitch(v.mounts?.[k + 1] ?? 0)); o += 2;
        }
        for (let k = 0; k < 3; k++) view.setUint8(o++, Math.max(0, Math.min(255, Math.round(v.magazine?.[k] ?? 0))));
        view.setUint8(o++, Math.max(0, Math.min(255, Math.round((v.magazine?.[3] ?? 0) * 255))));
      }
      if (flying(v.model)) view.setUint8(o++, Math.max(0, Math.min(255, Math.round(v.flares ?? 0))));
      if (loaded(v.model)) view.setUint8(o++, Math.max(0, Math.min(255, Math.round(v.bags ?? 0))));
      if (boatWreck(v)) view.setUint8(o++, Math.max(0, Math.min(255, Math.round((v.wreckAge ?? 0) * WRECK_AGE_STEP))));
    }
    if (message.chunks.length > MAX_CHUNKS_PER_SNAPSHOT) throw new ProtocolError('too many chunks in one snapshot');
    view.setUint16(o, message.chunks.length); o += 2;
    // 32-bit: a lazy district's chunk ids carry its slot over the low 16 bits (destruction.ts DISTRICT_ID_SHIFT).
    for (const id of message.chunks) {
      view.setUint32(o, id); o += 4;
    }
    if (message.shots.length > MAX_SHOTS_PER_SNAPSHOT) throw new ProtocolError('too many shots in one snapshot');
    view.setUint8(o++, message.shots.length);
    for (const shot of message.shots) {
      view.setUint16(o, shot.shooter); o += 2;
      for (const v of [...shot.from, ...shot.to]) {
        view.setFloat32(o, v); o += 4;
      }
      view.setUint16(o, shot.target); o += 2;
      view.setUint8(o++, (shot.head ? 1 : 0) | ((shot.zone ?? 0) << 1) | (shot.sever ? 0x20 : 0) | (shot.car !== undefined ? SHOT_CAR_BIT : 0) | (shot.seated ? SHOT_SEATED_BIT : 0));
      if (shot.car !== undefined) {
        view.setUint16(o, shot.car); o += 2;
      }
    }
    if (message.blasts.length > MAX_BLASTS_PER_SNAPSHOT) throw new ProtocolError('too many blasts in one snapshot');
    view.setUint8(o++, message.blasts.length);
    for (const b of message.blasts) {
      view.setFloat32(o, b.x); o += 4;
      view.setFloat32(o, b.y); o += 4;
      view.setFloat32(o, b.z); o += 4;
    }
    if (message.peds.length > MAX_PEDS_PER_SNAPSHOT) throw new ProtocolError('too many pedestrians in one snapshot');
    view.setUint8(o++, message.peds.length);
    for (const p of message.peds) {
      view.setUint16(o, p.id); o += 2;
      view.setFloat32(o, p.x); o += 4;
      view.setFloat32(o, p.z); o += 4;
      view.setUint16(o, quantYaw(p.yaw)); o += 2;
      // Health in the low 7 bits (rounded up, so a sliver never reads as dead), running in the top bit.
      view.setUint8(o++, Math.max(0, Math.min(127, Math.ceil(p.health))) | (p.running ? 0x80 : 0));
      view.setUint8(o++, p.look & 0xff);
      view.setUint8(o++, (p.down ? 1 : 0) | (p.cower ? 2 : 0) | (p.crawl ? 4 : 0) | (p.bite ? 8 : 0) | (((p.act ?? 0) & 7) << 4));
    }
    const drops = message.drops ?? [];
    if (drops.length > MAX_DROPS_PER_SNAPSHOT) throw new ProtocolError('too many cash drops in one snapshot');
    view.setUint8(o++, drops.length);
    for (const d of drops) {
      view.setUint16(o, d.id); o += 2;
      view.setFloat32(o, d.x); o += 4;
      view.setFloat32(o, d.y); o += 4;
      view.setFloat32(o, d.z); o += 4;
    }
    const swings = message.swings ?? [];
    if (swings.length > MAX_SWINGS_PER_SNAPSHOT) throw new ProtocolError('too many swings in one snapshot');
    view.setUint8(o++, swings.length);
    for (const s of swings) {
      view.setUint16(o, s.attacker); o += 2;
      // Kind in the low two bits; a severing cut's zone above, flagged by 0x40.
      view.setUint8(o++, SWING_KINDS.indexOf(s.kind) | (s.sever !== undefined ? 0x40 | (s.sever << 2) : 0));
      view.setUint16(o, s.target); o += 2;
    }
    const pickups = message.pickups ?? [];
    if (pickups.length > MAX_PICKUPS_PER_SNAPSHOT) throw new ProtocolError('too many pickups in one snapshot');
    view.setUint8(o++, pickups.length);
    for (const k of pickups) {
      view.setUint16(o, k.id); o += 2;
      view.setUint8(o++, k.weapon);
      view.setFloat32(o, k.x); o += 4;
      view.setFloat32(o, k.y); o += 4;
      view.setFloat32(o, k.z); o += 4;
    }
    const marine = message.marine ?? [];
    if (marine.length > MAX_MARINE_PER_SNAPSHOT) throw new ProtocolError('too many animals in one snapshot');
    view.setUint8(o++, marine.length);
    for (const a of marine) {
      view.setUint8(o++, a.id & 0xff);
      view.setUint8(o++, (a.species & 7) | ((a.phase & 15) << 3));
      view.setFloat32(o, a.x); o += 4;
      view.setFloat32(o, a.z); o += 4;
      view.setInt16(o, Math.round(Math.max(-327, Math.min(327, a.y)) * 100)); o += 2;
      view.setUint16(o, quantYaw(a.yaw)); o += 2;
      view.setInt8(o++, Math.round(Math.max(-2.54, Math.min(2.54, a.pitch)) * PITCH_SCALE));
      view.setUint16(o, a.target); o += 2;
      }
    const helis = message.helis ?? [];
    if (helis.length > MAX_HELIS) throw new ProtocolError('too many helicopters in one snapshot');
    view.setUint8(o++, helis.length);
    for (const h of helis) {
      view.setUint16(o, h.id); o += 2;
      view.setFloat32(o, h.x); o += 4;
      view.setFloat32(o, h.y); o += 4;
      view.setFloat32(o, h.z); o += 4;
      view.setUint16(o, quantYaw(h.yaw)); o += 2;
      view.setInt16(o, quant16(h.pitch, ATTITUDE_SCALE)); o += 2;
      view.setInt16(o, quant16(h.roll, ATTITUDE_SCALE)); o += 2;
      view.setUint16(o, Math.max(0, Math.min(HELI_HEALTH, Math.round(h.health)))); o += 2;
      view.setUint16(o, h.light); o += 2;
      view.setUint8(o++, h.down ? 1 : 0);
    }
    const treasures = message.treasures ?? [];
    if (treasures.length > MAX_TREASURES_PER_SNAPSHOT) throw new ProtocolError('too many treasures in one snapshot');
    view.setUint8(o++, treasures.length);
    for (const t of treasures) {
      view.setUint16(o, t.id); o += 2;
      view.setUint8(o++, t.kind);
      view.setFloat32(o, t.x); o += 4;
      view.setFloat32(o, t.y); o += 4;
      view.setFloat32(o, t.z); o += 4;
    }
    const bridges = message.bridges ?? [];
    if (bridges.length > MAX_BRIDGES) throw new ProtocolError('too many bridges in one snapshot');
    view.setUint8(o++, bridges.length);
    for (const b of bridges) {
      view.setUint8(o++, b.phase);
      view.setUint16(o, Math.max(0, Math.min(0xffff, message.tick - b.since))); o += 2;
    }
    const glass = message.glass ?? [];
    if (glass.length > MAX_GLASS_PER_SNAPSHOT) throw new ProtocolError('too many panes in one snapshot');
    view.setUint16(o, glass.length); o += 2;
    for (const id of glass) {
      view.setUint32(o, id); o += 4;
    }
    const rockets = message.rockets ?? [];
    if (rockets.length > MAX_ROCKETS) throw new ProtocolError('too many rockets in one snapshot');
    view.setUint8(o++, rockets.length);
    for (const r of rockets) {
      view.setUint16(o, r.id & 0xffff); o += 2;
      view.setUint16(o, r.shooter & 0xffff); o += 2;
      view.setFloat32(o, r.x); o += 4;
      view.setFloat32(o, r.y); o += 4;
      view.setFloat32(o, r.z); o += 4;
      view.setUint16(o, quantYaw(Math.atan2(-r.dx, -r.dz))); o += 2;
      view.setInt16(o, quantPitch(Math.asin(Math.max(-1, Math.min(1, r.dy))))); o += 2;
      view.setUint16(o, Math.max(0, Math.min(0xffff, message.tick - r.tick))); o += 2;
      view.setUint8(o++, r.kind ?? 0);
    }
    for (const list of [message.burning ?? [], message.flaming ?? [], message.squashed ?? [], message.splatted ?? []]) {
      if (list.length > MAX_BURNING) throw new ProtocolError('too many burning in one snapshot');
      view.setUint8(o++, list.length);
      for (const id of list) {
        view.setUint16(o, id & 0xffff); o += 2;
      }
    }
    const ejected = message.ejected ?? [];
    if (ejected.length > MAX_EJECTED) throw new ProtocolError('too many ejections in one snapshot');
    view.setUint8(o++, ejected.length);
    for (const e of ejected) {
      view.setUint16(o, e.id & 0xffff); o += 2;
      view.setInt16(o, quantVel(e.vx)); o += 2;
      view.setInt16(o, quantVel(e.vy)); o += 2;
      view.setInt16(o, quantVel(e.vz)); o += 2;
    }
    const salvos = message.flares ?? [];
    if (salvos.length > MAX_SALVOS) throw new ProtocolError('too many flare salvos in one snapshot');
    view.setUint8(o++, salvos.length);
    for (const f of salvos) {
      view.setUint16(o, f.id & 0xffff); o += 2;
      view.setUint16(o, f.vehicle & 0xffff); o += 2;
      view.setFloat32(o, f.x); o += 4;
      view.setFloat32(o, f.y); o += 4;
      view.setFloat32(o, f.z); o += 4;
      for (const c of [f.vx, f.vy, f.vz]) {
        view.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(c * 100)))); o += 2;
      }
      view.setUint16(o, quantYaw(f.yaw)); o += 2;
      view.setUint8(o++, Math.max(0, Math.min(255, message.tick - f.tick)));
    }
    const threats = message.threats ?? [];
    if (threats.length > MAX_THREATS) throw new ProtocolError('too many threats in one snapshot');
    view.setUint8(o++, threats.length);
    for (const t of threats) {
      view.setUint16(o, t.vehicle & 0xffff); o += 2;
      view.setUint8(o++, t.level & 0xff);
      view.setUint16(o, t.rocket & 0xffff); o += 2;
    }
    const smoke = message.smoke ?? [];
    if (smoke.length > MAX_SMOKE) throw new ProtocolError('too many smoke screens in one snapshot');
    view.setUint8(o++, smoke.length);
    for (const m of smoke) {
      view.setUint16(o, m.id & 0xffff); o += 2;
      view.setUint16(o, m.vehicle & 0xffff); o += 2;
      view.setFloat32(o, m.x); o += 4;
      view.setFloat32(o, m.y); o += 4;
      view.setFloat32(o, m.z); o += 4;
      view.setUint16(o, quantYaw(m.yaw)); o += 2;
      view.setUint16(o, Math.max(0, Math.min(0xffff, message.tick - m.tick))); o += 2;
    }
    const charges = message.charges ?? [];
    if (charges.length > MAX_CHARGES) throw new ProtocolError('too many charges in one snapshot');
    view.setUint8(o++, charges.length);
    for (const c of charges) {
      view.setUint16(o, c.id & 0xffff); o += 2;
      view.setUint16(o, c.owner & 0xffff); o += 2;
      view.setUint8(o++, (c.kind & 0x3) | ((c.hold & 0x3) << 2) | (c.armed ? CHARGE_ARMED : 0));
      view.setUint16(o, c.target & 0xffff); o += 2;
      view.setFloat32(o, c.x); o += 4;
      view.setFloat32(o, c.y); o += 4;
      view.setFloat32(o, c.z); o += 4;
      const flying = c.hold === ChargeHold.Flying;
      const attached = c.hold === ChargeHold.Vehicle || c.hold === ChargeHold.Person;
      const a = flying ? [c.vx * 100, c.vy * 100, c.vz * 100] : attached ? [c.lx * 1000, c.ly * 1000, c.lz * 1000] : [0, 0, 0];
      for (const n of a) { view.setInt16(o, int16(n)); o += 2; }
      view.setInt8(o++, int8(c.nx));
      view.setInt8(o++, int8(c.ny));
      view.setInt8(o++, int8(c.nz));
      view.setUint16(o, Math.max(0, Math.min(0xffff, message.tick - c.tick))); o += 2;
    }
    const dogs = message.dogs ?? [];
    if (dogs.length > MAX_DOGS_PER_SNAPSHOT) throw new ProtocolError('too many dogs in one snapshot');
    view.setUint8(o++, dogs.length);
    for (const d of dogs) {
      view.setUint16(o, d.id & 0xffff); o += 2;
      view.setFloat32(o, d.x); o += 4;
      view.setFloat32(o, d.z); o += 4;
      view.setInt16(o, Math.round(Math.max(-327, Math.min(327, d.y)) * 100)); o += 2;
      view.setUint16(o, quantYaw(d.yaw)); o += 2;
      view.setUint8(o++, Math.max(0, Math.min(255, Math.round(d.speed * 20))));
      // The act in the low nibble, down in bit 4, the coat above.
      view.setUint8(o++, (d.act & 15) | (d.down ? 16 : 0) | ((d.coat % DOG_COATS) << 5));
      view.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(d.health))));
      view.setUint16(o, d.owner & 0xffff); o += 2;
    }
    try {
      o = encodeThrows(view, o, message, message.tick);
      o = encodeDrones(view, o, message.drones, message.tick);
      encodeMags(view, o, message.mags);
    } catch (e) {
      throw new ProtocolError(e instanceof Error ? e.message : String(e));
    }
  }
  return buffer;
}

/**
 * Throws ProtocolError on a version mismatch or a malformed message, and nothing else:
 * any other error a sub-decoder hits on hostile bytes (a RangeError past the end of the
 * view, a codec's own error type) is turned into a ProtocolError, so the caller can close
 * that one socket instead of letting the error escape and kill the process. Never trust client bytes.
 */
export function decode(data: ArrayBuffer | Uint8Array): Message {
  try {
    return decodeMessage(data);
  } catch (error) {
    if (error instanceof ProtocolError) throw error;
    throw new ProtocolError(error instanceof Error ? `malformed message: ${error.message}` : 'malformed message');
  }
}

function decodeMessage(data: ArrayBuffer | Uint8Array): Message {
  const view = data instanceof Uint8Array ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data);
  if (view.byteLength < HEADER) throw new ProtocolError('message too short');
  const version = view.getUint8(0);
  if (version !== PROTOCOL_VERSION) throw new ProtocolError(`protocol version ${version}, expected ${PROTOCOL_VERSION}`);
  const type = view.getUint8(1);
  let o = HEADER;
  const need = (bytes: number): void => {
    if (o + bytes > view.byteLength) throw new ProtocolError('message truncated');
  };
  if (type === MessageType.Hello || type === MessageType.Join) {
    try {
      return type === MessageType.Hello ? readHello(view, o) : readJoin(view, o);
    } catch (error) {
      if (error instanceof SessionCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.Input) {
    need(1);
    const count = view.getUint8(o++);
    need(count * INPUT_BYTES);
    const inputs: InputCommand[] = [];
    for (let i = 0; i < count; i++) {
      const seq = view.getUint32(o); o += 4;
      const moveX = view.getInt8(o++) / 127;
      const moveZ = view.getInt8(o++) / 127;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const pitch = view.getInt16(o) / 10000; o += 2;
      const viewTick = view.getUint32(o); o += 4;
      const buttons = view.getUint16(o); o += 2;
      const select = view.getUint8(o++);
      const stick = view.getInt8(o++) / 127;
      const input: InputCommand = { seq, moveX, moveZ, yaw, pitch, view: viewTick, buttons };
      if (select) input.select = select - 1;
      if (stick) input.stick = stick;
      inputs.push(input);
    }
    return { type, inputs };
  }
  if (type === MessageType.Snapshot) {
    need(10);
    const tick = view.getUint32(o); o += 4;
    const ack = view.getUint32(o); o += 4;
    const count = view.getUint16(o); o += 2;
    need(count * PLAYER_BYTES);
    const players: PlayerSnapshot[] = [];
    for (let i = 0; i < count; i++) {
      const id = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const vx = view.getInt16(o) / 100; o += 2;
      const vz = view.getInt16(o) / 100; o += 2;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const vehicle = view.getUint16(o); o += 2;
      const health = view.getUint8(o++);
      const flags = view.getUint8(o++);
      const ammo = view.getUint8(o++);
      const heat = view.getUint8(o++);
      const escape = view.getUint8(o++);
      const wanted: WantedView = { stars: heat & 7, phase: HEAT_PHASES[(heat >> 3) & 3]!, escape };
      const cash = view.getUint32(o); o += 4;
      const owned = view.getUint32(o); o += 4;
      const player: PlayerSnapshot = { id, x, y, z, vx, vz, yaw, vehicle, health, weapon: flags & 0x1f, ammo, reloading: (flags & 0x80) !== 0, down: (flags & 0x40) !== 0, wanted, cash, owned };
      const [next, riding] = readSwim(view, o, player);
      o = next;
      if (riding) {
        // The ride block sits between the swim block and the carjack bytes.
        need(RIDE_BYTES + JACK_BYTES + 1 + STANCE_BYTES + DRUNK_BYTES + JET_BYTES + (count - 1 - i) * PLAYER_BYTES);
        o = readRide(view, o, player);
      }
      const jack = view.getUint16(o); o += 2;
      const jackTicks = view.getUint8(o++);
      if (jack) {
        player.jack = jack;
        player.jackTicks = jackTicks;
      }
      const aim = view.getInt8(o++) / AIM_SCALE;
      if (aim) player.aim = aim;
      const stance = view.getUint8(o++);
      if (vehicle) {
        if (stance & 0x7f) player.seat = stance & 0x7f;
      } else {
        if (stance & 3) player.stance = stance & 3;
        if ((stance >> 2) & 31) player.stanceTicks = (stance >> 2) & 31;
      }
      if (stance & 0x80) player.sights = true;
      const drunk = view.getUint8(o++);
      if (drunk & 0x7f) player.drunk = drunk & 0x7f;
      if (drunk & 0x80) player.drinking = true;
      const jet = view.getUint8(o++);
      if (jet & 1) player.jetpack = true;
      if ((jet >> 1) & 3) player.jetThrust = (jet >> 1) & 3;
      if ((jet >> 3) & 15) player.jetCut = (jet >> 3) & 15;
      if (flags & 0x20) {
        need(DRIVE_BY_BYTES + (count - 1 - i) * PLAYER_BYTES);
        player.driveBy = yawFrom(view.getUint16(o)); o += 2;
      }
      if (player.mode === LEDGE_MODE) {
        need(LEDGE_BYTES + (count - 1 - i) * PLAYER_BYTES);
        const x = view.getFloat32(o); o += 4;
        const z = view.getFloat32(o); o += 4;
        const top = view.getFloat32(o); o += 4;
        const reach = view.getFloat32(o); o += 4;
        player.ledge = { x, z, top, reach };
      }
      if (player.jetpack) {
        need(JET_FUEL_BYTES + (count - 1 - i) * PLAYER_BYTES);
        const fuel = view.getUint16(o); o += 2;
        if (fuel !== JET_FUEL_FULL) player.jetFuel = fuel;
      }
      if (jet & SCOOTER_FLAG) {
        need(SCOOTER_BYTES + (count - 1 - i) * PLAYER_BYTES);
        const bits = view.getUint16(o); o += 2;
        if (bits & SCOOTER_OUT) player.scooter = true;
        if (bits & SCOOTER_MOTOR) player.motor = true;
        if ((bits & SCOOTER_TICKS) !== SCOOTER_TICKS) player.battery = bits & SCOOTER_TICKS;
      }
      if (jetFlying(player)) {
        need(JET_VY_BYTES + (count - 1 - i) * PLAYER_BYTES);
        const vy = view.getInt16(o) / 100; o += 2;
        if (vy) player.vy = vy;
      }
      if (plainFall(player)) {
        need(THROW_VY_BYTES + (count - 1 - i) * PLAYER_BYTES);
        const vy = view.getInt16(o) / 100; o += 2;
        if (vy) player.vy = vy;
      }
      if (hasWing(player)) {
        need(WING_BYTES + WING_JET_FLAG_BYTES + (count - 1 - i) * PLAYER_BYTES);
        player.vy = view.getInt16(o) / 100; o += 2;
        player.wingPitch = view.getInt8(o++) / 127;
        player.wingBank = view.getInt8(o++) / 127;
        const jets = view.getUint8(o++);
        if (jets > 0) {
          need(WING_JET_BYTES + (count - 1 - i) * PLAYER_BYTES);
          player.wingThrottle = jets - 1;
          player.wingFuel = view.getUint16(o); o += 2;
        }
      }
      players.push(player);
    }
    need(1);
    const vehicleCount = view.getUint8(o++);
    need(vehicleCount * VEHICLE_BYTES);
    const vehicles: VehicleSnapshot[] = [];
    for (let i = 0; i < vehicleCount; i++) {
      const id = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const speed = view.getInt16(o) / 100; o += 2;
      const lateral = view.getInt16(o) / 100; o += 2;
      const spin = view.getInt16(o) / SPIN_SCALE; o += 2;
      const steer = view.getInt8(o++) / 127;
      const pitch = view.getInt16(o) / ATTITUDE_SCALE; o += 2;
      const pitchRate = view.getInt16(o) / ATTITUDE_RATE_SCALE; o += 2;
      const roll = view.getInt16(o) / ATTITUDE_SCALE; o += 2;
      const rollRate = view.getInt16(o) / ATTITUDE_RATE_SCALE; o += 2;
      const driver = view.getUint16(o); o += 2;
      const shift = view.getUint8(o++) / 100;
      const health = view.getUint8(o++);
      const flags = view.getUint8(o++);
      const wrecked = (flags & 1) !== 0;
      const police = (flags & 2) !== 0;
      const siren = (flags & 4) !== 0;
      const horn = (flags & 8) !== 0;
      const wheelspin = (flags >> 4) / 15;
      const modelByte = view.getUint8(o++);
      const model = modelByte & MODEL_MASK;
      const occupant = view.getUint8(o++);
      const fuelWord = view.getUint16(o); o += 2;
      const fuel = Math.min(1000, fuelWord & FUEL_MASK) / 10;
      const flats = fuelWord >> FLATS_SHIFT;
      const crushed = (fuelWord & CRUSHED_BIT) !== 0;
      let dents: number[] | undefined;
      if (modelByte & DENTED_BIT) {
        need(DENT_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        dents = [];
        for (let z = 0; z < DENT_BYTES; z++) dents.push(view.getUint8(o++));
      }
      let vy: number | undefined;
      if (modelByte & AIRBORNE_BIT) {
        need(4 + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        vy = view.getFloat32(o); o += 4;
      }
      let glass = 0;
      let slumped = false;
      if (modelByte & GLASS_BIT) {
        need(2 + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        const word = view.getUint16(o); o += 2;
        glass = word & 0xfff;
        slumped = (word & SLUMPED_BIT) !== 0;
      }
      let crush = 0;
      if (crushed) {
        need(CRUSH_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        const bytes: number[] = [];
        for (let b = 0; b < CRUSH_BYTES; b++) bytes.push(view.getUint8(o++));
        crush = crushFromBytes(bytes);
      }
      let aim: { turret: number; gun: number } | undefined;
      if (aimed(model)) {
        need(TURRET_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        const turret = yawFrom(view.getUint16(o)); o += 2;
        aim = { turret, gun: view.getInt16(o) / 10000 }; o += 2;
      }
      let mounts: number[] | undefined;
      let magazine: number[] | undefined;
      if (model === VehicleModel.Destroyer) {
        need(MOUNT_BYTES + MAGAZINE_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        mounts = [];
        for (let k = 0; k < MOUNTS_AT_REST.length; k += 2) {
          const traverse = yawFrom(view.getUint16(o)); o += 2;
          mounts.push(traverse, view.getInt16(o) / 10000); o += 2;
        }
        magazine = [view.getUint8(o++), view.getUint8(o++), view.getUint8(o++), view.getUint8(o++) / 255];
      }
      let flares: number | undefined;
      if (flying(model)) {
        need(FLARE_COUNT_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        flares = view.getUint8(o++);
      }
      let bags: number | undefined;
      if (loaded(model)) {
        need(BAG_COUNT_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        bags = view.getUint8(o++);
      }
      let wreckAge: number | undefined;
      if (wrecked && isBoat({ model })) {
        need(WRECK_AGE_BYTES + (vehicleCount - 1 - i) * VEHICLE_BYTES);
        wreckAge = view.getUint8(o++) / WRECK_AGE_STEP;
      }
      vehicles.push({ id, x, y, z, yaw, speed, lateral, spin, steer, pitch, pitchRate, roll, rollRate, driver, shift, health, wrecked, occupant, police, siren, horn, fuel, ...(wheelspin ? { wheelspin } : {}), ...(model ? { model } : {}), ...(dents ? { dents } : {}), ...(vy !== undefined ? { vy } : {}), ...(flats ? { flats } : {}), ...(crushed ? { crushed } : {}), ...(crush ? { crush } : {}), ...(aim ?? {}), ...(mounts ? { mounts } : {}), ...(magazine ? { magazine } : {}), ...(glass ? { glass } : {}), ...(slumped ? { slumped } : {}), ...(flares !== undefined ? { flares } : {}), ...(bags !== undefined ? { bags } : {}), ...(wreckAge !== undefined ? { wreckAge } : {}) });
    }
    need(2);
    const chunkCount = view.getUint16(o); o += 2;
    if (chunkCount > MAX_CHUNKS_PER_SNAPSHOT) throw new ProtocolError('too many chunks in one snapshot');
    need(chunkCount * 4);
    const chunks: number[] = [];
    for (let i = 0; i < chunkCount; i++) {
      chunks.push(view.getUint32(o)); o += 4;
    }
    need(1);
    const shotCount = view.getUint8(o++);
    need(shotCount * SHOT_BYTES);
    const shots: ShotEvent[] = [];
    for (let i = 0; i < shotCount; i++) {
      const shooter = view.getUint16(o); o += 2;
      const v: number[] = [];
      for (let k = 0; k < 6; k++) {
        v.push(view.getFloat32(o)); o += 4;
      }
      const target = view.getUint16(o); o += 2;
      const bits = view.getUint8(o++);
      const zone = (bits >> 1) & 0xf;
      if (zone >= HIT_ZONES) throw new ProtocolError('unknown hit zone');
      const shot: ShotEvent = { shooter, from: [v[0]!, v[1]!, v[2]!], to: [v[3]!, v[4]!, v[5]!], target, head: (bits & 1) === 1 };
      if (zone) shot.zone = zone as HitZone;
      if (bits & 0x20) shot.sever = true;
      if (bits & SHOT_SEATED_BIT) shot.seated = true;
      if (bits & SHOT_CAR_BIT) {
        need(2 + (shotCount - 1 - i) * SHOT_BYTES);
        shot.car = view.getUint16(o); o += 2;
      }
      shots.push(shot);
    }
    need(1);
    const blastCount = view.getUint8(o++);
    need(blastCount * BLAST_BYTES);
    const blasts: BlastEvent[] = [];
    for (let i = 0; i < blastCount; i++) {
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      blasts.push({ x, y, z });
    }
    need(1);
    const pedCount = view.getUint8(o++);
    need(pedCount * PED_BYTES);
    const peds: PedSnapshot[] = [];
    for (let i = 0; i < pedCount; i++) {
      const id = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const bits = view.getUint8(o++);
      const look = view.getUint8(o++);
      const state = view.getUint8(o++);
      const down = (state & 1) !== 0;
      const act = (state >> 4) & 7;
      const ped: PedSnapshot = { id, x, y: 0, z, yaw, health: bits & 0x7f, running: (bits & 0x80) !== 0, down, look, cower: (state & 2) !== 0, crawl: (state & 4) !== 0, bite: (state & 8) !== 0 };
      if (act) ped.act = act;
      peds.push(ped);
    }
    need(1);
    const dropCount = view.getUint8(o++);
    need(dropCount * DROP_BYTES);
    const drops: CashDrop[] = [];
    for (let i = 0; i < dropCount; i++) {
      const id = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      drops.push({ id, x, y, z });
    }
    need(1);
    const swingCount = view.getUint8(o++);
    need(swingCount * SWING_BYTES);
    const swings: SwingEvent[] = [];
    for (let i = 0; i < swingCount; i++) {
      const attacker = view.getUint16(o); o += 2;
      const bits = view.getUint8(o++);
      const kind = SWING_KINDS[bits & 3];
      const target = view.getUint16(o); o += 2;
      if (!kind) throw new ProtocolError('unknown swing kind');
      const swing: SwingEvent = { attacker, kind, target };
      if (bits & 0x40) {
        const zone = (bits >> 2) & 0xf;
        if (zone >= HIT_ZONES) throw new ProtocolError('unknown hit zone');
        swing.sever = zone as HitZone;
      }
      swings.push(swing);
    }
    need(1);
    const pickupCount = view.getUint8(o++);
    if (pickupCount > MAX_PICKUPS_PER_SNAPSHOT) throw new ProtocolError('too many pickups in one snapshot');
    need(pickupCount * PICKUP_BYTES);
    const pickups: WeaponPickup[] = [];
    for (let i = 0; i < pickupCount; i++) {
      const id = view.getUint16(o); o += 2;
      const weapon = view.getUint8(o++);
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      pickups.push({ id, weapon, x, y, z });
    }
    need(1);
    const marineCount = view.getUint8(o++);
    need(marineCount * MARINE_BYTES);
    const marine: MarineSnapshot[] = [];
    for (let i = 0; i < marineCount; i++) {
      const id = view.getUint8(o++);
      const kind = view.getUint8(o++);
      const x = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const y = view.getInt16(o) / 100; o += 2;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const pitch = view.getInt8(o++) / PITCH_SCALE;
      const target = view.getUint16(o); o += 2;
      marine.push({ id, species: (kind & 7) as Species, phase: ((kind >> 3) & 15) as MarinePhase, x, y, z, yaw, pitch, target });
    }
    need(1);
    const heliCount = view.getUint8(o++);
    if (heliCount > MAX_HELIS) throw new ProtocolError('too many helicopters in one snapshot');
    need(heliCount * HELI_BYTES);
    const helis: HeliSnapshot[] = [];
    for (let i = 0; i < heliCount; i++) {
      const id = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const pitch = view.getInt16(o) / ATTITUDE_SCALE; o += 2;
      const roll = view.getInt16(o) / ATTITUDE_SCALE; o += 2;
      const health = view.getUint16(o); o += 2;
      const light = view.getUint16(o); o += 2;
      const flags = view.getUint8(o++);
      helis.push({ id, x, y, z, yaw, pitch, roll, health, light, down: (flags & 1) !== 0 });
    }
    need(1);
    const treasureCount = view.getUint8(o++);
    if (treasureCount > MAX_TREASURES_PER_SNAPSHOT) throw new ProtocolError('too many treasures in one snapshot');
    need(treasureCount * TREASURE_BYTES);
    const treasures: Treasure[] = [];
    for (let i = 0; i < treasureCount; i++) {
      const id = view.getUint16(o); o += 2;
      const kind = view.getUint8(o++);
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      treasures.push({ id, kind, x, y, z });
    }
    need(1);
    const bridgeCount = view.getUint8(o++);
    if (bridgeCount > MAX_BRIDGES) throw new ProtocolError('too many bridges in one snapshot');
    need(bridgeCount * BRIDGE_BYTES);
    const bridges: BridgeState[] = [];
    for (let i = 0; i < bridgeCount; i++) {
      const phase = view.getUint8(o++);
      if (phase > LeafPhase.Clearing) throw new ProtocolError('unknown bridge phase');
      const age = view.getUint16(o); o += 2;
      bridges.push({ phase: phase as LeafPhase, since: tick - age });
    }
    need(2);
    const glassCount = view.getUint16(o); o += 2;
    if (glassCount > MAX_GLASS_PER_SNAPSHOT) throw new ProtocolError('too many panes in one snapshot');
    need(glassCount * 4);
    const glass: number[] = [];
    for (let i = 0; i < glassCount; i++) {
      glass.push(view.getUint32(o)); o += 4;
    }
    need(1);
    const rocketCount = view.getUint8(o++);
    if (rocketCount > MAX_ROCKETS) throw new ProtocolError('too many rockets in one snapshot');
    need(rocketCount * ROCKET_BYTES);
    const rockets: Rocket[] = [];
    for (let i = 0; i < rocketCount; i++) {
      const id = view.getUint16(o); o += 2;
      const shooter = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const pitch = view.getInt16(o) / 10000; o += 2;
      const age = view.getUint16(o); o += 2;
      const kind = view.getUint8(o++);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ProtocolError('bad rocket position');
      rockets.push({ id, shooter, x, y, z, ...rocketDirection(yaw, pitch), tick: tick - age, ...(kind ? { kind } : {}) });
    }
    const ids = (): number[] => {
      need(1);
      const count = view.getUint8(o++);
      if (count > MAX_BURNING) throw new ProtocolError('too many burning in one snapshot');
      need(count * 2);
      const out: number[] = [];
      for (let i = 0; i < count; i++) {
        out.push(view.getUint16(o)); o += 2;
      }
      return out;
    };
    const burning = ids();
    const flaming = ids();
    const squashed = ids();
    const splatted = ids();
    need(1);
    const ejectCount = view.getUint8(o++);
    need(ejectCount * EJECT_BYTES);
    const ejected: EjectEvent[] = [];
    for (let i = 0; i < ejectCount; i++) {
      const id = view.getUint16(o); o += 2;
      const vx = view.getInt16(o) / 100; o += 2;
      const vy = view.getInt16(o) / 100; o += 2;
      const vz = view.getInt16(o) / 100; o += 2;
      ejected.push({ id, vx, vy, vz });
    }
    need(1);
    const salvoCount = view.getUint8(o++);
    if (salvoCount > MAX_SALVOS) throw new ProtocolError('too many flare salvos in one snapshot');
    need(salvoCount * SALVO_BYTES);
    const flares: FlareSalvo[] = [];
    for (let i = 0; i < salvoCount; i++) {
      const id = view.getUint16(o); o += 2;
      const vehicle = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const vx = view.getInt16(o) / 100; o += 2;
      const vy = view.getInt16(o) / 100; o += 2;
      const vz = view.getInt16(o) / 100; o += 2;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const age = view.getUint8(o++);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ProtocolError('bad flare position');
      flares.push({ id, vehicle, x, y, z, vx, vy, vz, yaw, tick: tick - age });
    }
    need(1);
    const threatCount = view.getUint8(o++);
    if (threatCount > MAX_THREATS) throw new ProtocolError('too many threats in one snapshot');
    need(threatCount * THREAT_BYTES);
    const threats: Threat[] = [];
    for (let i = 0; i < threatCount; i++) {
      const vehicle = view.getUint16(o); o += 2;
      const level = view.getUint8(o++);
      const rocket = view.getUint16(o); o += 2;
      threats.push({ vehicle, level, rocket });
    }
    need(1);
    const smokeCount = view.getUint8(o++);
    if (smokeCount > MAX_SMOKE) throw new ProtocolError('too many smoke screens in one snapshot');
    need(smokeCount * SMOKE_BYTES);
    const smoke: SmokeSalvo[] = [];
    for (let i = 0; i < smokeCount; i++) {
      const id = view.getUint16(o); o += 2;
      const vehicle = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const yaw = yawFrom(view.getUint16(o)); o += 2;
      const age = view.getUint16(o); o += 2;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ProtocolError('bad smoke position');
      smoke.push({ id, vehicle, x, y, z, yaw, tick: tick - age });
    }
    need(1);
    const chargeCount = view.getUint8(o++);
    if (chargeCount > MAX_CHARGES) throw new ProtocolError('too many charges in one snapshot');
    need(chargeCount * CHARGE_BYTES);
    const charges: Charge[] = [];
    for (let i = 0; i < chargeCount; i++) {
      const id = view.getUint16(o); o += 2;
      const owner = view.getUint16(o); o += 2;
      const flags = view.getUint8(o++);
      const target = view.getUint16(o); o += 2;
      const x = view.getFloat32(o); o += 4;
      const y = view.getFloat32(o); o += 4;
      const z = view.getFloat32(o); o += 4;
      const a0 = view.getInt16(o); o += 2;
      const a1 = view.getInt16(o); o += 2;
      const a2 = view.getInt16(o); o += 2;
      const nx = view.getInt8(o++) / 127;
      const ny = view.getInt8(o++) / 127;
      const nz = view.getInt8(o++) / 127;
      const age = view.getUint16(o); o += 2;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ProtocolError('bad charge position');
      const hold = ((flags >> 2) & 0x3) as ChargeHold;
      const flying = hold === ChargeHold.Flying;
      const attached = hold === ChargeHold.Vehicle || hold === ChargeHold.Person;
      charges.push({
        id, owner, kind: (flags & 0x3) as ChargeKind, hold, target, x, y, z,
        lx: attached ? a0 / 1000 : flying ? 0 : x, ly: attached ? a1 / 1000 : flying ? 0 : y, lz: attached ? a2 / 1000 : flying ? 0 : z,
        nx, ny, nz,
        vx: flying ? a0 / 100 : 0, vy: flying ? a1 / 100 : 0, vz: flying ? a2 / 100 : 0,
        tick: tick - age, armed: (flags & CHARGE_ARMED) !== 0,
      });
    }
    const dogs: DogSnapshot[] = [];
    {
      need(1);
      const dogCount = view.getUint8(o++);
      if (dogCount > MAX_DOGS_PER_SNAPSHOT) throw new ProtocolError('too many dogs in one snapshot');
      need(dogCount * DOG_BYTES);
      for (let i = 0; i < dogCount; i++) {
        const id = view.getUint16(o); o += 2;
        const x = view.getFloat32(o); o += 4;
        const z = view.getFloat32(o); o += 4;
        const y = view.getInt16(o) / 100; o += 2;
        const yaw = yawFrom(view.getUint16(o)); o += 2;
        const speed = view.getUint8(o++) / 20;
        const bits = view.getUint8(o++);
        const health = view.getUint8(o++);
        const owner = view.getUint16(o); o += 2;
        if (!Number.isFinite(x) || !Number.isFinite(z)) throw new ProtocolError('bad dog position');
        dogs.push({ id, x, y, z, yaw, speed, act: (bits & 15) as DogAct, down: !!(bits & 16), coat: bits >> 5, health, owner });
      }
    }
    let throws: ReturnType<typeof decodeThrows>;
    let drones: Drone[];
    let mags: Mag[];
    try {
      throws = decodeThrows(view, o, tick, need);
      const dr = decodeDrones(view, throws.o, tick, need);
      drones = dr.drones;
      mags = decodeMags(view, dr.o).mags;
    } catch (e) {
      throw e instanceof ProtocolError ? e : new ProtocolError(e instanceof Error ? e.message : String(e));
    }
    return { type, tick, ack, players, vehicles, chunks, shots, blasts, peds, drops, swings, pickups, marine, helis, treasures, bridges, glass, rockets, burning, flaming, ...(squashed.length ? { squashed } : {}), ...(splatted.length ? { splatted } : {}), ...(ejected.length ? { ejected } : {}), flares, threats, smoke, charges, dogs, thrown: throws.thrown, fires: throws.fires, winding: throws.winding, drones, ...(mags.length ? { mags } : {}) };
  }
  if (type === MessageType.CasinoAction || type === MessageType.CasinoState) {
    try {
      return readCasino(type, view, o, need);
    } catch (error) {
      if (error instanceof CasinoCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.BankAction || type === MessageType.BankState) {
    try {
      return readBank(type, view, o, need);
    } catch (error) {
      if (error instanceof BankCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.MarketAction || type === MessageType.MarketState) {
    try {
      return readMarket(type, view, o, need);
    } catch (error) {
      if (error instanceof MarketCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.ZombieState || type === MessageType.ZombieAction) {
    try {
      return type === MessageType.ZombieAction ? readZombieAction(view, o, need) : readZombie(view, o, need);
    } catch (error) {
      if (error instanceof ZombieCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.StuntEvent) {
    try {
      return readStunt(view, o);
    } catch (error) {
      if (error instanceof StuntCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.RaceState || type === MessageType.RaceAction) {
    try {
      return type === MessageType.RaceState ? readRaceState(view, o) : readRaceAction(view, o);
    } catch (error) {
      if (error instanceof RaceCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.SkydiveState) {
    try {
      return readSkydive(view, o, need);
    } catch (error) {
      if (error instanceof SkydiveCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.EstateAction || type === MessageType.EstateState) {
    try {
      return readEstate(type, view, o, need);
    } catch (error) {
      if (error instanceof EstateCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.CourtState) {
    try {
      return readCourt(view, o, need);
    } catch (error) {
      if (error instanceof CourtCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.VolleyState) {
    try {
      return readVolley(view, o, need);
    } catch (error) {
      if (error instanceof VolleyCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.SpearState) {
    try {
      return readSpear(view, o, need);
    } catch (error) {
      if (error instanceof SpearCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.BirdState) {
    try {
      return readBirds(view, o, need);
    } catch (error) {
      if (error instanceof BirdCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.PropState) {
    try {
      return readProps(view, o, need);
    } catch (error) {
      if (error instanceof PropCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.WallState) {
    try {
      return readWalls(view, o, need);
    } catch (error) {
      if (error instanceof WallCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.Rebuild) {
    try {
      return readRebuild(view, o, need);
    } catch (error) {
      if (error instanceof RebuildCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.Death) {
    try {
      return readDeath(view, o, need);
    } catch (error) {
      if (error instanceof DeathCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.Topple) {
    try {
      return readTopple(view, o, need);
    } catch (error) {
      if (error instanceof ToppleCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.BuildingFire) {
    try {
      return readBuildingFire(view, o, need);
    } catch (error) {
      if (error instanceof FireCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.BountyState) {
    try {
      return readBounty(view, o, need);
    } catch (error) {
      if (error instanceof BountyCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.SmuggleState) {
    try {
      return readSmuggleState(view, o, need);
    } catch (error) {
      if (error instanceof SmuggleCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.GearAction || type === MessageType.GearState) {
    try {
      return readGear(type, view, o, need);
    } catch (error) {
      if (error instanceof GearCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.GunStoreAction || type === MessageType.GunStoreState) {
    try {
      return readGunStore(type, view, o, need);
    } catch (error) {
      if (error instanceof GunStoreCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.FishingAction || type === MessageType.FishingState || type === MessageType.FishingLines) {
    try {
      return readFishing(type, view, o, need);
    } catch (error) {
      if (error instanceof FishingCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.DrinkAction || type === MessageType.DrinkState) {
    try {
      return readDrink(type, view, o, need);
    } catch (error) {
      if (error instanceof DrinkCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.FishMarketAction || type === MessageType.FishMarketState) {
    try {
      return readFishMarket(type, view, o, need);
    } catch (error) {
      if (error instanceof FishMarketCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.FortGuns) {
    try {
      return readFortGuns(view, o, need);
    } catch (error) {
      if (error instanceof FortGunCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.TruckAction || type === MessageType.TruckState) {
    try {
      return readTruck(type, view, o, need);
    } catch (error) {
      if (error instanceof TruckCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.SetLook || type === MessageType.Looks || type === MessageType.OwnerUnlock) {
    try {
      return readLookMessage(type, view, o, need);
    } catch (error) {
      if (error instanceof LookCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  if (type === MessageType.Rides || type === MessageType.SkateRun) {
    try {
      return type === MessageType.Rides ? readRides(view, o) : readSkateRun(view, o);
    } catch (error) {
      if (error instanceof SkateCodecError) throw new ProtocolError(error.message);
      throw error;
    }
  }
  throw new ProtocolError(`unknown message type ${type}`);
}

/** Wire-quantises an input, so the client predicts with exactly what the server will apply. */
export function quantizeInput(input: InputCommand): InputCommand {
  return {
    seq: input.seq >>> 0,
    moveX: quantAxis(input.moveX) / 127,
    moveZ: quantAxis(input.moveZ) / 127,
    yaw: yawFrom(quantYaw(input.yaw)),
    pitch: quantPitch(input.pitch ?? 0) / 10000,
    view: (input.view ?? 0) >>> 0,
    buttons: input.buttons & 0xffff,
    ...(input.select !== undefined && quantSelect(input.select) ? { select: quantSelect(input.select) - 1 } : {}),
    ...(quantAxis(input.stick ?? 0) ? { stick: quantAxis(input.stick ?? 0) / 127 } : {}),
  };
}
