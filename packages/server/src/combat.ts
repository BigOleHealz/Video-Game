import { COASTAL_GUN_RACK, coastalGunFire, coastalGunMuzzle, coastalGunReady, isCoastalGun, newCoastalGunRack, type CoastalGunRack } from '@game/shared';
import {
  BODY_HEIGHTS,
  isDogId,
  PERSON_RADIUS,
  Stance,
  DOG_HEALTH,
  STOMP_IMPACT_TICKS,
  STOMP_TICKS,
  bailDamage,
  FALL_GIB_DROP,
  fallDamage,
  aimRay,
  sightsAtEye,
  driveByRay,
  driveByClear,
  driveByExit,
  driveByThrowFrom,
  driveByWeapon,
  type WeaponDef,
  BLAST_CHUNK_RADIUS,
  BLAST_PLAYER_DAMAGE,
  BLAST_RADIUS,
  BLAST_VEHICLE_DAMAGE,
  BURN_TICKS,
  CHAIN_DELAY_TICKS,
  CHEETAH,
  ARMORED_TRUCK_AXLES,
  ARMORED_TRUCK_SHAPE,
  isArmoredTruckId,
  boatSpec,
  isBoat,
  wheelHit,
  Axle,
  axlesCrossed,
  BODY_BUMP_MIN_SPEED,
  bumpOverBody,
  dentRoof,
  dentVehicle,
  DENT_BLAST,
  DENT_BLAST_ROOF,
  DENT_PER_MS,
  DENT_SPEED,
  inWater,
  isDiving,
  SWIM_HEIGHT,
  crashDamage,
  CRASH_DAMAGE_SPEED,
  createVehicle,
  stopVehicle,
  RUNOVER_DAMAGE_PER_MS,
  RUNOVER_SPEED,
  PERSON_HIT_DAMAGE_PER_MS,
  hitPerson,
  VEHICLE_HEALTH,
  WRECK_RESPAWN_TICKS,
  BOAT_WRECK_TICKS,
  carSubmerged,
  aircraftSubmerged,
  Buttons,
  MAX_HEALTH,
  MAX_REWIND_TICKS,
  MAX_SHOTS_PER_SNAPSHOT,
  MAX_SWINGS_PER_SNAPSHOT,
  BODY_RADIUS,
  hitZone,
  HitZone,
  severs,
  swordCut,
  REGEN_DELAY_TICKS,
  REGEN_PER_SECOND,
  RESPAWN_TICKS,
  TICK_DT,
  TICK_HZ,
  traceTargets,
  meleeTarget,
  nextWeapon,
  weaponBit,
  MELEE_HEIGHT,
  LOADOUTS,
  OFFICER_DROP,
  type Armory,
  Weapon,
  WEAPONS,
  isDead,
  KNOCKBACK_BLAST_SPEED,
  KNOCKBACK_CAR_FRACTION,
  KNOCKDOWN_BLAST_FRACTION,
  KNOCKDOWN_TICKS,
  ZOMBIE_CALM_RANGE,
  type BlastEvent,
  type Ray,
  type InputCommand,
  type VehicleState,
  type ShotEvent,
  type SwingEvent,
  type Simulation,
  type Crime,
  type Target,
  aimHeight,
  stanceBusy,
  onLedge,
  pelletRays,
  roundDamage,
  carCabin,
  traceCar,
  traceRider,
  boatRider,
  hullCover,
  seatPoint,
  hitPane,
  HEAVY_ROUND,
  paneLevel,
  withPane,
  toCarFrame,
  fromCarFrame,
  Pane,
  WEBBED,
  isThrown,
  SHATTERED,
  ALL_SHATTERED,
  PED_HEALTH,
  POLICE_LOOK,
  type CarTrace,
  type SimPlayer,
  exitPoint,
  isAircraft,
  aircraftSpec,
  aircraftGun,
  aircraftGunRay,
  aircraftCrashDamage,
  aircraftLauncher,
  aircraftLaunch,
  airborne,
  BLAST_CAR_LIFT,
  BLAST_CAR_PUSH,
  BLAST_CAR_TWIST,
  BODY_PIVOT,
  CAR_BODY_TOP,
  EXPLODE_PUSH,
  EXPLODE_TWIST,
  FLIPPED_FIRE_TICKS,
  offWheels,
  tumbling,
  throwVehicle,
  tumbleBody,
  tumbleResting,
  BLAST_PROP_FRACTION,
  MAX_ROCKETS,
  rocketAt,
  rocketLife,
  rocketSpeed,
  RocketKind,
  armorFactor,
  isTank,
  isLandModel,
  TANK,
  stampCrush,
  crushedTyres,
  crushedGlass,
  shoveFactor,
  tankMuzzle,
  CANNON_RELOAD_TICKS,
  COAX_INTERVAL,
  coaxMuzzle,
  type DamageKind,
  rocketMeetsPerson,
  ROCKET_START,
  rocketDirection,
  mortarAim,
  mortarClear,
  MORTAR_DEPLOY_SLIP,
  MORTAR_DEPLOY_TICKS,
  isMortar,
  isBallistic,
  isHimars,
  isHimarsRocket,
  isDestroyer,
  isDestroyerGunner,
  shipMount,
  mountPose,
  mountRay,
  newPhalanxHeat,
  phalanxTick,
  PHALANX,
  rayMiss,
  INTERCEPT_RADIUS,
  INTERCEPT_CHANCE,
  type PhalanxHeat,
  type ShipMount,
  destroyerHullDistance,
  floodAfterHit,
  isNavalShell,
  mk45Fire,
  mk45Muzzle,
  mk45Ready,
  newMk45Loader,
  NAVAL_SHELL_POWER_SCALE,
  type Mk45Loader,
  himarsElevation,
  himarsSpot,
  podLaid,
  salvoClear,
  salvoRocket,
  SALVO_RIPPLE_TICKS,
  SALVO_ROCKETS,
  HIMARS_POWER,
  HIMARS_REACH,
  HIMARS_RELOAD_TICKS,
  type PlayerState,
  WATER_LEVEL,
  tunnelDryAt,
  closestApproach,
  HELI_TARGET,
  FLYER_TARGET,
  flyerTargets,
  JET_CUT_TICKS,
  JET_FIRE_FUEL,
  JET_TARGET,
  cutToFall,
  hitsTanks,
  isJetting,
  jetBlocksWeapon,
  jetFuelShare,
  jetTargets,
  decoy,
  flareLoad,
  FLARE_TARGET,
  FLARES_PER_SALVO,
  flareSalvo,
  heatSources,
  MAX_SALVOS,
  SALVO_INTERVAL_TICKS,
  salvoDone,
  type FlareSalvo,
  airVelocity,
  homeDirection,
  isLocked,
  lockTargets,
  MISSILE_FUSE,
  seekerFrame,
  updateLock,
  addThreat,
  shoulderFrame,
  shoulderTargets,
  SHOULDER_LOCK_RANGE,
  SHOULDER_LOCK_TICKS,
  STINGER_TURN,
  ThreatLevel,
  type Threat,
  MAX_SMOKE,
  SMOKE_INTERVAL_TICKS,
  SMOKE_RELOAD_TICKS,
  smokeBlocker,
  smokeBlocks,
  smokeDone,
  smokeSources,
  SMOKE_TARGET,
  smokeLoad,
  type SmokeSalvo,
  type Lock,
  type LockTarget,
  type Rocket,
  BLAST_IGNITE_FRACTION,
  MAX_BURNING,
  BURN_SPREAD_EVERY,
  BURN_SPREAD_RANGE,
  NPC_BURN_TICKS,
  OFFICER_HEALTH,
  PERSON_BURN_PERIOD,
  PERSON_BURN_TICKS,
  burnDamage,
  flameOrigin,
  flameTargets,
  inFlame,
  shaped,
  unset,
  type Fields,
  doorGun,
  seatKeys,
  doorGunRay,
  type DoorGun,
  MINIGUN,
  DRONE_REMOTES,
  ROBOT_GUN,
  type Drone,
  ROBOT_CAM_BACK,
  ROBOT_CAM_UP,
  robotCameraEye,
  robotConverge,
  robotGunRay,
  robotLook,
  robotTrunnion,
  GRENADE_FUSE_TICKS,
  ThrownKind,
  throwOrigin,
  throwVelocity,
  CRUSH_DAMAGE,
  CRUSH_MARGIN,
  CRUSH_MIN_BASE,
  landShape,
  type Chunk,
  ChargeKind,
  DroneKind,
  DRONE_BLAST_POWER,
  MAX_C4,
  MAX_MINES,
  wingCrashDamage,
  WING_GORE_SPEED,
  isWing,
  reserveFull,
  reserveStart,
  finiteAmmo,
  spareCap,
  BOUGHT_SPARE_MAGS,
  type KillHow, DeathCause, type DeathCauseId, } from '@game/shared';

export interface Arms {
  weapon: number;
  /** Rounds in each weapon's magazine. */
  ammo: number[];
  /**
   * Spare rounds per weapon, for the weapons whose reloads are finite in this room (finiteAmmo: every gun in a zombie
   * room; the gun store's stock in Free Roam unless the armory starts everyone with it). Free reloads ignore it.
   */
  reserve?: number[];
  /** Weapons bought at the gun store (a bit per WEAPONS index): kept through death, respawned with one magazine each. */
  bought: number;
  /** Tick a reload finishes, 0 when not reloading. */
  reloadUntil: number;
  /** The room tick the trigger is next ready on (or `nextShotClock` on `clock`, whichever comes first: see `ready`). */
  nextShot: number;
  nextShotClock: number;
  /**
   * The player's own clock: one step per applied input, never ahead of the room's tick. After a stall the room replays a
   * client's backlog several inputs a tick (MAX_INPUTS_PER_TICK). Cooldowns counted in room ticks alone dropped all but
   * one round of a held trigger in each such tick, though the client had fired and drawn every one on its own steps;
   * each cooldown below is also kept on this clock, and passes on whichever comes first.
   */
  clock: number;
  lastHit: number;
  diedAt: number;
  /** Weapons carried, a bit per WEAPONS index. */
  owned: number;
  /** The camera yaw of the latest input: melee swings land where you face when they connect. */
  aim: number;
  /** Their view pitch from the last input (rad, up positive): sent so others draw the gun pointing there. */
  pitch: number;
  /** A melee swing in the air: the tick it lands, and how far behind the attacker's view was (for rewinding targets). */
  swing: { at: number; lag: number } | null;
  /** Tick a knocked-down player gets up, 0 when standing. */
  downUntil: number;
  /** Fire was held on the last input: a charge goes out once per press, not one each cooldown while held. */
  fireHeld?: boolean;
  /** The weapon a reload in progress fills: the one in hand, or the sidearm when it started at the wheel. */
  reloadSlot?: number;
  /** At the wheel, aiming the sidearm out of the window (drive-by.ts). Sent, so others draw it. */
  driveBy?: boolean;
  /** The mortar set down (Buttons.Sights with it in hand): where it went down and on what tick (MORTAR_DEPLOY_TICKS). */
  laid?: { x: number; z: number; tick: number } | undefined;
  /** The last tick the flamethrower put out a pulse of fire: sent as spraying while it's this tick or the one before. */
  flamed?: number;
  /** Flying: the tick the next rocket or missile may go, and how many have gone (they take the stations in turn). */
  nextRocket?: number;
  nextRocketClock?: number;
  rocketsFired?: number;
  /** Flying: the tick the next flare salvo may go. */
  nextFlare?: number;
  /** Flying the F-35, or aiming down a Stinger: what the seeker is on, and since when (homing.ts). */
  lock?: Lock | null;
  /** At the destroyer's missile station: land attack, anti-air or torpedo (warship-missiles.ts MissileMode). */
  missileMode?: number;
  /** The ticks that seeker takes to lock (the jet's or the shoulder launcher's). */
  lockTicks?: number;
  /** In a tank: the tick the smoke dischargers may fire again. */
  nextSmoke?: number;
  /** In a tank: the tick the main gun is loaded again, and the coax machine gun's next round. */
  cannonReady?: number;
  cannonClock?: number;
  coaxNext?: number;
  coaxClock?: number;
  /** At a HIMARS's wheel: the tick the pod may loose its next rocket (or, once empty, is reloaded), and the rockets left in its tubes (unset: full). */
  salvoReady?: number;
  salvoClock?: number;
  podRounds?: number | undefined;
  /** On foot, aiming down the sights of a gun that has them (Buttons.Sights). Sent, so others draw the gun at the eye. */
  sights?: boolean;
  /**
   * A throw held ready (Fire down with a grenade or a Molotov out): the room tick and the player's own clock it started
   * on (a grenade's pin came out then, and its fuse is running) and which weapon. Letting go of Fire throws it. The fuse
   * runs on the player's clock, so a backlog of their inputs arriving together doesn't eat it.
   */
  cook?: { at: number; clock: number; weapon: number } | undefined;
  /** The room tick of their last applied input (a cooking grenade's fuse runs on their inputs; with none coming, on the room's). */
  inputAt?: number;
  /** The head-stomp finisher in progress (dogs.ts): the dog pinned, when it began, and whether the boot has come down yet. */
  stomp?: { dog: number; start: number; hit: boolean } | undefined;
}

/** The coax machine gun's damage and range (its rate is COAX_INTERVAL, shared tank.ts). */
export const COAX: WeaponDef = { name: 'coax', kind: 'gun', damage: 22, headshot: 2, interval: COAX_INTERVAL, magazine: 1, reloadTicks: 0, range: 220, vehicleDamage: 22 };
/** A shell's direct hit on a vehicle (before armour), on top of its blast. */
export const SHELL_HIT_DAMAGE = 200;
/** A rocket that plunges into the sea goes off after this much flight under water (m), if nothing sets it off first. */
const PLUNGE_RUN = 9;
/** How many storeys a HIMARS warhead's delay fuse carries it down through a roof or floor, and a storey's height (m). */
const HIMARS_PENETRATION = 2;
const PENETRATION_STOREY = 3.4;

/** A shell's blast is this much stronger than a rocket's (people and vehicles alike). */
export const SHELL_POWER = 1.5;
/** A mortar shell's blast, against a rocket's: a 60 mm bomb, a little heavier than an RPG's warhead. */
export const MORTAR_POWER = 1.25;

import {
  AIR_MISSILE_LOCK_RANGE,
  AIR_MISSILE_TURN,
  aimPoint,
  cruiseDirection,
  isAirMissile,
  isLandMissile,
  isMissileStation,
  isShipMunition,
  isTorpedo,
  LAND_MISSILE_RANGE,
  magazineFire,
  magazineReady,
  MAGAZINE,
  missileLaunch,
  MissileMode,
  MISSILE_MODES,
  newMagazine,
  REARM_TICKS,
  shipPoint,
  STATION_EYE,
  stepRearm,
  torpedoDirection,
  torpedoSeek,
  TORPEDO_SHIP_HITS,
  underHull,
  WARSHIP_ANCHORAGES,
  WARSHIP_ID_BASE as SHIP_ID_BASE,
  DESTROYER_BEAM,
  DESTROYER_LENGTH,
  type Magazine,
  type MissileVec,
  type TorpedoTarget,
} from '@game/shared';
import type { Pedestrians } from './pedestrians';
import type { Police } from './police';
import type { Zombies } from './zombies';
import type { Marine } from './marine';
import type { Dogs } from './dogs';
import type { Birds } from './birds';
import { GUNFIRE_SCARE } from './pedestrians';
import { Throwables } from './throwables';

/** A jetpack's tanks going up when a round finds them: a small blast at the wearer's back. */
const JET_BLAST_POWER = 0.35;
import { FallingRubble, type RubbleTarget } from './rubble';
import { Topples, type ToppleUnder } from './topples';
import { Charges, type ChargePerson } from './charges';
import { Drones } from './drones';
import { WarshipWrecks } from './warship-wrecks';

/** A 25 mm round's burst on a boat or aircraft: a fraction of a rocket's power, and of its reach. */
const CHAIN_GUN_BLAST_POWER = 0.12;
const CHAIN_GUN_BLAST_REACH = 0.3;
import { BLAST_GLASS_RADIUS, CAR_GLASS_HEIGHT, CAR_GLASS_REACH, CAR_GLASS_SPEED, pastWindows, type Glass } from './glass';

/** How long a sunk car with nobody aboard stays on the seabed before it's cleared (30 Hz ticks): 20 s. */
export const SUNK_TICKS = 600;

const HISTORY = MAX_REWIND_TICKS + 4;
/** How far a melee hit startles pedestrians: a scuffle, not a gunshot. */
const MELEE_SCARE = 12;
/** A person a car just hit isn't hit again by the same pass for this long. */
const RUNOVER_COOLDOWN_TICKS = 15;
/** A person dents a car this share of what a wall at the same speed would. */
const PERSON_DENT_SHARE = 0.15;
/** Centre of a vehicle blast above the ground: the fuel tank, not the roof. */
const BLAST_HEIGHT = 0.7;
/** A blow this hard (a bat, a sword) smashes a window outright; a punch only cracks it. */
const SMASHING_BLOW = 30;
/** A shot starts at least this far off a wall beside the shooter (m). */
const SHOT_START_CLEAR = 0.05;
/** A whole pane takes this much out of a round going through it (tempered and laminated glass turn and slow it). */
export const GLASS_PASS = 0.85;
/** A car hit harder than this (m/s into the obstacle) loses the window on the side it hit. */
export const CRASH_GLASS_SPEED = 11;
/** A blast takes out every window within this share of BLAST_RADIUS. */
const BLAST_CAR_GLASS = 0.7;
/** A traffic driver shot dead slumps onto the horn for this long (30 Hz ticks). */
export const SLUMP_HORN_TICKS = 120;
/** How far past where a round meets a rider's own hull it can still find them (the collider wraps the helm). */
const RIDER_REACH = 4;
/** At most this many cars a round passes through before it's spent. */
const MAX_CARS_THROUGH = 3;
/** Cars (not boats, nor the armour), which are met by their glass and cabin (car-glass.ts) rather than a physics box. */
const hasGlass = (v: VehicleState): boolean => !isBoat(v) && !isLandModel(v) && !isAircraft(v);

/** A car's pose at a tick, for rewinding shots at it. */
interface CarPose {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * One tick of the rewind history: who stood where (`players`) and every car's pose (`cars`). The objects in them come
 * from the slot's own pools (`people`, `poses`) and are rewritten when the ring comes round to the slot again, so
 * whatever reads them uses them within the tick and keeps no reference.
 */
interface HistorySlot {
  tick: number;
  players: Target[];
  people: Target[];
  /** By id: built from `poses` the first time anything asks (carsAt), since most ticks nothing does. */
  cars: Map<number, CarPose>;
  poses: CarPose[];
  /** How many of `poses` this tick filled. */
  count: number;
  /** Whether `cars` holds this tick's poses yet. */
  built: boolean;
}

/** What a round meets on its way through cars: a pane it cracks, the person at a wheel, or a car body that stops it. */
interface CarEvent {
  t: number;
  v: VehicleState;
  pose: CarPose;
  trace: CarTrace;
  kind: 'pane-in' | 'pane-out' | 'occupant' | 'stop';
  pane?: number;
}
/** A standing prop at a blast's centre is thrown this fast (m/s), less further out. */
const PROP_BLAST_SPEED = 10;
/** A flamethrower's stream hurts someone already burning only every this many pulses (the fire on them does the rest). */
const FLAME_REBURN_EVERY = 3;
/** How far a person on fire sends pedestrians running (m), checked every half second. */
const BURN_SCARE = 10;

/** Someone on fire: until when, who set them alight (credited with what the fire does), and when it caught. */
interface Burn {
  until: number;
  attacker: number;
  from: number;
}

/**
 * Server-only combat: weapons, hitscan shots with lag compensation, health, regeneration and
 * respawn. Health lives on the shared SimPlayer so both sides stop a dead player's movement.
 */
/** Ticks a body takes to fall `height` metres from rest (and a moment to lie there), capped at 6 s. */
export function fallTicks(height: number): number {
  return Math.min(6 * TICK_HZ, Math.ceil((Math.sqrt((2 * Math.max(0, height)) / 9.81) + 0.5) * TICK_HZ));
}

/** Whether a cooldown set for room tick `at` and own-clock step `clockAt` has passed: on either (Arms.clock). */
function ready(arms: Arms, at: number | undefined, clockAt: number | undefined, tick: number): boolean {
  return tick >= (at ?? 0) || arms.clock >= (clockAt ?? 0);
}

/** Starts the trigger's cooldown of `interval` ticks, on the room's ticks and the player's own (Arms.clock). */
function cool(arms: Arms, interval: number, tick: number): void {
  arms.nextShot = tick + interval;
  arms.nextShotClock = arms.clock + interval;
}

export class Combat {
  readonly arms = new Map<number, Arms>();
  /** Shots since the last snapshot. */
  private shots: ShotEvent[] = [];
  /**
   * Where every player stood, and every car, at the end of each recent tick, oldest first: shots meet people and cars
   * as the shooter saw them. A ring of HISTORY slots, reused with the objects in them (see HistorySlot).
   */
  private history: HistorySlot[] = [];
  /** Traffic drivers' health, by car (reset when someone else is at the wheel). */
  private driverHealth = new Map<number, { occupant: number; health: number }>();
  /** Cars whose dead driver is slumped on the horn: until when. */
  private slumpHorn = new Map<number, number>();
  /** A traffic driver was shot dead at the wheel (the room sends a cruiser's crew out, and so on). */
  onDriverKilled?: (v: VehicleState, attacker: number, tick: number) => void;
  private blasts: BlastEvent[] = [];
  /** Building collapses' falling lumps, which crush whoever they land on. */
  readonly rubble = new FallingRubble();
  /** Towers toppling: where their blocks land, and what they break and crush there (topples.ts). */
  readonly topples: Topples;
  private squashed: number[] = [];
  /** Who a fall killed since the last snapshot (takeSplatted). */
  private splatted: number[] = [];
  /** Burning vehicles: the tick each one explodes. */
  readonly burning = new Map<number, number>();
  /** People on fire, by id. */
  readonly burningPeople = new Map<number, Burn>();
  /** Wrecks: the tick each one blew up. */
  readonly wrecks = new Map<number, number>();
  /** Destroyers going down and their wrecks on the seabed (warship-wrecks.ts). */
  readonly shipWrecks: WarshipWrecks;
  /** Aircraft blown up in the air and still falling, with who brought them down: they go off again where they hit. */
  private falling = new Map<number, number>();
  /** Cars lying on their side or roof, and the tick they came to rest there. */
  private flipped = new Map<number, number>();
  /** Cars sunk in the bay with nobody aboard, by id: when each went under. */
  private sunk = new Map<number, number>();
  /** The last tick each player was run over, so one pass is one hit. */
  private runover = new Map<number, number>();
  /** Each car's pose last tick, for which of its axles rolled over someone lying in the road since. */
  private lastPose = new Map<number, { x: number; z: number; yaw: number }>();
  /** Scratch list of everyone lying on the ground this tick (reused, not allocated per tick). */
  private lyingNow: Target[] = [];
  /** Scratch: who cars can run down besides players (runOver). */
  private runOverTargets: Target[] = [];
  /**
   * Where runOverTargets stood when gathered, x then z: read in the per-car loop instead of the targets themselves,
   * which are pedestrians, officers, zombies and dogs (four shapes). Reading x and z through a property load that has
   * seen that many shapes boxes a fresh number every time: about 70 KB of garbage a tick with traffic about.
   */
  private runOverAt = new Float64Array(0);
  /** Who last damaged each vehicle: blowing it up, and what its blast kills, are theirs. */
  private vehicleAttacker = new Map<number, number>();
  /** Police officers, once the room has them: shootable, and their hits come through here. */
  police?: Police;
  /** The infected of Zombie Survival: shot, blasted and run over like anyone on foot, but killing one is no crime. */
  zombies?: Zombies;
  /** Aircraft (the police helicopter): shootable, traced after people and before walls. */
  aircraft?: { trace(ray: Ray, reach: number, view: number): { id: number; t: number } | null; damage(id: number, amount: number, tick: number, attacker: number): void; snapshot?(): readonly { id: number; x: number; y: number; z: number; down?: boolean }[] };
  private swings: SwingEvent[] = [];
  /** Someone died holding a weapon they had picked up: it falls where they stood. */
  onDrop?: (weapon: number, x: number, y: number, z: number, tick: number) => void;
  /** Body armor (the gun store's, gun-store.ts): takes a round's damage to a player and returns what gets through. */
  soak?: (id: number, amount: number, tick: number) => number;

