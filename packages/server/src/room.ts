import { addPrecisionStatics, inBay, isCoastalGun, isMiamiDistrict, MIAMI_SEA, MIAMI_ZONE_REACH, miamiDistance, POLY_INDEX, resolvePlace, startSwimming, SWIM_REST_Y, withPrecisionIslands } from '@game/shared';
import { provideMiamiCoast } from '@game/shared/miami-crossings-code';
import { COAST_PIECES } from '@game/shared/miami-coast';
import { COAST_LANDINGS } from '@game/shared/miami-crossings';
import { supercarSpots } from '@game/shared';
import { MiamiZone } from './miami-zone';
import type { MiamiTables } from './miami-tables';
import { Districts } from './districts';
import { ShopClerks } from './shop-clerks';
import {
  severs,
  hasBase,
  jackEject,
  boatSpec,
  stepBridge,
  tallBoatAt,
  type Bridge,
  BANK_SITES,
  EPHUE_BANK,
  bankDoorOf,
  bankSitesIn,
  isDown,
  isDead,
  CHEETAH,
  isGuardLook,
  officerBody,
  POLICE_LOOK,
  Buttons,
  WEAPONS,
  CASINO_DOOR,
  MAX_CHUNKS_PER_SNAPSHOT,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  CITY_WITH_BASE,
  WARSHIP_ANCHORAGES,
  MAX_HEALTH,
  ejectAirTicks,
  PED_HEALTH,
  type EjectEvent,
  LOADOUTS,
  driveByWeapon,
  type Armory,
  createRng,
  inWater,
  isDiving,
  type PlayerState,
  isRiding,
  VEHICLE_HEALTH,
  fuelOf,
  crashDamage,
  CRASH_DAMAGE_SPEED,
  Simulation,
  TICK_DT,
  type BlockLayout,
  type Wallet,
  type InputCommand,
  type MarineSnapshot,
  type CashDrop,
  type Treasure,
  type PedSnapshot,
  type PlayerSnapshot,
  type VehicleSnapshot,
  type VehicleState,
  HARBOR_BEACH,
  knockDamage,
  ZOMBIE_ZONE,
  ZOMBIE_ALLY_DAMAGE,
  ZOMBIE_THREAT_RANGE,
  type GameMode,
  dentVehicle,
  carHitSeverity,
  carSpec,
  DENT_PER_MS,
  DENT_SPEED,
  isBoat,
  isAircraft,
  onLedge,
  isTank,
  isDestroyer,
  WARSHIP_ID_BASE,
  isHimars,
  isClubKind,
  TANK_CRUSH_SPEED,
  DAY_LENGTH_S,
  DEFAULT_START_HOUR,
  type DayClock,
  GEAR,
  hasGear,
  fishValue,
  isJetting,
  isThrown,
  K9_STARS,
  starsFor,
  openWater,
  WATER_LEVEL,
  PANE_GONE,
  isWing,
  isJetWing,
  fireRadius,
  routesIn,
} from '@game/shared';
import { Bank, type BankHooks } from './bank';
import { Protest } from './protest';
import { ArmoredTruck } from './armored-truck';
import { BaggageLoads } from './baggage';
import { Market } from './market';
import { LanternCafe } from './lantern-cafe';
import { LuceroCrowd } from './club-lucero';
import { CampCrowd } from './pilar-camp-people';
import { PilarMarch } from './pilar-march';
import { Basketball } from './basketball';
import { Volleyball } from './volleyball';
import { SkatePark } from './skate-park';
import { BeachClub } from './beach-club';
import { Casino, type CasinoOptions } from './casino';
import { Rebuilds } from './rebuilds';
import { BuildingFire } from './building-fire';
import { Towers } from './towers';
import { FortGuns } from './fort-guns';
import { Estates } from './estates';
import { Skydive } from './skydive';
import { Stunts } from './stunts';
import { Zombies } from './zombies';
import { Spearfishing } from './spearfish';
import { Races } from './races';
import { Fishing } from './fishing';
import { Birds } from './birds';
import { Props } from './props';
import { Walls } from './walls';
import { Looks } from './looks';
import { Bounties } from './bounties';
import { GUN_STORE_BUILDING, gunStoreCounter, BOUNTY_MIN_PLAYERS, DeathCause, lookFromHex, lookToHex, NO_WEAPON, warmRocks, type DeathMessage, type Mag, MessageType, type GearItem, MAX_TREASURES_PER_SNAPSHOT, SWIM_DRAFT, MOUNTS_AT_REST, gladeInland, FORT_MOAT } from '@game/shared';
import { Gear } from './gear';
import { GunStore } from './gun-store';
import { Drinks } from './drinks';
import { FishMarket } from './fish-market';
import { Combat } from './combat';
import { Ejections } from './ejections';
import { FALL_GLASS_MARGIN, Glass } from './glass';
import { WeaponPickups } from './pickups';
import { PATROL_COUNT, Traffic } from './traffic';
import { BEAT_SHARE, Pedestrians, PUNCH_DAMAGE } from './pedestrians';
import { Police, POLICE_LOOKS } from './police';
import { Marine } from './marine';
import { BITE_DAMAGE, Dogs, K9_MAX } from './dogs';
import { Economy } from './economy';
import { Marina } from './marina';
import { Showroom } from './showroom';
import { ReefTreasure } from './treasure';
import { CaveLoot } from './cave-loot';
import { SmugglingRun } from './smuggling';
import { PatrolBoats } from './patrol-boats';
import { PoliceHelis } from './police-heli';
import { Pursuit } from './pursuit';

/** More pieces than this down since the last tick break their glass in one pass (Glass.breakNearBoxes). */
const FALL_GLASS_BATCH = 24;

/** Dent (shared/dents.ts) per point of damage a heavy knockable prop does to the car that knocks it over. */
const KNOCK_DENT_PER_DAMAGE = 9;

/** Sideways speed (m/s) a driver is thrown from their door at. */
const EJECT_SHOVE = 3.2;
/** The driver's seat sits this far ahead of the car's centre (the client draws them there too). */
const DRIVER_SEAT_FORWARD = 0.22;
/** Closing speed (m/s) at which a rammed traffic car loses its driver's control and is left to the physics. */
export const TRAFFIC_KNOCKOUT_SPEED = 2;

export interface RoomPlayer {
  id: number;
  /** Last input seq applied. Sent back as `ack`. */
  ack: number;
  queue: InputCommand[];
  /** How much of the destroyed-chunk log this player has been sent. */
  chunksSent: number;
  /** The magazine counts last sent to this player (magsFor), by weapon. Empty: none sent yet. */
  magsSent: number[];
  /** Ticks in a row with no input to apply (QUIET_STEP_TICKS). */
  quiet?: number;
  /** Inputs this player may still apply (INPUT_CREDIT_CAP). Undefined: a full allowance. */
  credit?: number;
}

/**
 * Input allowance, against speed hacks: each tick earns a player one input, banked up to this many (3 s, the same as
 * MAX_QUEUED_INPUTS), and each input applied spends one. An honest client sends one input per tick, so its bank stays
 * full and a stall's backlog still catches up at MAX_INPUTS_PER_TICK exactly as before. A client that sends faster than
 * the tick rate to keep a backlog (and so move up to 4x speed) empties the bank and is held to one input a tick.
 */
export const INPUT_CREDIT_CAP = MAX_QUEUED_INPUTS;

/**
 * After this many ticks with no input from a player (about a second), the server steps them on its own with a stand-in
 * input that does nothing: no move, no buttons. A hidden tab (alt-tabbed to a chat app, a locked phone) draws no frames
 * and so sends no inputs, and a player stepped only on their inputs hung wherever they were, mid-jump or mid-fall, in
 * front of everyone else. A shorter stall is left alone: its late inputs are applied as the client predicted them.
 * The stand-in steps acknowledge nothing, so the client replays all it sent from where the server put it.
 */
export const QUIET_STEP_TICKS = 30;

/**
 * One authoritative world: the shared Simulation plus per-player input queues.
 * No sockets or timers, so it is easy to test. Call `await initPhysics()` first.
 */
/** How far (m) the crash of a smashed piece of club furniture frightens the people round it. */
const CLUB_ALARM_RADIUS = 12;
/** Taking someone's dog off them scares them and those about them this far (m). */
const STOLEN_DOG_SCARE = 6;
/** Seconds sharks keep coming for blood where a thrown dog landed in the bay, and after one is killed there. */
const DOG_SPLASH_FRENZY = 22;
const DOG_KILL_FRENZY = 30;
/** A K9's take-down pulls its suspect over toward it this fast (m/s). */
const K9_PULL = 1.6;
/** A K9 comes out with an officer within this of their suspect (m). */
const K9_HANDLER_RANGE = 70;

/** A place link's start (Room.startAt): feet height, and whether they start swimming. */
export interface PlaceSpawn {
  x: number;
  z: number;
  yaw: number;
  y: number;
  sea: boolean;
  exact: true;
}

/** Where startAt looks for a clear spot: the spot itself, then rings 1.5 to 6 m out, eight ways round. */
const PLACE_SEARCH: readonly (readonly [number, number])[] = [[0, 0], ...[1.5, 3, 4.5, 6].flatMap((r) => Array.from({ length: 8 }, (_, k) => [Math.round(Math.cos((k * Math.PI) / 4) * r * 100) / 100, Math.round(Math.sin((k * Math.PI) / 4) * r * 100) / 100] as const))];