  /** A round's damage to `id` after their body armor (players only; anyone else takes it all). */
  armored(id: number, amount: number, tick: number): number {
    return this.soak && this.sim.players.has(id) ? this.soak(id, amount, tick) : amount;
  }
  /** Sea life: shootable, and caught in blasts. */
  marine?: Marine;
  /** Dogs on leashes: shot, blown up, run over and beaten like people, traced by their own shape. */
  dogs?: Dogs;
  /** Gulls: shootable (traced in front of everything else), and scattered by any gunfire or blast near them. */
  birds?: Birds;
  /** A player committed a crime (police heat). */
  onCrime?: (player: number, crime: Crime, tick: number) => void;
  /** A car hit a person at `pace` m/s; (nx, nz) is the contact normal pointing at the car (the hit came from -nx, -nz). For dents. */
  onPersonHit?: (v: VehicleState, pace: number, nx: number, nz: number) => void;
  /** Someone (player, pedestrian or officer) was just killed: they drop their cash. `attacker` is the player credited, or 0. */
  onDeath?: (id: number, tick: number, attacker: number, cause: DeathCauseId) => void;
  /** The room's windows: shots, blows, blasts and crashes break them. */
  glass?: Glass;
  /** Where guns come from (shared combat.ts): what people start and respawn with, and whether officers drop one. */
  armory: Armory = 'testing';
  /** Rockets in the air, oldest first (rockets.ts). */
  private rockets: Rocket[] = [];
  private lockCache: { tick: number; targets: LockTarget[] } | null = null;
  /** Flare salvos still burning (flares.ts), oldest first, and the id the next one takes. */
  private salvos: FlareSalvo[] = [];
  private nextSalvo = 1;
  /** Tank smoke screens still standing (smoke.ts), oldest first, and the id the next one takes. */
  private smoke: SmokeSalvo[] = [];
  private nextSmoke = 1;
  /** Each tank's next smoke salvo back in its dischargers (tick), while it carries fewer than a full load. */
  private smokeReload = new Map<number, number>();
  /** The threats this tick (snapshot `threats`), worked out once a tick. */
  private threatCache: { tick: number; list: Threat[] } | null = null;
  /** The burning flares as heat sources, worked out once a tick when a missile needs them. */
  private heatCache: { tick: number; sources: LockTarget[] } | null = null;
  private nextRocket = 1;
  /** Fire in the buildings (building-fire.ts): blasts and the flamethrower may set them alight. Set by the room. */
  buildingFire?: { blast(x: number, y: number, z: number, power: number, tick: number, by: number): void; spray(x: number, y: number, z: number, tick: number, by: number): void };
  /**
   * The cash truck (armored-truck.ts): its armour, its run-flat tyres, who attacks it and the blasts that might open its
   * doors. Set by the room; unset, every vehicle is an ordinary one.
   */
  truck?: {
    armor(id: number, kind: DamageKind): number;
    hit(id: number, attacker: number, tick: number): void;
    tyre(id: number, wheel: number): boolean;
    blast(x: number, y: number, z: number, attacker: number, tick: number): void;
    /** A blast at its rear doors only opens them: the truck takes none of its damage, dents or shove. */
    shields(id: number, x: number, y: number, z: number): boolean;
  };
  /** Grenades and Molotovs in the air, and the fires they start (throwables.ts). */
  readonly throwables: Throwables;
  /** C4 and landmines out in the room (charges.ts). */
  readonly charges: Charges;
  /** Camera and bomb drones and robot dogs (drones.ts). */
  readonly drones: Drones;
  /** The robot dog whose gun fired the round being traced (left out of the trace), or 0. */
  private ownDrone = 0;

  constructor(
    private sim: Simulation,
    private respawn: (id: number) => { x: number; z: number; yaw: number },
    private clock: () => number = () => 0,
    private peds?: Pedestrians,
  ) {
    this.drones = new Drones({
      sim,
      blast: (x, y, z, tick, attacker) => this.blast(x, y, z, tick, 0, attacker, DRONE_BLAST_POWER),
      people: () => this.peopleNow(),
      hurt: (id, amount, tick, attacker) => void this.hurt(id, amount, tick, attacker),
      damageVehicle: (id, amount, tick, attacker) => this.damageVehicle(id, amount, tick, attacker, 'crash'),
      fire: (owner, robot, jitter, input, tick) => {
        // The robot's own hit ball is left out of its rounds' trace (they leave from inside it).
        this.ownDrone = robot.id;
        try {
          const look = this.robotAim(owner, robot, input, tick);
          this.round(owner, input, tick, ROBOT_GUN, robotGunRay(robot, look.yaw, look.pitch, jitter), undefined, true);
        } finally {
          this.ownDrone = 0;
        }
      },
    });
    this.shipWrecks = new WarshipWrecks(this.sim);
    this.charges = new Charges({
      sim,
      blast: (x, y, z, tick, attacker) => this.blast(x, y, z, tick, 0, attacker),
      damageVehicle: (id, amount, tick, attacker, x, y, z) => {
        // C4 on the cash truck's doors blows them open, not the truck.
        if (this.truck?.shields(id, x, y, z)) return;
        this.damageVehicle(id, amount, tick, attacker, 'blast');
      },
      people: () => this.chargePeople(),
      glass: () => this.glass,
    });
    sim.onCrash = (v, incoming, nx, nz) => {
      if (isAircraft(v)) return this.crashAircraft(v, incoming);
      // A hard head-on hit throws the unbelted out through the windscreen (ejections.ts; done after the step).
      this.onOccupantCrash?.(v, incoming, nx, nz);
      // The hit came from against the contact normal.
      if (incoming > DENT_SPEED && !isBoat(v)) dentVehicle(v, -nx, -nz, (incoming - DENT_SPEED) * DENT_PER_MS);
      if (incoming > CRASH_DAMAGE_SPEED) this.damageVehicle(v.id, crashDamage(incoming), this.clock(), 0, 'crash');
      // Driven (or thrown) into a shopfront: the glass the car body reaches goes, at the height it hit.
      if (incoming > CAR_GLASS_SPEED) this.glass?.breakNear(v.x, v.y + CAR_GLASS_HEIGHT, v.z, CAR_GLASS_REACH);
      // A hard hit takes out the car's own window on that side.
      // A windscreen is laminated: it spider-webs in the frame, and only tears open when someone goes through it (ejections.ts).
      if (incoming > CRASH_GLASS_SPEED && hasGlass(v)) {
        const pane = crashPane(v.yaw, -nx, -nz);
        v.glass = withPane(v.glass, pane, pane === Pane.Windscreen ? Math.max(WEBBED, paneLevel(v.glass, pane)) : SHATTERED);
      }
    };
    this.throwables = new Throwables(sim, {
      blast: (x, y, z, tick, source, attacker, power) => this.blast(x, y, z, tick, source, attacker, power),
      ignite: (id, tick, attacker) => this.ignite(id, tick, attacker),
      hurt: (id, amount, tick, attacker) => this.hurt(id, amount, tick, attacker),
      damageVehicle: (id, amount, tick, attacker) => this.damageVehicle(id, amount, tick, attacker),
      people: () => this.peopleNow(),
      alarm: (x, z, radius, tick) => this.peds?.alarm(x, z, radius, tick),
      isPlayer: (id) => this.sim.players.has(id),
      glass: () => this.glass,
    });
    sim.onSlam = (v, speed, corner) => {
      if (isBoat(v)) return;
      // The corner it came down on takes the dent: the roof's edge, or a wing's.
      const amount = (speed - DENT_SPEED) * DENT_PER_MS;
      if (corner.y > 0) dentRoof(v, amount * 0.6);
      const s = Math.sin(v.yaw);
      const c = Math.cos(v.yaw);
      dentVehicle(v, c * corner.x + s * corner.z, -s * corner.x + c * corner.z, amount * (corner.y > 0 ? 0.4 : 1));
      if (speed > CRASH_DAMAGE_SPEED) this.damageVehicle(v.id, crashDamage(speed), this.clock(), 0, 'crash');
    };
    sim.onChunksFallen = (fallen, broken, by) => this.collapse(fallen, broken, by, this.clock());
    this.topples = new Topples(sim, (under, by, tick) => this.crushLanding(under, by, tick));
  }

  /** Told of every land or water vehicle's crash, for what it does to the people inside (the room's Ejections). */
  onOccupantCrash?: (v: VehicleState, incoming: number, nx: number, nz: number) => void;

  /** Keeps someone the sim has down held there for at least `ticks` from `tick` (a body thrown through a windscreen). */
  holdFor(id: number, ticks: number, tick: number): void {
    const arms = this.arms.get(id);
    if (arms) arms.downUntil = Math.max(arms.downUntil, tick + ticks);
  }

  add(id: number): void {
    const start = LOADOUTS[this.armory];
    this.arms.set(id, { weapon: start.weapon, ammo: WEAPONS.map((w) => w.magazine), ...this.startReserve(start.owned), bought: 0, reloadUntil: 0, nextShot: 0, nextShotClock: 0, clock: 0, lastHit: -Infinity, diedAt: 0, downUntil: 0, owned: start.owned, aim: 0, pitch: 0, swing: null });
    const p = this.sim.players.get(id);
    if (p) p.health = MAX_HEALTH;
  }

  remove(id: number): void {
    for (const v of this.sim.vehicles.values()) if (v.corpse === id) unset(v, 'corpse');
    this.arms.delete(id);
    this.runover.delete(id);
    this.charges.removeOwner(id);
    this.drones.removeOwner(id);
  }

  /** One of a drone pilot's inputs: it flies their drone (drones.ts), and nothing else they hold works meanwhile. */
  droneInput(id: number, input: InputCommand, tick: number): void {
    const arms = this.arms.get(id);
    const held = !!(input.buttons & Buttons.Fire);
    // Only a fresh press of the trigger counts: the click that launched it (or a held K launch) is still down for a
    // tick or more, and must not set a bomb drone off in the pilot's hands.
    const trigger = held && !(arms?.fireHeld ?? false);
    if (arms) arms.fireHeld = held;
    this.drones.pilotInput(id, input, tick, trigger);
  }

  /** Handles one applied input's combat buttons: select or switch, reload, fire or swing. */
  input(id: number, input: InputCommand, tick: number): void {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p)) return;
    arms.clock = Math.min(arms.clock + 1, tick);
    arms.inputAt = tick;
    arms.aim = input.yaw;
    arms.pitch = input.pitch ?? 0;
    // The detonator works from anywhere, whatever is in hand: on foot, at the wheel, in the air.
    if (input.buttons & Buttons.Detonate) this.charges.detonate(id, tick);
    arms.ammo[Weapon.C4] = MAX_C4 - this.charges.count(id, ChargeKind.C4);
    arms.ammo[Weapon.Mine] = MAX_MINES - this.charges.count(id, ChargeKind.Mine);
    // Flying: the trigger is the aircraft's gun, and Q and R work the jet's nozzle and gear (aircraft.ts), not the hands.
    const flying = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    if (flying && isAircraft(flying) && flying.driver === id) {
      arms.driveBy = false;
      this.seek(flying, input, tick, arms);
      this.aircraftGun(id, flying, input, tick, arms);
      this.aircraftRockets(id, flying, input, tick, arms);
      this.dispenseFlares(flying, input, tick, arms);
      return;
    }
    // A Black Hawk's door gunner: the trigger is the minigun in their doorway. Q moves seats there (sim.ts), so it
    // doesn't switch weapons.
    const gun = flying && isAircraft(flying) ? doorGun(flying, p.seat) : null;
    if (flying && gun) {
      arms.driveBy = false;
      arms.sights = false;
      arms.lock = null;
      if (!p.down) this.doorGunFire(id, flying, gun, input, tick, arms);
      return;
    }
    // Aboard the destroyer the number keys move between her stations (sim.ts), so they don't switch weapons. At the
    // 5-inch gun's station the trigger is the Mk 45 (warship-guns.ts).
    if (flying && isDestroyer(flying) && (input.select !== undefined || input.buttons & Buttons.Switch)) return;
    if (flying && isDestroyerGunner(flying, p.seat)) {
      arms.driveBy = false;
      arms.sights = false;
      arms.lock = null;
      if (!p.down && !flying.wrecked && input.buttons & Buttons.Fire) this.navalGun(id, flying, tick);
      return;
    }
    // At a Turtle Rocks battery gun the trigger fires it (coastal-guns.ts); the number keys don't switch weapons there.
    if (flying && isCoastalGun(flying) && flying.driver === id) {
      arms.driveBy = false;
      arms.sights = false;
      arms.lock = null;
      if (!p.down && input.buttons & Buttons.Fire) this.coastalGun(id, flying, tick);
      return;
    }
    // At the Phalanx or a 25 mm mount the trigger is that gun (warship-mounts.ts).
    const mount = flying ? shipMount(flying, p.seat) : null;
    if (flying && mount) {
      arms.driveBy = false;
      arms.sights = false;
      arms.lock = null;
      if (!p.down && !flying.wrecked) this.mountFire(id, flying, mount, input, tick, arms);
      return;
    }
    // At the missile station: its missiles and torpedoes (warship-missiles.ts).
    if (flying && isMissileStation(flying, p.seat)) {
      arms.driveBy = false;
      arms.sights = false;
      if (!p.down && !flying.wrecked) this.missileStation(id, flying, input, tick, arms);
      else arms.lock = null;
      return;
    }
    // Flying a wingsuit: both arms are holding the wings out, so no weapon comes out or fires.
    if (isWing(p)) {
      arms.sights = false;
      arms.lock = null;
      arms.fireHeld = (input.buttons & Buttons.Fire) !== 0;
      return;
    }
    // In the Black Hawk's cabin Q and the number keys move seats (sim.ts), so they don't switch weapons.
    if (flying && isAircraft(flying) && p.seat && (input.buttons & Buttons.Switch || (input.select !== undefined && seatKeys(flying)))) return;
    // The remote's key (J or K): out comes the remote, and the drone goes up from the hands (or the one left out is flown again).
    if (input.select !== undefined && WEAPONS[input.select]?.kind === 'drone' && arms.owned & weaponBit(input.select)) {
      if (p.vehicle || p.down || inWater(p)) return;
      if (input.select !== arms.weapon) this.equip(arms, input.select, tick);
      arms.fireHeld = true;
      this.drones.launch(id, DRONE_REMOTES.indexOf(input.select) as DroneKind, tick);
      return;
    }
    if (input.select !== undefined && input.select !== arms.weapon && arms.owned & weaponBit(input.select)) this.equip(arms, input.select, tick);
    else if (input.buttons & Buttons.Switch) this.equip(arms, nextWeapon(arms.owned, arms.weapon), tick);
    // At the wheel the only gun is the sidearm, out of the window while aiming (drive-by.ts).
    const seat = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    // A tank's driver works its guns: the main gun on the trigger, the coax machine gun on aim.
    if (seat && isTank(seat) && seat.driver === id) {
      arms.driveBy = false;
      arms.lock = null;
      if (!p.down && !seat.wrecked) this.tankGuns(id, arms, seat, input, tick);
      return;
    }
    // A HIMARS's driver lays its pod on the sights (shared sim) and looses the salvo on the trigger.
    if (seat && isHimars(seat) && seat.driver === id) {
      arms.driveBy = false;
      arms.lock = null;
      if (!p.down && !seat.wrecked) this.himarsFire(id, arms, seat, input, tick);
      return;
    }
    // Out of the window with one hand: the sidearm, or a grenade or Molotov if that's what's in hand.
    const windowGun = driveByWeapon(arms.weapon, arms.owned);
    arms.driveBy = !!seat && !p.down && (input.buttons & Buttons.Aim) !== 0 && windowGun !== null;
    // On a jetpack the RPG, the sniper rifle, the mortar and the Stinger stay down (jetpack.ts): land first.
    const grounded = jetBlocksWeapon(p, arms.weapon);
    arms.sights = !p.vehicle && !p.down && !grounded && (input.buttons & Buttons.Sights) !== 0 && !!WEAPONS[arms.weapon]?.ads;
    // The mortar is laid while it's sighted: set down where they stand, and packed away again if they leave the spot.
    if (arms.sights && WEAPONS[arms.weapon]!.mortar && !inWater(p)) {
      if (!arms.laid || Math.hypot(p.x - arms.laid.x, p.z - arms.laid.z) > MORTAR_DEPLOY_SLIP) arms.laid = { x: p.x, z: p.z, tick };
    } else arms.laid = undefined;
    // Aiming down a Stinger: its seeker looks for an aircraft or a tank along the aim.
    if (arms.sights && WEAPONS[arms.weapon]!.seeker && !inWater(p) && !arms.reloadUntil) this.shoulderSeek(p, input, tick, arms);
    else arms.lock = null;
    if (p.vehicle && !arms.driveBy) return;
    const slot = arms.driveBy ? windowGun! : arms.weapon;
    const weapon = WEAPONS[slot]!;
    if (weapon.kind === 'melee') {
      if (!(input.buttons & Buttons.Fire) || p.vehicle || p.down || stanceBusy(p) || onLedge(p) || arms.swing || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) return;
      cool(arms, weapon.interval, tick);
      arms.swing = { at: tick + (weapon.windup ?? 0), lag: tick - this.viewTick(input, tick) };
      // Bare-handed at a dog, it's a kick (everyone sees the kick, not a punch, from the swing's target).
      const dog = arms.weapon === Weapon.Fists ? this.kickable(p, arms.aim, weapon) : 0;
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'swing', target: dog });
      return;
    }
    if (weapon.kind === 'throw') {
      this.throwInput(id, p, arms, input, tick, slot, seat);
      return;
    }
    if (weapon.kind === 'drone') {
      // The remote in hand: the trigger flies the drone too.
      const press = !!(input.buttons & Buttons.Fire) && !arms.fireHeld;
      arms.fireHeld = !!(input.buttons & Buttons.Fire);
      if (press && !p.down && !inWater(p)) this.drones.launch(id, DRONE_REMOTES.indexOf(slot) as DroneKind, tick);
      return;
    }
    if (weapon.kind === 'charge') {
      const press = !!(input.buttons & Buttons.Fire) && !arms.fireHeld;
      arms.fireHeld = !!(input.buttons & Buttons.Fire);
      if (!press || p.down || stanceBusy(p) || onLedge(p) || inWater(p) || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) return;
      const placed = slot === Weapon.C4 ? this.charges.throwC4(id, p, input, tick) : this.charges.layMine(id, p, input, tick);
      if (!placed) return;
      cool(arms, weapon.interval, tick);
      arms.ammo[slot] = Math.max(0, arms.ammo[slot]! - 1);
      // Everyone else sees the arm go (the client's throw or lay), as a melee swing is shown.
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'swing', target: 0 });
      return;
    }
    if (input.buttons & Buttons.Reload && !arms.reloadUntil && arms.ammo[slot]! < weapon.magazine) this.reload(arms, slot, tick);
    if (grounded) return;
    if (!(input.buttons & Buttons.Fire) || p.down || stanceBusy(p) || onLedge(p) || arms.reloadUntil || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) return;
    if (weapon.kind === 'launcher' || weapon.kind === 'flame') {
      // Neither works from a car or in the water.
      if (seat || inWater(p)) return;
      // A mortar fires only once it's set up on the ground (never from the shoulder), and not under cover (its bomb
      // would go off in the crew's faces).
      if (weapon.mortar && (!arms.laid || tick - arms.laid.tick < MORTAR_DEPLOY_TICKS || !this.mortarAim(p, input).clear)) return;
      if (arms.ammo[slot]! <= 0) {
        this.reload(arms, slot, tick);
        return;
      }
      arms.ammo[slot]!--;
      cool(arms, weapon.interval, tick);
      if (weapon.kind === 'flame') {
        arms.flamed = tick;
        this.flame(id, input, tick, weapon);
        return;
      }
      this.launch(id, input, tick, weapon, arms);
      // One rocket to a tube: the reload starts straight away.
      if (arms.ammo[slot]! <= 0) this.reload(arms, slot, tick);
      return;
    }
    // From a seat, only within its arc (drive-by.ts): never through a seat-mate, the seats in front, the dash or the roof.
    const exit = seat ? driveByExit(seat, p.seat ?? 0, input.yaw, input.pitch ?? 0, this.seatsList(seat)) : null;
    if (exit?.blocked) return;
    const ray = seat ? driveByRay(p.x, p.y, p.z, seat, input.yaw, input.pitch ?? 0, p.seat ?? 0) : aimRay(p.x, p.y, p.z, input.yaw, input.pitch ?? 0, aimHeight(p), arms.sights && sightsAtEye(slot));
    if (!seat) this.fromBody(p, ray);
    if (arms.ammo[slot]! <= 0) {
      this.reload(arms, slot, tick);
      return;
    }
    arms.ammo[slot]!--;
    cool(arms, weapon.interval, tick);
    // Out through our own windscreen, rear glass or a far-side window: it goes (our own side window is down). Everyone
    // sees it shattered; the car itself takes nothing (fire skips it).
    if (seat && exit?.pane != null) seat.glass = hitPane(seat.glass, exit.pane, HEAVY_ROUND);
    this.fire(id, input, tick, weapon, ray, seat?.id);
  }

  /**
   * A thrown weapon in hand: Fire held gets it ready (a grenade's pin comes out, a Molotov's rag is lit), Fire let go
   * throws it along the aim from over the shoulder (throwables.ts). The next one comes out over the reload.
   */
  private throwInput(id: number, p: SimPlayer, arms: Arms, input: InputCommand, tick: number, slot: number, seat: VehicleState | undefined): void {
    const fire = (input.buttons & Buttons.Fire) !== 0;
    if (!arms.cook) {
      if (!fire || (seat && !driveByClear(seat.yaw, input.yaw)) || p.down || inWater(p) || stanceBusy(p) || onLedge(p) || arms.reloadUntil || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) return;
      if (arms.ammo[slot]! <= 0) {
        this.reload(arms, slot, tick);
        return;
      }
      arms.cook = { at: tick, clock: arms.clock, weapon: slot };
      return;
    }
    if (fire) return;
    const cook = arms.cook;
    arms.cook = undefined;
    const kind = WEAPONS[cook.weapon]!.throws as ThrownKind;
    const pitch = input.pitch ?? 0;
    // Out of a car: from the sill of the window the aim points out of, never through the windscreen, with the car's own
    // speed on top, and the car passes through it for its first moments (a throw can't hit its own thrower's car).
    const window = seat ? driveByThrowFrom(p.x, p.y, p.z, seat, input.yaw, pitch) : null;
    if (seat && !window) return this.dropCooked(id, p, arms, tick, false);
    const from = window ?? throwOrigin(p.x, p.y, p.z, input.yaw, pitch, aimHeight(p));
    // Never out through a wall the hand is pressed against: from the chest if the shoulder's point is inside it.
    const start = this.clearThrowStart(p, from, seat?.id);
    this.throwables.add({ kind, thrower: id, ...start, ...throwVelocity(kind, input.yaw, pitch, p.vx, p.vz), ...(seat ? { clear: seat.id } : {}), ...(kind === ThrownKind.Grenade ? { fuse: tick + this.fuseLeft(arms, cook) } : {}) }, tick);
    arms.ammo[cook.weapon] = Math.max(0, arms.ammo[cook.weapon]! - 1);
    cool(arms, WEAPONS[cook.weapon]!.interval, tick);
    if (arms.ammo[cook.weapon]! <= 0) this.reload(arms, cook.weapon, tick);
    if (this.peds && !this.zombies?.isPlaying(id)) this.peds.witness(id, p.x, p.z, tick);
  }

  /** The hand's point over the shoulder, or the chest's if a wall stands between them (pressed up against it). */
  private clearThrowStart(p: SimPlayer, from: { x: number; y: number; z: number }, skip?: number): { x: number; y: number; z: number } {
    const cy = p.y + 1.2;
    const dx = from.x - p.x;
    const dy = from.y - cy;
    const dz = from.z - p.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const wall = this.sim.physics.raycast(p.x, cy, p.z, dx / d, dy / d, dz / d, d + 0.08, skip);
    if (!wall) return from;
    const t = Math.max(0, wall.t - 0.12);
    return { x: p.x + (dx / d) * t, y: cy + (dy / d) * t, z: p.z + (dz / d) * t };
  }

  /**
   * A throw held ready that can't be thrown any more. Struck down (dead or knocked flat) it falls from the hand: a
   * grenade lies live at their feet, a lit Molotov breaks there. A grenade held past its fuse goes off in the hand.
   * Swapping weapons or getting into a car just puts it away (the pin back in, the rag out).
   */
  private dropCooked(id: number, p: SimPlayer, arms: Arms, tick: number, falls: boolean, cooked = false): void {
    const cook = arms.cook!;
    arms.cook = undefined;
    if (!falls) return;
    const kind = WEAPONS[cook.weapon]!.throws as ThrownKind;
    arms.ammo[cook.weapon] = Math.max(0, arms.ammo[cook.weapon]! - 1);
    if (arms.ammo[cook.weapon]! <= 0) this.reload(arms, cook.weapon, tick);
    const at = this.clearThrowStart(p, throwOrigin(p.x, p.y, p.z, arms.aim, 0, aimHeight(p)));
    // A bottle comes down hard enough to break; a grenade just drops.
    const vy = kind === ThrownKind.Molotov ? -4 : 0;
    this.throwables.add({ kind, thrower: id, ...at, vx: p.vx * 0.5, vy, vz: p.vz * 0.5, ...(kind === ThrownKind.Grenade ? { fuse: cooked ? tick : tick + this.fuseLeft(arms, cook) } : {}) }, tick);
  }

  /** Ticks left on a cooking grenade's fuse, on the player's clock (never below 0). */
  private fuseLeft(arms: Arms, cook: { clock: number }): number {
    return Math.max(0, GRENADE_FUSE_TICKS - (arms.clock - cook.clock));
  }

  /** Everyone on foot and alive now: players out of cars, pedestrians, officers, the infected and dogs. */
  peopleNow(): Target[] {
    const out: Target[] = [];
    for (const [id, p] of this.sim.players) if (!isDead(p) && !p.vehicle) out.push({ id, x: p.x, y: p.y, z: p.z, stance: p.stance, yaw: p.yaw });
    for (const t of this.peds?.targets() ?? []) out.push(t);
    for (const t of this.police?.targets() ?? []) out.push(t);
    for (const t of this.zombies?.targets() ?? []) out.push(t);
    for (const t of this.dogs?.targets() ?? []) out.push(t);
    return out;
  }

  /** Players holding a throw ready, for the snapshot (everyone draws their arm back). */
  windingList(): number[] {
    const out: number[] = [];
    for (const [id, a] of this.arms) if (a.cook) out.push(id);
    return out;
  }

  /**
   * Under the zombies armory, reloads draw on spare rounds: the starting guns carry just one spare magazine (ammo is
   * scarce; kills drop more, see scavenge). Elsewhere, nothing (free reloads).
   */
  private startReserve(owned: number): { reserve: number[] } {
    // Free Roam: nothing spare to start with. The starting kit reloads free; a bought gun comes back with one magazine.
    if (this.armory !== 'zombies') return { reserve: WEAPONS.map(() => 0) };
    return { reserve: WEAPONS.map((_, w) => (owned & weaponBit(w) ? reserveStart(w) : 0)) };
  }

  /** Whether a weapon's reloads draw on spare rounds in this room. */
  finite(weapon: number): boolean {
    return finiteAmmo(this.armory, weapon);
  }

  /** Spare rounds a weapon carries when full, in this room. */
  private cap(weapon: number): number {
    return this.armory === 'zombies' ? reserveFull(weapon) : spareCap(weapon);
  }

  /**
   * Ammo a kill dropped (zombie rooms): half a magazine of spare rounds for the gun in hand, or for the carried gun
   * shortest of them when that one is full or takes none. False when every gun is full.
   */
  scavenge(id: number): boolean {
    const arms = this.arms.get(id);
    if (!arms?.reserve || this.armory !== 'zombies') return false;
    const room = (w: number): number => (arms.owned & weaponBit(w) ? reserveFull(w) - (arms.reserve![w] ?? 0) : 0);
    let pick = room(arms.weapon) > 0 ? arms.weapon : -1;
    if (pick < 0) {
      let most = 0;
      for (let w = 0; w < WEAPONS.length; w++) if (room(w) > most) [most, pick] = [room(w), w];
    }
    if (pick < 0) return false;
    arms.reserve[pick] = Math.min(reserveFull(pick), arms.reserve[pick]! + Math.max(1, Math.ceil(WEAPONS[pick]!.magazine / 2)));
    return true;
  }

  private reload(arms: Arms, slot: number, tick: number): void {
    // Out of spare rounds (finite ammo): no reload, the trigger just clicks.
    if (arms.reserve && this.finite(slot) && (arms.reserve[slot] ?? 0) <= 0) return;
    arms.reloadUntil = tick + WEAPONS[slot]!.reloadTicks;
    arms.reloadSlot = slot;
  }

  /** Puts a weapon in hand. Switching drops a reload or a swing in progress and takes a moment. */
  private equip(arms: Arms, weapon: number, tick: number): void {
    arms.weapon = weapon;
    arms.reloadUntil = 0;
    arms.swing = null;
    arms.nextShot = Math.max(arms.nextShot, tick + 8);
    arms.nextShotClock = Math.max(arms.nextShotClock, arms.clock + 8);
  }

  /**
   * Gives a player a weapon. It goes into their hands only if they had nothing out (fists); a drawn weapon stays drawn,
   * so walking over a pickup never swaps out the gun someone is shooting with. False if they already carry it (or
   * can't take it).
   */
  give(id: number, weapon: number, tick: number): boolean {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p) || p.vehicle || !WEAPONS[weapon] || arms.owned & weaponBit(weapon)) return false;
    arms.owned |= weaponBit(weapon);
    arms.ammo[weapon] = WEAPONS[weapon]!.magazine;
    if (arms.reserve) arms.reserve[weapon] = this.cap(weapon);
    if (arms.weapon === Weapon.Fists) this.equip(arms, weapon, tick);
    return true;
  }

  /**
   * A weapon bought at the gun store: carried from now on and through death. A gun comes loaded with a spare magazine
   * (BOUGHT_SPARE_MAGS), a throwable as the one in hand. It goes into their hands, as a purchase should. False if they
   * already carry it or can't take it (dead, in a vehicle).
   */
  buy(id: number, weapon: number, tick: number): boolean {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p) || p.vehicle || !WEAPONS[weapon] || arms.owned & weaponBit(weapon)) return false;
    const def = WEAPONS[weapon]!;
    arms.owned |= weaponBit(weapon);
    arms.bought |= weaponBit(weapon);
    arms.ammo[weapon] = def.magazine;
    if (arms.reserve) arms.reserve[weapon] = def.kind === 'throw' ? 0 : Math.min(this.cap(weapon), def.magazine * BOUGHT_SPARE_MAGS);
    this.equip(arms, weapon, tick);
    return true;
  }

  /** Adds spare rounds to a carried, finite weapon, up to its cap. Returns the rounds added. */
  addSpare(id: number, weapon: number, rounds: number): number {
    const arms = this.arms.get(id);
    if (!arms?.reserve || !(arms.owned & weaponBit(weapon)) || !this.finite(weapon) || rounds <= 0) return 0;
    const before = arms.reserve[weapon] ?? 0;
    arms.reserve[weapon] = Math.min(this.cap(weapon), before + rounds);
    const added = arms.reserve[weapon]! - before;
    // A throwable with none in hand (the last one thrown, out of spares): the new one comes straight into the hand.
    if (WEAPONS[weapon]!.kind === 'throw' && arms.ammo[weapon]! <= 0 && arms.reserve[weapon]! > 0) {
      arms.reserve[weapon]!--;
      arms.ammo[weapon] = 1;
    }
    return added;
  }

  /** Puts a weapon straight into someone's hands (a gun bought in a zombie room). */
  draw(id: number, weapon: number, tick: number): void {
    const arms = this.arms.get(id);
    if (arms && arms.owned & weaponBit(weapon) && !this.sim.players.get(id)?.vehicle) this.equip(arms, weapon, tick);
  }

  /** Fills a carried gun's magazine and spare rounds (a zombie room's ammo buy). False if it was full or isn't carried. */
  refill(id: number, weapon: number): boolean {
    const arms = this.arms.get(id);
    const full = reserveFull(weapon);
    if (!arms?.reserve || !full || !(arms.owned & weaponBit(weapon))) return false;
    if (arms.reserve[weapon]! >= full && arms.ammo[weapon]! >= WEAPONS[weapon]!.magazine) return false;
    arms.reserve[weapon] = full;
    arms.ammo[weapon] = WEAPONS[weapon]!.magazine;
    return true;
  }

  /** What someone carries, the weapon in hand, and their spare rounds (null where reloads are free). */
  kit(id: number): { owned: number; bought: number; weapon: number; reserve: readonly number[] | null } | null {
    const arms = this.arms.get(id);
    return arms ? { owned: arms.owned, bought: arms.bought, weapon: arms.weapon, reserve: arms.reserve ?? null } : null;
  }

  /** The tick a shooter's client was drawing others at, clamped to how far the server rewinds. */
  private viewTick(input: InputCommand, tick: number): number {
    return input.view ? Math.max(tick - MAX_REWIND_TICKS, Math.min(tick, input.view)) : tick;
  }

  /**
   * A swing connects: the nearest person in reach and in the arc, as the attacker saw them, unless
   * a wall is in the way; failing that, a car in front of them.
   */
  private land(id: number, arms: Arms, tick: number): void {
    const p = this.sim.players.get(id)!;
    const weapon = WEAPONS[arms.weapon]!;
    const y = p.y + MELEE_HEIGHT;
    const targets = this.rewound(tick - arms.swing!.lag).filter((t) => t.id !== id && this.alive(t.id));
    // Dogs too (where they are now: they're small and slow next to a swing's reach).
    for (const d of this.dogs?.targets() ?? []) targets.push(d);
    const hit = meleeTarget(p.x, p.y, p.z, arms.aim, weapon, targets);
    if (hit) {
      const t = targets.find((o) => o.id === hit.id)!;
      const dx = (t.x - p.x) / (hit.distance || 1);
      const dz = (t.z - p.z) / (hit.distance || 1);
      const wall = hit.distance > 0.05 ? this.sim.physics.raycast(p.x, y, p.z, dx, 0, dz, hit.distance) : null;
      if (!wall || wall.t >= hit.distance - BODY_RADIUS) {
        const swing: SwingEvent = { attacker: id, kind: 'person', target: hit.id };
        if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push(swing);
        this.peds?.alarm(p.x, p.z, MELEE_SCARE, tick);
        this.dogs?.alarm(p.x, p.z, MELEE_SCARE, tick, id);
        // A dog met bare-handed is kicked: sent sprawling and whimpering rather than punched.
        if (arms.weapon === Weapon.Fists && this.dogs?.owns(hit.id)) {
          this.dogs.kick(hit.id, id, arms.aim, tick, (dog, amount) => this.hurt(dog, amount, tick, id, 'melee'));
          return;
        }
        // A killing sword cut takes a head or a limb off.
        if (this.hurt(hit.id, weapon.damage, tick, id, 'melee') && arms.weapon === Weapon.Sword) swing.sever = swordCut(id, hit.id, tick);
        return;
      }
    }
    const fx = -Math.sin(arms.aim);
    const fz = -Math.cos(arms.aim);
    const wall = this.sim.physics.raycast(p.x, y, p.z, fx, 0, fz, weapon.range + BODY_RADIUS);
    if (wall?.vehicle !== undefined) {
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'vehicle', target: wall.vehicle });
      this.damageVehicle(wall.vehicle, weapon.vehicleDamage ?? 0, tick, id, 'melee');
    } else if (wall) this.glass?.hitAt(p.x + fx * wall.t, y, p.z + fz * wall.t, weapon.damage >= SMASHING_BLOW ? HEAVY_ROUND : 0);
  }

  /** The dog a bare-handed swing from `p` facing `aim` would meet (0 for none): it'll be a kick. */
  private kickable(p: PlayerState, aim: number, weapon: WeaponDef): number {
    const dogs = this.dogs?.targets();
    if (!dogs?.length) return 0;
    return meleeTarget(p.x, p.y, p.z, aim, weapon, dogs)?.id ?? 0;
  }

  /** A shot along `ray`: one round, or a shotgun's spread of pellets. `own` is the vehicle it's fired from, which it leaves through the window. */
  private fire(id: number, input: InputCommand, tick: number, weapon: WeaponDef, ray: Ray, own?: number): void {
    if (!weapon.pellets) {
      this.round(id, input, tick, weapon, ray, own, true);
      return;
    }
    // Each pellet is its own round, with its own shot event saying what it hit and where (for tracers, hit markers
    // and gore). Only the first raises the alarm: it's one bang.
    const rays = pelletRays(ray, weapon.pellets, weapon.spread ?? 0, tick * 131 + id);
    const rounds: Round[] = [];
    // Everyone a pellet drops is still there for the rest of the shell: one pellet killing a pedestrian mustn't let
    // the other eight through them (the client throws the body and tears the chest by how many hit it).
    const dropped = new Set<number>();
    for (let i = 0; i < rays.length; i++) {
      const r = this.round(id, input, tick, weapon, rays[i]!, own, i === 0, dropped);
      if (r.killed) dropped.add(r.shot.target);
      rounds.push(r);
    }
    // A close blast that kills tears the body apart: every pellet in a limb or the head takes it off, and one that
    // found only the torso takes a part anyway.
    for (const kill of rounds) {
      if (!kill.killed || kill.t > SHOTGUN_GIB_RANGE) continue;
      const mine = rounds.filter((r) => r.shot.target === kill.shot.target);
      let cut = false;
      for (const r of mine) {
        if (r.shot.zone === undefined) continue;
        r.shot.sever = true;
        cut = true;
      }
      if (!cut) {
        kill.shot.zone = swordCut(id, kill.shot.target, tick);
        kill.shot.head = kill.shot.zone === HitZone.Head;
        kill.shot.sever = true;
      }
    }
  }

  /**
   * Pulls a shot's start (over the right shoulder, SHOULDER_OFFSET out from the body's axis) back in where a wall or a
   * car is closer than that: with that shoulder against a wall the point is inside it, and a trace from there meets
   * the wall at once, so every round would stop in it. Traced out from the body's axis at the shot's height.
   */
  private fromBody(p: { x: number; z: number }, ray: Ray): Ray {
    const ox = ray.ox - p.x;
    const oz = ray.oz - p.z;
    const reach = Math.hypot(ox, oz);
    if (reach < 1e-6) return ray;
    const hit = this.sim.physics.raycast(p.x, ray.oy, p.z, ox / reach, 0, oz / reach, reach + SHOT_START_CLEAR);
    if (!hit) return ray;
    const k = Math.max(0, hit.t - SHOT_START_CLEAR) / reach;
    ray.ox = p.x + ox * k;
    ray.oz = p.z + oz * k;
    return ray;
  }

  /** One round along `ray`. `loud` raises the alarm (pedestrians, witnesses, birds) for it. */
  private round(id: number, input: InputCommand, tick: number, weapon: WeaponDef, ray: Ray, own: number | undefined, loud: boolean, dropped?: ReadonlySet<number>): Round {
    const p = this.sim.players.get(id)!;
    // Cars are met below, as the shooter saw them (and by the shape they're drawn in): the walls are traced without them.
    this.ownCar = own;
    const from = own !== undefined ? this.sim.vehicles.get(own) : undefined;
    // A window with a room on its other side (the bank's, a walk-in building's), either way through: the round goes on
    // past its frame, holing the glass if it's still there (below, once it's known nothing nearer took the round).
    const panes: { id: number; t: number }[] = [];
    const fromAir = !!from && isAircraft(from);
    const wall = pastWindows(this.glass, (ox, oy, oz, max) => this.sim.physics.raycast(ox, oy, oz, ray.dx, ray.dy, ray.dz, max, this.skipCars, fromAir), ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range, (id, t) => {
      if (!panes.some((p) => p.id === id)) panes.push({ id, t });
      return true;
    });
    // A mansion's glass doors stand in doorways with no collider: the round meets them by their own ray test.
    for (const d of this.glass?.map.doorsAlong(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, wall ? wall.t : weapon.range) ?? []) {
      if (!this.glass!.isBroken(d.id) && !panes.some((q) => q.id === d.id)) panes.push(d);
    }
    const open = wall ? wall.t : weapon.range;
    // Others as this shooter saw them: rewound to the tick their client was drawing.
    const view = this.viewTick(input, tick);
    const cars = this.throughCars(ray, view, open, own);
    const stop = cars.length && cars[cars.length - 1]!.kind !== 'pane-out' ? cars[cars.length - 1]! : null;
    const reach = stop ? stop.t : open;
    // Pedestrians and officers are rewound too: one fleeing at a run covers a body width in the
    // 100 ms a client draws behind, so tracing where they are now misses what the shooter aimed at.
    // Anyone who has died since that tick is left out, except someone this same shell just dropped (`dropped`).
    const targets = this.rewound(view).filter((t) => t.id !== id && (this.alive(t.id) || !!dropped?.has(t.id)));
    const walker = traceTargets(ray, targets, reach);
    // Someone at a boat's helm (or astride a jet ski) is out in the open, so they're traced by their seat. The hull's
    // own collider meets a round first, so a ray stopped by their own boat still reaches them.
    const rider = this.traceRiders(ray, view, walker ? walker.t : reach, wall?.vehicle, weapon.range, id);
    const near = rider ?? walker;
    // A dog in front of them takes it instead (traced by its own low, long shape, where the shooter saw it).
    const dog = this.dogs?.trace(ray, near ? near.t : reach, view, tick, dropped) ?? null;
    const person = dog ? { id: dog.id, t: dog.t, head: dog.head } : near;
    // An animal or a helicopter in front of whoever (or whatever) the shot would hit takes it instead.
    const animal = this.marine?.trace(ray, person ? person.t : reach) ?? null;
    const air = this.aircraft?.trace(ray, animal ? animal.t : person ? person.t : reach, view) ?? null;
    // A bird in the line of fire takes the round before anything behind it.
    const bird0 = this.birds?.trace(ray, air ? air.t : animal ? animal.t : person ? person.t : reach, view) ?? null;
    // So does a drone.
    const drone = this.drones.trace(ray, bird0 ? bird0.t : air ? air.t : animal ? animal.t : person ? person.t : reach, view, this.ownDrone);
    const bird = drone ? null : bird0;
    const hit = drone || bird || air || animal ? null : person;
    const t = drone ? drone.t : bird ? bird.t : air ? air.t : animal ? animal.t : hit ? hit.t : reach;
    const to: [number, number, number] = [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t];
    const shot: ShotEvent = { shooter: id, from: [ray.ox, ray.oy, ray.oz], to, target: hit?.id ?? 0, head: hit?.head ?? false };
    // The windows it went through on the way crack (only those before whatever it hit), and each whole one slows it.
    let through = 1;
    for (const e of cars) {
      if (e.t > t + 1e-6 || (e.kind !== 'pane-in' && e.kind !== 'pane-out')) continue;
      if (shot.car === undefined) shot.car = e.v.id;
      if (paneLevel(e.v.glass, e.pane!) !== SHATTERED) through *= GLASS_PASS;
      e.v.glass = hitPane(e.v.glass, e.pane!, roundDamage(weapon, e.t));
    }
    const atCar = !drone && !bird && !air && !animal && !hit && stop && Math.abs(stop.t - t) < 1e-6 ? stop : null;
    // Which part it hit, for gore (a killing round takes it off below).
    const struck = hit && hit !== rider && !dog ? targets.find((o) => o.id === hit.id) : undefined;
    const zone = dog && hit ? dog.zone : struck ? hitZone(struck, to[0], to[1], to[2], hit!.head, ray) : hit?.head ? HitZone.Head : HitZone.Torso;
    if (hit && hit === rider) shot.seated = true;
    if (zone !== HitZone.Torso) shot.zone = zone;
    if (this.shots.length < MAX_SHOTS_PER_SNAPSHOT) this.shots.push(shot);
    if (this.peds && loud) {
      this.peds.alarm(ray.ox, ray.oz, GUNFIRE_SCARE, tick);
      this.peds.alarm(to[0], to[2], GUNFIRE_SCARE * 0.5, tick);
      // Nobody phones the police about someone fighting off the infected: a round into one of them, or one that hits
      // nobody with the infected close by. A round into anyone else is phoned in as usual, outbreak or not.
      const fightingInfected = hit ? !!this.zombies?.isZombie(hit.id) : !!this.zombies?.near(p.x, p.z, ZOMBIE_CALM_RANGE);
      if (!fightingInfected) this.peds.witness(id, p.x, p.z, tick);
    }
    // Horde sense: the infected within earshot come for whoever fired.
    if (loud) this.zombies?.hear(id, ray.ox, ray.oz, tick);
    if (this.dogs && loud) {
      this.dogs.alarm(ray.ox, ray.oz, GUNFIRE_SCARE, tick, id);
      this.dogs.alarm(to[0], to[2], GUNFIRE_SCARE * 0.5, tick, id);
    }
    if (this.birds && loud) {
      this.birds.alarm(ray.ox, ray.oz, tick);
      this.birds.alarm(to[0], to[2], tick);
    }
    // Each building window it reached cracks the same way, and a whole one slows it.
    for (const pane of panes) {
      if (pane.t > t + 1e-6) continue;
      if (this.glass!.hit(pane.id, roundDamage(weapon, pane.t))) through *= GLASS_PASS;
    }
    const damage = roundDamage(weapon, t) * through;
    if (atCar) {
      if (atCar.kind === 'occupant') return this.shootOccupant(shot, atCar, weapon, damage, tick, id, t);
      // The body, the roof, or into the seats from inside: the car takes it, and a tyre if it was by a wheel.
      this.damageVehicle(atCar.v.id, damage, tick, id);
      if (atCar.trace.part !== 'glass') {
        const local = toCarFrame(atCar.pose, ...to);
        this.shootTyre(atCar.v.id, fromCarFrame(atCar.v, ...local));
      }
      return { shot, t, killed: false };
    }
    if (drone) this.drones.damage(drone.id, damage, tick, id);
    else if (bird) this.birds!.hit(bird.key, tick);
    else if (air) this.aircraft!.damage(air.id, damage, tick, id);
    else if (animal) this.marine!.damage(animal.id, damage, tick, false); // a bullet kills it: it floats and bleeds; only a blast bursts it
    else if (hit && dropped?.has(hit.id)) {
      // Already dropped by an earlier pellet of this shell: it lands in the body, nothing more to take.
      return { shot, t, killed: false };
    } else if (hit) {
      this.jetHit(hit.id, ray, zone, tick, id);
      const killed = this.hurt(hit.id, this.armored(hit.id, damage * (hit.head ? weapon.headshot : 1), tick), tick, id, hit.head ? 'head' : 'body');
      if (killed && severs(zone)) shot.sever = true;
      return { shot, t, killed };
    } else if (wall?.vehicle !== undefined) {
      this.damageVehicle(wall.vehicle, damage * this.armour(wall.vehicle), tick, id);
      this.shootTyre(wall.vehicle, to);
    } else if (wall && this.glass?.hitAt(...to, damage)) {
      // Through the glass: the pane takes the round.
    }
    // A round into a building's wall only scars it: guns don't break walls (explosives and vehicles do).
    return { shot, t, killed: false };
  }

  /**
   * A round into someone flying on a jetpack: the thrust coughs out for a moment (a flinch), and one into the tanks on
   * their back while they're more than half full sets the pack alight: a small blast that knocks them out of the sky
   * (the fall, and Space for the canopy, from there) and sets them burning. An easy shot, on purpose (docs/PLAN.md M5b).
   */
  private jetHit(target: number, ray: Ray, zone: HitZone, tick: number, attacker: number): void {
    const p = this.sim.players.get(target);
    if (!p || !isJetting(p)) return;
    p.jetCut = JET_CUT_TICKS;
    if (zone !== HitZone.Torso || jetFuelShare(p) <= JET_FIRE_FUEL || !hitsTanks(p.yaw, ray.dx, ray.dz)) return;
    p.jetFuel = 0;
    unset(p, 'jetCut');
    cutToFall(p);
    this.blast(p.x - Math.sin(p.yaw) * -0.3, p.y + 1.2, p.z - Math.cos(p.yaw) * -0.3, tick, 0, attacker, JET_BLAST_POWER);
    if (this.alive(target)) this.ignite(target, tick, attacker);
  }

  /** The vehicle a round is fired from (left out of its own trace), for skipCars. */
  private ownCar: number | undefined;
  /** Walls are traced without land cars (throughCars meets those) or the shooter's own vehicle. */
  private skipCars = (vid: number): boolean => {
    if (vid === this.ownCar) return true;
    const v = this.sim.vehicles.get(vid);
    return !!v && hasGlass(v);
  };

  /** Cars as they stood at `tick` (the nearest recorded tick at or before it). */
  private carsAt(tick: number): Map<number, CarPose> | undefined {
    let slot = this.history[0];
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i]!.tick <= tick) {
        slot = this.history[i];
        break;
      }
    }
    if (!slot) return undefined;
    if (!slot.built) {
      slot.cars.clear();
      for (let i = 0; i < slot.count; i++) slot.cars.set(slot.poses[i]!.id, slot.poses[i]!);
      slot.built = true;
    }
    return slot.cars;
  }

  /**
   * The look that sends a robot dog's round through the pilot's crosshair. The camera sits above and behind the gun
   * (or at the sensor head, through the gun camera), so a round fired parallel to the view lands below the crosshair.
   * The camera's own line is traced (the world, cars, and people as the pilot saw them) and the gun is turned in to
   * the spot it meets.
   */
  private robotAim(owner: number, robot: Drone, input: InputCommand, tick: number): { yaw: number; pitch: number } {
    const pitch = input.pitch ?? 0;
    const sights = (input.buttons & Buttons.Aim) !== 0;
    const physics = this.sim.physics;
    const look = robotLook(input.yaw, pitch);
    // The camera pulled in short of a wall behind it, as the client draws it.
    let room = ROBOT_CAM_BACK;
    if (!sights) {
      const t = robotTrunnion(robot);
      room = physics.sphereCast(t.x, t.y + ROBOT_CAM_UP, t.z, -look.dx, -look.dy, -look.dz, ROBOT_CAM_BACK, 0.18);
    }
    const eye = robotCameraEye(robot, input.yaw, pitch, sights, room);
    const ray: Ray = { ox: eye.x, oy: eye.y, oz: eye.z, dx: look.dx, dy: look.dy, dz: look.dz };
    const range = ROBOT_GUN.range;
    let reach = physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, range)?.t ?? range;
    const view = this.viewTick(input, tick);
    const cars = this.throughCars(ray, view, reach);
    const stop = cars.find((c) => c.kind !== 'pane-in' && c.kind !== 'pane-out');
    if (stop) reach = Math.min(reach, stop.t);
    const walker = traceTargets(ray, this.rewound(view).filter((t) => t.id !== owner && this.alive(t.id)), reach);
    if (walker) reach = Math.min(reach, walker.t);
    const { yaw, pitch: aim } = robotConverge(robot, input.yaw, pitch, { x: ray.ox + ray.dx * reach, y: ray.oy + ray.dy * reach, z: ray.oz + ray.dz * reach });
    return { yaw, pitch: aim };
  }

  /**
   * What a round along `ray` meets among the land cars, within `max`, in order: panes it goes in and out through, and
   * last whatever stops it (the person at a wheel, a body, a roof, or the inside of the car). Cars are where the
   * shooter saw them (`view`). `own` is the car it's fired from.
   */
  throughCars(ray: Ray, view: number, max: number, own?: number): CarEvent[] {
    const out: CarEvent[] = [];
    const past = this.carsAt(view);
    const skip = new Set<number>();
    if (own !== undefined) skip.add(own);
    for (let n = 0; n < MAX_CARS_THROUGH; n++) {
      let best: { v: VehicleState; pose: CarPose; trace: CarTrace } | null = null;
      for (const v of this.sim.vehicles.values()) {
        if (!hasGlass(v) || skip.has(v.id)) continue;
        const pose = past?.get(v.id) ?? v;
        const trace = traceCar(ray, pose, carCabin(v), best ? best.trace.t : max, v.wrecked ? false : this.seatsTaken(v));
        if (trace && (!best || trace.t < best.trace.t)) best = { v, pose: { id: v.id, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw }, trace };
      }
      if (!best) break;
      const { v, pose, trace } = best;
      if (trace.part !== 'glass') {
        out.push({ t: trace.t, v, pose, trace, kind: 'stop' });
        break;
      }
      out.push({ t: trace.t, v, pose, trace, kind: 'pane-in', pane: trace.pane! });
      if (trace.occupant) {
        out.push({ t: trace.occupant.t, v, pose, trace, kind: 'occupant' });
        break;
      }
      if (trace.outPane === undefined) {
        // Down into the seats or up into the roof from inside: it stops in the car.
        out.push({ t: Math.min(trace.out ?? trace.t, max), v, pose, trace, kind: 'stop' });
        break;
      }
      out.push({ t: trace.out!, v, pose, trace, kind: 'pane-out', pane: trace.outPane });
      skip.add(v.id);
    }
    return out;
  }

  /**
   * The seats of a car someone alive sits in, for a round through its glass: 0 for the driver (a player, or a traffic
   * driver, who is shot at even slumped), the rest for players riding along.
   */
  /** The seats taken in a car, as seat indices (0 the driver's), for a drive-by's arc. */
  private seatsList(v: VehicleState): readonly number[] {
    const taken = this.seatsTaken(v);
    return taken === true ? [0] : taken === false ? [] : taken;
  }

  private seatsTaken(v: VehicleState): boolean | number[] {
    const driver = v.driver ? this.sim.players.get(v.driver) : undefined;
    const atWheel = (!!driver && !isDead(driver)) || !!v.occupant;
    let seats: number[] | null = null;
    for (const pid of this.sim.passengers(v.id)) {
      const p = this.sim.players.get(pid)!;
      if (isDead(p)) continue;
      (seats ??= atWheel ? [0] : []).push(p.seat!);
    }
    return seats ?? atWheel;
  }

  /**
   * The nearest boat helmsman or passenger a round meets within `max`, at their boat's pose as the shooter saw it. The
   * hull is cover: what's below the gunwale is hit only by a round that comes in over it.
   */
  private traceRiders(ray: Ray, view: number, max: number, wallBoat: number | undefined, range: number, shooter: number): { id: number; t: number; head: boolean } | null {
    const poses = this.carsAt(view);
    let best: { id: number; t: number; head: boolean } | null = null;
    for (const [pid, p] of this.sim.players) {
      if (pid === shooter || !p.vehicle || isDead(p)) continue;
      const v = this.sim.vehicles.get(p.vehicle);
      if (!v || !isBoat(v) || (v.driver !== pid && !p.seat)) continue;
      const pose = poses?.get(v.id) ?? v;
      const limit = wallBoat === v.id ? Math.min(range, max + RIDER_REACH) : max;
      const t = traceRider(ray, pose, p.seat ? seatPoint(v, p.seat) : boatRider(v), best ? Math.min(best.t, limit) : limit, hullCover(v));
      if (t) best = { id: pid, t: t.t, head: t.head };
    }
    return best;
  }

  /** A round through the glass into whoever is at the wheel: a player, or a traffic driver (who has no id of their own). */
  private shootOccupant(shot: ShotEvent, e: CarEvent, weapon: WeaponDef, damage: number, tick: number, attacker: number, t: number): Round {
    const v = e.v;
    const head = e.trace.occupant!.head;
    shot.seated = true;
    shot.head = head;
    if (head) shot.zone = HitZone.Head;
    const amount = damage * (head ? weapon.headshot : 1);
    const seat = e.trace.occupant!.seat;
    const rider = seat ? [...this.sim.passengers(v.id)].find((pid) => this.sim.players.get(pid)!.seat === seat) : undefined;
    const victim = seat ? rider : v.driver;
    if (victim) {
      shot.target = victim;
      const killed = this.hurt(victim, this.armored(victim, amount, tick), tick, attacker);
      if (killed && head) shot.sever = true;
      return { shot, t, killed };
    }
    // A traffic driver: alive, or already slumped at the wheel (the round only bloodies them).
    if (seat || !v.occupant || v.slumped) return { shot, t, killed: false };
    let h = this.driverHealth.get(v.id);
    if (!h || h.occupant !== v.occupant) this.driverHealth.set(v.id, (h = { occupant: v.occupant, health: PED_HEALTH }));
    h.health -= amount;
    if (h.health > 0) return { shot, t, killed: false };
    if (head) shot.sever = true;
    this.killDriver(v, attacker, tick);
    return { shot, t, killed: true };
  }

  /** Hurts the traffic driver (or officer) at car `v`'s wheel by `amount` where they sit (a hard crash in their belt): killed, they slump. */
  hurtDriver(v: VehicleState, amount: number, tick: number, attacker = 0): void {
    if (!v.occupant || v.slumped || amount <= 0) return;
    let h = this.driverHealth.get(v.id);
    if (!h || h.occupant !== v.occupant) this.driverHealth.set(v.id, (h = { occupant: v.occupant, health: PED_HEALTH }));
    h.health -= amount;
    if (h.health <= 0) this.killDriver(v, attacker, tick);
  }

  /** A traffic driver (or an officer at a cruiser's wheel) is dead: slumped over the wheel and the horn, the car left to roll. */
  killDriver(v: VehicleState, attacker: number, tick: number): void {
    if (!v.occupant || v.slumped) return;
    v.slumped = true;
    v.ai = false;
    v.siren = false;
    this.driverHealth.delete(v.id);
    this.slumpHorn.set(v.id, tick + SLUMP_HORN_TICKS);
    this.onDriverKilled?.(v, attacker, tick);
    if (attacker && this.sim.players.has(attacker)) this.onCrime?.(attacker, v.occupant - 1 >= POLICE_LOOK ? 'officer' : 'defeat', tick);
  }

  /**
   * A player dead at the wheel rides on with the car (their position follows it, for the camera and for whoever is
   * near). Someone else getting in pulls the body out by the door; the car gone, they're on the road where it was.
   */
  private keepCorpse(id: number, p: SimPlayer): void {
    // A passenger killed in their seat rides on slumped in it: the sim carries them with the car.
    if (!p.vehicle || p.seat) return;
    const v = this.sim.vehicles.get(p.vehicle);
    if (!v || v.corpse !== id) {
      if (!v || isBoat(v) || v.driver !== id) p.vehicle = 0;
      return;
    }
    if (v.driver) return this.dropCorpse(id, p, true);
    p.x = v.x;
    p.y = v.y;
    p.z = v.z;
    p.yaw = v.yaw;
  }

  /** Takes a dead player out of the car they died in: onto the road by the driver's door, or nowhere (a respawn). */
  private dropCorpse(id: number, p: SimPlayer, toDoor: boolean): void {
    const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    if (v?.corpse === id) {
      unset(v, 'corpse');
      if (toDoor) {
        const out = exitPoint(v);
        p.x = out.x;
        p.z = out.z;
        p.y = Math.fround(this.sim.physics.carGround(out.x, out.z, v.y).y);
      }
    }
    if (v?.driver !== id) p.vehicle = 0;
  }

  /**
   * One pulse of the flamethrower: everyone in the cone that no wall shields is burnt and set alight, and cars in it
   * take heat until they catch. Uses where people stand now: fire this close needs no rewinding.
   */
  private flame(id: number, input: InputCommand, tick: number, weapon: WeaponDef): void {
    const p = this.sim.players.get(id)!;
    const yaw = input.yaw;
    const pitch = input.pitch ?? 0;
    const o = flameOrigin(p.x, p.y, p.z, yaw, pitch, aimHeight(p));
    const range = weapon.range;
    const cone = weapon.cone ?? 0.2;
    const ex = o.x - Math.sin(yaw) * range;
    const ez = o.z - Math.cos(yaw) * range;
    // Twice a second is plenty to send people running and draw witnesses.
    if (tick % 15 === 0) {
      if (this.peds) {
        this.peds.alarm(o.x, o.z, GUNFIRE_SCARE, tick);
        this.peds.alarm(ex, ez, GUNFIRE_SCARE * 0.5, tick);
        if (!this.zombies?.near(p.x, p.z, ZOMBIE_CALM_RANGE)) this.peds.witness(id, p.x, p.z, tick);
      }
      this.birds?.alarm(o.x, o.z, tick);
    }
    // Dogs aren't in the rewind history (rounds trace them by their own shape), so they join from where they are.
    const near = [...(this.history[this.history.length - 1]?.players ?? []), ...(this.dogs?.targets() ?? [])].filter((t) => t.id !== id && Math.abs(t.x - o.x) < range + 1 && Math.abs(t.z - o.z) < range + 1 && this.alive(t.id));
    for (const t of flameTargets(o.x, o.y, o.z, yaw, pitch, range, cone, near, id)) {
      const body = near.find((b) => b.id === t.id)!;
      if (this.shielded(o, body.x, body.y + 1, body.z, 0.4)) continue;
      // Someone already alight is mostly left to the fire on them (it's what kills, slowly enough that they run about
      // screaming); the stream only adds a little, every FLAME_REBURN_EVERY pulses.
      if (!this.burningPeople.has(t.id) || tick % (weapon.interval * FLAME_REBURN_EVERY) === 0) this.hurt(t.id, weapon.damage, tick, id);
      if (this.alive(t.id)) this.ignite(t.id, tick, id);
    }
    for (const v of this.sim.vehicles.values()) {
      if (v.wrecked || Math.abs(v.x - o.x) > range + 4 || Math.abs(v.z - o.z) > range + 4) continue;
      const radius = isBoat(v) ? 1.5 : CHEETAH.halfWidth + 0.4;
      if (!inFlame(o.x, o.y, o.z, yaw, pitch, range, cone, v.x, v.y + BLAST_HEIGHT, v.z, radius)) continue;
      if (this.shielded(o, v.x, v.y + BLAST_HEIGHT, v.z, radius, v.id)) continue;
      this.damageVehicle(v.id, weapon.vehicleBurn ?? 0, tick, id);
    }
    // Into a building: the stream may set the room it reaches alight.
    if (this.buildingFire) {
      const { dx, dy, dz } = rocketDirection(yaw, pitch);
      const hit = this.sim.physics.raycast(o.x, o.y, o.z, dx, dy, dz, range);
      if (hit?.chunk !== undefined) this.buildingFire.spray(o.x + dx * (hit.t + 0.3), o.y + dy * (hit.t + 0.3), o.z + dz * (hit.t + 0.3), tick, id);
    }
  }

  /** Whether a wall (not vehicle `own`) stands between `o` and the point, more than `slack` short of it. */
  private shielded(o: { x: number; y: number; z: number }, x: number, y: number, z: number, slack: number, own?: number): boolean {
    const tx = x - o.x;
    const ty = y - o.y;
    const tz = z - o.z;
    const d = Math.hypot(tx, ty, tz) || 1;
    const wall = this.sim.physics.raycast(o.x, o.y, o.z, tx / d, ty / d, tz / d, d);
    return !!wall && (own === undefined || wall.vehicle !== own) && wall.t < d - slack;
  }

  /**
   * Sets someone alight (or keeps them burning): the shared way into the burning state for anything that sets people on
   * fire (the flamethrower, a blast, a Molotov, someone burning bumping into them). A player burns PERSON_BURN_TICKS
   * from the last time anything lit them; anyone else burns until they drop (NPC_BURN_TICKS at most). Swimmers don't
   * catch, and no more than MAX_BURNING burn at once. `attacker` is credited with what the fire does (0 for nobody).
   */
  ignite(id: number, tick: number, attacker: number): void {
    const p = this.sim.players.get(id);
    if (p && inWater(p)) return;
    if (!this.alive(id)) return;
    const burn = this.burningPeople.get(id);
    if (burn) {
      // A player's burn starts again; someone else's already runs to the end.
      if (p) burn.until = Math.max(burn.until, tick + PERSON_BURN_TICKS);
      if (attacker) burn.attacker = attacker;
      return;
    }
    if (this.burningPeople.size >= MAX_BURNING) return;
    this.burningPeople.set(id, { until: tick + (p ? PERSON_BURN_TICKS : NPC_BURN_TICKS), attacker, from: tick });
  }

  /** Whether someone is on fire now. */
  isBurning(id: number): boolean {
    return this.burningPeople.has(id);
  }

  /** Someone's full health, which sets how hard the fire takes them (burnDamage). */
  private fullHealth(id: number): number {
    if (this.peds?.isPed(id)) return PED_HEALTH;
    if (this.police?.isOfficer(id)) return OFFICER_HEALTH;
    if (this.zombies?.owns(id)) return this.zombies.fullHealth(id);
    if (this.dogs?.owns(id)) return DOG_HEALTH;
    return MAX_HEALTH;
  }

  /**
   * The fire on everyone burning: burnDamage every PERSON_BURN_PERIOD, and anyone they come close to catches. Out in
   * the water or when it burns out; someone it kills is charred (their body lies longer: CHARRED_BODY_TICKS).
   */
  private burn(tick: number): void {
    if (!this.burningPeople.size) return;
    const recorded = this.history[this.history.length - 1]?.players ?? [];
    const dogs = this.dogs?.targets() ?? [];
    const people = dogs.length ? [...recorded, ...dogs] : recorded;
    const spread = tick % BURN_SPREAD_EVERY === 0;
    const where = (id: number): { x: number; y: number; z: number } | undefined => this.sim.players.get(id) ?? people.find((t) => t.id === id);
    const caught: { id: number; attacker: number }[] = [];
    for (const [id, b] of this.burningPeople) {
      const p = this.sim.players.get(id);
      if (tick >= b.until || !this.alive(id) || (p && inWater(p))) {
        this.burningPeople.delete(id);
        continue;
      }
      const age = tick - b.from;
      const credit = this.sim.players.has(b.attacker) ? b.attacker : 0;
      if (age > 0 && age % PERSON_BURN_PERIOD === 0 && this.hurt(id, burnDamage(this.fullHealth(id)), tick, credit)) {
        this.burningPeople.delete(id);
        continue;
      }
      const at = (age % 15 === 0 || spread) ? where(id) : undefined;
      // Someone running about on fire clears the street round them.
      if (age % 15 === 0 && this.peds && at) this.peds.alarm(at.x, at.z, BURN_SCARE, tick);
      // Dogs too, the burning one among them: it bolts (and yelps as the fire takes it).
      if (age % 15 === 0 && this.dogs && at) this.dogs.alarm(at.x, at.z, BURN_SCARE, tick, 0);
      // And sets alight whoever they run into (credited to whoever lit them).
      if (spread && at) {
        for (const t of people) {
          if (t.id === id || this.burningPeople.has(t.id)) continue;
          const dx = t.x - at.x;
          const dz = t.z - at.z;
          if (dx * dx + dz * dz < BURN_SPREAD_RANGE * BURN_SPREAD_RANGE && Math.abs(t.y - at.y) < 1) caught.push({ id: t.id, attacker: credit });
        }
      }
    }
    for (const c of caught) this.ignite(c.id, tick, c.attacker);
  }

  /** Everyone burning, for the snapshot. */
  burningList(): number[] {
    return [...this.burningPeople.keys()];
  }

  /** Players whose flamethrower is spraying (a pulse this tick or the last), for the snapshot. */
  flamingList(tick: number): number[] {
    const out: number[] = [];
    for (const [id, a] of this.arms) if (a.flamed !== undefined && tick - a.flamed <= 2 && a.weapon === Weapon.Flamethrower) out.push(id);
    return out;
  }

  /** The share of a round's damage a vehicle takes: armoured aircraft shrug off most of it. */
  private armour(id: number): number {
    const v = this.sim.vehicles.get(id);
    return v && isAircraft(v) ? aircraftSpec(v).toughness : 1;
  }

  /** The pilot's trigger: the aircraft's gun, if it has one, one round every `interval` ticks while held. */
  private aircraftGun(id: number, v: VehicleState, input: InputCommand, tick: number, arms: Arms): void {
    const gun = aircraftGun(v);
    if (!gun || !(input.buttons & Buttons.Fire) || !ready(arms, arms.nextShot, arms.nextShotClock, tick) || v.health === 0) return;
    cool(arms, gun.weapon.interval, tick);
    // A seeded scatter, the same for a given shooter and tick.
    const a = Math.sin(tick * 12.9898 + id * 78.233) * 43758.5453;
    const b = Math.sin(tick * 39.346 + id * 11.135) * 24634.6345;
    const ray = aircraftGunRay(v, gun, input.yaw, input.pitch ?? 0, [(a - Math.floor(a)) * 2 - 1, (b - Math.floor(b)) * 2 - 1]);
    this.round(id, input, tick, gun.weapon, ray, v.id, true);
  }

  /** A door gunner's trigger: the minigun's rounds out of their doorway toward their aim, within the gun's arc. */
  private doorGunFire(id: number, v: VehicleState, gun: DoorGun, input: InputCommand, tick: number, arms: Arms): void {
    if (!(input.buttons & Buttons.Fire) || !ready(arms, arms.nextShot, arms.nextShotClock, tick) || v.health === 0 || v.wrecked) return;
    cool(arms, MINIGUN.interval, tick);
    // A seeded scatter, the same for a given shooter and tick.
    const a = Math.sin(tick * 12.9898 + id * 78.233) * 43758.5453;
    const b = Math.sin(tick * 39.346 + id * 11.135) * 24634.6345;
    const ray = doorGunRay(v, gun, input.yaw, input.pitch ?? 0, [(a - Math.floor(a)) * 2 - 1, (b - Math.floor(b)) * 2 - 1]);
    this.round(id, input, tick, MINIGUN, ray, v.id, true);
  }

  /** The pilot's right mouse button: the aircraft's rockets or missiles, one every `interval` ticks while held. */
  private aircraftRockets(id: number, v: VehicleState, input: InputCommand, tick: number, arms: Arms): void {
    const launcher = aircraftLauncher(v);
    if (!launcher || !(input.buttons & Buttons.Aim) || !ready(arms, arms.nextRocket, arms.nextRocketClock, tick) || v.health === 0) return;
    arms.nextRocket = tick + launcher.interval;
    arms.nextRocketClock = arms.clock + launcher.interval;
    const shot = arms.rocketsFired ?? 0;
    arms.rocketsFired = shot + 1;
    const ray = aircraftLaunch(v, launcher, input.yaw, input.pitch ?? 0, shot);
    // Locked on: the missile goes after its target.
    const homing = launcher.kind === RocketKind.Missile && isLocked(arms.lock ?? null, tick) ? { target: arms.lock!.target, born: tick } : {};
    this.putRocket({ id: 0, shooter: id, x: ray.ox, y: ray.oy, z: ray.oz, dx: ray.dx, dy: ray.dy, dz: ray.dz, tick, kind: launcher.kind, vehicle: v.id, ...homing }, ray.ox, ray.oz, tick);
  }

  /** X: a salvo of flares out of the aircraft's dispensers, while it has any left (flares.ts). */
  private dispenseFlares(v: VehicleState, input: InputCommand, tick: number, arms: Arms): void {
    if (!(input.buttons & Buttons.Flare) || tick < (arms.nextFlare ?? 0)) return;
    if (this.dropFlares(v, tick)) arms.nextFlare = tick + SALVO_INTERVAL_TICKS;
  }

  /** One salvo of flares out of an aircraft, if it has a salvo's worth left. Whether it went. */
  dropFlares(v: VehicleState, tick: number): boolean {
    if (v.health === 0 || v.wrecked || (v.flares ?? 0) < FLARES_PER_SALVO) return false;
    v.flares = (v.flares ?? 0) - FLARES_PER_SALVO;
    if (this.salvos.length >= MAX_SALVOS) this.salvos.shift();
    this.salvos.push(flareSalvo(this.nextSalvo, v, airVelocity(v), tick));
    this.nextSalvo = this.nextSalvo >= 0xffff ? 1 : this.nextSalvo + 1;
    return true;
  }

  /** A salvo of smoke grenades out of a tank's dischargers, along the turret's heading, if it has one left. Whether it went. */
  fireSmoke(tank: VehicleState, tick: number): boolean {
    if (tank.wrecked || tank.health === 0 || (tank.flares ?? smokeLoad(tank)) < 1) return false;
    tank.flares = (tank.flares ?? smokeLoad(tank)) - 1;
    if (this.smoke.length >= MAX_SMOKE) this.smoke.shift();
    this.smoke.push({ id: this.nextSmoke, vehicle: tank.id, x: tank.x, y: tank.y, z: tank.z, yaw: tank.yaw + (tank.turret ?? 0), tick });
    this.nextSmoke = this.nextSmoke >= 0xffff ? 1 : this.nextSmoke + 1;
    return true;
  }

  /** Smoke screens still standing, for the snapshot. */
  smokeList(): readonly SmokeSalvo[] {
    return this.smoke;
  }

  /**
   * Who is being looked at by a seeker, locked, or chased by a homing missile this tick, worst first per vehicle (for
   * the warnings inside it). Police helicopters and flares aren't vehicles anyone rides in, so they're left out.
   */
  threatList(tick: number): readonly Threat[] {
    if (this.threatCache?.tick === tick) return this.threatCache.list;
    const list: Threat[] = [];
    for (const [id, a] of this.arms) {
      if (!a.lock || a.lock.target >= HELI_TARGET || !this.alive(id)) continue;
      addThreat(list, a.lock.target, isLocked(a.lock, tick, a.lockTicks) ? ThreatLevel.Lock : ThreatLevel.Seek);
    }
    for (const r of this.rockets) if (r.target !== undefined && r.target < HELI_TARGET) addThreat(list, r.target, ThreatLevel.Missile, r.id);
    this.threatCache = { tick, list };
    return list;
  }

  /** Flare salvos still burning, for the snapshot. */
  flareList(): readonly FlareSalvo[] {
    return this.salvos;
  }

  /** The burning flares a seeker can chase this tick (ids from FLARE_TARGET up). */
  private heat(tick: number): readonly LockTarget[] {
    if (this.heatCache?.tick !== tick) this.heatCache = { tick, sources: heatSources(this.salvos, tick) };
    return this.heatCache.sources;
  }

  /**
   * Burnt-out salvos and blown-away smoke go, aircraft back on the ground get a fresh load of flares, and tanks'
   * dischargers reload a smoke salvo every SMOKE_RELOAD_TICKS.
   */
  private stepFlares(tick: number): void {
    while (this.salvos.length && salvoDone(this.salvos[0]!, tick)) this.salvos.shift();
    while (this.smoke.length && smokeDone(this.smoke[0]!, tick)) this.smoke.shift();
    if (tick % 15 !== 0) return;
    for (const v of this.sim.vehicles.values()) {
      if (isTank(v)) {
        this.reloadSmoke(v, tick);
        continue;
      }
      if (v.flares === undefined || v.wrecked || v.health === 0 || airborne(v)) continue;
      const load = flareLoad(v);
      if (v.flares < load) v.flares = load;
    }
  }

  private reloadSmoke(v: VehicleState, tick: number): void {
    const load = smokeLoad(v);
    if (v.flares === undefined || v.flares > load) v.flares = load;
    if (v.wrecked || v.flares >= load) {
      this.smokeReload.delete(v.id);
      return;
    }
    const at = this.smokeReload.get(v.id);
    if (at === undefined) this.smokeReload.set(v.id, tick + SMOKE_RELOAD_TICKS);
    else if (tick >= at) {
      v.flares++;
      this.smokeReload.delete(v.id);
    }
  }

  /** The F-35's seeker, each input: holds a lock while the aim stays on it, or picks up what the aim is on. */
  private seek(v: VehicleState, input: InputCommand, tick: number, arms: Arms): void {
    if (aircraftLauncher(v)?.kind !== RocketKind.Missile || v.health === 0) {
      arms.lock = null;
      return;
    }
    const frame = seekerFrame(v, input.yaw, input.pitch ?? 0);
    arms.lock = updateLock(arms.lock ?? null, frame.origin, frame.aim, frame.nose, this.lockables(tick), v.id, tick);
    unset(arms, 'lockTicks');
  }

  /**
   * The Stinger's seeker, each input while aiming down it: holds a lock on an aircraft or a tank while the aim stays on
   * it, or picks up what the aim is on. Nothing solid and no smoke screen may stand between (clearView).
   */
  private shoulderSeek(p: SimPlayer, input: InputCommand, tick: number, arms: Arms): void {
    const frame = shoulderFrame(p.x, p.y, p.z, input.yaw, input.pitch ?? 0, aimHeight(p));
    if (this.shoulderCache?.tick !== tick) this.shoulderCache = { tick, targets: [...shoulderTargets(this.sim.vehicles.values(), this.aircraft?.snapshot?.() ?? []), ...jetTargets(this.sim.players), ...flyerTargets(this.sim.players)] };
    arms.lock = updateLock(arms.lock ?? null, frame.origin, frame.aim, frame.nose, this.shoulderCache.targets, p.vehicle || -1, tick, { range: SHOULDER_LOCK_RANGE, clear: (t) => this.clearView(frame.origin, t, tick) });
    arms.lockTicks = SHOULDER_LOCK_TICKS;
  }

  private shoulderCache: { tick: number; targets: LockTarget[] } | null = null;
  /** Each destroyer's 5-inch loader drum, by ship id (warship-guns.ts). */
  private readonly mk45 = new Map<number, Mk45Loader>();
  /** Each battery gun's ready rack, by gun id (coastal-guns.ts). */
  private readonly coastalRacks = new Map<number, CoastalGunRack>();

  /** Rounds left in a battery gun's ready rack (0 while it refills), for its gunner's HUD. */
  coastalRounds(gun: number, tick: number): number {
    const rack = this.coastalRacks.get(gun);
    if (!rack) return COASTAL_GUN_RACK;
    coastalGunReady(rack, tick);
    return rack.rounds;
  }

  /** A battery gun's trigger: a shell on the 5-inch's arc from its muzzle, if a round's ready (coastal-guns.ts). */
  private coastalGun(id: number, gun: VehicleState, tick: number): void {
    let rack = this.coastalRacks.get(gun.id);
    if (!rack) this.coastalRacks.set(gun.id, (rack = newCoastalGunRack()));
    if (!coastalGunReady(rack, tick)) return;
    coastalGunFire(rack, tick);
    const m = coastalGunMuzzle(gun);
    this.addRocket({ id: 0, shooter: id, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.NavalShell }, tick);
    this.peds?.alarm(m.x, m.z, GUNFIRE_SCARE * 3, tick);
    if (!this.zombies?.isPlaying(id)) this.peds?.witness(id, gun.x, gun.z, tick);
    this.birds?.alarm(m.x, m.z, tick);
  }

  /** Whether a seeker at `from` sees `to`: no wall, building or ground in the way (vehicles don't hide it), and no smoke. */
  clearView(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, tick: number): boolean {
    if (this.smoke.length && smokeBlocks(this.smoke, from, to, tick)) return false;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1) return true;
    // Stops a couple of metres short: the target's middle can sit inside a hangar door or on a pad's lip.
    return !this.sim.physics.raycast(from.x, from.y, from.z, dx / d, dy / d, dz / d, d - 2, () => true, true);
  }

  /** Everything a missile can lock this tick (worked out once a tick, and only when someone needs it). */
  private lockables(tick: number): readonly LockTarget[] {
    if (this.lockCache?.tick !== tick) this.lockCache = { tick, targets: [...lockTargets(this.sim.vehicles.values(), this.aircraft?.snapshot?.() ?? []), ...jetTargets(this.sim.players), ...flyerTargets(this.sim.players)] };
    return this.lockCache.targets;
  }

  /** An aircraft hit something: crash damage, and a burning one that hits anything hard goes up at once. */
  private crashAircraft(v: VehicleState, incoming: number): void {
    const tick = this.clock();
    // Into the sea (aircraft.ts touchdown marks it sinking first): a splash, not a fireball. The water puts out any fire
    // it came down with, and it settles and goes under (the crew swim clear as it floods). Only a missile or a fresh
    // fire once it's afloat can still blow it up.
    if (v.sinking) {
      this.burning.delete(v.id);
      return;
    }
    if (v.health === 0 && !v.wrecked) {
      if (incoming > aircraftSpec(v).safeLanding) this.explode(v, tick);
      return;
    }
    this.damageVehicle(v.id, aircraftCrashDamage(v, incoming), tick);
    if (v.health === 0 && !airborne(v)) this.explode(v, tick);
  }

  /** A tank's trigger (the main gun) and aim (the coax machine gun). */
  private tankGuns(id: number, arms: Arms, tank: VehicleState, input: InputCommand, tick: number): void {
    // X: the smoke dischargers, while they hold a salvo.
    if (input.buttons & Buttons.Flare && tick >= (arms.nextSmoke ?? 0) && this.fireSmoke(tank, tick)) arms.nextSmoke = tick + SMOKE_INTERVAL_TICKS;
    if (input.buttons & Buttons.Fire && ready(arms, arms.cannonReady, arms.cannonClock, tick)) {
      arms.cannonReady = tick + CANNON_RELOAD_TICKS;
      arms.cannonClock = arms.clock + CANNON_RELOAD_TICKS;
      const m = tankMuzzle(tank);
      this.addRocket({ id: 0, shooter: id, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.Shell }, tick);
      this.peds?.alarm(m.x, m.z, GUNFIRE_SCARE * 2, tick);
      if (!this.zombies?.isPlaying(id)) this.peds?.witness(id, tank.x, tank.z, tick);
      this.birds?.alarm(m.x, m.z, tick);
    }
    if (input.buttons & Buttons.Aim && ready(arms, arms.coaxNext, arms.coaxClock, tick)) {
      arms.coaxNext = tick + COAX_INTERVAL;
      arms.coaxClock = arms.clock + COAX_INTERVAL;
      const m = coaxMuzzle(tank);
      this.round(id, input, tick, COAX, { ox: m.x, oy: m.y, oz: m.z, dx: m.dx, dy: m.dy, dz: m.dz }, tank.id, true);
    }
  }

  /** The destroyer's Mk 45 at the gunner's trigger: a round every 3 s from her 20-round drum, then its 20 s refill. */
  private navalGun(id: number, ship: VehicleState, tick: number): void {
    let loader = this.mk45.get(ship.id);
    if (!loader) this.mk45.set(ship.id, (loader = newMk45Loader()));
    if (!mk45Ready(loader, tick)) return;
    mk45Fire(loader, tick);
    const m = mk45Muzzle(ship);
    this.addRocket({ id: 0, shooter: id, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.NavalShell }, tick);
    this.peds?.alarm(m.x, m.z, GUNFIRE_SCARE * 3, tick);
    if (!this.zombies?.isPlaying(id)) this.peds?.witness(id, ship.x, ship.z, tick);
    this.birds?.alarm(m.x, m.z, tick);
  }

  /** Each destroyer's Phalanx barrels' heat, by ship id (warship-mounts.ts). */
  private readonly phalanxHeat = new Map<number, PhalanxHeat>();

  /**
   * A destroyer's close-in gun on its gunner's trigger: the Phalanx's stream (one round a tick until its barrels
   * overheat, along the mount's own aim, and it can burst a rocket crossing it) or a 25 mm's slower, heavier rounds
   * (where the gunner looks, inside the mount's arc, with a small burst on a boat or aircraft they hit).
   */
  private mountFire(id: number, ship: VehicleState, m: ShipMount, input: InputCommand, tick: number, arms: Arms): void {
    const firing = (input.buttons & Buttons.Fire) !== 0;
    let ray: Ray;
    if (m === PHALANX) {
      let heat = this.phalanxHeat.get(ship.id);
      if (!heat) this.phalanxHeat.set(ship.id, (heat = newPhalanxHeat()));
      if (!firing || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) {
        phalanxTick(heat, false);
        return;
      }
      if (!phalanxTick(heat, true)) return;
      cool(arms, m.weapon.interval, tick);
      const { traverse, elevation } = mountPose(ship.mounts, m);
      // A Gatling's spread: a seeded scatter, the same for a given ship and tick.
      const a = Math.sin(tick * 12.9898 + ship.id * 78.233) * 43758.5453;
      const b = Math.sin(tick * 39.346 + ship.id * 11.135) * 24634.6345;
      ray = mountRay(ship, m, traverse + ((a - Math.floor(a)) * 2 - 1) * 0.004, elevation + ((b - Math.floor(b)) * 2 - 1) * 0.004);
    } else {
      if (!firing || !ready(arms, arms.nextShot, arms.nextShotClock, tick)) return;
      cool(arms, m.weapon.interval, tick);
      // Along where the mount points now (it slews after the gunner's view, warship-mounts.ts).
      const aim = mountPose(ship.mounts, m);
      ray = mountRay(ship, m, aim.traverse, aim.elevation);
    }
    const round = this.round(id, input, tick, m.weapon, ray, ship.id, true);
    if (m === PHALANX) this.intercept(ray, Math.min(round.t + 2, m.weapon.range), ship, tick);
    else this.chainGunBurst(round.shot.to, ship, tick, id);
  }

  /** Rockets and missiles crossing the Phalanx's stream (not her own shells): each has a chance per round of bursting early. */
  private intercept(ray: Ray, length: number, ship: VehicleState, tick: number): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]!;
      if (r.vehicle === ship.id || this.sim.players.get(r.shooter)?.vehicle === ship.id || isTorpedo(r.kind)) continue;
      const at = rocketAt(r, tick);
      if (rayMiss(ray, length, at.x, at.y, at.z).miss > INTERCEPT_RADIUS) continue;
      const roll = Math.sin(r.id * 91.17 + tick * 3.731) * 15731.743;
      if (roll - Math.floor(roll) >= INTERCEPT_CHANCE) continue;
      this.rockets.splice(i, 1);
      this.burst(r, tick, at);
    }
  }

  /** A 25 mm round that struck a boat or an aircraft goes off on it: a small burst (bullets otherwise, no building damage). */
  private chainGunBurst(to: readonly [number, number, number], ship: VehicleState, tick: number, attacker: number): void {
    for (const v of this.sim.vehicles.values()) {
      if (v.id === ship.id || v.wrecked || !(isBoat(v) || isAircraft(v))) continue;
      const reach = (isAircraft(v) ? aircraftSpec(v).halfLength : boatSpec(v).halfLength) + 1.5;
      if (Math.hypot(v.x - to[0], v.y - to[1], v.z - to[2]) > reach) continue;
      this.blast(to[0], to[1], to[2], tick, ship.id, attacker, CHAIN_GUN_BLAST_POWER, CHAIN_GUN_BLAST_REACH);
      return;
    }
  }

  /** Each destroyer's missile magazine, by ship id, once she has fired (warship-missiles.ts). */
  private readonly magazines = new Map<number, Magazine>();

  /**
   * The missile station on its operator's input: the reload control cycles land attack, anti-air and torpedo; the anti-air
   * seeker holds a lock while the aim stays on an aircraft; each fresh press of the trigger looses one round of the mode
   * up, if the magazine has one and its gap since the last has passed (a land attack missile needs a point in range, an
   * anti-air missile a lock).
   */
  private missileStation(id: number, ship: VehicleState, input: InputCommand, tick: number, arms: Arms): void {
    if (input.buttons & Buttons.Reload) {
      arms.missileMode = ((arms.missileMode ?? 0) + 1) % MISSILE_MODES;
      arms.lock = null;
    }
    const mode = arms.missileMode ?? MissileMode.Land;
    const dir = rocketDirection(input.yaw, input.pitch ?? 0);
    const eye = shipPoint(ship, STATION_EYE);
    if (mode === MissileMode.Air) {
      arms.lock = updateLock(arms.lock ?? null, eye, { x: dir.dx, y: dir.dy, z: dir.dz }, { x: dir.dx, y: dir.dy, z: dir.dz }, this.airTargets(tick), ship.id, tick, { range: AIR_MISSILE_LOCK_RANGE, clear: (t) => this.clearView(eye, t, tick) });
      arms.lockTicks = SHOULDER_LOCK_TICKS;
    } else arms.lock = null;
    if (!(input.buttons & Buttons.Fire)) {
      arms.fireHeld = false;
      return;
    }
    if (arms.fireHeld) return;
    arms.fireHeld = true;
    let mag = this.magazines.get(ship.id);
    if (!mag) this.magazines.set(ship.id, (mag = newMagazine()));
    if (!magazineReady(mag, mode, tick)) return;
    let goal: MissileVec | null = null;
    if (mode === MissileMode.Land) {
      goal = this.missileAim(ship, input.yaw, input.pitch ?? 0);
      if (!goal) return;
    }
    if (mode === MissileMode.Air && !isLocked(arms.lock ?? null, tick, SHOULDER_LOCK_TICKS)) return;
    magazineFire(mag, mode, tick);
    const { at, dir: d } = missileLaunch(ship, mode, input.yaw);
    const kind = mode === MissileMode.Land ? RocketKind.LandMissile : mode === MissileMode.Air ? RocketKind.AirMissile : RocketKind.Torpedo;
    this.putRocket({ id: 0, shooter: id, x: at.x, y: at.y, z: at.z, dx: d.x, dy: d.y, dz: d.z, tick, kind, ...(goal ? { goal } : {}), ...(mode === MissileMode.Air ? { target: arms.lock!.target } : {}) }, ship.x, ship.z, tick);
  }

  /** What the anti-air seeker can lock: aircraft, police helicopters and lit jet wings, never a car or a boat. */
  private airTargets(tick: number): LockTarget[] {
    return this.lockables(tick).filter((t) => t.id >= HELI_TARGET || isAircraft(this.sim.vehicles.get(t.id) ?? {}));
  }

  /** Where the missile station's view (from its eye high over the bridge) meets the ground or sea within the land attack missile's reach of her, or null. */
  missileAim(ship: VehicleState, yaw: number, pitch: number): MissileVec | null {
    const eye = shipPoint(ship, STATION_EYE);
    const d = rocketDirection(yaw, pitch);
    const dir = { x: d.dx, y: d.dy, z: d.dz };
    const at = aimPoint(eye, dir, (x, z) => this.sim.physics.carGround(x, z).y, LAND_MISSILE_RANGE + 200, (o, v, max) => this.sim.physics.raycast(o.x, o.y, o.z, v.x, v.y, v.z, max, ship.id)?.t ?? null);
    return at && Math.hypot(at.x - ship.x, at.z - ship.z) <= LAND_MISSILE_RANGE ? at : null;
  }

  /** Each tick: a magazine whose ship is gone or sunk is dropped (a fresh ship comes back full), and one stopped at her buoy re-arms. */
  private stepMagazines(): void {
    for (const [id, mag] of this.magazines) {
      const v = this.sim.vehicles.get(id);
      if (!v || v.wrecked) {
        this.magazines.delete(id);
        continue;
      }
      const anchorage = WARSHIP_ANCHORAGES[id - SHIP_ID_BASE];
      if (anchorage) stepRearm(mag, v, anchorage);
    }
  }

  /** A destroyer's magazine for the snapshot: rounds left by mode and how far along re-arming is (full if she hasn't fired). */
  magazineWire(ship: number): number[] {
    const mag = this.magazines.get(ship);
    return mag ? [...mag.rounds, mag.rearm / REARM_TICKS] : [...MAGAZINE.map((m) => m.rounds), 0];
  }

  /** The hulls a torpedo can go for: every boat and the submarine afloat, and the other destroyers, never the ship that fired it. */
  private torpedoHulls(r: Rocket): TorpedoTarget[] {
    const own = this.sim.players.get(r.shooter)?.vehicle;
    const out: TorpedoTarget[] = [];
    for (const v of this.sim.vehicles.values()) {
      if (v.id === own || v.wrecked || !isBoat(v)) continue;
      const ship = isDestroyer(v);
      const spec = ship ? null : boatSpec(v);
      out.push({ id: v.id, x: v.x, y: v.y ?? WATER_LEVEL, z: v.z, yaw: v.yaw, halfWidth: ship ? DESTROYER_BEAM / 2 : spec!.halfWidth, halfLength: ship ? DESTROYER_LENGTH / 2 : spec!.halfLength });
    }
    return out;
  }

  /** A torpedo going off under a hull: it breaks a boat's or the submarine's back at once, and counts as TORPEDO_SHIP_HITS rockets on a destroyer. */
  private torpedoHit(id: number, at: { x: number; z: number }, tick: number, attacker: number): void {
    const v = this.sim.vehicles.get(id);
    if (!v || v.wrecked) return;
    if (isDestroyer(v)) {
      for (let k = 0; k < TORPEDO_SHIP_HITS; k++) this.damageVehicle(id, BLAST_VEHICLE_DAMAGE, tick, attacker, 'blast', at);
    } else this.destroyVehicle(id, tick, attacker);
  }

  /** Rounds left in a destroyer's 5-inch drum, and whether it's refilling (the gunner's HUD; null for a ship that hasn't fired). */
  mk45State(ship: number, tick: number): { rounds: number; refill: number } | null {
    const l = this.mk45.get(ship);
    if (!l) return null;
    mk45Ready(l, tick);
    return { rounds: l.rounds, refill: l.rounds === 0 ? Math.max(0, l.refilled - tick) : 0 };
  }

  /**
   * A HIMARS's trigger: each press looses one rocket, the next tube's, onto the spot the aim picks (shared himars.ts),
   * once the pod is laid and that rocket's first second of flight is clear. Holding it ripples the rest, one every
   * SALVO_RIPPLE_TICKS. The pod keeps its count of rockets (leaving the cab doesn't reload it); empty, it reloads in full.
   */
  private himarsFire(id: number, arms: Arms, truck: VehicleState, input: InputCommand, tick: number): void {
    if (!(input.buttons & Buttons.Fire && input.buttons & Buttons.Sights) || !ready(arms, arms.salvoReady, arms.salvoClock, tick)) return;
    // Empty and past its reload: a full pod.
    const left = arms.podRounds || SALVO_ROCKETS;
    const pitch = input.pitch ?? 0;
    if (!podLaid(truck, input.yaw, himarsElevation(pitch))) return;
    const spot = himarsSpot(truck, input.yaw, pitch, (x, z) => this.mortarGround(x, z));
    const tube = SALVO_ROCKETS - left;
    const r = salvoRocket(truck, tube, spot);
    if (!salvoClear(r, rocketSpeed(r), (ox, oy, oz, dx, dy, dz, length) => this.sim.physics.raycast(ox, oy, oz, dx, dy, dz, length, truck.id) !== null)) return;
    this.putRocket({ id: 0, shooter: id, x: r.x, y: r.y, z: r.z, dx: r.dx, dy: r.dy, dz: r.dz, tick, kind: r.kind }, truck.x, truck.z, tick);
    this.peds?.alarm(truck.x, truck.z, GUNFIRE_SCARE * 3, tick);
    arms.podRounds = left - 1;
    // Next rocket after the cycle delay; the last one starts the reload.
    const wait = left - 1 > 0 ? SALVO_RIPPLE_TICKS : HIMARS_RELOAD_TICKS;
    arms.salvoReady = tick + wait;
    arms.salvoClock = arms.clock + wait;
  }

  /**
   * A cannonball from one of Fort Boomer's guns (shared world/fort-guns.ts), fired by `shooter` from the muzzle along
   * `m`'s direction: it flies the shells' arc and bursts where it lands. Scares people and birds as a big gun does.
   */
  fireCannonball(shooter: number, m: { x: number; y: number; z: number; dx: number; dy: number; dz: number }, tick: number): void {
    this.addRocket({ id: 0, shooter, x: m.x, y: m.y, z: m.z, dx: m.dx, dy: m.dy, dz: m.dz, tick, kind: RocketKind.Cannonball }, tick);
    this.peds?.alarm(m.x, m.z, GUNFIRE_SCARE * 2, tick);
    if (!this.zombies?.isPlaying(shooter)) this.peds?.witness(shooter, m.x, m.z, tick);
    this.birds?.alarm(m.x, m.z, tick);
  }

  /** Puts a rocket (or shell) in the air with the next id; the oldest goes off early when the room is full. */
  private addRocket(rocket: Rocket, tick: number): void {
    if (this.rockets.length >= MAX_ROCKETS) {
      const oldest = this.rockets.shift()!;
      this.burst(oldest, tick, rocketAt(oldest, tick));
    }
    rocket.id = this.nextRocket;
    this.nextRocket = this.nextRocket >= 0xffff ? 1 : this.nextRocket + 1;
    this.rockets.push(rocket);
  }

  /**
   * A rocket out of the tube along the aim. It flies in step(). A Stinger fired with its seeker locked sends a homing
   * missile after the target; fired without a lock, its missile flies straight.
   */
  private launch(id: number, input: InputCommand, tick: number, weapon: WeaponDef, arms: Arms): void {
    const p = this.sim.players.get(id)!;
    if (weapon.mortar) {
      // Set down in front of them, the tube lobs its shell onto the spot the aim's pitch picks (mortar.ts).
      const aim = this.mortarAim(p, input);
      this.putRocket({ id: 0, shooter: id, x: aim.tube.x, y: aim.tube.y, z: aim.tube.z, ...rocketDirection(input.yaw, aim.pitch), tick, kind: aim.kind }, p.x, p.z, tick);
      return;
    }
    const ray = this.fromBody(p, aimRay(p.x, p.y, p.z, input.yaw, input.pitch ?? 0, aimHeight(p)));
    const seeker = weapon.seeker ? { kind: RocketKind.Stinger, ...(isLocked(arms.lock ?? null, tick, SHOULDER_LOCK_TICKS) ? { target: arms.lock!.target, born: tick } : {}) } : {};
    if (weapon.seeker) arms.lock = null;
    this.putRocket({ id: 0, shooter: id, x: ray.ox + ray.dx * ROCKET_START, y: ray.oy + ray.dy * ROCKET_START, z: ray.oz + ray.dz * ROCKET_START, dx: ray.dx, dy: ray.dy, dz: ray.dz, tick, ...seeker }, p.x, p.z, tick);
  }

  /** Where someone's mortar is laid and aimed, and whether its first stretch of flight is clear of cover. */
  private mortarAim(p: PlayerState, input: InputCommand): ReturnType<typeof mortarAim> & { clear: boolean } {
    const aim = mortarAim(p.x, p.y, p.z, input.yaw, input.pitch ?? 0, (x, z) => this.mortarGround(x, z));
    const clear = mortarClear(aim.tube, input.yaw, aim.kind, aim.pitch, (ox, oy, oz, dx, dy, dz, length) => this.sim.physics.raycast(ox, oy, oz, dx, dy, dz, length) !== null);
    return { ...aim, clear };
  }

  /** The ground a mortar shell is aimed onto at (x, z): roads, sand, decks, or the bay's surface over open water. */
  mortarGround(x: number, z: number): number {
    return Math.max(WATER_LEVEL, this.sim.physics.carGround(x, z).y);
  }

  /** Puts a rocket in the air (it takes the next id), scaring people and birds near the shooter at (x, z). */
  private putRocket(rocket: Rocket, x: number, z: number, tick: number): void {
    const id = rocket.shooter;
    this.addRocket(rocket, tick);
    if (this.peds) {
      this.peds.alarm(x, z, GUNFIRE_SCARE, tick);
      if (!this.zombies?.isPlaying(id)) this.peds.witness(id, x, z, tick);
    }
    this.birds?.alarm(x, z, tick);
  }

  /** Flies every rocket one tick: the first thing its path meets this tick sets it off. */
  private flyRockets(tick: number): void {
    if (!this.rockets.length) return;
    const people = this.history[this.history.length - 1]?.players ?? [];
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i]!;
      let step = rocketSpeed(r) * TICK_DT;
      // Launched this tick: it starts at the tube.
      const from = tick - 1 < r.tick ? { x: r.x, y: r.y, z: r.z } : rocketAt(r, tick - 1);
      // The destroyer's land attack missile flies its own profile (up, over, low, down) and a torpedo its own run; both
      // move their launch up to here each tick, as a homing missile does, so the wire still places them.
      let hulls: TorpedoTarget[] | null = null;
      if ((isLandMissile(r.kind) && r.goal) || isTorpedo(r.kind)) {
        r.born ??= r.tick;
        const dir = { x: r.dx, y: r.dy, z: r.dz };
        let d: MissileVec;
        if (isTorpedo(r.kind)) {
          hulls = this.torpedoHulls(r);
          // Not until it's in the water: the drop from the tube is a plain fall.
          d = from.y < WATER_LEVEL ? torpedoDirection(dir, from, torpedoSeek(from, dir, hulls)) : dir;
        } else d = cruiseDirection(dir, from, r.goal!, tick - r.born, (x, z) => this.sim.physics.carGround(x, z).y);
        r.x = from.x;
        r.y = from.y;
        r.z = from.z;
        r.dx = d.x;
        r.dy = d.y;
        r.dz = d.z;
        r.tick = tick - 1;
      }
      // A homing missile's seeker can be pulled off its target by a flare it sees (flares.ts decoy).
      if (r.target !== undefined && this.salvos.length) {
        r.seen ??= new Set();
        const flare = decoy({ id: r.id, x: from.x, y: from.y, z: from.z, dx: r.dx, dy: r.dy, dz: r.dz, seen: r.seen }, r.target, this.salvos, tick);
        if (flare !== null) r.target = flare;
      }
      // A homing missile turns after its target, and its launch moves up to here so the wire still places it.
      // A smoke screen between the seeker and its target blinds it: it loses the target and steers into the cloud.
      if (r.target !== undefined && (r.target < FLARE_TARGET || r.target >= JET_TARGET) && this.smoke.length) {
        const t = this.lockables(tick).find((c) => c.id === r.target);
        const cloud = t ? smokeBlocker(this.smoke, from, t, tick) : null;
        if (cloud !== null) r.target = cloud;
      }
      const target = r.target === undefined ? undefined : (r.target >= JET_TARGET ? this.lockables(tick) : r.target >= SMOKE_TARGET ? smokeSources(this.smoke, tick) : r.target >= FLARE_TARGET ? this.heat(tick) : this.lockables(tick)).find((t) => t.id === r.target);
      if (target) {
        const d = homeDirection({ x: r.dx, y: r.dy, z: r.dz }, from, target, rocketSpeed(r), TICK_DT, r.kind === RocketKind.Stinger ? STINGER_TURN : isAirMissile(r.kind) ? AIR_MISSILE_TURN : undefined);
        r.born ??= r.tick;
        r.x = from.x;
        r.y = from.y;
        r.z = from.z;
        r.dx = d.x;
        r.dy = d.y;
        r.dz = d.z;
        r.tick = tick - 1;
      }
      // A mortar shell falls along an arc: this tick it covers the chord from where it was to where it is now.
      const chord = isBallistic(r.kind) ? this.chord(r, from, tick) : null;
      const seg = chord ?? r;
      if (chord) step = chord.length;
      let reach = step;
      // An aircraft's own rockets leave from inside its box, and a shell its own tank's hull (the barrel can reach back
      // over the deck): they pass through. Aircraft rockets also fly over the bay's invisible edge walls.
      const own = r.vehicle ?? (r.kind === RocketKind.Shell || isHimarsRocket(r.kind) || isShipMunition(r.kind) ? this.sim.players.get(r.shooter)?.vehicle || undefined : undefined);
      // Through a window that's gone, into the room behind it (or out of one): a whole one stops it (and its blast breaks it).
      const wall = pastWindows(this.glass, (ox, oy, oz, max) => this.sim.physics.raycast(ox, oy, oz, seg.dx, seg.dy, seg.dz, max, own, r.vehicle !== undefined), from.x, from.y, from.z, seg.dx, seg.dy, seg.dz, reach, (pane) => this.glass!.isBroken(pane));
      if (wall) reach = wall.t;
      // The sea: it doesn't go off at the surface. It plunges in and runs on (the blast near the seabed, a swimmer, a
      // hull or an animal sets it off first), going off underwater once it has run PLUNGE_RUN metres below the surface.
      // (Not inside the Mudshark Tunnel's dry bores, under the water but out of it.)
      const wet = this.sim.physics.tunnel && tunnelDryAt(from.x, from.y, from.z) ? 0 : this.wetLength(from.y, seg.dy, reach);
      // (A torpedo is made for it: it runs on under water to the end of its life.)
      if (wet > 0 && from.y + seg.dy * reach < WATER_LEVEL && !isTorpedo(r.kind)) {
        const left = PLUNGE_RUN - (r.wet ?? 0);
        if (wet > left) reach = Math.max(0, reach - (wet - left));
      }
      // The ground (roads, sand, decks), taken as flat over one tick's flight.
      if (seg.dy < 0) {
        const ground = this.sim.physics.carGround(from.x + seg.dx * reach, from.z + seg.dz * reach).y;
        if (from.y + seg.dy * reach < ground) reach = Math.max(0, Math.min(reach, (ground - from.y) / seg.dy));
      }
      const person = rocketMeetsPerson(seg, from, reach, people.filter((t) => this.alive(t.id)), r.shooter);
      if (person) reach = person.t;
      let air = this.aircraft?.trace({ ox: from.x, oy: from.y, oz: from.z, dx: seg.dx, dy: seg.dy, dz: seg.dz }, reach, tick) ?? null;
      if (air) reach = air.t;
      // A dolphin, shark or manatee in the way takes it: the blast goes off in its flesh.
      const animal = this.marine?.trace({ ox: from.x, oy: from.y, oz: from.z, dx: seg.dx, dy: seg.dy, dz: seg.dz }, reach) ?? null;
      if (animal) reach = animal.t;
      // The proximity fuse: passing close enough to its target sets a homing missile off beside it.
      const near = target ? closestApproach(from, { x: seg.dx, y: seg.dy, z: seg.dz }, reach, target) : null;
      const fused = !!near && near.distance < MISSILE_FUSE;
      if (fused) {
        reach = near!.t;
        if (target!.id >= HELI_TARGET && target!.id < FLYER_TARGET) air = { id: target!.id - HELI_TARGET, t: reach };
      }
      // A torpedo goes off once it's under a hull (never the ship that fired it).
      let hull: TorpedoTarget | null = null;
      if (hulls) {
        const end = { x: from.x + seg.dx * reach, y: from.y + seg.dy * reach, z: from.z + seg.dz * reach };
        if (end.y < WATER_LEVEL) hull = hulls.find((h) => underHull(end, h)) ?? null;
      }
      const hit = air || person || animal || wall || fused || hull || reach < step - 1e-6;
      if (!hit && tick - (r.born ?? r.tick) < rocketLife(r)) {
        r.wet = (r.wet ?? 0) + wet;
        continue;
      }
      // Just short of what it hit, so the blast is on this side of a wall.
      const back = fused ? reach : Math.max(0, reach - 0.25);
      this.rockets.splice(i--, 1);
      if (air) this.aircraft!.damage(air.id, BLAST_VEHICLE_DAMAGE, tick, r.shooter);
      // A shell slams into what it hits before it bursts.
      const shell = r.kind === RocketKind.Shell || isNavalShell(r.kind);
      if (shell && !air && !person && wall?.vehicle !== undefined) this.damageVehicle(wall.vehicle, SHELL_HIT_DAMAGE * (isNavalShell(r.kind) ? NAVAL_SHELL_POWER_SCALE : 1), tick, this.sim.players.has(r.shooter) ? r.shooter : 0, 'shell');
      // A rocket straight into an ordinary car: it takes the full blast whatever part it struck, so it goes up with the
      // rocket. (Armour keeps its own count of rockets: armor.ts.)
      else if (!shell && !air && wall?.vehicle !== undefined && reach >= wall.t - 1e-6) {
        const v = this.sim.vehicles.get(wall.vehicle);
        if (v && armorFactor(v, 'blast') === 1) this.damageVehicle(v.id, BLAST_VEHICLE_DAMAGE, tick, this.sim.players.has(r.shooter) ? r.shooter : 0, 'blast');
      }
      const burstAt = { x: from.x + seg.dx * back, y: from.y + seg.dy * back, z: from.z + seg.dz * back };
      if (hull || (isTorpedo(r.kind) && wall?.vehicle !== undefined)) this.torpedoHit(hull?.id ?? wall!.vehicle!, burstAt, tick, this.sim.players.has(r.shooter) ? r.shooter : 0);
      this.burst(r, tick, burstAt);
    }
  }

  /** A ballistic rocket's (a mortar shell's or a HIMARS rocket's) flight this tick as a straight chord: its unit direction and length, from `from` to where it is now. */
  private chord(r: Rocket, from: { x: number; y: number; z: number }, tick: number): Rocket & { length: number } {
    const to = rocketAt(r, tick);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz) || 1e-6;
    return { ...r, dx: dx / length, dy: dy / length, dz: dz / length, length };
  }

  /** How much of a `reach`-metre flight from height `y0` along vertical direction `dy` is below the surface. */
  private wetLength(y0: number, dy: number, reach: number): number {
    const y1 = y0 + dy * reach;
    if (y0 >= WATER_LEVEL && y1 >= WATER_LEVEL) return 0;
    if (y0 < WATER_LEVEL && y1 < WATER_LEVEL) return reach;
    const f = (WATER_LEVEL - y0) / (y1 - y0);
    return y0 < WATER_LEVEL ? reach * f : reach * (1 - f);
  }

  private burst(r: Rocket, tick: number, at: { x: number; y: number; z: number }): void {
    // A warship's shell landing ashore brings the police at four stars (heat.ts); one into the open sea doesn't.
    if ((isNavalShell(r.kind) || isLandMissile(r.kind)) && this.sim.players.has(r.shooter) && this.sim.physics.carGround(at.x, at.z).y > WATER_LEVEL + 0.2) this.onCrime?.(r.shooter, 'navalStrike', tick);
    // Her land attack missile hits like a HIMARS rocket (docs/PLAN.md: a big hole, never a whole building).
    if (isHimarsRocket(r.kind) || isLandMissile(r.kind)) this.himarsBurst(at, tick, this.sim.players.has(r.shooter) ? r.shooter : 0);
    else if (isTorpedo(r.kind)) this.blast(at.x, at.y, at.z, tick, 0, this.sim.players.has(r.shooter) ? r.shooter : 0, SHELL_POWER);
    else this.blast(at.x, at.y, at.z, tick, 0, this.sim.players.has(r.shooter) ? r.shooter : 0, r.kind === RocketKind.Shell ? SHELL_POWER : isNavalShell(r.kind) ? SHELL_POWER * NAVAL_SHELL_POWER_SCALE : isMortar(r.kind) || r.kind === RocketKind.Cannonball ? MORTAR_POWER : 1);
  }

  /**
   * A HIMARS warhead going off at `at`: the big blast, and, coming down through a roof or a floor, its delay fuse
   * carries it a storey further first, so it guts the storeys under the hole too (HIMARS_PENETRATION). A salvo on a
   * small building brings it down; a bigger one takes two.
   */
  himarsBurst(at: { x: number; y: number; z: number }, tick: number, attacker: number): void {
    this.blast(at.x, at.y, at.z, tick, 0, attacker, HIMARS_POWER, HIMARS_REACH);
    for (let k = 1; k <= HIMARS_PENETRATION; k++) {
      const y = at.y - k * PENETRATION_STOREY;
      // Not into the street: only through a building's floors (the destructible ones stand on the mainland's y 0).
      if (y < 1) break;
      const chunks = this.sim.destruction.near(at.x, y, at.z, BLAST_CHUNK_RADIUS * HIMARS_REACH, true);
      if (chunks.length) this.sim.breakChunks(chunks, attacker);
    }
  }

  /** Rockets in the air, for the snapshot. */
  rocketList(): readonly Rocket[] {
    return this.rockets;
  }

  /**
   * A blast's throw on a car: the shock front pushes it away from the centre and, reflected off the ground, up. It
   * strikes the side of the car nearest the blast, so that side lifts first and the car rolls away over its far wheels,
   * or flips end over end when the blast is off a bumper. Falls off with distance to the edge of BLAST_RADIUS.
   */
  private shove(v: VehicleState, x: number, y: number, z: number, d: number, radius = BLAST_RADIUS): void {
    if (isBoat(v) || isAircraft(v)) return;
    const k = Math.max(0, 1 - d / radius) * shoveFactor(v);
    if (k <= 0) return;
    const f = k * Math.sqrt(k);
    let kx = v.x - x;
    let kz = v.z - z;
    const h = Math.hypot(kx, kz);
    if (h < 1e-3) {
      // Right under it: straight up, tipped a little toward the car's right.
      kx = Math.cos(v.yaw) * 0.2;
      kz = -Math.sin(v.yaw) * 0.2;
    } else {
      kx /= h;
      kz /= h;
    }
    const body = tumbleBody(v);
    const m = body.mass;
    // Where the blast meets the body: the point of its box nearest the centre, in the car's frame (x right, y up, z back).
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    const dx = x - v.x;
    const dz = z - v.z;
    const px = Math.max(-body.halfWidth, Math.min(body.halfWidth, c * dx - s * dz));
    const pz = Math.max(-body.halfLength, Math.min(body.halfLength, s * dx + c * dz));
    const py = Math.max(-BODY_PIVOT, Math.min(CAR_BODY_TOP - BODY_PIVOT, y - (v.y + BODY_PIVOT)));
    // A blast over the roof presses the car down into its springs rather than lifting it.
    const lift = y < v.y + CAR_BODY_TOP ? BLAST_CAR_LIFT : BLAST_CAR_LIFT * 0.15;
    const push = BLAST_CAR_PUSH * f;
    throwVehicle(v, body, m * push * kx, m * lift * f, m * push * kz, c * px + s * pz, py, -s * px + c * pz, BLAST_CAR_TWIST);
    // A traffic driver blown off course stops driving (police cruisers carry on with the chase once back on their wheels).
    if (v.ai && !v.police) v.ai = false;
  }

  /**
   * A car's own fuel tank going up: under the back, to one side (which side, by the car and the moment). It throws the
   * car up off that corner, so it lifts its tail, rolls away from the tank and comes down on its side or roof.
   */
  private tankThrow(v: VehicleState, tick: number): void {
    if (isBoat(v)) return;
    const body = tumbleBody(v);
    const m = body.mass;
    const side = ((v.id * 2654435761 + tick * 40503) >>> 0) % 2 ? 1 : -1;
    const px = side * body.halfWidth * 0.55;
    const pz = body.halfLength * 0.55;
    const py = -BODY_PIVOT * 0.7;
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    // Away from the tank across the car (its right is (cos, -sin)), and a little forward of it.
    const ax = -side * c * 0.85 - s * 0.5;
    const az = side * s * 0.85 - c * 0.5;
    throwVehicle(v, body, m * EXPLODE_PUSH * ax * 0.35, m * EXPLODE_PUSH, m * EXPLODE_PUSH * az * 0.35, c * px + s * pz, py, -s * px + c * pz, EXPLODE_TWIST);
  }

  /**
   * A tank rolled onto a car: it's crushed where the tank goes over it (crush.ts: the tracks mash strips of it to the
   * floor, the belly caves the roof in) and done for, but it doesn't burn or go up: there's nothing left to explode.
   * Whoever was inside dies (a player at the wheel, or a traffic driver or police crew, who are never seen again).
   * Already a wreck, it's only crushed. Credited to the tank's driver. Returns false if there was nothing to crush
   * (armour, a boat, or crushed already). The tank keeps crushing it as it rolls on (crushUnderTanks).
   */
  crush(v: VehicleState, tick: number, attacker = 0, tank?: VehicleState): boolean {
    if (v.crushed || isLandModel(v) || isBoat(v) || isAircraft(v)) return false;
    const whole = !v.wrecked;
    v.crushed = true;
    v.crush = 0;
    if (tank) this.crushUnder(v, tank);
    // Squashed flat, not set alight: a burning car that's crushed never goes up.
    this.burning.delete(v.id);
    if (whole) {
      const by = attacker || this.vehicleAttacker.get(v.id) || 0;
      if (by && this.sim.players.has(by)) {
        this.onCrime?.(by, 'wreck', tick);
        if (v.occupant) this.onCrime?.(by, v.police ? 'officer' : 'defeat', tick);
      }
      if (v.driver) this.hurt(v.driver, MAX_HEALTH * 10, tick, attacker);
      this.wrecks.set(v.id, tick);
    }
    this.vehicleAttacker.delete(v.id);
    v.occupant = 0;
    v.siren = false;
    v.horn = false;
    v.wrecked = true;
    v.health = 0;
    stopVehicle(v);
    v.driver = 0;
    return true;
  }

  /** A round that struck a car low by a wheel pops that tyre (boats and wrecks have none to pop). */
  shootTyre(id: number, at: readonly [number, number, number]): number {
    const v = this.sim.vehicles.get(id);
    // Run-flat inserts on the Humvee; the tank has none.
    if (v && isLandModel(v)) return 0;
    if (!v || v.wrecked || isBoat(v) || isAircraft(v)) return 0;
    const dx = at[0] - v.x;
    const dz = at[2] - v.z;
    const along = dx * -Math.sin(v.yaw) + dz * -Math.cos(v.yaw);
    const side = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
    const truck = isArmoredTruckId(v.id);
    const wheel = wheelHit(along, side, at[1] - v.y, truck ? ARMORED_TRUCK_AXLES : CHEETAH.axles, truck ? ARMORED_TRUCK_SHAPE.halfWidth : CHEETAH.halfWidth);
    if (!wheel || (v.flats ?? 0) & wheel) return 0;
    // The cash truck's run-flats take several rounds each.
    if (this.truck && !this.truck.tyre(id, wheel)) return 0;
    v.flats = (v.flats ?? 0) | wheel;
    return wheel;
  }

  /**
   * Damage to anyone by id (player, pedestrian or officer), credited to `attacker` (a player id, or 0). `how` is the
   * kind of hit (a body or head shot, a melee blow, anything else), for the points a zombie kill pays. `cause` says what
   * killed a player who dies with no attacker credited (the kill cam's caption).
   */
  hurt(id: number, amount: number, tick: number, attacker = 0, how: KillHow = 'other', cause: DeathCauseId = DeathCause.Other): boolean {
    let killed: boolean;
    let crime: Crime | null = 'defeat';
    if (this.peds?.isPed(id)) killed = this.peds.damage(id, amount, tick);
    else if (this.dogs?.owns(id)) {
      // Killing a dog isn't a crime the police come for (the gunfire is, through witnesses), unless it's a police K9.
      crime = this.dogs.isK9(id) ? 'officer' : null;
      killed = this.dogs.damage(id, amount, tick, attacker);
    } else if (this.zombies?.owns(id)) {
      // Killing one of the infected is no crime; killing an officer on outbreak duty is, like any officer.
      crime = this.zombies.isAlly(id) ? 'officer' : null;
      killed = this.zombies.damage(id, amount, tick, attacker, how);
    } else if (this.police?.isOfficer(id)) {
      const at = this.police.officer(id);
      killed = this.police.damage(id, amount, tick);
      crime = 'officer';
      // Under the street armory, an officer who goes down drops their sidearm: the way to a gun is through the police.
      if (killed && at && this.armory === 'street') this.onDrop?.(OFFICER_DROP, at.x, 0, at.z, tick);
    } else killed = this.damage(id, amount, tick);
    if (killed && this.burningPeople.has(id)) {
      // Burnt to death: the body lies charred for a while (the client keeps it burning, then blackened).
      this.peds?.char(id);
      this.police?.char(id);
    }
    if (killed) this.onDeath?.(id, tick, attacker, cause);
    if (killed && crime && attacker && attacker !== id && this.sim.players.has(attacker)) this.onCrime?.(attacker, crime, tick);
    return killed;
  }

  /** A hard landing from a fall: the sim already has them down; this holds them down for a knockdown and hurts them by the drop. */
  hardLanding(id: number, drop: number, tick: number): void {
    const p = this.sim.players.get(id);
    const alive = !!p && !isDead(p);
    this.holdDown(id, fallDamage(drop), tick);
    // A fall that kills splats them: flattened in a burst of blood; from FALL_GIB_DROP the body comes apart as under rubble.
    if (!alive || !p || !isDead(p)) return;
    const list = drop >= FALL_GIB_DROP ? this.squashed : this.splatted;
    if (list.length < 255) list.push(id);
  }

  /**
   * Bailed out of a moving car: the sim already has them down and sliding (prediction does the same); this holds them
   * down for the knockdown and hurts them by the car's speed.
   */
  bail(id: number, speed: number, tick: number): void {
    this.holdDown(id, bailDamage(speed), tick);
  }

  /**
   * A wingsuit flight that ended against the ground or a wall (wingsuit.ts): the sim already has them down. Hurt by the
   * impact speed; fast enough, the body comes apart as under rubble (the squashed list's gore).
   */
  wingCrash(id: number, speed: number, tick: number, gore = true): void {
    const p = this.sim.players.get(id);
    const alive = !!p && !isDead(p);
    this.holdDown(id, wingCrashDamage(speed), tick);
    if (gore && alive && p && isDead(p) && speed >= WING_GORE_SPEED && this.squashed.length < 255) this.squashed.push(id);
  }

  /** Someone the sim already put down: held down for a knockdown, and hurt by `damage`. */
  private holdDown(id: number, damage: number, tick: number): void {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p)) return;
    arms.downUntil = tick + KNOCKDOWN_TICKS;
    if (damage > 0) this.hurt(id, damage, tick, 0, 'other', DeathCause.Fall);
  }

  /** Out cold (a drink too many, drink.ts): on the ground, still, and held down for `ticks`. */
  passOut(id: number, ticks: number, tick: number): void {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p)) return;
    p.down = true;
    p.vx = 0;
    p.vz = 0;
    arms.downUntil = tick + ticks;
  }

  /** A fall (thrown off a skateboard or bicycle): damage, and knocked down with a shove if they survive it. */
  knockDown(id: number, amount: number, tick: number, kvx: number, kvz: number): void {
    this.hurtKnock(id, amount, tick, 0, kvx, kvz);
  }

  /** Damage from a car or blast: the victim, if they survive on foot, is knocked down. */
  private hurtKnock(id: number, amount: number, tick: number, attacker: number, kvx: number, kvz: number): void {
    this.hurt(id, amount, tick, attacker);
    if (!this.alive(id)) return;
    if (this.peds?.isPed(id)) this.peds.knockDown(id, tick, kvx, kvz);
    else if (this.dogs?.owns(id)) this.dogs.knockDown(id, tick, kvx, kvz);
    else if (this.zombies?.owns(id)) this.zombies.knockDown(id, tick);
    else if (this.police?.isOfficer(id)) this.police.knockDown(id, tick, kvx, kvz);
    else {
      const p = this.sim.players.get(id)!;
      // Swimmers aren't knocked off their feet (the water takes the shove), nor is anyone on the high-dive's
      // ladder or board, where the move is scripted: a blast hurts them but doesn't knock them off it.
      if (inWater(p) || isDiving(p)) return;
      p.down = true;
      p.vx = kvx;
      p.vz = kvz;
      this.arms.get(id)!.downUntil = tick + KNOCKDOWN_TICKS;
    }
  }

  /** Knockback velocity away from a blast: horizontal direction (kx, kz), speed falling off with the 3D distance d. */
  private away(kx: number, kz: number, d: number): [number, number] {
    const h = Math.hypot(kx, kz);
    const speed = KNOCKBACK_BLAST_SPEED * Math.max(0, 1 - d / BLAST_RADIUS);
    return h < 1e-6 ? [speed, 0] : [(kx / h) * speed, (kz / h) * speed];
  }

  /** Holds off a player's regeneration as if they had just been hit (a shark still on a bitten swimmer). */
  wound(id: number, tick: number): void {
    const arms = this.arms.get(id);
    if (arms) arms.lastHit = Math.max(arms.lastHit, tick);
  }

  /** Damage to a player. Returns true when it killed them. */
  damage(id: number, amount: number, tick: number): boolean {
    const p = this.sim.players.get(id);
    const arms = this.arms.get(id);
    if (!p || !arms || isDead(p)) return false;
    p.health = Math.max(0, (p.health ?? MAX_HEALTH) - amount);
    arms.lastHit = tick;
    if (p.health > 0) return false;
    arms.diedAt = tick;
    arms.reloadUntil = 0;
    arms.swing = null;
    // Picked-up weapons are lost on death; the one in hand falls where they stood. Bought ones are kept.
    const start = LOADOUTS[this.armory];
    const kept = start.owned | arms.bought;
    if (!(kept & weaponBit(arms.weapon))) this.onDrop?.(arms.weapon, p.x, p.y, p.z, tick);
    arms.owned = kept;
    if (!(arms.owned & weaponBit(arms.weapon))) arms.weapon = start.weapon;
    arms.downUntil = 0;
    p.down = false;
    // Killed at the wheel of a car: they stay slumped in the seat, the car theirs no longer and left to roll (and
    // their weight on the horn). Out of a boat they go into the water.
    const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    if (v && v.driver === id && !p.seat && hasGlass(v) && !v.wrecked) {
      v.driver = 0;
      v.corpse = id;
      this.slumpHorn.set(v.id, tick + SLUMP_HORN_TICKS);
    } else if (!(v && p.seat && hasGlass(v) && !v.wrecked)) this.sim.exitVehicle(id);
    p.vx = p.vz = 0;
    return true;
  }

  /**
   * Destroys a vehicle outright, now: the hook for anything that kills it in one go (a missile's hit on an aircraft, a
   * scripted kill). It goes up where it is, credited to `attacker`, exactly as if its burn had run out: whoever is
   * aboard dies, an aircraft in the air falls as a wreck and goes off again where it lands (crashWrecks), and the blast
   * goes out to every client, which breaks the airframe up and draws the fireball (client aircraft-view.ts, fx.airBlast).
   * Returns false if there was nothing to destroy (no such vehicle, or a wreck already).
   */
  destroyVehicle(id: number, tick: number, attacker = 0): boolean {
    const v = this.sim.vehicles.get(id);
    if (!v || v.wrecked) return false;
    if (attacker && attacker !== v.driver) this.vehicleAttacker.set(id, attacker);
    this.explode(v, tick);
    return true;
  }

  /** Vehicle damage from any source. At zero the car catches fire, then explodes BURN_TICKS later. */
  damageVehicle(id: number, amount: number, tick: number, attacker = 0, kind: DamageKind = 'bullet', at?: { x: number; z: number }): void {
    const v = this.sim.vehicles.get(id);
    if (!v || v.wrecked) return;
    // Armour (armor.ts): the Humvee shrugs off most of it, the tank all but explosions.
    amount *= armorFactor(v, kind);
    if (isDestroyer(v)) {
      // A warship floods where she's hit and goes down when her health is gone, rather than burning (warship-damage.ts).
      if (amount <= 0) return;
      if (attacker && attacker !== v.driver) this.vehicleAttacker.set(id, attacker);
      const lost = Math.min(v.health ?? VEHICLE_HEALTH, amount);
      v.dents = floodAfterHit(v, lost, VEHICLE_HEALTH, at);
      // Fifteen fifteenths of her health leave a rounding hair: under a thousandth is gone.
      const left = (v.health ?? VEHICLE_HEALTH) - amount;
      v.health = left < 1e-3 ? 0 : left;
      if (v.health === 0) {
        const killer = this.vehicleAttacker.get(id) ?? 0;
        this.vehicleAttacker.delete(id);
        if (killer && this.sim.players.has(killer)) this.onCrime?.(killer, 'wreck', tick);
        this.shipWrecks.sink(v, tick);
      }
      return;
    }
    if (this.truck) {
      amount *= this.truck.armor(id, kind);
      this.truck.hit(id, attacker, tick);
    }
    if (amount <= 0) return;
    if (attacker && attacker !== v.driver) this.vehicleAttacker.set(id, attacker);
    v.health = Math.max(0, (v.health ?? VEHICLE_HEALTH) - amount);
    if (v.health === 0 && !this.burning.has(id) && !doused(v)) this.burning.set(id, tick + BURN_TICKS);
  }

  /**
   * An explosion: people, vehicles and walls near it take damage that falls off with distance.
   * People inside a car are shielded by it (the car takes the hit instead).
   */
  /** An explosion effect only (the caller works out its own damage), for every client to draw. */
  addBlast(x: number, y: number, z: number): void {
    if (this.blasts.length < 255) this.blasts.push({ x, y, z });
    this.glass?.breakNear(x, y, z, BLAST_GLASS_RADIUS);
  }

  blast(x: number, y: number, z: number, tick: number, source = 0, attacker = 0, power = 1, reach = 1): void {
    // `reach` scales how far it reaches (a HIMARS warhead's against a rocket's), `power` how hard it hits.
    const radius = BLAST_RADIUS * reach;
    if (this.blasts.length < 255) this.blasts.push({ x, y, z });
    this.truck?.blast(x, y, z, attacker, tick);
    this.charges.caughtIn(x, y, z, tick);
    this.drones.caughtIn(x, y, z, tick, attacker);
    this.glass?.breakNear(x, y, z, BLAST_GLASS_RADIUS * reach);
    for (const [id, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      const d = Math.hypot(p.x - x, p.y + 0.9 - y, p.z - z);
      const kx = p.x - x;
      const kz = p.z - z;
      if (d >= radius) continue;
      const amount = power * BLAST_PLAYER_DAMAGE * (1 - d / radius);
      if (d < radius * KNOCKDOWN_BLAST_FRACTION) this.hurtKnock(id, amount, tick, attacker, ...this.away(kx, kz, d));
      else this.hurt(id, amount, tick, attacker);
      if (d < radius * BLAST_IGNITE_FRACTION && this.alive(id)) this.ignite(id, tick, attacker);
    }
    // Copied first: a death changes the live lists.
    const people = [...(this.peds?.targets() ?? []), ...(this.police?.targets() ?? []), ...(this.zombies?.targets() ?? []), ...(this.dogs?.targets() ?? [])];
    for (const t of people) {
      const d = Math.hypot(t.x - x, 0.9 - y, t.z - z);
      const kx = t.x - x;
      const kz = t.z - z;
      if (d >= radius) continue;
      const amount = power * BLAST_PLAYER_DAMAGE * (1 - d / radius);
      if (d < radius * KNOCKDOWN_BLAST_FRACTION) this.hurtKnock(t.id, amount, tick, attacker, ...this.away(kx, kz, d));
      else this.hurt(t.id, amount, tick, attacker);
      if (d < radius * BLAST_IGNITE_FRACTION && this.alive(t.id)) this.ignite(t.id, tick, attacker);
    }
    for (const a of this.marine?.animals ?? []) {
      const d = Math.hypot(a.x - x, a.y - y, a.z - z);
      if (d < radius) this.marine!.damage(a.id, BLAST_PLAYER_DAMAGE * (1 - d / radius), tick);
    }
    this.birds?.alarm(x, z, tick);
    this.peds?.alarm(x, z, radius * 5, tick);
    this.dogs?.alarm(x, z, radius * 5, tick, this.sim.players.has(attacker) ? attacker : 0);
    const blownUp: VehicleState[] = [];
    for (const v of this.sim.vehicles.values()) {
      if (v.id === source) continue;
      // From the middle of the body: a car's fuel tank, an aircraft's fuselage wherever it is in the sky.
      // A warship measures to her steel, not her middle: she's 152 m long (warship-damage.ts).
      const d = isDestroyer(v) ? destroyerHullDistance(v, x, y, z) : Math.hypot(v.x - x, v.y + (isAircraft(v) ? aircraftSpec(v).centre : BLAST_HEIGHT) - y, v.z - z);
      if (d >= radius) continue;
      // The cash truck's doors take a blast at them (truck.blast opened them above); the truck itself is spared.
      if (this.truck?.shields(v.id, x, y, z)) continue;
      // A wreck takes no more damage, but it is thrown like anything else.
      if (v.wrecked) {
        this.shove(v, x, y, z, d, radius);
        continue;
      }
      this.damageVehicle(v.id, power * BLAST_VEHICLE_DAMAGE * (1 - d / radius), tick, attacker, 'blast', { x, z });
      if (hasGlass(v) && d < radius * BLAST_CAR_GLASS) v.glass = ALL_SHATTERED;
      if (!isBoat(v) && !isAircraft(v)) {
        const dent = DENT_BLAST * (1 - d / radius);
        dentVehicle(v, x - v.x, z - v.z, dent);
        dentRoof(v, dent * DENT_BLAST_ROOF);
      }
      this.shove(v, x, y, z, d, radius);
      const at = this.burning.get(v.id);
      if (at === undefined) continue;
      // Set alight (or caught burning) by a rocket, a grenade or a falling aircraft: it goes up now, in the throw this
      // blast gave it, not a moment later in the air. A car's own blast sets the next one off a little later, so a row
      // of cars ripples (chain reactions).
      if (source) this.burning.set(v.id, Math.min(at, tick + CHAIN_DELAY_TICKS));
      else blownUp.push(v);
    }
    for (const v of blownUp) if (!v.wrecked) this.explode(v, tick);
    this.sim.blastProps(x, z, radius * BLAST_PROP_FRACTION, PROP_BLAST_SPEED);
    // The mansions' walls and piers: explosives break them (guns don't), a shell more than a rocket.
    this.sim.blastWalls(x, y, z, power);
    const chunks = this.sim.destruction.near(x, y, z, BLAST_CHUNK_RADIUS * reach, true);
    if (chunks.length) this.sim.breakChunks(chunks, attacker);
    // A blast heats the room it goes off in (or against) whether or not it broke anything: one only scorches, a few
    // into the same room may set it alight (building-fire.ts BLAST_FLOOR).
    this.buildingFire?.blast(x, y, z, power, tick, attacker);
  }

  /**
   * Chunks fell (a blast or a car broke `broken`, the rest lost their support). The pieces that came down from above
   * land on whoever and whatever is under them: CRUSH_DAMAGE each, once, whatever number of pieces (owner's rule: it
   * kills a person and wrecks a car, the tank shrugs most of it off). Whoever did it is wanted for it.
   */
  collapse(fallen: readonly number[], broken: readonly number[], by: number, tick: number): void {
    const d = this.sim.destruction;
    const hit = new Set(broken);
    const overhead: Chunk[] = [];
    let floors = false;
    const attacker = by && this.sim.players.has(by) ? by : 0;
    // A tower that started to topple: its block lands to one side, not on whoever is under it (topples.ts).
    for (const index of d.takeTopples()) this.topples.start(index, attacker, tick);
    const straight: number[] = [];
    for (const id of fallen) {
      const c = d.chunk(id)!;
      if (c.kind === 'slab' || c.kind === 'roof') floors = true;
      if (d.toppled(id)) continue;
      straight.push(id);
      if (!hit.has(id) && c.y - c.hy > CRUSH_MIN_BASE) overhead.push(c);
    }
    // Demolition is a crime in every room with the police on, zombie rooms included: a hole, or a building's floors.
    if (attacker) this.onCrime?.(attacker, floors ? 'collapse' : 'demolition', tick);
    // Every piece breaks into lumps that fall on their own arcs (the ones the clients draw): whoever one comes down on
    // is crushed as it arrives, not when the building starts to go (rubble.ts).
    const pushers = [];
    for (const v of this.sim.vehicles.values()) if (Math.abs(v.speed) > 2) pushers.push({ x: v.x, z: v.z, vx: -Math.sin(v.yaw) * v.speed, vz: -Math.cos(v.yaw) * v.speed });
    if (straight.length) this.rubble.add(straight.map((id) => d.chunk(id)!), pushers, attacker, tick);
    if (!overhead.length) return;
    // (A Miami polygon building's piece is turned about +Y, its half extents in its own turn: the point goes into it.)
    const under = (x: number, y: number, z: number, reach: number): boolean =>
      overhead.some((c) => {
        if (y >= c.y - c.hy) return false;
        const dx = x - c.x;
        const dz = z - c.z;
        if (!c.yaw) return Math.abs(dx) < c.hx + reach && Math.abs(dz) < c.hz + reach;
        const cos = Math.cos(c.yaw);
        const sin = Math.sin(c.yaw);
        return Math.abs(dx * cos - dz * sin) < c.hx + reach && Math.abs(dx * sin + dz * cos) < c.hz + reach;
      });
    for (const v of this.sim.vehicles.values()) {
      if (v.wrecked || isAircraft(v) || isBoat(v)) continue;
      // The car's middle, reached by a piece over any part of its roof.
      if (under(v.x, v.y, v.z, CRUSH_MARGIN + landShape(v).halfWidth)) this.damageVehicle(v.id, CRUSH_DAMAGE, tick, attacker, 'crush');
    }
  }

  /** A toppled block came down: whoever and whatever is under it (topples.ts) is crushed, once each. */
  private crushLanding(near: ToppleUnder, by: number, tick: number): void {
    const attacker = by && this.sim.players.has(by) ? by : 0;
    for (const t of this.peopleNow()) {
      if (!near(t.x, t.y, t.z, PERSON_RADIUS)) continue;
      if (this.hurt(t.id, CRUSH_DAMAGE, tick, attacker) && this.squashed.length < 255) this.squashed.push(t.id);
    }
    for (const v of this.sim.vehicles.values()) {
      if (v.wrecked || isAircraft(v) || isBoat(v)) continue;
      if (near(v.x, v.y, v.z, landShape(v).halfWidth)) this.damageVehicle(v.id, CRUSH_DAMAGE, tick, attacker, 'crush');
    }
  }

  /** People on foot under falling rubble: each one a lump lands on dies crushed, and everyone sees how (squashedList). */
  private stepRubble(tick: number): void {
    this.rubble.step(tick, () => {
      const out: RubbleTarget[] = [];
      for (const t of this.peopleNow()) {
        const dog = isDogId(t.id);
        out.push({ id: t.id, x: t.x, y: t.y, z: t.z, height: dog ? 0.7 : (BODY_HEIGHTS[t.stance ?? 0] ?? BODY_HEIGHTS[0]), radius: dog || t.stance === Stance.Prone ? 0.6 : PERSON_RADIUS });
      }
      return out;
    }, (id, by) => {
      const attacker = by && this.sim.players.has(by) ? by : 0;
      if (this.hurt(id, CRUSH_DAMAGE, tick, attacker) && this.squashed.length < 255) this.squashed.push(id);
    });
  }

  /** Who a fall killed since the last snapshot (by id), for the splat. */
  takeSplatted(): number[] {
    const out = this.splatted;
    this.splatted = [];
    return out;
  }

  /** Who falling rubble crushed since the last snapshot (by id), for the gore. */
  takeSquashed(): number[] {
    const out = this.squashed;
    this.squashed = [];
    return out;
  }

  private explode(v: VehicleState, tick: number): void {
    this.burning.delete(v.id);
    this.wrecks.set(v.id, tick);
    const attacker = this.vehicleAttacker.get(v.id) ?? 0;
    this.vehicleAttacker.delete(v.id);
    if (attacker && this.sim.players.has(attacker)) this.onCrime?.(attacker, 'wreck', tick);
    // Whoever is still inside dies with it, and is thrown clear (as is anyone already dead in it). Wrecked first, so a
    // driver killed here isn't kept slumped at the wheel. A pilot blown out of the sky is given the time their body
    // takes to fall before they respawn, so it isn't gone halfway down.
    v.wrecked = true;
    if (v.driver) {
      const pilot = v.driver;
      this.hurt(pilot, MAX_HEALTH * 10, tick, attacker);
      const arms = this.arms.get(pilot);
      if (arms && isAircraft(v) && airborne(v)) arms.diedAt = tick + fallTicks(v.y);
    }
    for (const pid of [...this.sim.passengers(v.id)]) {
      if (!this.hurt(pid, MAX_HEALTH * 10, tick, attacker)) this.sim.exitVehicle(pid);
    }
    const corpse = v.corpse ? this.sim.players.get(v.corpse) : undefined;
    if (corpse) this.dropCorpse(v.corpse!, corpse, true);
    v.health = 0;
    if (hasGlass(v)) v.glass = ALL_SHATTERED;
    v.driver = 0;
    if (isAircraft(v)) {
      // An aircraft goes up where it is; a wreck in the sky keeps its way on as it falls (aircraft.ts).
      if (airborne(v)) {
        v.steer = v.spin = 0;
        this.falling.set(v.id, attacker);
      } else stopVehicle(v);
    } else if (tumbling(v) || v.vy !== undefined) {
      // Already flying (thrown by the blast that set it off, or by an earlier one): it carries on along its throw. A
      // second kick here, from level, turned every thrown car's tail up so it came down on its grille.
      v.steer = 0;
    } else {
      // The tank throws it off its wheels as it goes up, and it comes down a wreck.
      stopVehicle(v);
      this.tankThrow(v, tick);
    }
    this.blast(v.x, v.y + (isAircraft(v) ? aircraftSpec(v).centre : BLAST_HEIGHT), v.z, tick, v.id, attacker);
  }

  /**
   * A wreck that fell out of the sky has hit the ground: what's left of its fuel goes up there, a second blast that
   * hurts whoever it came down on and sets off the cars round it. Into the sea it just goes under (aircraft.ts).
   */
  private crashWrecks(tick: number): void {
    for (const [id, attacker] of this.falling) {
      const v = this.sim.vehicles.get(id);
      if (v && v.wrecked && airborne(v) && !v.sinking) continue;
      this.falling.delete(id);
      if (v?.wrecked && !v.sinking) this.blast(v.x, v.y + aircraftSpec(v).centre, v.z, tick, v.id, this.sim.players.has(attacker) ? attacker : 0);
    }
  }

  /** Fast cars hurt the people they drive through (collision ignores characters, so they pass on). */
  private runOver(tick: number): void {
    this.bumpOverBodies();
    // Pedestrians, officers and zombies, gathered once (not copied out for every moving car) and again after a hit,
    // which can kill someone or turn them.
    const others = this.runOverTargets;
    let stale = true;
    for (const v of this.sim.vehicles.values()) {
      const pace = Math.abs(v.speed);
      // Aircraft only run people down rolling on the ground (a jet taxiing); in the air they pass over.
      if (v.wrecked || pace < RUNOVER_SPEED || (isAircraft(v) && airborne(v))) continue;
      const shape = isBoat(v) ? boatSpec(v) : isAircraft(v) ? aircraftSpec(v) : landShape(v);
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      const reachAlong = shape.halfLength + 0.35;
      const reachSide = shape.halfWidth + 0.35;
      // A swimmer deep enough to pass under a hull is missed.
      for (const id of this.sim.players.keys()) {
        const p = this.sim.players.get(id)!;
        // A body thrown out through a windscreen is over the bonnets and roofs, not under the wheels, until it lands.
        if (p.vehicle || isDead(p) || isThrown(p) || (isBoat(v) && p.y + SWIM_HEIGHT < boatSpec(v).keel)) continue;
        const dx = p.x - v.x;
        const dz = p.z - v.z;
        if (Math.abs(dx * fx + dz * fz) > reachAlong || Math.abs(dx * -fz + dz * fx) > reachSide) continue;
        if (this.runOverHit(v, id, pace, fx, fz, tick)) stale = true;
      }
      if (stale) {
        others.length = 0;
        for (const t of this.peds?.targets() ?? []) others.push(t);
        for (const t of this.police?.targets() ?? []) others.push(t);
        for (const t of this.zombies?.targets() ?? []) others.push(t);
        for (const t of this.dogs?.targets() ?? []) others.push(t);
        if (this.runOverAt.length < others.length * 2) this.runOverAt = new Float64Array(others.length * 4);
        const at = this.runOverAt;
        for (let i = 0; i < others.length; i++) {
          at[i * 2] = others[i]!.x;
          at[i * 2 + 1] = others[i]!.z;
        }
        stale = false;
      }
      const at = this.runOverAt;
      // After a hit this car reads the rest where they stand now, as it always did (a hit may move people about).
      let hit = false;
      for (let i = 0; i < others.length; i++) {
        const p = others[i]!;
        const dx = (hit ? p.x : at[i * 2]!) - v.x;
        const dz = (hit ? p.z : at[i * 2 + 1]!) - v.z;
        if (Math.abs(dx * fx + dz * fz) > reachAlong || Math.abs(dx * -fz + dz * fx) > reachSide) continue;
        if (this.runOverHit(v, p.id, pace, fx, fz, tick)) stale = hit = true;
      }
    }
  }

  /** Car `v` (facing fx, fz) running down person `id` under it: false while they're still in the cooldown from a hit. */
  private runOverHit(v: VehicleState, id: number, pace: number, fx: number, fz: number, tick: number): boolean {
    if (tick - (this.runover.get(id) ?? -Infinity) < RUNOVER_COOLDOWN_TICKS) return false;
    // Thrown out through a windscreen and still in the air: over the cars, not under them.
    if (this.peds?.flying(id)) return false;
    this.runover.set(id, tick);
    this.hurtKnock(id, pace * RUNOVER_DAMAGE_PER_MS, tick, v.driver, fx * v.speed * KNOCKBACK_CAR_FRACTION, fz * v.speed * KNOCKBACK_CAR_FRACTION);
    // The hit takes some of the car's speed and dents it a little. (Boats shoulder swimmers aside.)
    if (!isBoat(v) && !isAircraft(v)) {
      hitPerson(v, Math.abs(v.speed));
      this.damageVehicle(v.id, (pace - RUNOVER_SPEED) * PERSON_HIT_DAMAGE_PER_MS, tick, 0, 'crash');
      // A person is soft next to a wall: a small dent where they were hit (about 7% of the panel at 15 m/s).
      dentVehicle(v, Math.sign(v.speed) * fx, Math.sign(v.speed) * fz, (pace - RUNOVER_SPEED) * DENT_PER_MS * PERSON_DENT_SHARE);
      this.onPersonHit?.(v, pace, -Math.sign(v.speed) * fx, -Math.sign(v.speed) * fz);
    }
    return true;
  }

  /**
   * Wheels rolling over anyone lying in the road (the dead, and the knocked down): a bump per axle, front then rear,
   * that costs the car a little speed and kicks its suspension. Their bodies are tumbled by the clients' ragdolls.
   */
  private bumpOverBodies(): void {
    const lying = this.lyingNow;
    lying.length = 0;
    for (const [id, p] of this.sim.players) if (!p.vehicle && (isDead(p) || p.down) && !isThrown(p)) lying.push({ id, x: p.x, y: p.y, z: p.z });
    this.peds?.lying(lying);
    this.police?.lying(lying);
    this.zombies?.lying(lying);
    this.dogs?.lying(lying);
    for (const v of this.sim.vehicles.values()) {
      const was = this.lastPose.get(v.id);
      if (was) {
        if (lying.length && !v.wrecked && !isBoat(v) && !isAircraft(v) && Math.abs(v.speed) >= BODY_BUMP_MIN_SPEED) {
          for (const b of lying) {
            if (Math.abs(b.x - v.x) > CHEETAH.halfLength + 2 || Math.abs(b.z - v.z) > CHEETAH.halfLength + 2) continue;
            const hit = axlesCrossed(was.x, was.z, was.yaw, v.x, v.z, v.yaw, b.x, b.z);
            if (hit.axles & Axle.Front) bumpOverBody(v, Axle.Front, hit.side);
            if (hit.axles & Axle.Rear) bumpOverBody(v, Axle.Rear, hit.side);
          }
        }
        was.x = v.x;
        was.z = v.z;
        was.yaw = v.yaw;
      } else this.lastPose.set(v.id, { x: v.x, z: v.z, yaw: v.yaw });
    }
    for (const id of this.lastPose.keys()) if (!this.sim.vehicles.has(id)) this.lastPose.delete(id);
  }

  /**
   * A car on the seabed with nobody aboard is gone after SUNK_TICKS: a parked car goes back to its spot (as a wreck
   * does), anything else is cleared away.
   */
  private clearSunk(tick: number): void {
    for (const v of this.sim.vehicles.values()) {
      if (isBoat(v) || v.wrecked || v.driver || !carSubmerged(v) || this.wrecks.has(v.id)) {
        this.sunk.delete(v.id);
        continue;
      }
      const at = this.sunk.get(v.id) ?? tick;
      this.sunk.set(v.id, at);
      if (tick - at < SUNK_TICKS) continue;
      this.sunk.delete(v.id);
      if (this.sim.spawns.has(v.id)) this.wrecks.set(v.id, tick - WRECK_RESPAWN_TICKS);
      else this.sim.removeVehicle(v.id);
    }
    for (const id of this.sunk.keys()) if (!this.sim.vehicles.has(id)) this.sunk.delete(id);
  }

  /** Wrecks go back to their spawn once it's clear of people and cars. */
  private respawnWrecks(tick: number): void {
    for (const [id, at] of this.wrecks) {
      const v = this.sim.vehicles.get(id);
      if (tick - at < (v && isBoat(v) ? BOAT_WRECK_TICKS : WRECK_RESPAWN_TICKS)) continue;
      const pose = this.sim.spawns.get(id);
      if (!pose) continue;
      let clear = true;
      for (const p of this.sim.players.values()) if (!isDead(p) && Math.hypot(p.x - pose.x, p.z - pose.z) < CHEETAH.halfLength + 1.5) clear = false;
      for (const o of this.sim.vehicles.values()) if (o.id !== id && Math.hypot(o.x - pose.x, o.z - pose.z) < CHEETAH.halfLength * 2 + 0.5) clear = false;
      if (!clear) continue;
      this.wrecks.delete(id);
      // A fresh vehicle in its place: no crumple, flat tyres or glass, and no sinking, lean or fall left over from a
      // ditching (replaceVehicle keeps nothing the old one had).
      this.sim.replaceVehicle({ ...(this.sim.respawnVehicle(id) ?? createVehicle(id, pose.x, pose.z, pose.yaw)), health: VEHICLE_HEALTH, wrecked: false });
    }
  }

  /**
   * A car left on its side or roof catches fire after a while (and burns, then goes up), as in the classic games:
   * nobody can drive it, and it can't be left lying in the road for good.
   */
  private flippedFires(tick: number): void {
    if (tick % 5 !== 0) return;
    for (const v of this.sim.vehicles.values()) {
      if (v.wrecked || isBoat(v) || (v.health ?? VEHICLE_HEALTH) <= 0 || !offWheels(v) || !tumbleResting(v) || doused(v)) {
        this.flipped.delete(v.id);
        continue;
      }
      const at = this.flipped.get(v.id);
      if (at === undefined) this.flipped.set(v.id, tick);
      else if (tick - at >= FLIPPED_FIRE_TICKS) {
        this.flipped.delete(v.id);
        this.damageVehicle(v.id, v.health ?? VEHICLE_HEALTH, tick, this.vehicleAttacker.get(v.id) ?? 0);
      }
    }
    for (const id of this.flipped.keys()) if (!this.sim.vehicles.has(id)) this.flipped.delete(id);
  }

  /** Stamps where a tank's tracks and belly cover a crushed car: those strips cave in, tyres there burst, glass over them goes. */
  private crushUnder(car: VehicleState, tank: VehicleState): void {
    const crush = stampCrush(car.crush, car, tank);
    if (crush === car.crush) return;
    car.crush = crush;
    const flats = (car.flats ?? 0) | crushedTyres(crush);
    if (flats) car.flats = flats;
    const glass = crushedGlass(car);
    if (glass) car.glass = glass;
  }

  /** Every tank rolling over a crushed car goes on crushing it where its tracks pass. Tanks are few: a cheap scan. */
  private crushUnderTanks(): void {
    let tanks: VehicleState[] | undefined;
    for (const v of this.sim.vehicles.values()) if (isTank(v)) (tanks ??= []).push(v);
    if (!tanks) return;
    const reach = TANK.halfLength + CHEETAH.halfLength + 0.5;
    for (const car of this.sim.vehicles.values()) {
      if (!car.crushed) continue;
      for (const t of tanks) if (Math.abs(car.x - t.x) < reach && Math.abs(car.z - t.z) < reach) this.crushUnder(car, t);
    }
  }

  /**
   * The head-stomp finisher (X on foot beside a dog): pins the dog in front of `id` under their boot and starts the
   * timeline everyone plays (a 'stomp' swing). The boot comes down at STOMP_IMPACT_TICKS and the dog's head bursts
   * (stepStomps). False when there's no dog in reach or they can't (in a car, hurt, in the water).
   */
  stomp(id: number, tick: number): boolean {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || !this.dogs || arms.stomp || isDead(p)) return false;
    const dog = this.dogs.pin(id, tick);
    if (!dog) return false;
    arms.stomp = { dog, start: tick, hit: false };
    arms.swing = null;
    arms.fireHeld = false;
    arms.cook = undefined;
    if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'stomp', target: dog });
    this.peds?.alarm(p.x, p.z, MELEE_SCARE, tick);
    return true;
  }

  /** Whether `id` is mid-stomp: held where they stand (the room feeds them no movement or buttons) until it's over. */
  stomping(id: number): boolean {
    return !!this.arms.get(id)?.stomp;
  }

  /** Brings the boot down on each stomp's dog when its tick comes, and ends the stomp (or calls it off if the stomper can't go on). */
  private stepStomps(tick: number): void {
    for (const [id, arms] of this.arms) {
      const st = arms.stomp;
      if (!st) continue;
      const p = this.sim.players.get(id);
      const over = tick - st.start >= STOMP_TICKS;
      if (!p || isDead(p) || p.down || p.vehicle || over) {
        arms.stomp = undefined;
        this.dogs?.unpin(id, tick);
        continue;
      }
      if (st.hit || tick - st.start < STOMP_IMPACT_TICKS) continue;
      st.hit = true;
      // The dog was shot dead (or gone) in the meantime: the boot comes down on nothing.
      if (!this.dogs?.pinned(id)) continue;
      const killed = this.hurt(st.dog, DOG_HEALTH, tick, id, 'melee');
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'person', target: st.dog, sever: HitZone.Head });
      this.peds?.alarm(p.x, p.z, MELEE_SCARE, tick);
      if (!killed) this.dogs.unpin(id, tick);
    }
  }

  /** Once per tick, after movement: reloads, regeneration, respawns, vehicles, and the rewind history. */
  step(tick: number): void {
    this.stepStomps(tick);
    this.flyRockets(tick);
    this.stepCooking(tick);
    this.throwables.step(tick);
    this.charges.step(tick);
    this.drones.step(tick);
    this.crushUnderTanks();
    this.stepRubble(tick);
    this.topples.step(tick);
    this.stepFlares(tick);
    this.burn(tick);
    this.runOver(tick);
    // Run-over cooldowns for people who have long gone (pedestrian ids keep coming).
    if (tick % 300 === 0) for (const [id, at] of this.runover) if (tick - at > RUNOVER_COOLDOWN_TICKS) this.runover.delete(id);
    for (const [id, at] of this.burning) {
      const v = this.sim.vehicles.get(id);
      if (!v) this.burning.delete(id);
      // Gone under burning: the sea puts it out, and it sinks rather than goes up.
      else if (doused(v)) this.burning.delete(id);
      else if (tick >= at) this.explode(v, tick);
    }
    this.flippedFires(tick);
    this.crashWrecks(tick);
    this.clearSunk(tick);
    this.respawnWrecks(tick);
    this.shipWrecks.step(tick);
    this.stepMagazines();
    for (const [id, arms] of this.arms) {
      const p = this.sim.players.get(id);
      if (!p) continue;
      if (isDead(p)) {
        p.down = false;
        this.keepCorpse(id, p);
        if (tick - arms.diedAt >= RESPAWN_TICKS) {
          this.dropCorpse(id, p, false);
          const at = this.respawn(id);
          this.sim.setPlayer(id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH, down: false });
          arms.ammo = WEAPONS.map((w) => w.magazine);
          // A bought gun comes back loaded with nothing spare: dying costs the ammo, not the gun.
          arms.reserve = this.startReserve(arms.owned).reserve;
          arms.lastHit = -Infinity;
        }
        continue;
      }
      // Knocked down, in a car, or holding something else: the swing never lands.
      if (arms.swing && (p.vehicle || p.down || WEAPONS[arms.weapon]!.kind !== 'melee')) arms.swing = null;
      if (arms.swing && tick >= arms.swing.at) {
        this.land(id, arms, tick);
        arms.swing = null;
      }
      if (p.down && tick >= arms.downUntil) p.down = false;
      if (arms.reloadUntil && tick >= arms.reloadUntil) {
        const slot = arms.reloadSlot ?? arms.weapon;
        if (arms.reserve && this.finite(slot)) {
          // Finite spare rounds: what the magazine lacks comes out of the reserve, as far as it goes.
          const take = Math.min(WEAPONS[slot]!.magazine - arms.ammo[slot]!, arms.reserve[slot]!);
          arms.ammo[slot]! += take;
          arms.reserve[slot]! -= take;
        } else arms.ammo[slot] = WEAPONS[slot]!.magazine;
        arms.reloadUntil = 0;
      }
      if (p.health !== undefined && p.health < MAX_HEALTH && tick - arms.lastHit >= REGEN_DELAY_TICKS) p.health = Math.min(MAX_HEALTH, p.health + REGEN_PER_SECOND * TICK_DT);
    }
    this.record(tick);
    // A dead driver's weight on the horn, for a while; their health is forgotten with the car.
    for (const [vid, until] of this.slumpHorn) {
      const v = this.sim.vehicles.get(vid);
      if (!v || (!v.slumped && !v.corpse) || tick >= until) {
        if (v) v.horn = false;
        this.slumpHorn.delete(vid);
      } else v.horn = true;
    }
    if (tick % 300 === 0) for (const vid of this.driverHealth.keys()) if (!this.sim.vehicles.has(vid)) this.driverHealth.delete(vid);
  }

  /** Throws held ready: a grenade held past its fuse goes off in the hand; one that can't be thrown any more drops. */
  private stepCooking(tick: number): void {
    for (const [id, arms] of this.arms) {
      if (!arms.cook) continue;
      const p = this.sim.players.get(id);
      if (!p) {
        arms.cook = undefined;
        continue;
      }
      // Held past its fuse on their clock, or, if their inputs have stopped coming for a second, past it in the room's.
      const stalled = tick - (arms.inputAt ?? tick) > TICK_HZ && tick >= arms.cook.at + GRENADE_FUSE_TICKS;
      const cooked = WEAPONS[arms.cook.weapon]!.throws === ThrownKind.Grenade && (this.fuseLeft(arms, arms.cook) <= 0 || stalled);
      const struck = isDead(p) || !!p.down;
      if (cooked || struck) this.dropCooked(id, p, arms, tick, true, cooked);
      else if ((p.vehicle && !arms.driveBy) || inWater(p) || arms.weapon !== arms.cook.weapon) this.dropCooked(id, p, arms, tick, false);
    }
  }

  /** Everyone alive on foot now, for charges to stick to and mines to go off under. */
  private *chargePeople(): Iterable<ChargePerson> {
    for (const [id, p] of this.sim.players) if (!isDead(p) && !p.vehicle) yield { id, x: p.x, y: p.y, z: p.z, yaw: p.yaw };
    for (const list of [this.peds?.targets(), this.police?.targets(), this.zombies?.targets()]) {
      if (!list) continue;
      for (const t of list) if (this.alive(t.id)) yield t;
    }
    // Dogs set off mines and can carry C4 (stuck on a flank).
    for (const t of this.dogs?.targets() ?? []) yield { id: t.id, x: t.x, y: t.y, z: t.z, yaw: t.yaw, dog: true };
  }

  /** Whether a rewound target can still take a hit: on foot and alive now. */
  private alive(id: number): boolean {
    if (this.peds?.isPed(id)) return this.peds.isAlive(id);
    if (this.police?.isOfficer(id)) return this.police.isAlive(id);
    if (this.zombies?.owns(id)) return this.zombies.isAlive(id);
    if (this.dogs?.owns(id)) return this.dogs.isAlive(id);
    const p = this.sim.players.get(id);
    return !!p && !isDead(p) && !p.vehicle;
  }

  /**
   * Adds this tick to the rewind history: the oldest slot (once the ring is full) is refilled, objects and all, so
   * recording makes no garbage. Keeping a second of fresh copies alive each tick fed the young-generation collector
   * thousands of survivors to copy, and its pauses landed mid-tick.
   */
  private record(tick: number): void {
    const slot = this.history.length >= HISTORY ? this.history.shift()! : { tick, players: [], people: [], cars: new Map<number, CarPose>(), poses: [], count: 0, built: false };
    slot.tick = tick;
    slot.players.length = 0;
    for (const [id, p] of this.sim.players) if (!isDead(p) && !p.vehicle) slot.players.push(keep(slot, id, p.x, p.y, p.z, p.stance || undefined, p.yaw));
    // Facings go along for the hit zones (which arm or leg a round took).
    for (const t of this.peds?.targets() ?? []) slot.players.push(keep(slot, t.id, t.x, t.y, t.z, t.stance, t.yaw));
    for (const t of this.police?.targets() ?? []) slot.players.push(keep(slot, t.id, t.x, t.y, t.z, t.stance, t.yaw));
    for (const t of this.zombies?.targets() ?? []) slot.players.push(keep(slot, t.id, t.x, t.y, t.z, t.stance, t.yaw));
    let n = 0;
    for (const v of this.sim.vehicles.values()) {
      const pose = slot.poses[n] ?? (slot.poses[n] = { id: 0, x: 0, y: 0, z: 0, yaw: 0 });
      n++;
      pose.id = v.id;
      pose.x = v.x;
      pose.y = v.y;
      pose.z = v.z;
      pose.yaw = v.yaw;
    }
    slot.count = n;
    slot.built = false;
    this.history.push(slot);
  }

  /** Living players on foot, pedestrians and officers as they stood at `tick` (the nearest recorded tick at or before it). */
  private rewound(tick: number): Target[] {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i]!.tick <= tick) return this.history[i]!.players;
    return this.history[0]?.players ?? [];
  }

  /** A shot fired by someone other than a player (an officer), for tracers. */
  addShot(shot: ShotEvent): void {
    if (this.shots.length < MAX_SHOTS_PER_SNAPSHOT) this.shots.push(shot);
  }

  /** Explosions since the last call, for the next snapshot. */
  takeBlasts(): BlastEvent[] {
    const blasts = this.blasts;
    this.blasts = [];
    return blasts;
  }

  /** A swing or hit by someone else (a pedestrian's punch), for the next snapshot. */
  addSwing(swing: SwingEvent): void {
    if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push(swing);
  }

  /** Melee swings and hits since the last call, for the next snapshot. */
  takeSwings(): SwingEvent[] {
    const swings = this.swings;
    this.swings = [];
    return swings;
  }

  /** Shots since the last call, for the next snapshot. */
  takeShots(): ShotEvent[] {
    const shots = this.shots;
    this.shots = [];
    return shots;
  }
}