export class Room {
  readonly players = new Map<number, RoomPlayer>();
  /** Cars whose driver a carjack has already thrown out, until the thief gets in (or the car is gone). */
  private jackedOut = new Set<number>();
  /** Traffic drivers thrown through a windscreen since the last snapshot (takeEjected). */
  private ejected: EjectEvent[] = [];
  readonly sim: Simulation;
  readonly combat: Combat;
  /** Seatbelts, and the unbelted thrown out through the windscreen in hard head-on crashes. */
  readonly ejections: Ejections;
  readonly pickups: WeaponPickups;
  readonly traffic: Traffic;
  readonly pursuit: Pursuit;
  /** The marine unit: police boats after suspects in the bay. */
  readonly patrol: PatrolBoats;
  /** Police heat every player is kept at, at least (an e2e knob; 0 in play). */
  private startingHeat: number;
  /** Whether the police bring K9s (on unless a test or the warm-up turns them off). */
  private readonly k9sOn: boolean;
  readonly helis: PoliceHelis;
  /** The East Quay marina's dockmaster and the boats' moorings. */
  readonly marina: Marina;
  /** The casino terrace's turntable supercars, put back once stolen and left. */
  readonly showroom: Showroom;
  /** The supercars parked by the `?at=` places (shared/world/supercar-spots.ts): back at their spot once abandoned. */
  readonly spotCars: Showroom;
  /** Treasure on the East Quay reef. */
  readonly treasure: ReefTreasure;
  readonly caveLoot: CaveLoot;
  /** The drug-drop smuggling run (Free Roam): a plane drops packages at sea, police boats come for them. */
  readonly smuggling: SmugglingRun;
  readonly peds: Pedestrians;
  /** Dogs walked on leashes by some of the pedestrians. */
  readonly dogs: Dogs;
  readonly casino: Casino;
  /** Checkpoint races on this layout's routes (shared/world/races.ts). */
  readonly races: Races;
  /** What this room plays: free roam, or Zombie Survival (free roam with waves of the infected for everyone in the room). */
  readonly mode: GameMode;
  /** Where players appear instead of the layout's spawn (end-to-end tests that start somewhere else). */
  private readonly spawn: { x: number; z: number; yaw: number; y?: number } | undefined;
  /** Harbor Key's basketball court, where the layout has the beach. */
  readonly basketball: Basketball | null;
  /** Harbor Key's beach volleyball court, alongside it. */
  readonly volleyball: Volleyball | null;
  /** The Beach Club's cast on its deck. */
  readonly beachClub: BeachClub | null;
  /** Harbor Key Skate Park's racked boards and bikes and its timed runs. */
  readonly skatePark: SkatePark | null;
  /** The hero towers' doors and lifts. */
  readonly towers: Towers;
  /** Fort Boomer's guns, where the layout has the fort (fort-guns.ts). */
  readonly fortGuns: FortGuns | null;
  /** Lantern Point's estate safes. */
  readonly estates: Estates;
  /** Skydiving ring courses: this room's runs and leaderboards. */
  readonly skydive: Skydive;
  /** Stunt jumps off the base's ramps: cash and a tally per driver. */
  readonly stunts: Stunts;
  /** Zombie Survival: this room's game, its infected and its board. */
  readonly zombies: Zombies;
  /** Spearfishing over the East Quay reef. */
  readonly spearfish: Spearfishing;
  /** Rod and reel fishing from boats, piers and the shore. */
  readonly fishing: Fishing;
  /** Gulls over the water: posed from the tick; the room keeps their scares and who's been shot. */
  readonly birds = new Birds();
  /** Knockable props (the beach's sunbeds): the simulation knocks them; this stands them up again and syncs them. */
  readonly props: Props;
  /** Breakable walls (the mansions' street walls): the simulation breaks them; this rebuilds them and syncs them. */
  readonly walls: Walls;
  /** What the casino charges and pays through: the economy, unless a test passes its own. */
  readonly wallet: Wallet;
  readonly police: Police;
  /** Whether the drawbridges open (false holds them down: a test that walks the causeway). */
  readonly drawbridges: boolean;
  readonly marine: Marine;
  /** Cash wallets and bags on the ground. */
  readonly economy: Economy;
  /** Biscayne Mutual: the teller job and the vault heist. */
  /** Biscayne Mutual's Harbor Key branch (banks[0]). */
  readonly bank: Bank;
  /** Every branch in this room, by site index. */
  readonly banks: Bank[];
  /** The protesters outside Ephue Bank (null where the layout has no Ephue Bank). */
  readonly protest: Protest | null;
  /** The cash truck's runs (free roam with traffic, or a test that asks for it); null in rooms without one. */
  readonly truck: ArmoredTruck | null;
  /** The airport baggage trucks' suitcases: shaken loose by rough driving, loaded again at their stand. */
  readonly baggage: BaggageLoads;
  /** Harbor Key Market: counters, shopkeepers and inventories. */
  readonly market: Market;
  /** Caffè Lanterna's barista, scooper and customer. */
  readonly cafe: LanternCafe;
  readonly luceroCrowd: LuceroCrowd;
  /** The people who live in the camp under the highway on Cayo Pilar, and their dogs. */
  readonly campCrowd: CampCrowd;
  /** The march round a block on Cayo Pilar, out while a player is near. */
  readonly march: PilarMarch;
  readonly clerks: ShopClerks;
  /** Gear players own and wear (the scuba set). */
  readonly gear: Gear;
  /** Ocean Deco Arms, the Free Roam gun store, and body armor (gun-store.ts). */
  readonly gunStore: GunStore;
  /** Kills and deaths per player this session (tallyOf). */
  private readonly tallies = new Map<number, { kills: number; deaths: number }>();
  /** The bars: drinks served, drunkenness, passing out. */
  readonly drinks: Drinks;
  /** Player bounties: a streak of player kills puts cash on the killer's head (Free Roam only). */
  readonly bounties: Bounties;
  /** Players who died since the last flush: who credited, what killed them and with which gun (sent to each alone). */
  private readonly deathNotices: { id: number; killer: number; cause: DeathMessage['cause']; weapon: number }[] = [];
  /** The fish market: catch bags, the stall's prices and the fishmonger. */
  readonly fishMarket: FishMarket;
  /** Every player's look (character customization): sent as events, never in the snapshot. */
  readonly looks = new Looks();
  /** Broken windows on the kit buildings. */
  readonly glass: Glass;
  /** How far into the destruction log glass has been broken for. */
  private fallenSeen = 0;
  /** Destructible buildings standing up again ten minutes after their last damage. */
  readonly rebuilds: Rebuilds;
  /** Fire in the destructible buildings: lit, spreading, eating floors, burning out (building-fire.ts). */
  readonly buildingFire: BuildingFire;
  tick = 0;
  /** Real Miami's lazy zone (docs/MIAMI-ISLAND.md): built near a player, freed when none is. */
  readonly miami: MiamiZone;
  /** Lazy destruction districts outside Miami (districts.ts): built near a player or on a hit, freed when nobody is near. Miami's are `miami.districts`. */
  readonly districts: Districts;
  /** The room's time of day (every client reads the hour from this and the tick). */
  readonly day: DayClock;
  private nextId = 1;

  /** `traffic` AI cars and `peds` pedestrians populate the map; tests default to none so nothing wanders into them. */
  /** An e2e server's scheduled blasts still to go off (BLAST_AT), each at a tick. */
  private blastAt: { x: number; y: number; z: number; tick: number }[];
  /** An e2e or screenshot server's one scheduled topple (TOPPLE_AT): half a tower's street floor knocked out, at a tick. */
  private toppleAt: { building: string; dir: 0 | 1 | 2 | 3 | 4; tick: number } | null;
  /** The tick Miami's polygon buildings were given to the simulation in this wake of its zone, or -1 (scheduled). */
  private polyOnAt = -1;
  /** Local testing (server env SHIP_HITS): this many rockets on the first warship's hull at this tick. */
  private shipHits: { count: number; tick: number } | null;
  /** Where each warship was last tick (Simulation.carryOnDecks). */
  private readonly deckPoses = new Map<number, { x: number; z: number; yaw: number }>();
  /** A screenshot server's one fire (FIRE_AT), at a tick. */
  private fireAt: { x: number; y: number; z: number; tick: number } | null;