/** A pedestrian, officer or zombie as a standing target, with its facing when it has one (for hit zones). */
/** What one round did: its shot event, how far it went, and whether it killed. */
interface Round {
  shot: ShotEvent;
  t: number;
  killed: boolean;
}

/** A shotgun kill closer than this (m) tears the body apart (see fire()). */
export const SHOTGUN_GIB_RANGE = 6;

/** Every Target field, so the history's pooled targets share one shape (shape.ts). */
const TARGET_FIELDS: Fields<Target> = { id: 0, x: 0, y: 0, z: 0, stance: undefined, yaw: undefined };

/** The slot's next pooled target (the one after those already in `slot.players`), set to this person. */
function keep(slot: HistorySlot, id: number, x: number, y: number, z: number, stance: number | undefined, yaw: number | undefined): Target {
  const i = slot.players.length;
  const t = slot.people[i] ?? (slot.people[i] = shaped(TARGET_FIELDS, { id, x, y, z }));
  t.id = id;
  t.x = x;
  t.y = y;
  t.z = z;
  t.stance = stance;
  t.yaw = yaw;
  return t;
}

/**
 * Under the water: a car or tank with its roof under, an aircraft gone under after ditching. Nothing there catches fire
 * or goes up from a fire (a missile still blows it up). Boats burn and sink by their own rules.
 */
export function doused(v: VehicleState): boolean {
  if (isBoat(v)) return false;
  return isAircraft(v) ? aircraftSubmerged(v) : carSubmerged(v);
}

/**
 * The window a car loses in a crash, hit from world direction (fromX, fromZ) (pointing from the car toward what it hit):
 * the windscreen nose-on, the rear window from behind, else the front side window on that side.
 */
export function crashPane(yaw: number, fromX: number, fromZ: number): number {
  const along = fromX * -Math.sin(yaw) + fromZ * -Math.cos(yaw);
  const side = fromX * Math.cos(yaw) - fromZ * Math.sin(yaw);
  if (Math.abs(along) >= Math.abs(side)) return along > 0 ? Pane.Windscreen : Pane.Rear;
  return side > 0 ? Pane.FrontRight : Pane.FrontLeft;
}