  constructor(layout: BlockLayout = CITY_WITH_BASE, options: { traffic?: number; peds?: number; seed?: number; police?: boolean; policeOn?: boolean; cruisers?: boolean; startingCash?: number; startingHeat?: number; marine?: boolean | 'gators'; dogs?: number; dogAt?: { x: number; z: number; yaw: number }; wallet?: Wallet; casino?: CasinoOptions; spawn?: { x: number; z: number; yaw: number; y?: number }; carAt?: { x: number; z: number; yaw: number; model?: number; driver?: number; police?: boolean }; pedAt?: { x: number; z: number; yaw: number }; armory?: Armory; zombieStartPoints?: number; startingGear?: readonly GearItem[]; truck?: boolean; truckFirstSeconds?: number; truckOpen?: boolean; drawbridges?: boolean; mode?: GameMode; day?: DayClock; rebuildAfter?: number; blastAt?: { x: number; y: number; z: number; tick: number } | readonly { x: number; y: number; z: number; tick: number }[]; toppleAt?: { building: string; dir: 0 | 1 | 2 | 3 | 4; tick: number }; fireAt?: { x: number; y: number; z: number; tick: number }; glassAt?: { x: number; y: number; z: number; r: number }; k9s?: boolean; smuggling?: boolean; smuggleAt?: { x: number; z: number; tick: number }; warships?: number; shipHits?: { count: number; tick: number }; miamiLingerSeconds?: number; districtLingerSeconds?: number; miamiDestruction?: boolean; miamiPolyCap?: number; miamiTables?: MiamiTables | null; precisionIslands?: readonly { x: number; z: number }[] } = {}) {
    this.day = options.day ?? { length: DAY_LENGTH_S, start: DEFAULT_START_HOUR };
    // Real Miami's coast rings (25 KB, kept out of the client's first download: world/miami/lands.ts), with the seawall's
    // gaps where the crossings land. The server holds them from its first room on, before anything works out a ground,
    // wall or distance from them. Idempotent.
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    // Local testing only (PRECISION_ISLAND, #1645): the precision gate's throwaway test islands, far north of the map.
    const islands = options.precisionIslands ?? [];
    if (islands.length) layout = withPrecisionIslands(layout, islands);
    this.sim = new Simulation(layout, options.miamiDestruction === undefined ? {} : { miamiDestruction: options.miamiDestruction });
    addPrecisionStatics(this.sim.physics, islands);
    // The seabed's rocks (solid to swimmers) are placed now, not on the first swimmer's tick.
    warmRocks(layout.lands);
    this.sim.clock = () => this.tick;
    this.props = new Props(this.sim);
    this.walls = new Walls(this.sim);
    this.rebuilds = new Rebuilds(this.sim, (remap, building) => {
      this.fallenSeen = remap(this.fallenSeen);
      // It stands up with every window whole.
      this.glass.mendBuilding(building.id);
      this.combat.topples.restore(building.index);
      for (const p of this.players.values()) p.chunksSent = remap(p.chunksSent);
      this.buildingFire.restore(building.index);
    }, options.rebuildAfter, options.miamiPolyCap);
    this.miami = new MiamiZone(this.sim, this.rebuilds, { ...(options.miamiLingerSeconds === undefined ? {} : { lingerSeconds: options.miamiLingerSeconds }), ...(options.districtLingerSeconds === undefined ? {} : { districtLingerSeconds: options.districtLingerSeconds }), tables: options.miamiTables ?? null });
    // Real Miami's kit districts are the zone's (miami.districts); a lazy district of any other name is the room's.
    this.districts = new Districts(this.sim, (name, force) => this.rebuilds.restoreDistrict(name, force), { only: (d) => !isMiamiDistrict(d.name), ...(options.districtLingerSeconds === undefined ? {} : { lingerSeconds: options.districtLingerSeconds }) });
    this.sim.spawnVehicles();
    // The destroyer at her anchorage (warship.ts), Free Roam only: zombies can't reach a ship, so it'd be a safe haven.
    if ((options.warships ?? 0) > 0 && (options.mode ?? 'free') === 'free') this.sim.spawnWarships(WARSHIP_ANCHORAGES.slice(0, options.warships));
    // Turtle Rocks battery's guns (coastal-guns.ts), where the layout has the key.
    this.sim.spawnCoastalGuns();
    if (options.carAt) {
      const v = this.sim.vehicles.get(this.sim.parkVehicle(options.carAt))!;
      // Someone sat at its wheel (for screenshots and e2e of shooting through the glass): 1 + a street-cast look.
      if (options.carAt.driver) v.occupant = options.carAt.driver;
      if (options.carAt.police) v.police = true;
      // An aircraft stands on whatever is under it: a roof, or the destroyer's flight deck (local testing).
      if (isAircraft(v)) {
        const hit = this.sim.physics.raycast(v.x, 80, v.z, 0, -1, 0, 120, v.id, true);
        if (hit && 80 - hit.t > WATER_LEVEL) this.sim.setVehicle({ ...v, y: Math.fround(80 - hit.t) });
      }
    }
    this.peds = new Pedestrians(this.sim, (options.seed ?? 1) + 6, options.peds ?? 0, options.police ? BEAT_SHARE : 0);
    this.peds.populate();
    // A civilian at a fixed post (end-to-end tests that need someone who stays put to shoot).
    if (options.pedAt) this.peds.post(options.pedAt.x, options.pedAt.z, options.pedAt.yaw, 0);
    this.blastAt = options.blastAt ? ('x' in options.blastAt ? [options.blastAt] : [...options.blastAt]) : [];
    this.toppleAt = options.toppleAt ?? null;
    this.shipHits = options.shipHits ?? null;
    this.fireAt = options.fireAt ?? null;
    // Dogs on leashes (tests default to none). A bite hurts like a punch and goes out as a swing, for the sound.
    this.dogs = new Dogs(this.sim, {
      // A K9's handler is an officer; everyone else's dog is walked by a pedestrian.
      walker: (id, tick) => (this.police?.isOfficer(id) ? this.police.walker(id) : this.peds.walker(id, tick)),
      walkers: (tick, out) => this.peds.dogWalkers(tick, out),
      bite: (dog, player, tick, takedown) => {
        // A K9 drags them to the ground, the way it pulled.
        const d = takedown ? this.dogs.dogs.get(dog) : undefined;
        const p = this.sim.players.get(player);
        if (d && p) {
          const len = Math.hypot(d.x - p.x, d.z - p.z) || 1;
          this.combat.knockDown(player, BITE_DAMAGE, tick, ((d.x - p.x) / len) * K9_PULL, ((d.z - p.z) / len) * K9_PULL);
        } else this.combat.hurt(player, BITE_DAMAGE, tick);
        this.combat.addSwing({ attacker: dog, kind: 'person', target: player });
      },
      burning: (dog) => this.combat.isBurning(dog),
      // Someone's dog taken off them: they (and those about) scatter.
      stolen: (dog, _owner, _player, tick) => {
        const d = this.dogs.dogs.get(dog);
        if (d) this.peds.alarm(d.x, d.z, STOLEN_DOG_SCARE, tick);
      },
      hurt: (dog, amount, thrower, tick) => {
        this.combat.hurt(dog, amount, tick, thrower);
      },
      // A dog in open water bleeds into it (the splash of landing, then its death): sharks come to the blood.
      bleeding: (dog, x, z, tick, killed) => {
        if (!openWater(this.sim.layout.lands, x, z, 2, 3)) return;
        this.marine.chum(x, WATER_LEVEL - 1, z, tick, killed ? DOG_KILL_FRENZY : DOG_SPLASH_FRENZY);
      },
      sharkDistance: (x, z) => this.marine.frenzyDistance(x, z),
    }, (options.seed ?? 1) + 43, options.dogs ?? 0);
    this.dogs.populate(0);
    // A dog tied up at a fixed spot (end-to-end tests that need one that stays put).
    if (options.dogAt) this.dogs.tie(options.dogAt.x, options.dogAt.z, options.dogAt.yaw, 0);
    this.mode = options.mode ?? 'free';
    // Zombie Survival starts everyone at the plaza its waves were laid out around.
    this.spawn = options.spawn ?? (this.mode === 'zombies' ? { x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z, yaw: 0 } : undefined);
    this.combat = new Combat(this.sim, (id) => this.spawnPoint(id), () => this.tick, this.peds);
    this.ejections = new Ejections(this.sim, {
      hurt: (id, amount, tick) => void this.combat.hurt(id, amount, tick, 0, 'other', DeathCause.Fall),
      hold: (id, ticks, tick) => this.combat.holdFor(id, ticks, tick),
      // A traffic driver through the glass: a person on the road from the windscreen, carried over the cars for the arc.
      throwDriver: (v, launch, damage, tick) => {
        const look = (v.occupant ?? 0) - 1;
        v.occupant = 0;
        v.ai = false;
        v.horn = false;
        if (look < 0) return;
        const air = ejectAirTicks(launch.vy);
        const id = this.peds.throwOut(launch.x, launch.z, v.yaw, look, tick, launch.vx, launch.vz, air, (damage * PED_HEALTH) / MAX_HEALTH);
        this.ejected.push({ id, vx: launch.vx, vy: launch.vy, vz: launch.vz });
      },
      hurtDriver: (v, amount, tick) => this.combat.hurtDriver(v, (amount * PED_HEALTH) / MAX_HEALTH, tick),
    });
    this.combat.onOccupantCrash = (v, incoming, nx, nz) => this.ejections.crash(v, incoming, nx, nz);
    this.peds.onLand = (id, damage, tick) => void this.combat.hurt(id, damage, tick, 0, 'other', DeathCause.Fall);
    // A Zombie Survival room earns its guns: the sidearm and a bat to start, whatever the server's armory.
    this.combat.armory = this.mode === 'zombies' ? 'zombies' : options.armory ?? 'testing';
    this.combat.dogs = this.dogs;
    this.glass = new Glass(layout);
    this.combat.glass = this.glass;
    // A shot-out window's hole is cut out of its wall, so people climb through it (window-holes.ts).
    this.sim.useGlass(this.glass.map);
    this.glass.onChange = (id, level) => this.sim.setPaneGone(id, level === PANE_GONE);
    if (options.glassAt) this.glass.breakNear(options.glassAt.x, options.glassAt.y, options.glassAt.z, options.glassAt.r);
    this.buildingFire = new BuildingFire(this.sim, {
      people: () => this.combat.peopleNow(),
      ignite: (id, tick, attacker) => this.combat.ignite(id, tick, attacker),
      pools: (tick) => this.combat.throwables.fireList().filter((f) => tick >= f.tick).map((f) => ({ x: f.x, y: f.y, z: f.z, radius: fireRadius(f, tick), by: f.thrower ?? 0 })),
      burningCars: () => [...this.combat.burning.keys()].map((id) => this.sim.vehicles.get(id)).filter((v) => !!v),
      breakGlass: (x, y, z, r) => this.glass.breakNear(x, y, z, r),
      touched: (building, tick) => this.rebuilds.touch(building, tick),
    }, (options.seed ?? 1) + 47);
    this.combat.buildingFire = this.buildingFire;
    this.rebuilds.holdIf = (b) => this.buildingFire.buildingBurning(b.index);
    this.pickups = new WeaponPickups(this.sim, this.combat, this.combat.armory, hasBase(layout));
    this.traffic = new Traffic(this.sim, this.combat.wrecks, options.seed ?? 1, options.traffic ?? 0, this.peds, options.police && (options.cruisers ?? true) ? Math.min(PATROL_COUNT, Math.floor((options.traffic ?? 0) / 4)) : 0);
    this.traffic.populate();
    this.police = new Police(this.sim, this.peds.nodes, createRng((options.seed ?? 1) + 11));
    this.policeDefault = options.policeOn ?? options.police ?? false;
    this.startingHeat = options.startingHeat ?? 0;
    this.k9sOn = options.k9s ?? true;
    this.combat.police = this.police;
    this.pursuit = new Pursuit(this.sim, this.police, this.traffic.lanes, (options.seed ?? 1) + 17);
    this.pursuit.people = this.peds;
    this.pursuit.enabled = options.cruisers ?? true;
    this.pursuit.patrols = this.traffic;
    this.pursuit.rubble = this.traffic.rubble;
    this.patrol = new PatrolBoats(this.sim, this.police, (options.seed ?? 1) + 23);
    this.patrol.enabled = options.cruisers ?? true;
    // A patrol boat's gunner is one of the officers the stars call for.
    this.police.seated = (id) => this.patrol.gunners(id);
    // From HELI_STARS a helicopter circles overhead. Shooting it down is a crime against its officers.
    this.helis = new PoliceHelis(this.sim, this.police, (options.seed ?? 1) + 29);
    this.helis.enabled = options.cruisers ?? true;
    this.combat.aircraft = this.helis;
    this.helis.onCrime = (id, tick) => this.police.record(id, 'officer', tick);
    this.helis.onCrash = (x, y, z, tick, attacker) => this.combat.blast(x, y, z, tick, 0, attacker);
    this.combat.onCrime = (id, crime, tick) => this.police.record(id, crime, tick);
    this.combat.onDriverKilled = (v, attacker) => this.driverKilled(v, attacker);
    this.peds.onCall = (id, x, z, tick) => this.police.report(id, x, z, tick);
    this.peds.burning = (id) => this.combat.isBurning(id);
    this.police.burning = (id) => this.combat.isBurning(id);
    this.economy = new Economy(this.sim, createRng((options.seed ?? 1) + 17), options.startingCash);
    this.combat.onDeath = (id, tick, attacker, cause) => {
      if (attacker && attacker !== id && this.players.has(attacker)) this.tallyOf(attacker).kills++;
      if (this.players.has(id)) this.bounties.killed(id, attacker, tick);
      // The one who died is told who did it and with what (the kill cam's caption), once, through the event flush.
      if (this.players.has(id)) {
        const credited = attacker && attacker !== id && this.players.has(attacker);
        // A kill from a vehicle isn't the carried gun's.
        const held = credited && !this.sim.players.get(attacker)?.vehicle ? this.combat.arms.get(attacker)?.weapon : undefined;
        this.deathNotices.push({ id, killer: credited ? attacker : 0, cause: credited ? DeathCause.Player : cause, weapon: held ?? NO_WEAPON });
      }
      const player = this.sim.players.get(id);
      if (player) {
        if (this.players.has(id)) this.tallyOf(id).deaths++;
        this.gunStore.died(id);
        for (const bank of this.banks) bank.playerDied(id);
        this.truck?.playerDied(id);
        this.smuggling.playerDied(id, player.x, player.y, player.z, tick, inWater(player));
        return this.economy.playerDied(id, player.x, player.y, player.z, tick, this.market.takeAll(id));
      }
      const npc = this.peds.peds.get(id) ?? this.police.officers.get(id);
      if (npc) this.economy.npcDied(npc.x, 0, npc.z, tick);
    };
    // A car rammed by another takes damage too (credited to the rammer), and traffic knocked hard
    // stops being driven: it slides and spins off under the physics, then coasts to a stop.
    this.sim.onBump = (v, other, closing, nx, nz, contact) => {
      // How hard it lands on the struck car: harder from a heavier car (equal cars take the closing speed).
      const hard = carHitSeverity(closing, carSpec(other).mass, carSpec(v).mass);
      // The car that was hit dents where it was struck (the hitter dents through its own crash hook).
      if (hard > DENT_SPEED && !isBoat(other) && !isAircraft(other)) dentVehicle(other, nx, nz, (hard - DENT_SPEED) * DENT_PER_MS);
      if (hard > CRASH_DAMAGE_SPEED) this.combat.damageVehicle(other.id, crashDamage(hard), this.tick, v.driver, 'crash');
      // Hit nose to nose, the struck car's people go forward too: through its windscreen if unbelted (ejections.ts).
      if (!isBoat(other) && !isAircraft(other)) this.ejections.crash(other, hard, -nx, -nz, contact.impulse / carSpec(other).mass);
      // A tank driving into a car rolls up onto it and squashes it flat, killing whoever is inside (a wreck is only
      // flattened). From then on the tank rolls over it (physics setBoxFlat).
      if (isTank(v) && !other.crushed && closing > TANK_CRUSH_SPEED) this.crushCar(other, v);
      // Police cruisers keep driving through contact (ramming is the point); roadblock cars get shunted.
      if (other.ai && closing > TRAFFIC_KNOCKOUT_SPEED && (!other.police || this.pursuit.isRoadblock(other.id))) other.ai = false;
    };
    // Knocking over a lamp post or the hoop dents the car a little (sunbeds and umbrellas don't).
    this.sim.onKnock = (id, _knock, v, incoming) => {
      const prop = this.sim.props.props[id]!;
      // Smashing the club's furniture scares the party: partiers near it run for the exits.
      if (isClubKind(prop.kind)) this.peds.alarm(prop.x, prop.z, CLUB_ALARM_RADIUS, this.tick);
      // Someone on foot knocked it over: no damage to anyone.
      if (!v) return;
      const damage = knockDamage(prop.kind, incoming);
      if (damage <= 0) return;
      this.combat.damageVehicle(v.id, damage, this.tick, 0, 'crash');
      // And a visible dent where it hit (shared/dents.ts), about a 10 m/s wall hit's for a lamp at speed.
      if (!isBoat(v) && !isAircraft(v)) dentVehicle(v, prop.x - v.x, prop.z - v.z, damage * KNOCK_DENT_PER_DAMAGE);
    };
    this.police.shoot = (_officer, target, shot, damage, tick) => {
      const p = this.sim.players.get(target);
      // In a car, the car takes the bullets. A killing round to a limb or the head takes it off. Crew out in the open on
      // the destroyer's deck (a patrol boat aims at them: patrol-boats.ts) take it themselves; her hull shrugs it off.
      const ship = p?.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      if (p?.vehicle && !(ship && isDestroyer(ship) && shot.target === target)) this.combat.damageVehicle(p.vehicle, damage, tick);
      else if (p && this.combat.hurt(target, this.combat.armored(target, damage, tick), tick, 0, 'other', DeathCause.Police) && shot.zone !== undefined && severs(shot.zone)) shot.sever = true;
      this.combat.addShot(shot);
    };
    // A driver who went for the carjacker lands punches; in a car, the punch reaches through the door.
    // A fighter's punch: the swing goes out as it's thrown, the hit (and the damage) as it lands.
    this.peds.onSwing = (ped) => this.combat.addSwing({ attacker: ped, kind: 'swing', target: 0 });
    this.peds.onPunch = (ped, player, tick) => {
      this.combat.hurt(player, PUNCH_DAMAGE, tick);
      this.combat.addSwing({ attacker: ped, kind: 'person', target: player });
    };
    // Sea life; tests ask for it (or build their own) so sharks don't come for every swimmer.
    this.drawbridges = options.drawbridges ?? true;
    // 'gators' (e2e): only Sawgrass Island's alligators, so a wader there meets nothing else.
    const none = { sharks: 0, pods: 0, manateeGroups: 0, hammerheads: 0 };
    const sea = options.marine === 'gators' ? none : options.marine ? {} : { ...none, alligators: 0 };
    this.marine = new Marine(this.sim, createRng((options.seed ?? 1) + 17), sea, { hurt: (id, amount, tick) => this.combat.hurt(id, amount, tick), wound: (id, tick) => this.combat.wound(id, tick), seize: (id, ticks, tick) => this.combat.passOut(id, ticks, tick) });
    this.combat.marine = this.marine;
    // A dog thrown into the bay is what a frenzy goes for.
    this.marine.prey = () => this.dogs.swimmers();
    this.combat.birds = this.birds;
    this.spearfish = new Spearfishing(this.sim, {
      canStore: (id, kind, lengthCm) => this.fishMarket.canStore(id, kind, lengthCm),
      store: (id, fish) => this.fishMarket.store(id, fish),
      traceAnimal: (ray, max) => this.marine.trace(ray, max),
      // A spear kills without blowing the animal apart: the body floats up.
      hurtAnimal: (id, amount, tick) => this.marine.damage(id, amount, tick, false),
      parryAnimal: (id, tick) => this.marine.parry(id, tick),
      animalCarries: (id) => this.marine.carries(id),
      animalPose: (id) => this.marine.pose(id),
    });
    this.wallet = options.wallet ?? this.economy;
    this.casino = new Casino(this.sim, this.wallet, options.casino);
    this.races = new Races(this.sim, this.wallet, routesIn(layout.lands));
    this.towers = new Towers(this.sim);
    this.fortGuns = layout.lands.some((l) => l.basin === FORT_MOAT) ? new FortGuns(this.sim, (shooter, muzzle, tick) => this.combat.fireCannonball(shooter, muzzle, tick)) : null;
    this.estates = new Estates(this.sim, { record: (id, crime, tick) => this.police.record(id, crime, tick), give: (id, amount, reason) => this.economy.give(id, amount, reason) });
    this.skydive = new Skydive(this.sim, this.wallet);
    this.stunts = new Stunts(this.sim, this.wallet);
    // Only a Zombie Survival room runs waves, and everyone in it plays.
    // The infected go for anyone near them: a pedestrian or officer they bite rises as one of them.
    this.zombies = new Zombies(this.sim, this.peds.nodes, createRng((options.seed ?? 1) + 31), {
      hurt: (id, amount, tick) => this.combat.hurt(id, amount, tick, 0, 'other', DeathCause.Zombie),
      kit: (id) => this.combat.kit(id),
      arm: (id, weapon, tick) => {
        if (!this.combat.give(id, weapon, tick)) return false;
        this.combat.draw(id, weapon, tick);
        return true;
      },
      refill: (id, weapon) => this.combat.refill(id, weapon),
      shot: (shot) => this.combat.addShot(shot),
      people: (out) => {
        for (const p of this.peds.targets()) out.push({ id: p.id, x: p.x, y: p.y, z: p.z, vehicle: false, kind: 'npc' });
        for (const o of this.police.targets()) out.push({ id: o.id, x: o.x, y: o.y, z: o.z, vehicle: false, kind: 'npc' });
      },
      take: (id) => this.peds.take(id) ?? this.police.take(id),
      maul: (id, amount, tick) => this.combat.hurt(id, amount, tick),
      scare: (x, z, radius, tick) => this.peds.alarm(x, z, radius, tick),
      scavenge: (id) => this.combat.scavenge(id),
    }, this.mode === 'zombies', options.zombieStartPoints ?? 0);
    this.combat.zombies = this.zombies;
    if (this.mode === 'zombies') {
      // Any officer on the street turns their gun on one of the infected that comes close, before their suspect.
      this.police.threat = (x, y, z) => this.zombies.threat(x, y, z, ZOMBIE_THREAT_RANGE);
      this.police.shootThreat = (_officer, target, shot, hit, tick) => {
        if (hit && this.combat.hurt(target, ZOMBIE_ALLY_DAMAGE, tick) && shot.zone !== undefined && severs(shot.zone)) shot.sever = true;
        this.combat.addShot(shot);
      };
    }
    const bankHooks: BankHooks = {
      record: (id, crime, tick) => this.police.record(id, crime, tick),
      hold: (id, tick) => this.police.hold(id, tick),
      hurt: (id, amount, tick, attacker) => this.combat.hurt(id, amount, tick, attacker),
      blast: (x, y, z) => this.combat.addBlast(x, y, z),
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
      people: {
        post: (id, x, z, yaw, look) => void this.peds.post(x, z, yaw, look, 0, id),
        alive: (id) => this.peds.isAlive(id),
        exists: (id) => this.peds.peds.has(id),
        take: (id) => void this.peds.take(id),
      },
    };
    this.baggage = new BaggageLoads(this.sim);
    // Biscayne Mutual on Harbor Key is always there (a test block without it just never sees anyone inside); every
    // other branch only where the layout has its building (Ephue Bank on Cayo Pilar).
    this.banks = BANK_SITES.filter((site) => site.index === 0 || bankSitesIn(layout.buildings).includes(site)).map((site) => new Bank(this.sim, bankHooks, site));
    this.bank = this.banks[0]!;
    // The protest outside Ephue Bank, where the layout has the branch.
    this.protest = this.banks.some((b) => b.site.index === EPHUE_BANK.index)
      ? new Protest({
        post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look),
        alive: (id) => this.peds.isAlive(id),
        take: (id) => void this.peds.take(id),
        dismiss: (id) => this.peds.dismiss(id),
        players: () => this.sim.players.values(),
      })
      : null;
    // The cash truck: rooms that ask for it (the game server does in rooms with traffic); never in zombie rooms.
    this.truck = this.mode !== 'zombies' && (options.truck ?? options.truckFirstSeconds !== undefined)
      ? new ArmoredTruck(this.sim, this.traffic, createRng((options.seed ?? 1) + 47), {
        record: (id, crime, tick) => this.police.record(id, crime, tick),
        give: (id, amount, reason) => this.economy.give(id, amount, reason),
        guard: (x, z, yaw, tick, look) => this.police.deployGuard(x, z, yaw, tick, look),
        repost: (ids, x, z) => this.police.repostGuards(ids, x, z),
        removeGuard: (id) => this.police.remove(id),
      }, { ...(options.truckFirstSeconds !== undefined ? { firstSeconds: options.truckFirstSeconds } : {}), openAtStart: !!options.truckOpen })
      : null;
    if (this.truck) {
      const truck = this.truck;
      this.combat.truck = {
        armor: (id, kind) => truck.armor(id, kind),
        hit: (id, attacker, tick) => truck.hit(id, attacker, tick),
        tyre: (id, wheel) => truck.tyre(id, wheel),
        blast: (x, y, z, attacker, tick) => truck.blast(x, y, z, attacker, tick),
        shields: (id, x, y, z) => truck.shields(id, x, y, z),
      };
      this.police.guardFoe = (x, z) => truck.foe(x, z);
    }
    this.showroom = new Showroom(this.sim);
    this.spotCars = new Showroom(this.sim, supercarSpots(this.sim.layout), true);
    this.marina = new Marina(this.sim, {
      post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look),
      isAlive: (id) => this.peds.isAlive(id),
      where: (id) => this.peds.peds.get(id) ?? null,
      record: (id, crime, tick) => this.police.record(id, crime, tick),
      pay: (id, amount, reason) => this.economy.pay(id, amount, reason),
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
    });
    this.treasure = new ReefTreasure(this.sim, createRng((options.seed ?? 1) + 29), { give: (id, amount, reason) => this.economy.give(id, amount, reason) });
    // Blackwater Caves' stash and finds. Zombie rooms earn their guns, so the stash's weapon case stays shut there.
    this.caveLoot = new CaveLoot(this.sim, createRng((options.seed ?? 1) + 31), {
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
      giveWeapon: (id, weapon) => this.mode !== 'zombies' && this.combat.give(id, weapon, this.tick),
    });
    this.smuggling = new SmugglingRun(this.sim, this.police, createRng((options.seed ?? 1) + 31), {
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
      guard: (x, z, count, until, tick) => this.patrol.guard(x, z, count, until, tick),
    }, { enabled: this.mode !== 'zombies' && (options.smuggling ?? true) });
    this.smuggleAt = options.smuggleAt;
    this.market = new Market(this.sim, {
      post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look),
      isAlive: (id) => this.peds.isAlive(id),
      pay: (id, amount, reason) => this.economy.pay(id, amount, reason),
    });
    this.cafe = new LanternCafe(this.sim, { post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look), isAlive: (id) => this.peds.isAlive(id) });
    this.luceroCrowd = new LuceroCrowd(this.sim, {
      postPartier: (x, z, yaw, look, y) => this.peds.postPartier(x, z, yaw, look, y),
      stage: (id, x, z, yaw, speed, act, y, stance) => this.peds.stage(id, x, z, yaw, speed, act, y, stance),
      hunker: (id, tick, ticks) => this.peds.hunker(id, tick, ticks),
      fright: (id, tick) => this.peds.fright(id, tick),
      where: (id) => this.peds.partierAt(id),
      isAlive: (id) => this.peds.isAlive(id),
      players: () => this.sim.players.values(),
    });
    this.campCrowd = new CampCrowd(this.sim, {
      postPartier: (x, z, yaw, look, y) => this.peds.postPartier(x, z, yaw, look, y),
      stage: (id, x, z, yaw, speed, act, y, stance) => this.peds.stage(id, x, z, yaw, speed, act, y, stance),
      hunker: (id, tick, ticks) => this.peds.hunker(id, tick, ticks),
      fright: (id, tick) => this.peds.fright(id, tick),
      where: (id) => this.peds.partierAt(id),
      isAlive: (id) => this.peds.isAlive(id),
      players: () => this.sim.players.values(),
      dismiss: (id) => this.peds.dismiss(id),
      tieDog: (x, z, yaw, tick, coat) => this.dogs.tie(x, z, yaw, tick, coat),
      dogAlive: (id) => this.dogs.isAlive(id),
      dismissDog: (id) => this.dogs.dismiss(id),
    });
    this.march = new PilarMarch(this.sim, {
      postPartier: (x, z, yaw, look, y) => this.peds.postPartier(x, z, yaw, look, y),
      stage: (id, x, z, yaw, speed, act, y) => this.peds.stage(id, x, z, yaw, speed, act, y),
      hunker: (id, tick, ticks) => this.peds.hunker(id, tick, ticks),
      fright: (id, tick) => this.peds.fright(id, tick),
      where: (id) => this.peds.partierAt(id),
      isAlive: (id) => this.peds.isAlive(id),
      take: (id) => { this.peds.take(id); },
      players: () => this.sim.players.values(),
      groundAt: (x, z) => this.sim.physics.roadAt(x, z),
      spawnCar: (x, z, yaw, follow) => this.traffic.spawnLocal(x, z, yaw, follow),
      followCar: (id, x, z, yaw) => this.traffic.followLocal(id, x, z, yaw),
      isCar: (id) => this.traffic.isLocalCar(id),
    });
    this.clerks = new ShopClerks(this.sim, {
      postPartier: (x, z, yaw, look, y) => this.peds.postPartier(x, z, yaw, look, y),
      stage: (id, x, z, yaw, speed, act, y, stance) => this.peds.stage(id, x, z, yaw, speed, act, y, stance),
      hunker: (id, tick, ticks) => this.peds.hunker(id, tick, ticks),
      fright: (id, tick) => this.peds.fright(id, tick),
      where: (id) => this.peds.partierAt(id),
      isAlive: (id) => this.peds.isAlive(id),
      players: () => this.sim.players.values(),
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
      record: (id, crime, tick) => this.police.record(id, crime, tick),
    });
    this.economy.onItems = (id, items) => this.market.give(id, items);
    this.bounties = new Bounties({
      enabled: () => this.mode !== 'zombies' && this.players.size >= BOUNTY_MIN_PLAYERS,
      give: (id, amount, reason) => this.economy.give(id, amount, reason),
      human: (id) => this.players.has(id),
      at: (id) => this.sim.players.get(id),
    });
    this.fishMarket = new FishMarket(
      this.sim,
      { post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look), isAlive: (id) => this.peds.isAlive(id), give: (id, amount, reason) => this.economy.give(id, amount, reason) },
      layout.lands.some((l) => l.name === 'East Quay jetty head'),
    );
    this.drinks = new Drinks(this.sim, { pay: (id, amount, reason) => this.economy.pay(id, amount, reason), passOut: (id, ticks, tick) => this.combat.passOut(id, ticks, tick) });
    this.gear = new Gear(this.sim, { pay: (id, amount, reason) => this.economy.pay(id, amount, reason) }, undefined, { freeJetpack: this.combat.armory === 'testing', jetpack: this.mode !== 'zombies', ...(options.startingGear ? { starting: options.startingGear } : {}) });
    this.gunStore = new GunStore(this.sim, {
      cash: (id) => this.economy.cash(id),
      pay: (id, amount, reason) => this.economy.pay(id, amount, reason),
      refund: (id, amount, reason) => this.economy.give(id, amount, reason),
      kit: (id) => this.combat.kit(id),
      buy: (id, weapon, tick) => this.combat.buy(id, weapon, tick),
      addSpare: (id, weapon, rounds) => this.combat.addSpare(id, weapon, rounds),
      staffed: () => this.clerks.staffed(GUN_STORE_BUILDING),
    }, { armory: this.combat.armory, enabled: this.mode !== 'zombies', counter: this.mode !== 'zombies' ? gunStoreCounter(layout) : null });
    this.combat.soak = (id, amount) => this.gunStore.soak(id, amount);
    this.fishing = new Fishing(
      this.sim,
      {
        rodOut: (id) => hasGear(this.gear.worn(id), 'rod'),
        // A landed fish goes into the fish market's catch bag (sold at the stall); a full bag lets it go.
        store: (id, fish) => {
          const bagged = { kind: fish.kind, lengthCm: fish.lengthCm, trophy: fish.record, bounty: false };
          return { kept: this.fishMarket.store(id, bagged), value: fishValue(bagged) };
        },
      },
      (options.seed ?? 1) + 53,
    );
    this.basketball = layout.lands.some((l) => l.name === HARBOR_BEACH.name)
      ? new Basketball(this.sim, {
          post: (x, z, yaw, look) => this.peds.post(x, z, yaw, look),
          steer: (id, x, z, yaw, y) => this.peds.steer(id, x, z, yaw, y),
          isAlive: (id) => this.peds.isAlive(id),
          wallet: this.wallet,
        })
      : null;
    // A Zombie Survival room has no day party: a crowd at the spawn would only feed the horde.
    this.beachClub = this.basketball && this.mode !== 'zombies'
      ? new BeachClub({
          post: (x, z, yaw, look, y) => this.peds.post(x, z, yaw, look, y),
          steer: (id, x, z, yaw) => this.peds.steer(id, x, z, yaw),
          isAlive: (id) => this.peds.isAlive(id),
          postPartier: (x, z, yaw, look, y) => this.peds.postPartier(x, z, yaw, look, y),
          stage: (id, x, z, yaw, speed, act, y, stance) => this.peds.stage(id, x, z, yaw, speed, act, y, stance),
          fright: (id, tick) => this.peds.fright(id, tick),
          where: (id) => this.peds.partierAt(id),
          ground: (x, z) => this.sim.physics.roadAt(x, z),
          players: () => this.sim.players.values(),
        })
      : null;
    this.volleyball = this.basketball
      ? new Volleyball(this.sim, {
          post: (x, z, yaw, look) => this.peds.postPartier(x, z, yaw, look, 0),
          stage: (id, x, z, yaw, speed, act, y) => this.peds.stage(id, x, z, yaw, speed, act, y),
          isAlive: (id) => this.peds.isAlive(id),
          wallet: this.wallet,
        })
      : null;
    this.skatePark = this.basketball
      ? new SkatePark(this.sim, {
          wallet: this.wallet,
          knockDown: (id, damage, tick, kvx, kvz) => this.combat.knockDown(id, damage, tick, kvx, kvz),
        })
      : null;
    this.sim.onRide = (id, event) => this.skatePark?.onRide(id, event, this.tick);
    this.sim.onHardLanding = (id, drop) => this.combat.hardLanding(id, drop, this.tick);
    this.sim.onBail = (id, speed) => this.combat.bail(id, speed, this.tick);
    // A body thrown through a windscreen into a wall is hurt the same way, but doesn't burst (no gore from a throw alone).
    this.sim.onWingCrash = (id, speed) => this.combat.wingCrash(id, speed, this.tick, !this.ejections.thrown(id));
    // Halfway through a carjack the driver is out of the seat and thrown: they're a person on the street from here.
    this.sim.onJackEject = (id, v) => {
      this.jackedOut.add(v.id);
      this.pullOutDriver(v.id, id);
      // Nobody at the wheel any more: traffic lets go of it (if the thief is stopped now, it just rolls to a halt).
      v.ai = false;
    };
    // Officers can't follow anyone into a pocket room; they go by the street door.
    this.police.locate = (id) => { const bank = this.banks.find((b) => b.isInside(id)); return bank ? bankDoorOf(bank.site) : this.casino.isInside(id) ? CASINO_DOOR : this.towers.doorOf(id); };
  }

  /** Whether new players start with the police against them (a player's own switch: P or the settings menu). Off in tests unless asked for, like traffic; main.ts leaves it off. */
  private policeDefault: boolean;
  /** A drop forced at this tick over this spot (a test and screenshot knob, SMUGGLE_AT). */
  private smuggleAt: { x: number; z: number; tick: number } | undefined;

  /** Spawns spread along the sidewalk so two joiners don't stand inside each other. */
  spawnPoint(id: number): { x: number; z: number; yaw: number } {
    const spawn = this.spawn ?? this.sim.layout.spawn;
    return { x: spawn.x, z: spawn.z + ((id - 1) % 8) * 1.2, yaw: spawn.yaw };
  }

  /**
   * Where a place link (`?at=`, world/places.ts) starts a fresh player in this room: the place or spot, on top of what
   * stands there (ground, a deck, a roof: never under anything) and clear of every solid, else the nearest clear spot
   * a few metres round it; swimming over water. Null (the room's own spawn) for an unknown place, a spot off the map or
   * in the pocket rooms' fence, or nowhere clear near it. Asked once per join, never in the tick.
   */
  /**
   * What a place link's join must wait for before startAt, or null for nothing: a start in Miami's reach waits for its
   * buildings' data the first time (miami-zone.ts loadMiamiBlockout), so the spot is checked against them.
   */
  prepareStart(text: string): Promise<void> | null {
    const at = resolvePlace(this.sim.layout, text);
    return at && this.miami.needsLoad(at.x, at.z) ? this.miami.ready() : null;
  }

  startAt(text: string): PlaceSpawn | null {
    const at = resolvePlace(this.sim.layout, text);
    if (!at) return null;
    // Miami's ground is only there while its zone is awake.
    this.miami.wakeFor(at.x, at.z);
    this.districts.wakeFor(at.x, at.z);
    // The place's supercar, wherever it was left, is back at its spot for whoever arrives by the link.
    this.spotCars.recall(at.x, at.z);
    for (const [dx, dz] of PLACE_SEARCH) {
      const [x, z] = [at.x + dx, at.z + dz];
      if (!inBay(x, z, 2)) continue;
      const stand = this.sim.physics.standingAt(x, z);
      if (stand.feet === null || stand.feet < SWIM_REST_Y) return { x, z, yaw: at.yaw, y: SWIM_REST_Y, sea: true, exact: true };
      if (stand.clear) return { x, z, yaw: at.yaw, y: stand.feet, sea: false, exact: true };
    }
    return null;
  }

  /**
   * A new player, at the room's spawn or at `start` (`?military` starts at the base), spread the same way, or exactly
   * there for a place link's start (startAt), swimming when it's over water.
   */
  addPlayer(start?: { x: number; z: number; yaw: number } | PlaceSpawn): RoomPlayer {
    const id = this.nextId++;
    const exact = start && 'exact' in start ? start : undefined;
    const at = exact ? exact : start ? { x: start.x, z: start.z + ((id - 1) % 8) * 1.2, yaw: start.yaw } : this.spawnPoint(id);
    this.sim.setPlayer(id, { x: at.x, y: exact ? exact.y : (!start && this.spawn?.y) || 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0 });
    if (exact?.sea) {
      const p = this.sim.players.get(id)!;
      startSwimming(p, exact.x, exact.z);
      this.sim.physics.placeCharacter(id, p.x, p.y, p.z);
    }
    this.combat.add(id);
    this.police.join(id, this.policeDefault);
    this.economy.join(id);
    for (const bank of this.banks) bank.join(id);
    this.truck?.join(id);
    this.fortGuns?.join(id);
    this.market.join(id);
    this.estates.join(id);
    this.skydive.join(id);
    this.zombies.join(id);
    this.spearfish.join(id);
    this.fishing.join(id);
    this.birds.join(id);
    this.props.join(id);
    this.walls.join(id);
    this.combat.topples.join(id);
    this.buildingFire.join(id);
    this.smuggling.join(id);
    this.gear.join(id);
    this.gunStore.join(id);
    this.drinks.join(id);
    this.fishMarket.join(id);
    this.looks.join(id);
    this.bounties.join(id);
    const player: RoomPlayer = { id, ack: 0, queue: [], chunksSent: 0, magsSent: [] };
    this.players.set(id, player);
    return player;
  }

  /** Kills and deaths this session, for a signed-in player's saved stats. */
  tallyOf(id: number): { kills: number; deaths: number } {
    let t = this.tallies.get(id);
    if (!t) this.tallies.set(id, (t = { kills: 0, deaths: 0 }));
    return t;
  }

  /** A signed-in player's saved cash and unlocks ("gear:scuba"), on joining: replaces what a new player starts with. */
  restoreSaved(id: number, saved: { cash: number; unlocks: readonly string[]; look?: string | null }): void {
    this.economy.restore(id, saved.cash);
    const look = lookFromHex(saved.look);
    if (look) this.looks.restore(id, look);
    for (const item of GEAR) if (saved.unlocks.includes(`gear:${item}`)) this.gear.restore(id, item);
  }

  /** What a signed-in player's save takes from the room: cash, unlocks and this session's tally. */
  savedState(id: number): { cash: number; unlocks: string[]; kills: number; deaths: number; look: string } {
    const owned = this.gear.owned(id);
    const t = this.tallies.get(id);
    return { cash: this.economy.cash(id), unlocks: GEAR.filter((item) => hasGear(owned, item)).map((item) => `gear:${item}`), kills: t?.kills ?? 0, deaths: t?.deaths ?? 0, look: lookToHex(this.looks.get(id)) };
  }

  /** A K9 for each wanted suspect who hasn't one, with the nearest officer after them on their feet. */
  /** Sends each player who died since the last call their death notice (kill cam). Costs nothing when nobody died. */
  flushDeaths(send: (id: number, message: DeathMessage) => void): void {
    // The killer's name is the game server's to add (names live with the sockets, not the room).
    for (const d of this.deathNotices.splice(0)) send(d.id, { type: MessageType.Death, killer: d.killer, cause: d.cause, weapon: d.weapon, name: '' });
  }

  private sendK9s(): void {
    if (this.dogs.k9s() >= K9_MAX) return;
    for (const [id, s] of this.police.sessions) {
      if (!s.enabled || starsFor(s.heat) < K9_STARS || this.dogs.k9s(id)) continue;
      const p = this.sim.players.get(id);
      if (!p) continue;
      const handler = this.police.handler(id, p.x, p.z, K9_HANDLER_RANGE);
      if (handler && this.dogs.k9(handler, id, this.tick) && this.dogs.k9s() >= K9_MAX) return;
    }
  }

  removePlayer(id: number): void {
    this.dogs.leave(id, this.tick);
    this.players.delete(id);
    this.tallies.delete(id);
    this.casino.remove(id, this.tick);
    this.basketball?.remove(id);
    this.volleyball?.remove(id);
    this.skatePark?.remove(id);
    for (const bank of this.banks) bank.remove(id, this.tick);
    this.truck?.remove(id);
    this.fortGuns?.leave(id);
    this.market.remove(id);
    this.estates.remove(id);
    this.skydive.remove(id);
    this.stunts.remove(id);
    this.races.remove(id);
    this.zombies.remove(id);
    this.spearfish.remove(id);
    this.fishing.remove(id);
    this.birds.remove(id);
    this.props.remove(id);
    this.walls.remove(id);
    this.combat.topples.leave(id);
    this.buildingFire.remove(id);
    this.smuggling.remove(id);
    this.gear.remove(id);
    this.gunStore.remove(id);
    this.caveLoot.remove(id);
    this.drinks.remove(id);
    this.fishMarket.remove(id);
    this.looks.remove(id);
    this.bounties.left(id, this.tick);
    this.marina.remove(id);
    this.combat.remove(id);
    this.ejections.remove(id);
    this.glass.forget(id);
    this.police.leave(id);
    this.economy.remove(id);
    this.sim.removePlayer(id);
  }

  /**
   * A reconnecting client starts its input sequence and its world over (it may be a reloaded page): forget what the
   * old socket queued and acknowledged, and send it the whole destroyed-chunk and broken-glass logs again.
   */
  resetConnection(id: number): void {
    const player = this.players.get(id);
    if (!player) return;
    player.queue.length = 0;
    player.ack = 0;
    player.chunksSent = 0;
    player.magsSent = [];
    this.glass.forget(id);
    this.props.join(id);
    this.walls.join(id);
    this.combat.topples.join(id);
    this.buildingFire.join(id);
    this.smuggling.join(id);
    this.looks.resend(id);
    this.bounties.join(id);
  }

  /** Frees the room's physics world. The room is unusable afterwards; the room manager drops it. */
  dispose(): void {
    for (const id of [...this.players.keys()]) this.removePlayer(id);
    this.truck?.dispose();
    this.baggage.dispose();
    this.buildingFire.dispose();
    this.smuggling.dispose();
    this.fishing.dispose();
    this.ejections.dispose();
    this.miami.dispose();
    this.districts.dispose();
    this.sim.dispose();
  }

  /** Where the room's players are (on foot, swimming or at the wheel: the player's own position follows a vehicle). */
  /** Every vehicle in Miami's sea (parked, left, or driven): its zone keeps the tiles round them (miami-zone.ts). */
  private *zoneHolders(): Generator<{ x: number; z: number }> {
    const b = MIAMI_SEA;
    for (const v of this.sim.vehicles.values()) if (v.x >= b.west && v.x <= b.east && v.z >= b.north && v.z <= b.south) yield v;
  }

  private *zoneWatchers(): Generator<{ x: number; z: number }> {
    for (const id of this.players.keys()) {
      const p = this.sim.players.get(id);
      if (!p) continue;
      const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      yield v ?? p;
    }
  }

  state(id: number) {
    return this.sim.players.get(id);
  }

  /** One step for a player who has gone quiet (QUIET_STEP_TICKS): standing still, pressing nothing, facing the same way. */
  private quietStep(player: RoomPlayer): void {
    const p = this.sim.players.get(player.id);
    if (!p) return;
    this.sim.applyInput(player.id, { seq: player.ack, moveX: 0, moveZ: 0, yaw: p.yaw, buttons: 0 }, TICK_DT);
  }

  /**
   * Ticks the server skipped (FixedLoop forgave its debt after a long stall): clients kept sending an input for each,
   * so each player earns them back, or their backlog would wait in the queue for good.
   */
  creditSkippedTicks(ticks: number): void {
    // Over the cap on purpose: the bank was likely full, and these inputs are owed on top of it.
    for (const player of this.players.values()) player.credit = Math.min(INPUT_CREDIT_CAP + MAX_QUEUED_INPUTS, (player.credit ?? INPUT_CREDIT_CAP) + ticks);
  }

  /** Queues inputs newer than anything already applied or queued. Duplicates from redundant sends are ignored. */
  receiveInputs(id: number, inputs: readonly InputCommand[]): void {
    const player = this.players.get(id);
    if (!player) return;
    let newest = player.queue.at(-1)?.seq ?? player.ack;
    for (const input of inputs) {
      if (((input.seq - newest) | 0) <= 0) continue;
      player.queue.push(input);
      newest = input.seq;
    }
    // A client far ahead of the server is either cheating or badly stalled; keep the newest.
    if (player.queue.length > MAX_QUEUED_INPUTS) player.queue.splice(0, player.queue.length - MAX_QUEUED_INPUTS);
  }

  step(): void {
    this.tick++;
    // Real Miami's colliders (and later its streets and people) exist only while a player is near it (miami-zone.ts).
    this.miami.update(this.zoneWatchers(), this.zoneHolders());
    this.districts.update(this.zoneWatchers());
    this.glass.now = this.tick;
    // An e2e server's scheduled blast (BLAST_AT): a rocket's worth of explosion, at nobody's hand.
    if (this.blastAt.length || this.toppleAt) this.scheduled();
    if (this.shipHits && this.tick === this.shipHits.tick) {
      // Spread along her starboard side, bow to stern (warship-damage.ts floods the zone each lands in).
      const ship = this.sim.vehicles.get(WARSHIP_ID_BASE);
      for (let i = 0; ship && i < this.shipHits.count; i++) {
        const along = ((i % 3) - 1) * 50;
        const c = Math.cos(ship.yaw);
        const s = Math.sin(ship.yaw);
        this.combat.blast(ship.x + 10.4 * c + along * s, 3, ship.z - 10.4 * s + along * c, this.tick);
      }
    }
    if (this.fireAt && this.tick === this.fireAt.tick) this.buildingFire.light(this.buildingFire.cells.nearest(this.fireAt.x, this.fireAt.y, this.fireAt.z, 4), this.tick);
    // The bridges' leaves: up on their schedule, or early for a tall boat at the opening; everything moves on them.
    if (this.drawbridges) this.sim.physics.bridges.forEach((b, i) => stepBridge(this.sim.bridgeStates[i]!, this.tick, this.tallBoatAt(b)));
    this.sim.setBridgeTick(this.tick);
    for (const player of this.players.values()) {
      // Normally one input per tick. After a stall, catch up on the backlog a few at a
      // time rather than dropping it (old game issue #470: dropping caused snapbacks).
      // Each input is applied exactly once, whenever it arrives, so the server
      // replays precisely what the client predicted.
      const backlog = player.queue.length;
      player.quiet = backlog === 0 ? (player.quiet ?? 0) + 1 : 0;
      if (player.quiet >= QUIET_STEP_TICKS) {
        this.quietStep(player);
        this.ejections.flush(this.tick);
      }
      // Earned up to the cap; a bank above it (skipped ticks, creditSkippedTicks) is kept until spent.
      const banked = player.credit ?? INPUT_CREDIT_CAP;
      const credit = banked < INPUT_CREDIT_CAP ? Math.min(INPUT_CREDIT_CAP, banked + 1) : banked;
      const count = backlog === 0 ? 0 : Math.min(backlog > 2 ? MAX_INPUTS_PER_TICK : 1, backlog, Math.floor(credit));
      player.credit = credit - count;
      for (let i = 0; i < count; i++) {
        const queued = player.queue.shift()!;
        // Mid-stomp they're held where they stand: nothing moves, nothing is pressed (the client holds itself the same way).
        const input: InputCommand = this.combat.stomping(player.id) ? { seq: queued.seq, moveX: 0, moveZ: 0, yaw: queued.yaw, buttons: 0 } : queued;
        const was = this.sim.players.get(player.id)?.vehicle ?? 0;
        this.sim.applyInput(player.id, input, TICK_DT);
        // A hard head-on crash in that step throws the unbelted out now, before the next input drives on.
        this.ejections.flush(this.tick);
        // Flying a drone: the input is the drone's (the body stood still in applyInput), and nothing else.
        if (this.combat.drones.pilotOf(player.id)) {
          this.combat.droneInput(player.id, input, this.tick);
          player.ack = input.seq;
          continue;
        }
        const after = this.sim.players.get(player.id)?.vehicle ?? 0;
        // On foot, the use key picks up the dog in front of them (or puts down the one they're carrying). Getting into a
        // car with one in their arms lets it go at the door (Dogs.carry).
        // X on foot beside a dog: the head-stomp finisher (in a fall X lights the jet wing; this needs both feet down).
        if (input.buttons & Buttons.Flare && !was && !after) this.combat.stomp(player.id, this.tick);
        const dogUse = (input.buttons & Buttons.Use) !== 0 && !was && !after && (this.dogs.putDown(player.id, this.tick) || this.dogs.pickUp(player.id, this.tick));
        if (input.buttons & Buttons.Use && !dogUse && !this.fortGuns?.use(player.id, this.tick) && !this.towers.use(player.id) && !this.estates.use(player.id, this.tick) && !this.smuggling.use(player.id, this.tick)) {
          this.casino.use(player.id, this.tick);
          this.basketball?.use(player.id, this.tick);
          this.volleyball?.use(player.id, this.tick);
        }
        // On a court, Fire shoots (or hits) the ball, and Reload passes it (basketball) or plays it straight over (volleyball).
        const fire = (input.buttons & Buttons.Fire) !== 0;
        const hooping = !!this.basketball?.isPlaying(player.id);
        if (hooping) {
          this.basketball!.fire(player.id, fire, this.tick);
          this.basketball!.passInput(player.id, (input.buttons & Buttons.Reload) !== 0, this.tick);
        }
        const volleying = !!this.volleyball?.isPlaying(player.id);
        if (volleying) this.volleyball!.input(player.id, fire, (input.buttons & Buttons.Reload) !== 0, input.yaw, input.view ?? 0, this.tick);
        // Head under with breath left, Fire fires the speargun.
        const spearing = this.spearfish.input(player.id, input, fire, this.tick);
        // A rod out where they can fish: Fire casts and reels.
        const fishing = !spearing && this.fishing.input(player.id, fire, input.yaw, this.tick);
        // Nobody fires guns on the gaming floor, with a ball in hand, while swimming or on a ride (both hands are busy;
        // on a board, Fire is the kickflip). Hands on the high-dive's ladder (or arms out off the board) count as busy too.
        const self: PlayerState = this.sim.players.get(player.id) ?? { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0 };
        // Arms full of dog: Fire throws it, and stays a throw until it's let go (not a shot the moment the dog leaves).
        const throwing = this.dogs.fireInput(player.id, fire, input.yaw, input.pitch ?? 0, this.tick);
        // Working one of the fort's guns: the view aims it and Fire fires it.
        const gunning = this.fortGuns?.input(player.id, input, this.tick) ?? false;
        const unarmed = gunning || throwing || spearing || fishing || hooping || volleying || this.casino.isInside(player.id) || inWater(self) || isRiding(self) || isDiving(self);
        this.combat.input(player.id, unarmed ? { ...input, buttons: input.buttons & ~(Buttons.Fire | (hooping || volleying ? Buttons.Reload : 0)) } : input, this.tick);
        // A gun drawn (aimed or fired) inside the bank holds it up.
        if (!unarmed && input.buttons & (Buttons.Aim | Buttons.Fire) && WEAPONS[this.combat.arms.get(player.id)?.weapon ?? -1]?.kind === 'gun') {
          for (const bank of this.banks) bank.holdUp(player.id, this.tick);
          // ...and a shop's till, in Free Roam. Drawn in the gun store, it also shuts the counter to them for a while.
          if (this.mode !== 'zombies') {
            this.clerks.holdUp(player.id, this.tick);
            this.gunStore.threat(player.id, this.tick);
          }
        }
        // Carrying smuggled packages holds the police on until the load is sold or lost.
        if (input.buttons & Buttons.Police && !this.smuggling.holdsPolice(player.id)) this.police.toggle(player.id);
        // Taking a car from its driver (traffic or police) is theft, and they're pulled out.
        const now = this.sim.players.get(player.id)?.vehicle ?? 0;
        // Riding along in someone else's car or boat takes it from nobody.
        if (now && now !== was && !this.sim.players.get(player.id)?.seat) {
          // A carjack already threw the driver out halfway through it (onJackEject).
          if (!this.jackedOut.delete(now)) this.pullOutDriver(now, player.id);
          // A yacht-club boat taken in the dockmaster's sight is theft too.
          this.marina.boarded(player.id, now, this.tick);
        }
        // Stepping off a hired boat at its berth returns the deposit.
        if (was && now !== was) this.marina.leftHelm(player.id, was);
        player.ack = input.seq;
      }
    }
    // A carjack called off after the driver was thrown (the thief shot, the car taken first) leaves nothing to skip.
    for (const id of this.jackedOut) if (![...this.sim.players.values()].some((p) => p.jack === id)) this.jackedOut.delete(id);
    this.fortGuns?.step();
    this.sim.stepUnoccupied(TICK_DT);
    this.ejections.flush(this.tick);
    // Everyone riding along goes where their vehicle went.
    this.sim.carryPassengers();
    // A helicopter on a destroyer's deck rides with her; anyone walking it is put in a rider's place (warship-deck.ts).
    this.sim.carryOnDecks(this.deckPoses);
    this.ejections.step(this.tick);
    this.traffic.step(this.tick);
    this.bailOut();
    this.peds.step(this.tick);
    // Police K9s: a dog with an officer after each suspect at K9_STARS or more (a few in the room at most).
    if (this.k9sOn && this.tick % 30 === 7) this.sendK9s();
    this.dogs.step(this.tick);
    this.shoves();
    this.pursuit.step(this.tick);
    this.patrol.step(this.tick);
    this.helis.step(this.tick);
    // A test server can keep everyone wanted (the helicopter's e2e), seen where they stand, through deaths and respawns.
    if (this.startingHeat) this.keepWanted();
    this.police.step(this.tick);
    this.marine.step(this.tick);
    this.combat.step(this.tick);
    this.economy.step(this.tick);
    this.pickups.step(this.tick);
    this.casino.step(this.tick);
    this.basketball?.step(this.tick);
    this.volleyball?.step(this.tick);
    this.beachClub?.step(this.tick);
    this.luceroCrowd.step(this.tick);
    this.campCrowd.step(this.tick);
    this.march.step(this.tick);
    this.clerks.step(this.tick);
    this.skatePark?.step(this.tick);
    for (const bank of this.banks) bank.step(this.tick);
    this.protest?.step(this.tick);
    this.truck?.step(this.tick);
    this.baggage.step();
    this.market.step(this.tick);
    this.cafe.step(this.tick);
    this.estates.step(this.tick);
    this.skydive.step(this.tick);
    this.stunts.step(this.tick);
    this.races.step(this.tick);
    this.zombies.step(this.tick);
    this.spearfish.step(this.tick);
    this.fishing.step(this.tick);
    this.birds.step(this.tick);
    this.birds.disturb(this.sim.players.values(), this.tick);
    this.props.step(this.tick);
    this.walls.step(this.tick);
    this.bounties.step(this.tick);
    this.gear.step();
    this.drinks.step(this.tick);
    this.fishMarket.step(this.tick);
    this.marina.step(this.tick);
    this.showroom.step(this.tick);
    this.spotCars.step(this.tick);
    this.treasure.step(this.tick);
    this.caveLoot.step(this.tick);
    if (this.smuggleAt && this.tick === this.smuggleAt.tick) this.smuggling.start(this.tick, this.smuggleAt, gladeInland(this.smuggleAt.x, this.smuggleAt.z) > 0);
    this.smuggling.step(this.tick);
    this.breakFallenGlass();
    this.buildingFire.step(this.tick);
    this.rebuilds.step(this.tick);
    this.glass.step(this.tick, this.sim.players.values());
  }

  /** A chunk coming down takes the glass round it with it. */
  private breakFallenGlass(): void {
    const d = this.sim.destruction;
    const { order } = d;
    if (order.length - this.fallenSeen > FALL_GLASS_BATCH) {
      // A big collapse: one pass over the panes near all its pieces.
      const boxes = [];
      for (; this.fallenSeen < order.length; this.fallenSeen++) boxes.push(d.chunk(order[this.fallenSeen]!)!);
      this.glass.breakNearBoxes(boxes, FALL_GLASS_MARGIN);
      return;
    }
    for (; this.fallenSeen < order.length; this.fallenSeen++) {
      const c = d.chunk(order[this.fallenSeen]!)!;
      this.glass.breakNear(c.x, c.y, c.z, Math.max(c.hx, c.hy, c.hz) + FALL_GLASS_MARGIN);
    }
  }

  private keepWanted(): void {
    for (const [id, session] of this.police.sessions) {
      const p = this.sim.players.get(id);
      if (!session.enabled || !p || isDead(p) || session.heat >= this.startingHeat) continue;
      session.heat = this.startingHeat;
      this.police.spot(id, p.x, p.z, this.tick);
    }
  }

  /** Where a car's driver gets out: beside the driver's (left) door, level with the seat. */
  private driverDoor(v: VehicleState): { x: number; z: number; lx: number; lz: number } {
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    // The car's left is (fz, -fx) in this frame (its right is (-fz, fx)).
    const lx = fz;
    const lz = -fx;
    const out = CHEETAH.halfWidth + 0.45;
    return { x: v.x + lx * out + fx * DRIVER_SEAT_FORWARD, z: v.z + lz * out + fz * DRIVER_SEAT_FORWARD, lx, lz };
  }

  /**
   * A player just took car `id`: whoever was at the wheel is dragged out and thrown down beside the
   * driver's door, then gets up to run or to go for the thief.
   */
  private pullOutDriver(id: number, thief: number): void {
    const v = this.sim.vehicles.get(id);
    if (!v) return;
    if (v.occupant || (v.police && (this.pursuit.cruisers.has(id) || this.patrol.boats.has(id)))) this.police.record(thief, 'theft', this.tick);
    // A carjack's haul ends with the driver standing just out of the door, thrown out and back (shared carjack.ts).
    const thrown = this.jackedOut.has(id) ? jackEject(v) : null;
    if (v.slumped) return this.dragOutBody(v, thief, thrown);
    if (v.police && this.patrol.isPatrol(id)) {
      // A patrol boat's crew go over the side and swim for the shore: out of the game.
      this.patrol.takeCrew(id);
      v.occupant = 0;
      v.siren = false;
      return;
    }
    if (v.police) {
      // A cruiser's officers come out fighting: knocked down by the door, then after the thief.
      // A patrol car off the traffic has its officer at the wheel and a partner beside them.
      const look = (v.occupant ?? 0) > POLICE_LOOK ? v.occupant! - 1 - POLICE_LOOK : -1;
      const crew = this.pursuit.cruisers.has(id) ? this.pursuit.takeCrew(id) : look >= 0 ? [look, (look + 1) % POLICE_LOOKS] : [];
      v.occupant = 0;
      v.siren = false;
      const door = this.driverDoor(v);
      crew.forEach((look, i) => {
        // The officer the thief hauled out lands where the haul threw them; a partner scrambles out after.
        if (thrown && i === 0) {
          const officer = this.police.deploy(thief, thrown.x, thrown.z, thrown.yaw, this.tick, look);
          this.police.knockDown(officer, this.tick, thrown.vx, thrown.vz, 45);
          return;
        }
        const officer = this.police.deploy(thief, door.x + door.lx * i * 0.8, door.z + door.lz * i * 0.8, v.yaw, this.tick, look);
        this.police.knockDown(officer, this.tick, door.lx * EJECT_SHOVE, door.lz * EJECT_SHOVE, 45);
      });
      return;
    }
    if (!v.occupant) return;
    const look = v.occupant - 1;
    v.occupant = 0;
    if (thrown) {
      this.peds.eject(thrown.x, thrown.z, thrown.yaw, look, this.tick, { x: thrown.vx, z: thrown.vz }, thief);
      return;
    }
    const door = this.driverDoor(v);
    // Thrown clear of the door, carrying a little of the car's motion.
    const carVx = -Math.sin(v.yaw) * v.speed;
    const carVz = -Math.cos(v.yaw) * v.speed;
    this.peds.eject(door.x, door.z, v.yaw, look, this.tick, { x: door.lx * EJECT_SHOVE + carVx * 0.5, z: door.lz * EJECT_SHOVE + carVz * 0.5 }, thief);
  }

  /**
   * The person at a car's wheel was shot dead through the glass. A cruiser's partner gets out after the shooter (the
   * pursuit stops driving it); a patrol car's too. The car rolls on with nobody at the controls.
   */
  private driverKilled(v: VehicleState, attacker: number): void {
    const look = (v.occupant ?? 0) - 1;
    if (!v.police || look < POLICE_LOOK) return;
    const crew = this.pursuit.isCruiser(v.id) ? this.pursuit.abandon(v.id).slice(1) : [(look - POLICE_LOOK + 1) % POLICE_LOOKS];
    const target = attacker && this.sim.players.has(attacker) ? attacker : 0;
    if (!target) return;
    // Out of the passenger door, the car's right.
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const out = CHEETAH.halfWidth + 0.45;
    crew.forEach((l, i) => this.police.deploy(target, v.x - fz * out + fx * (DRIVER_SEAT_FORWARD + i * 0.8), v.z + fx * out + fz * (DRIVER_SEAT_FORWARD + i * 0.8), v.yaw, this.tick, l));
  }

  /** A dead driver pulled out of their seat: a body on the road by the door. */
  private dragOutBody(v: VehicleState, thief: number, thrown: ReturnType<typeof jackEject> | null = null): void {
    const door = this.driverDoor(v);
    // Hauled out by a carjack: dropped where the haul ends, a dead weight with far less throw in it.
    const at = thrown ? { x: thrown.x, z: thrown.z, yaw: thrown.yaw, vx: thrown.vx * 0.45, vz: thrown.vz * 0.45 } : { x: door.x, z: door.z, yaw: v.yaw, vx: door.lx * 1.5, vz: door.lz * 1.5 };
    const look = (v.occupant ?? 0) - 1;
    v.occupant = 0;
    v.slumped = false;
    v.horn = false;
    v.siren = false;
    if (look < 0) return;
    if (look >= POLICE_LOOK) {
      // A dead cash truck driver stays in the firm's uniform.
      const officer = isGuardLook(look) ? this.police.deployGuard(at.x, at.z, at.yaw, this.tick, officerBody(look)) : this.police.deploy(thief, at.x, at.z, at.yaw, this.tick, officerBody(look));
      this.police.damage(officer, Infinity, this.tick);
      return;
    }
    const ped = this.peds.eject(at.x, at.z, at.yaw, look, this.tick, { x: at.vx, z: at.vz });
    this.peds.damage(ped, Infinity, this.tick);
  }

  /** A tank rolled onto car `v`: a cruiser's crew go with it (they're inside), then combat squashes it flat. */
  private crushCar(v: VehicleState, tank: VehicleState): void {
    if (v.police && !v.wrecked && this.pursuit.cruisers.has(v.id)) this.pursuit.takeCrew(v.id);
    if (this.combat.crush(v, this.tick, tank.driver, tank)) this.sim.syncFlat(v);
  }

  /**
   * The e2e server's scheduled blasts and topple (BLAST_AT, TOPPLE_AT), each once: at its tick of the room's life.
   *
   * In real Miami nothing can be hit while the zone sleeps, so there the time counts from the tick a player's arrival
   * gave the simulation Miami's buildings (`sim.miamiPolyOn`), not from the room's opening: a headless client that
   * joins at a place link (`?at=x,z`) sees the blast `seconds` after it arrives, whenever that is. "In Miami": a blast
   * within MIAMI_ZONE_REACH of its land, a topple of a building that is none of the layout's (a blockout id).
   */
  private scheduled(): void {
    if (!this.sim.miamiPolyOn) this.polyOnAt = -1;
    else if (this.polyOnAt < 0) this.polyOnAt = this.tick;
    const due = (tick: number, miami: boolean): boolean => (miami && this.sim.miamiDestruction ? this.polyOnAt >= 0 && this.tick >= this.polyOnAt + tick : this.tick >= tick);
    for (let i = 0; i < this.blastAt.length; i++) {
      const blast = this.blastAt[i]!;
      if (!due(blast.tick, miamiDistance(blast.x, blast.z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH)) continue;
      this.blastAt.splice(i--, 1);
      this.combat.blast(blast.x, blast.y, blast.z, this.tick);
    }
    const topple = this.toppleAt;
    if (topple && due(topple.tick, !this.sim.layout.buildings.some((b) => b.id === topple.building))) {
      this.toppleAt = null;
      this.knockOutHalfBase(topple.building, topple.dir);
    }
  }

  /**
   * Knocks out the street-floor walls on the `dir` side of a tower's middle (a little past it), so it topples that way
   * (TOPPLE_AT; the same cut tower-floors.test.ts uses). Returns how many chunks fell.
   *
   * `building` may be one of real Miami's polygon buildings (its blockout id, while the zone is awake): it is cut now
   * if it wasn't, and `dir` is along its own frame (0: +u, 1: -u, 2: +v, 3: -v, PolyFrame), the way it then falls; or
   * 4: about 62% of its base band's wall pieces spread evenly all round, so a tower drops straight down a storey
   * (screenshots; the rule shared/poly-destruction.test.ts holds).
   */
  knockOutHalfBase(building: string, dir: 0 | 1 | 2 | 3 | 4): number {
    const d = this.sim.destruction;
    let b = [...d.loadedBuildings()].find((x) => x.id === building);
    if (!b && d.polys) {
      const at = d.polys.ids.indexOf(building);
      if (at >= 0) b = d.ensureBuilding(POLY_INDEX + at);
    }
    if (!b) return 0;
    const f = b.footprint;
    const ids: number[] = [];
    if (dir === 4) {
      if (!b.poly) return 0;
      const { rule } = b.poly;
      const walls: number[] = [];
      for (let i = 0; i < b.count; i++) {
        const c = d.chunk(b.first + i)!;
        if (c.kind === 'wall' && c.storey === 0) walls.push(i);
      }
      const angle = (i: number): number => Math.atan2(rule[i]!.z - f.z, rule[i]!.x - f.x);
      walls.sort((p, q) => angle(p) - angle(q));
      const part = 0.62;
      walls.forEach((i, k) => {
        if (Math.floor((k + 1) * part) > Math.floor(k * part)) ids.push(b.first + i);
      });
      return this.sim.breakChunks(ids).length;
    }
    const [ax, az] = [[1, 0], [-1, 0], [0, 1], [0, -1]][dir]!;
    if (b.poly) {
      // Its base band's wall pieces from that side inward (in its frame) until a little over half their length is gone:
      // that side and the near ends of the two beside it, whatever the outline's shape.
      const { rule, wallLength } = b.poly;
      const along = (i: number): number => rule[i]!.x * ax! + rule[i]!.z * az!;
      const walls: number[] = [];
      let total = 0;
      for (let i = 0; i < b.count; i++) {
        const c = d.chunk(b.first + i)!;
        if (c.kind !== 'wall' || c.storey !== 0) continue;
        walls.push(i);
        total += wallLength[i]!;
      }
      walls.sort((p, q) => along(q) - along(p) || p - q);
      let gone = 0;
      for (const i of walls) {
        if (gone > 0.56 * total) break;
        gone += wallLength[i]!;
        ids.push(b.first + i);
      }
      return this.sim.breakChunks(ids).length;
    }
    const reach = (ax ? f.w : f.d) / 2;
    for (let i = b.first; i < b.first + b.count; i++) {
      const c = d.chunk(i)!;
      if (c.kind === 'wall' && c.storey === 0 && (c.x - f.x) * ax! + (c.z - f.z) * az! > -0.15 * reach) ids.push(c.id);
    }
    return this.sim.breakChunks(ids).length;
  }

  private shoves(): void {
    for (const p of this.sim.players.values()) {
      if (p.vehicle || p.down || isDead(p) || p.mode || isRiding(p)) continue;
      this.peds.shove(p.x, p.y, p.z, p.vx, p.vz, this.tick);
    }
  }

  private bailOut(): void {
    for (const v of this.sim.vehicles.values()) {
      // A dead driver stays where they slumped.
      if (!v.occupant || v.slumped || ((v.health ?? VEHICLE_HEALTH) > 0 && !v.wrecked)) continue;
      const door = this.driverDoor(v);
      const look = v.occupant - 1;
      v.occupant = 0;
      if (v.police && this.patrol.isPatrol(v.id)) {
        // A burning patrol boat's crew jump for it: they're gone.
        this.patrol.takeCrew(v.id);
        continue;
      }
      if (v.police) {
        // Officers bail out of a burning cruiser and carry on on foot.
        const target = this.pursuit.cruisers.get(v.id)?.target ?? 0;
        const crew = this.pursuit.takeCrew(v.id);
        if (target) crew.forEach((l, i) => this.police.deploy(target, door.x + door.lx * i, door.z + door.lz * i, v.yaw, this.tick, l));
        continue;
      }
      this.peds.eject(door.x, door.z, v.yaw + Math.PI / 2, look, this.tick, null);
    }
  }

  /** Destroyed chunks this player hasn't been sent yet (a joiner gets the whole log, in pieces). Marks them sent. */
  takeChunks(id: number): number[] {
    const player = this.players.get(id);
    if (!player) return [];
    const order = this.sim.destruction.order;
    const next = order.slice(player.chunksSent, player.chunksSent + MAX_CHUNKS_PER_SNAPSHOT);
    player.chunksSent += next.length;
    return next;
  }

  /**
   * The player's own magazine counts that changed since the last call (all of them the first time), for the holster
   * cards. Marks them sent. Only called when a snapshot is actually sent to them.
   */
  magsFor(id: number): Mag[] {
    const player = this.players.get(id);
    const ammo = this.combat.arms.get(id)?.ammo;
    if (!player || !ammo) return [];
    const sent = player.magsSent;
    const out: Mag[] = [];
    for (let weapon = 0; weapon < ammo.length; weapon++) {
      const rounds = Math.max(0, Math.min(255, Math.round(ammo[weapon] ?? 0)));
      if (sent[weapon] === rounds) continue;
      sent[weapon] = rounds;
      out.push({ weapon, rounds });
    }
    return out;
  }

  /** Window changes (packed pane and level) this player hasn't been sent yet. */
  /** Traffic drivers thrown out through a windscreen since the last snapshot: the person and their launch, for the clients' ragdolls. */
  takeEjected(): EjectEvent[] {
    if (!this.ejected.length) return this.ejected;
    const out = this.ejected;
    this.ejected = [];
    return out;
  }

  takeGlass(id: number): number[] {
    return this.players.has(id) ? this.glass.take(id) : [];
  }

  snapshotPlayers(): PlayerSnapshot[] {
    return [...this.sim.players.entries()].map(([id, s]) => {
      const arms = this.combat.arms.get(id);
      // Shooting out of a car window: the sidearm is what they hold, and others are told where it points.
      const driveBy = !!arms?.driveBy && !!s.vehicle;
      const weapon = (driveBy ? driveByWeapon(arms!.weapon, arms!.owned) : null) ?? arms?.weapon ?? 0;
      const snap: PlayerSnapshot = { id, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, vehicle: s.vehicle, health: s.health ?? MAX_HEALTH, weapon, ammo: arms?.ammo[weapon] ?? 0, reloading: !!arms?.reloadUntil, down: isDown(s), wanted: this.police.view(id, this.tick), cash: this.economy.cash(id), owned: arms?.owned ?? LOADOUTS[this.combat.armory].owned, ...(arms?.pitch ? { aim: arms.pitch } : {}) };
      if (driveBy) snap.driveBy = arms!.aim;
      if (s.seat) snap.seat = s.seat;
      if (arms?.sights && !s.vehicle && !snap.down && snap.health > 0) snap.sights = true;
      if (s.mode) snap.mode = s.mode;
      if (s.air !== undefined) snap.air = s.air;
      if (s.surfacing) snap.surfacing = true;
      if (s.scuba) snap.scuba = true;
      if (s.tank !== undefined) snap.tank = s.tank;
      if (s.scooter) snap.scooter = true;
      if (s.motor) snap.motor = true;
      if (s.battery !== undefined) snap.battery = s.battery;
      if (s.jetpack) {
        snap.jetpack = true;
        if (s.jetFuel !== undefined) snap.jetFuel = s.jetFuel;
      }
      if (s.jetCut) snap.jetCut = s.jetCut;
      if (s.jetThrust) snap.jetThrust = s.jetThrust;
      if (s.vy && isJetting(s)) snap.vy = s.vy;
      // Thrown through a windscreen (eject.ts): prediction needs the arc's vertical speed or it drops the body at once.
      if (isThrown(s) && s.vy !== undefined) snap.vy = s.vy;
      const drink = this.drinks.view(id, this.tick);
      if (drink.drunk) snap.drunk = drink.drunk;
      if (drink.drinking) snap.drinking = true;
      if (s.move) snap.move = s.move;
      if (s.side !== undefined) snap.side = s.side;
      if (s.push) snap.push = s.push;
      // A wingsuit flight's sink rate rides with it (wingsuit.ts).
      if (isWing(s)) {
        snap.vy = s.vy ?? 0;
        snap.wingPitch = s.wingPitch ?? 0;
        snap.wingBank = s.wingBank ?? 0;
        // The jet wing's turbines and fuel (jet-wing.ts).
        if (isJetWing(s)) {
          snap.wingThrottle = s.wingThrottle ?? 0;
          snap.wingFuel = s.wingFuel ?? 0;
        }
      }
      if (s.ride) {
        snap.ride = s.ride;
        snap.speed = s.speed ?? 0;
        snap.steer = s.steer ?? 0;
        if (s.airborne) snap.airborne = true;
        if (s.vy) snap.vy = s.vy;
        if (s.fakie) snap.fakie = true;
        if (s.grind) snap.grind = s.grind;
        if (s.trick) snap.trick = s.trick;
        if (s.trickTicks) snap.trickTicks = s.trickTicks;
        if (s.takeoff !== undefined) snap.takeoff = s.takeoff;
      }
      if (s.stance) snap.stance = s.stance;
      if (s.stanceTicks) snap.stanceTicks = s.stanceTicks;
      if (s.ledge && onLedge(s)) snap.ledge = s.ledge;
      if (s.jack) {
        snap.jack = s.jack;
        snap.jackTicks = s.jackTicks ?? 0;
      }
      return snap;
    });
  }

  /** The cash bags near a player, for their snapshot. */
  /** The reef treasure a client sees: the caches near them. */
  treasuresFor(id: number): Treasure[] {
    const p = this.sim.players.get(id);
    return p ? [...this.treasure.near(p.x, p.z), ...this.caveLoot.near(id, p.x, p.y + SWIM_DRAFT, p.z, this.tick)].slice(0, MAX_TREASURES_PER_SNAPSHOT) : [];
  }

  dropsFor(id: number): CashDrop[] {
    const p = this.sim.players.get(id);
    return p ? this.economy.near(p.x, p.z) : [];
  }

  /** Pedestrians and police officers: both are people walking the streets on the client. */
  snapshotPeds(): PedSnapshot[] {
    return [...this.peds.snapshot(), ...this.police.snapshot(), ...this.zombies.snapshot()];
  }

  /** Sea life near a player (or near the spawn for a player not yet placed). */
  snapshotMarine(id: number): MarineSnapshot[] {
    const p = this.sim.players.get(id);
    return this.marine.snapshot(p?.x ?? 0, p?.z ?? 0, id);
  }

  /** A boat too tall for the closed deck at a bridge's opening, waiting or passing under. */
  private tallBoatAt(b: Bridge): boolean {
    for (const v of this.sim.vehicles.values()) {
      if (isBoat(v) && !v.wrecked && tallBoatAt(b, v.x, v.z, boatSpec(v).airDraft)) return true;
    }
    return false;
  }

  snapshotVehicles(): VehicleSnapshot[] {
    return [...this.sim.vehicles.values()].map((v) => ({
      id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, speed: v.speed, lateral: v.lateral, spin: v.spin, steer: v.steer,
      pitch: v.pitch, pitchRate: v.pitchRate, roll: v.roll, rollRate: v.rollRate,
      driver: v.driver, shift: v.shift, health: v.health ?? VEHICLE_HEALTH, wrecked: !!v.wrecked, ...(v.crushed ? { crushed: true, crush: v.crush ?? 0 } : {}), occupant: v.occupant ?? 0, police: !!v.police, siren: !!v.siren, horn: !!v.horn, ...(v.wheelspin ? { wheelspin: v.wheelspin } : {}), fuel: fuelOf(v),
      ...(v.model ? { model: v.model } : {}),
      ...(v.dents ? { dents: v.dents } : {}),
      ...(v.flats ? { flats: v.flats } : {}),
      ...(v.vy !== undefined ? { vy: v.vy } : {}),
      ...(v.glass ? { glass: v.glass } : {}),
      ...(v.slumped ? { slumped: true } : {}),
      ...(isTank(v) || isHimars(v) || isDestroyer(v) || isCoastalGun(v) ? { turret: v.turret ?? 0, gun: v.gun ?? 0 } : {}),
      ...(isDestroyer(v) ? { mounts: v.mounts ?? MOUNTS_AT_REST.slice(), magazine: this.combat.magazineWire(v.id) } : {}),
      ...(v.flares !== undefined ? { flares: v.flares } : {}),
      ...(v.bags !== undefined ? { bags: v.bags } : {}),
      ...(v.wrecked && isBoat(v) ? { wreckAge: this.wreckAge(v.id) } : {}),
    }));
  }

  /** Seconds since a wrecked boat went up, by the tick its wreck was logged (0 if it wasn't, a fresh wreck). */
  private wreckAge(id: number): number {
    const at = this.combat.wrecks.get(id);
    return at === undefined ? 0 : Math.max(0, (this.tick - at) * TICK_DT);
  }
}
