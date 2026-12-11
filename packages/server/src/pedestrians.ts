import {
  SearchHeap,
  SegmentGrid,
  PUNCH_WINDUP,
  buildSidewalks,
  onFarIsland,
  onTownLand,
  parkWalks,
  VENDOR,
  CHEETAH,
  carFootprintExit,
  isAircraft,
  isBoat,
  isDead,
  createRng,
  POLICE_LOOK,
  BANK_PED_ID_BASE,
  PED_HEALTH,
  PERSON_RADIUS,
  RUNOVER_SPEED,
  PED_ID_BASE,
  PED_RUN_SPEED,
  PED_WALK_SPEED,
  PANIC_SPEED,
  CHARRED_BODY_TICKS,
  signalAt,
  barred,
  KNOCKDOWN_TICKS,
  TICK_DT,
  type PedSnapshot,
  type Rng,
  type Simulation,
  type Target,
  type WalkNode,
  type BlockLayout,
  type FootprintKind,
} from '@game/shared';

import { slide } from './knockback';
import { panicStep } from './panic';
import { POLICE_LOOKS } from './police';

/** A car's half width, for reaching its door. */
const CAR_HALF_WIDTH = CHEETAH.halfWidth;
/** Past this on either axis from a car's centre, a person is nowhere near its footprint (half its diagonal, and some). */
const CAR_REACH = CHEETAH.halfLength + 1;
/** The most a car's body eases someone out of it in a tick (m): 4.5 m/s, a hurried step. */
const CAR_NUDGE = 0.15;

/**
 * People on the sidewalks at once. They start anywhere on the network, so this grows with it: 16 for the mainland
 * and Harbor Key (130 sidewalk nodes), 22 once Lantern Point added 58 more, which keeps the crowd round the spawn as
 * thick as it was.
 */
export const PED_COUNT = 22;
/** How many bodies the client's cast has; `look` indexes it. */
export const PED_LOOKS = 25;
/** The share of a police-enabled room's walkers who are officers on the beat (about two of 22). */
export const BEAT_SHARE = 0.1;
/** Places people go to and linger at: shopfronts, cafés and the like. */
const ERRAND_KINDS: ReadonlySet<FootprintKind> = new Set(['storefront', 'cafe', 'market', 'bank', 'fuel', 'beachclub', 'casino', 'club', 'hero']);
/** A spot is where a sidewalk edge passes a building's face: no further from the face than this (m). */
const ERRAND_REACH = 9;
/** Calm people out wandering pick an errand at a corner this often; after one they go straight to the next this often. */
const ERRAND_CHANCE = 0.2;
const NEXT_ERRAND_CHANCE = 0.6;
/** An errand is somewhere within this walk (m), so people stay in their neighbourhood. */
const ERRAND_RANGE = 220;
/** How long someone lingers at a shopfront: 8 to 30 s. */
const DWELL_MIN_TICKS = 8 * 30;
const DWELL_SPREAD_TICKS = 22 * 30;

/** Somewhere to stop on an errand: `s` metres along the sidewalk edge `from` to `to`, facing `yaw` (the shopfront). */
export interface ErrandSpot {
  from: number;
  to: number;
  s: number;
  yaw: number;
  building: string;
}

/** Lantern Park's coconut vendor: their body from the street cast, and how long until they're back after being killed (2 min). */
const VENDOR_LOOK = 8;
const VENDOR_RETURN_TICKS = 120 * 30;

/** Seconds a frightened pedestrian keeps running. */
const FLEE_TICKS = 8 * 30;
/** A body lies this long before it's cleared (ragdolls come later). */
const BODY_TICKS = 20 * 30;
/** New people appear only this far from every player. */
const SPAWN_CLEAR = 35;
/**
 * The far islands' own walkers (Isla Larga's town, #914): the city's people all start in the city, so a far island's
 * streets have people of their own, only while a player is near enough to see them. At most ISLE_PEDS (and never
 * more than half the room's walkers, so a room with none has none), on top of the city's count. They appear on the
 * island's sidewalks once a player is within ISLE_NEAR of them (SPAWN_CLEAR from every player, as the city's top-up),
 * and are cleared away once no player is within ISLE_FORGET: with nobody out there, they cost the tick nothing.
 */
export const ISLE_PEDS = 12;
export const ISLE_NEAR = 450;
export const ISLE_FORGET = 650;
/** How many far-island walkers can appear at one check (every 20 ticks): a town filling in over a few seconds. */
const ISLE_SPAWNS_PER_CHECK = 2;
/** A driver pulled from their car lies this long before getting up (1.5 s). */
export const EJECT_DOWN_TICKS = 45;
/** Share of drivers pulled from their car who get up and go for the thief rather than run. */
export const FIGHT_CHANCE = 0.35;
/**
 * Share of thrown-out drivers who don't fight but beg: back on their feet they kneel with their hands up for a few
 * seconds (the cower pose), then run. Rolled from the same draw as FIGHT_CHANCE, so the shares add up.
 */
export const BEG_CHANCE = 0.3;
const BEG_MIN_TICKS = 3 * 30;
const BEG_SPREAD_TICKS = 2 * 30;
/** A fighter gives up after this long (15 s), or once the thief is out of reach. */
const FIGHT_TICKS = 15 * 30;
/** A fighter gives up when the thief is further than this, or drives off faster than PUNCH_ESCAPE_SPEED. */
const FIGHT_GIVE_UP = 18;
const PUNCH_ESCAPE_SPEED = 3;
/** Punch reach (centre to centre), damage and rate. */
export const PUNCH_REACH = 1.1;
export const PUNCH_DAMAGE = 8;
const PUNCH_TICKS = 33;
/** A punch in the air still lands on someone this much further than PUNCH_REACH (they leaned back, not stepped away). */
const PUNCH_FOLLOW = 1.25;
/** Wall probe while chasing someone off the sidewalk: above kerbs, with a little skin. */
const CHASE_PROBE = 0.5;
const CHASE_SKIN = 0.35;
/** Body contact: centres this close (m) touch. Faster than SHOVE_KNOCK_SPEED (m/s, a sprint) the person is knocked down,
 * sliding at SHOVE_CARRY of the runner's velocity, for SHOVE_DOWN_TICKS; from SHOVE_SPOOK_SPEED (a jog) they're startled aside. */
export const SHOVE_REACH = 0.75;
export const SHOVE_KNOCK_SPEED = 5;
export const SHOVE_SPOOK_SPEED = 2.5;
export const SHOVE_CARRY = 0.7;
export const SHOVE_DOWN_TICKS = Math.round(1.8 * 30);
/** Gunfire within this distance of someone scares them. */
export const GUNFIRE_SCARE = 26;
/** Someone this close to the danger when it starts may drop and cower instead of running, for a few seconds. */
const COWER_RANGE = 9;
export const COWER_CHANCE = 0.4;
const COWER_MIN_TICKS = 75;
const COWER_SPREAD_TICKS = 90;
/** A witness this close with a clear view of a shooter phones the police, taking this long to get through. */
export const WITNESS_RANGE = 32;
export const CALL_TICKS = 6 * 30;
/** After a call about a shooter, nobody else calls about them for this long. */
const CALL_COOLDOWN_TICKS = 20 * 30;
/** Eye height for a witness's view of the shooter's chest. */
const WITNESS_EYE = 1.6;
/** Chance a calm walker stops at a sidewalk corner to idle (look around, wait for someone) rather than walking on. */
export const LOITER_CHANCE = 0.3;
/** How long they stand there: between these many ticks (4 s to 14 s). */
export const LOITER_MIN_TICKS = 4 * 30;
export const LOITER_SPREAD_TICKS = 10 * 30;
/** Whether this person cowers rather than runs when danger is close: COWER_CHANCE of people, fixed per person. */
const freezes = (id: number): boolean => (Math.imul(id ^ 0x5bd1e995, 0x9e3779b1) >>> 0) / 4294967296 < COWER_CHANCE;
const SHOOTER_CHEST = 1.2;

interface Ped {
  id: number;
  x: number;
  /** Always 0 (people stand on the street); lets a Ped serve as a hit Target directly. */
  /** Height of the floor they stand on: 0 on the street, a venue's floor for a posted cast member. */
  y: number;
  z: number;
  yaw: number;
  from: number;
  to: number;
  /** Metres along the current edge. */
  s: number;
  speed: number;
  health: number;
  look: number;
  /** Sideways offset from the centre line so people don't walk single file. */
  lane: number;
  /** Tick fleeing ends, 0 when calm. */
  fleeUntil: number;
  fleeX: number;
  fleeZ: number;
  diedAt: number;
  /** Tick the person gets up, 0 when standing. */
  downUntil: number;
  /** Knockback velocity while down. */
  kvx: number;
  kvz: number;
  /** Ticks still in the air after a throw through a windscreen (knockback.ts): sliding without friction, over the cars. */
  fly?: number | undefined;
  /** The injury a thrown person takes when they come down (fly reaches 0), through onLand. */
  landHurt?: number | undefined;
  /** Where a slide left them off their path; place() adds it and it fades once they're up. */
  ox: number;
  oz: number;
  /** A shopkeeper or the like: stands at their post, never walks or flees. */
  posted?: boolean | undefined;
  /** Tick a pending shove lands (a driver pulled out falls a moment after appearing at the door), 0 for none. */
  knockAt: number;
  /** The player this person is fighting (off the sidewalk graph while they are), 0 for nobody. */
  fight: number;
  fightUntil: number;
  nextPunch: number;
  /** The tick a punch in the air lands, or 0. */
  punchAt: number;
  /** A thrown-out driver who begs rather than fights or runs: kneels once up (see BEG_CHANCE). */
  begs?: boolean | undefined;
  /** Tick cowering (crouched, hands over head) ends, 0 when not. They run once it does. */
  cowerUntil?: number | undefined;
  /** Tick a stop on the sidewalk ends, unset or 0 when walking. The client shows the idle clip since they don't move. */
  pauseUntil?: number | undefined;
  /** A shooter this person saw and is phoning the police about, and the tick the call gets through. */
  calling?: { shooter: number; at: number } | undefined;
  /** The errand they're on (an index into `spots`), the corners still to pass on the way, and the tick lingering there ends. */
  errand?: number | undefined;
  route?: number[] | undefined;
  dwellUntil?: number | undefined;
  /**
   * At the Beach Club's party (server/beach-club.ts moves them): posted, but frightened like anyone, and shoved and
   * knocked about like a walker. `act` is what they're doing (PartyAct), `fixedY` the height they're at (a swimmer
   * floats, the seated sit), `stance` 1 for a seated one (0 standing) (a crouch's height to gunfire).
   */
  party?: boolean | undefined;
  act?: number | undefined;
  fixedY?: number | undefined;
  /** A posted person's ground height at their post, found once (the ground is costly to ask on some islands, and they don't move). */
  restY?: number | undefined;
  stance?: number | undefined;
  /** On fire and running about blindly (panic.ts), off the sidewalk graph and deaf to everything else. */
  panic?: boolean | undefined;
  /** Burnt to death: the body lies this long instead of BODY_TICKS. */
  bodyTicks?: number | undefined;
  /** One of a far island's own walkers (ISLE_PEDS): cleared away once no player is near, outside the city's count. */
  isle?: boolean | undefined;
}

/**
 * The fields a person only gets later (posted, an errand, a call to the police...), present from the start so every
 * person has the same shape: added one by one as each needed them, the hot loops ended up reading many shapes.
 */
/** What a dog on a leash needs to know about the person walking it (Pedestrians.walker). */
export interface DogOwner {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** How fast they're going (0 standing about). */
  speed: number;
  alive: boolean;
  down: boolean;
  fleeing: boolean;
  cowering: boolean;
  /** Where the danger they're running from was. */
  fleeX: number;
  fleeZ: number;
}

const PED_LATER = { posted: undefined, begs: undefined, cowerUntil: undefined, pauseUntil: undefined, calling: undefined, errand: undefined, route: undefined, dwellUntil: undefined, party: undefined, act: undefined, fixedY: undefined, restY: undefined, stance: undefined, panic: undefined, bodyTicks: undefined, fly: undefined, landHurt: undefined, isle: undefined } as const;

/**
 * Server-side pedestrians: people walking the sidewalk graph, waiting at crosswalks for the traffic
 * they cross to get a red light, and running from gunfire and explosions. They can be shot and run
 * over. Positions are kinematic along the graph (no physics), so the cost is a few multiplies per
 * person per tick.
 */
export class Pedestrians {
  readonly nodes: WalkNode[];
  /** The nodes people start at: the city's, not the far islands'. */
  private readonly homes: number[];
  readonly peds = new Map<number, Ped>();
  private rng: Rng;
  private nextId: number;
  /** Person ids this instance gives out: [idBase, idEnd). */
  private readonly idBase: number;
  private readonly idEnd: number;
  /** Every sidewalk edge (a -> b, in node then edge order) by cell, for attach. */
  private edgeGrid!: SegmentGrid;
  private edgeFrom!: Int32Array;
  private edgeAt!: Int32Array;
  /** plan()'s search arrays, kept between errands (shortestWalks resets what it touched). */
  private readonly walks: WalkScratch;
  /** The living, rebuilt once per step: traffic and combat read it every tick, so it isn't allocated per caller. */
  private alive: Ped[] = [];
  /** People at fixed posts, who don't count towards `count`. */
  private posts = 0;
  /** Shooter id to the tick someone last phoned (or started phoning) about them. */
  private reported = new Map<number, number>();
  /** A witness got through to the police about `shooter`, who was last seen at (x, z). */
  onCall?: (shooter: number, x: number, z: number, tick: number) => void;
  /** Whether someone is on fire (Combat): they run about blindly until it kills them or goes out. */
  burning?: (id: number) => boolean;

  /** Shopfronts and the like on the sidewalk graph, where people go on errands and linger. */
  readonly spots: ErrandSpot[];
  /** Whether the layout has Lantern Park, whose coconut cart has a vendor (back on duty a while after being killed). */
  private readonly hasPark: boolean;
  private vendor = { id: 0, returnAt: 0 };
  /** Its own stream, so a room with officers on the beat walks everyone else exactly as one without. */
  private readonly beatRng: Rng;
  /** The far islands' sidewalk nodes (ISLE_PEDS start there), and the box round them, for a cheap "anyone near?". */
  private readonly isles: number[];
  /** isleStep's pick list, kept between checks. */
  private readonly isleNear: number[] = [];
  private readonly isleBox = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
  /** The far islands' walkers at most (ISLE_PEDS, or fewer in a room with few walkers), and how many are out now. */
  readonly isleMax: number;
  private isleLive = 0;
  /** Their own picks, so the city's people start exactly where they would without them. */
  private readonly isleRng: Rng;
  /**
   * Sidewalk edges a collapse mound or toppled tower's debris field lies across (from * nodes + to, both ways), worked
   * out again only when the mounds change (physics.moundsVersion): walkers take another way round.
   */
  private readonly buried = new Set<number>();
  private moundsSeen = 0;

  constructor(
    private sim: Simulation,
    seed = 7,
    readonly count = PED_COUNT,
    /** The share of walkers who are on the beat: officers in uniform walking the sidewalks, who are people like anyone (they only come after a player through Police). */
    private readonly beat = 0,
    /** Another sidewalk graph than the layout's, and the person ids to give out (a Miami zone's own instance). */
    net: PedNet = {},
  ) {
    this.nodes = net.nodes ?? buildSidewalks(sim.layout);
    [this.idBase, this.idEnd] = net.ids ?? [PED_ID_BASE, BANK_PED_ID_BASE];
    this.nextId = this.idBase;
    // People start in the city, not on the far islands' sidewalks (Isla Larga, 4.5 km out).
    this.homes = this.nodes.flatMap((n, i) => (onFarIsland(sim.layout, n.x, n.z) ? [] : [i]));
    // ...which have walkers of their own, round players out there (isleStep).
    this.isles = this.nodes.flatMap((n, i) => (n.edges.length && onFarIsland(sim.layout, n.x, n.z) ? [i] : []));
    for (const i of this.isles) {
      const n = this.nodes[i]!;
      this.isleBox.west = Math.min(this.isleBox.west, n.x);
      this.isleBox.east = Math.max(this.isleBox.east, n.x);
      this.isleBox.north = Math.min(this.isleBox.north, n.z);
      this.isleBox.south = Math.max(this.isleBox.south, n.z);
    }
    this.isleMax = this.isles.length ? Math.min(ISLE_PEDS, Math.ceil(count / 2)) : 0;
    this.isleRng = createRng(seed ^ 0x15_1a_0b);
    this.spots = errandSpots(sim.layout, this.nodes);
    // Lantern Park's walks join the graph (where the layout has the park), with places to stop along them.
    const park = parkWalks(this.nodes);
    for (const s of park) this.spots.push({ from: s.from, to: s.to, s: s.s, yaw: s.yaw, building: `lantern-park-${s.name}` });
    this.hasPark = park.length > 0;
    this.indexEdges();
    this.walks = { d: new Float64Array(this.nodes.length).fill(Infinity), prev: new Int32Array(this.nodes.length).fill(-1), touched: [], heap: new SearchHeap() };
    this.rng = createRng(seed);
    this.beatRng = createRng(seed + 41);
  }

  populate(): void {
    if (this.hasPark && !this.vendor.id) this.vendor.id = this.post(VENDOR.x, VENDOR.z, VENDOR.yaw, VENDOR_LOOK);
    for (let tries = 0; this.peds.size - this.posts < this.count && tries < this.count * 20; tries++) this.spawn(this.homes[this.rng.int(0, this.homes.length)]!, false);
  }

  /**
   * Puts a person on node `at`, heading to a random neighbour. Returns the id, or 0 when a player is too close (unless
   * `force`). `isle` makes them one of a far island's own walkers, picked from that stream (isleStep).
   */
  spawn(at: number, force: boolean, isle = false): number {
    const node = this.nodes[at];
    if (!node || !node.edges.length) return 0;
    if (this.buried.size && node.edges.every((e) => this.blocked(at, e.to))) return 0;
    if (!force) for (const p of this.sim.players.values()) if (Math.hypot(p.x - node.x, p.z - node.z) < SPAWN_CLEAR) return 0;
    const id = this.nextId++;
    if (this.nextId >= this.idEnd) this.nextId = this.idBase;
    const rng = isle ? this.isleRng : this.rng;
    const open = this.buried.size ? node.edges.filter((e) => !this.blocked(at, e.to)) : node.edges;
    const to = open[rng.int(0, open.length)]!.to;
    const ped: Ped = {
      id, x: node.x, y: 0, z: node.z, yaw: 0, from: at, to, s: force ? 0 : rng.next() * this.edgeLength(at, to) * 0.8,
      speed: PED_WALK_SPEED * (0.85 + rng.next() * 0.3), health: PED_HEALTH, look: rng.int(0, PED_LOOKS),
      lane: (rng.next() - 0.5) * 1.4, fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0,
      knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0, ...PED_LATER,
    };
    if (isle) ped.isle = true;
    const beatRng = isle ? this.isleRng : this.beatRng;
    if (this.beat && !force && beatRng.next() < this.beat) ped.look = POLICE_LOOK + beatRng.int(0, POLICE_LOOKS);
    this.peds.set(id, ped);
    this.place(ped);
    this.alive.push(ped);
    return id;
  }

  /**
   * Puts someone at a fixed post (a shopkeeper): they stand there facing `yaw`, can be shot and run over like
   * anyone, and don't count towards the walkers. Returns their id.
   */
  post(x: number, z: number, yaw: number, look: number, y = 0, fixedId = 0): number {
    const id = fixedId || this.nextId++;
    if (!fixedId && this.nextId >= this.idEnd) this.nextId = this.idBase;
    const ped: Ped = { id, x, y, z, yaw, from: 0, to: 0, s: 0, speed: 0, health: PED_HEALTH, look, lane: 0, fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0, knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0, ...PED_LATER, posted: true };
    this.peds.set(id, ped);
    this.alive.push(ped);
    this.posts++;
    return id;
  }

  /** A partier at the Beach Club: posted like the staff, but they take fright and run (BeachClub moves them). Returns their id. */
  postPartier(x: number, z: number, yaw: number, look: number, y: number): number {
    const id = this.post(x, z, yaw, look, y);
    const p = this.peds.get(id)!;
    p.party = true;
    p.fixedY = y;
    return id;
  }

  /**
   * Moves a partier: where they are, facing, how fast they're going (for the walk or run the client draws), what
   * they're doing there and at what height. Ignored while they're down, cowering or dead.
   */
  stage(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number, stance = 0): void {
    const p = this.peds.get(id);
    if (!p?.party || p.health <= 0 || p.downUntil || p.knockAt || p.cowerUntil) return;
    p.x = x;
    p.z = z;
    p.yaw = yaw;
    p.speed = speed;
    p.act = act;
    p.fixedY = y;
    // Assigned, never deleted, so every ped keeps one shape for the engine.
    p.stance = stance;
  }

  /** Where a partier is, and whether they can be moved (not down, cowering or dead), or null when there's nobody living by that id. */
  partierAt(id: number): { x: number; z: number; free: boolean } | null {
    const p = this.peds.get(id);
    if (!p || p.health <= 0) return null;
    // One answer object reused (read at once by the caller), as this is asked for every partier every tick.
    const at = this.partierScratch;
    at.x = p.x;
    at.z = p.z;
    at.free = !p.downUntil && !p.knockAt && !p.cowerUntil && !p.panic;
    return at;
  }
  private readonly partierScratch = { x: 0, z: 0, free: true };

  /** A partier's fright: the tick it ends and where the danger was, or null when they're calm (or aren't a partier). */
  fright(id: number, tick: number): { until: number; x: number; z: number } | null {
    const p = this.peds.get(id);
    if (!p?.party || p.health <= 0 || p.fleeUntil <= tick) return null;
    return { until: p.fleeUntil, x: p.fleeX, z: p.fleeZ };
  }

  /** Makes a frightened partier crouch where they are for `ticks` (Club Lucero's people hit the floor rather than run). */
  hunker(id: number, tick: number, ticks: number): void {
    const p = this.peds.get(id);
    if (!p?.party || p.health <= 0 || p.downUntil || p.knockAt || p.cowerUntil) return;
    p.cowerUntil = tick + ticks;
    p.speed = 0;
  }

  /** Share of thrown-out drivers who fight (FIGHT_CHANCE; tests pin it to 0 or 1). */
  fightChance = FIGHT_CHANCE;
  /** Share who beg (BEG_CHANCE; tests pin it). */
  begChance = BEG_CHANCE;
  /** Called when a fighter lands a punch on a player: the room turns it into damage. */
  onPunch?: (ped: number, player: number, tick: number) => void;
  /** Called when a fighter throws a punch (PUNCH_WINDUP ticks before it lands or misses), for the swing on clients. */
  onSwing?: (ped: number, player: number, tick: number) => void;

  /**
   * A driver leaving their car at (x, z), facing `yaw`, with the street-cast body `look`. Thrown out
   * (`shove` set, m/s), they appear standing at the door and are knocked down a tick later (so every
   * client sees the fall), lie for EJECT_DOWN_TICKS, then either run or, with FIGHT_CHANCE, go for
   * `attacker`. Not thrown (a burning car), they just run. They count against the pedestrian total
   * like anyone else on the street. Returns the new person's id.
   */
  eject(x: number, z: number, yaw: number, look: number, tick: number, shove: { x: number; z: number } | null, attacker = 0): number {
    const id = this.nextId++;
    if (this.nextId >= this.idEnd) this.nextId = this.idBase;
    const ped: Ped = {
      id, x, y: 0, z, yaw, from: 0, to: 0, s: 0, speed: 0, health: PED_HEALTH, look: look % PED_LOOKS, lane: 0,
      fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0,
      knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0, ...PED_LATER,
    };
    this.attach(ped);
    this.peds.set(id, ped);
    this.alive.push(ped);
    if (shove) {
      ped.knockAt = tick + 1;
      ped.kvx = shove.x;
      ped.kvz = shove.z;
      if (attacker) {
        const roll = this.rng.next();
        if (roll < this.fightChance) ped.fight = attacker;
        else if (roll < this.fightChance + this.begChance) ped.begs = true;
      }
    } else {
      this.scare(ped, x, z, tick, false);
    }
    return id;
  }

  /**
   * A traffic driver thrown out through the windscreen (ejections.ts): a person at the start of the throw, down at once
   * and carried at (vx, vz) without friction for `airTicks` (the arc the clients' ragdolls fly), then sliding to a stop.
   * They lie a while longer than a carjack's throw, then run. Returns the new person's id.
   */
  throwOut(x: number, z: number, yaw: number, look: number, tick: number, vx: number, vz: number, airTicks: number, damage: number): number {
    const id = this.eject(x, z, yaw, look, tick, { x: vx, z: vz });
    const p = this.peds.get(id)!;
    p.knockAt = 0;
    p.fight = 0;
    p.begs = undefined;
    this.knockDown(id, tick, vx, vz, airTicks + EJECT_DOWN_TICKS * 2);
    p.fly = airTicks;
    p.landHurt = damage;
    return id;
  }

  /** A thrown person coming down: the room hurts them (so a death counts like any other). */
  onLand?: (id: number, damage: number, tick: number) => void;

  /** Whether person `id` is in the air after a throw through a windscreen: over the cars, not under their wheels. */
  flying(id: number): boolean {
    return !!this.peds.get(id)?.fly;
  }

  /** The person fighting, or 0. For tests and the snapshot. */
  fighting(id: number): number {
    return this.peds.get(id)?.fight ?? 0;
  }

  /** Builds attach's index of every sidewalk edge (after the park's walks join the graph). */
  private indexEdges(): void {
    const from: number[] = [];
    const at: number[] = [];
    this.nodes.forEach((n, a) => n.edges.forEach((_, i) => { from.push(a); at.push(i); }));
    this.edgeFrom = Int32Array.from(from);
    this.edgeAt = Int32Array.from(at);
    this.edgeGrid = new SegmentGrid(from.length, (k, o) => {
      const a = this.nodes[from[k]!]!;
      const b = this.nodes[a.edges[at[k]!]!.to]!;
      o[0] = a.x; o[1] = a.z; o[2] = b.x; o[3] = b.z;
    });
  }

  /** Lets everyone this instance put on the street go (a Miami zone's instance when the zone sleeps). */
  dispose(): void {
    this.peds.clear();
    this.alive.length = 0;
    this.reported.clear();
    this.buried.clear();
    this.isleLive = 0;
  }

  /**
   * Puts someone standing off the graph back on it: on the nearest sidewalk edge, with the gap kept
   * as the path offset (ox, oz), which fades as they walk on, so they cross back to the kerb.
   */
  private attach(p: Ped): void {
    // The nearest edge by cell; ties to the first in node then edge order, as the scan of every edge this replaced.
    const k = this.edgeGrid.nearest(p.x, p.z, (k) => {
      const a = this.edgeFrom[k]!;
      const b = this.nodes[a]!.edges[this.edgeAt[k]!]!.to;
      // Not back onto a sidewalk rubble lies across.
      return this.blocked(a, b) ? Infinity : edgeGap(this.nodes[a]!, this.nodes[b]!, p.x, p.z).d;
    });
    if (k >= 0) {
      const a = this.edgeFrom[k]!;
      const to = this.nodes[a]!.edges[this.edgeAt[k]!]!.to;
      p.from = a;
      p.to = to;
      p.s = edgeGap(this.nodes[a]!, this.nodes[to]!, p.x, p.z).s;
    }
    const x = p.x;
    const z = p.z;
    const yaw = p.yaw;
    p.ox = p.oz = 0;
    this.place(p);
    p.ox = x - p.x;
    p.oz = z - p.z;
    p.x = x;
    p.z = z;
    p.yaw = yaw;
  }

  /** One tick of a fight: chase the thief, punch in reach, and give up (back to the sidewalk, running) when they get away. */
  private brawl(p: Ped, tick: number): void {
    const target = this.sim.players.get(p.fight);
    const car = target?.vehicle ? this.sim.vehicles.get(target.vehicle) : undefined;
    const tx = car ? car.x : target?.x ?? 0;
    const tz = car ? car.z : target?.z ?? 0;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    const gone = !target || isDead(target) || dist > FIGHT_GIVE_UP || (car && Math.abs(car.speed) > PUNCH_ESCAPE_SPEED) || tick >= p.fightUntil;
    if (gone) {
      p.fight = 0;
      p.punchAt = 0;
      this.attach(p);
      this.scare(p, tx, tz, tick, false);
      return;
    }
    p.yaw = Math.atan2(-dx, -dz);
    // At a car, reach the door (beside it), not its middle.
    const reach = car ? CAR_HALF_WIDTH + PUNCH_REACH * 0.6 : PUNCH_REACH;
    // A punch thrown earlier lands now, if they're still there.
    if (p.punchAt && tick >= p.punchAt) {
      p.punchAt = 0;
      if (dist <= reach * PUNCH_FOLLOW) this.onPunch?.(p.id, p.fight, tick);
    }
    if (p.punchAt) {
      p.speed = 0;
      return;
    }
    if (dist > reach) {
      p.speed = PED_RUN_SPEED;
      const step = Math.min(dist - reach * 0.9, p.speed * TICK_DT);
      const hit = this.sim.physics.raycast(p.x, CHASE_PROBE, p.z, dx / dist, 0, dz / dist, step + CHASE_SKIN);
      const allowed = hit ? Math.max(0, hit.t - CHASE_SKIN) : step;
      p.x += (dx / dist) * allowed;
      p.z += (dz / dist) * allowed;
      return;
    }
    p.speed = 0;
    if (tick >= p.nextPunch) {
      p.nextPunch = tick + PUNCH_TICKS;
      p.punchAt = tick + PUNCH_WINDUP;
      this.onSwing?.(p.id, p.fight, tick);
    }
  }

  private edgeLength(a: number, b: number): number {
    const na = this.nodes[a]!;
    const nb = this.nodes[b]!;
    return Math.hypot(nb.x - na.x, nb.z - na.z);
  }

  /** Whether the next half metre of a walker's edge takes them past a bridge's lowered gates, or off a raised leaf. */
  private gated(p: Ped): boolean {
    const a = this.nodes[p.from]!;
    const b = this.nodes[p.to]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const sim = this.sim;
    return barred(sim.physics.bridges, sim.bridgeStates, sim.physics.bridgeAngles, p.x, p.z, p.x + ((b.x - a.x) / len) * 0.6, p.z + ((b.z - a.z) / len) * 0.6);
  }

  private place(p: Ped): void {
    const a = this.nodes[p.from]!;
    const b = this.nodes[p.to]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const t = Math.min(1, p.s / len);
    // The driver's-right convention: (-dz, dx) is to the walker's right.
    p.x = a.x + (b.x - a.x) * t - dz * p.lane + p.ox;
    p.z = a.z + (b.z - a.z) * t + dx * p.lane + p.oz;
    p.yaw = Math.atan2(-dx, -dz);
  }

  /**
   * One tick of someone on fire: they drop whatever they were doing (an errand, a call, cowering, the party) and run
   * about blindly, screaming (the client), until the fire kills them or goes out.
   */
  private panic(p: Ped, tick: number): void {
    if (!p.panic) {
      p.panic = true;
      p.cowerUntil = p.pauseUntil = 0;
      p.calling = p.errand = p.route = p.dwellUntil = undefined;
      p.act = p.stance = 0;
    }
    p.speed = PANIC_SPEED * (0.85 + (p.id % 7) * 0.05);
    panicStep(this.sim, p, p.id, tick, p.speed, p.fixedY !== undefined);
  }

  /** The fire went out with them still alive: back to their path from wherever they ran to (the offset fades as they walk). */
  private calmDown(p: Ped): void {
    p.panic = false;
    const x = p.x;
    const z = p.z;
    p.ox = p.oz = 0;
    this.place(p);
    p.ox = x - p.x;
    p.oz = z - p.z;
    p.x = x;
    p.z = z;
  }

  /** Someone burnt to death: their charred body lies longer (CHARRED_BODY_TICKS). */
  char(id: number): void {
    const p = this.peds.get(id);
    if (p) p.bodyTicks = CHARRED_BODY_TICKS;
  }

  /** Living people as hit targets (live objects, not copies: read them, don't keep them). Someone killed this tick stays listed until the next step; damage ignores the dead. */
  /** Everyone lying on the ground (dead, or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const p of this.peds.values()) if ((p.health <= 0 || p.downUntil) && !p.fly) out.push(p);
  }

  targets(): readonly Target[] {
    return this.alive;
  }

  isPed(id: number): boolean {
    return this.peds.has(id);
  }

  /** Moves a posted person who plays a part (a court regular): where they stand, which way they face and (in a jump) how high. */
  steer(id: number, x: number, z: number, yaw: number, y?: number): void {
    const p = this.peds.get(id);
    if (!p?.posted || p.party || p.health <= 0 || p.downUntil || p.knockAt || p.fight) return;
    if (p.x !== x || p.z !== z) p.restY = undefined;
    p.x = x;
    p.z = z;
    p.yaw = yaw;
    if (y !== undefined) p.y = y;
  }

  isAlive(id: number): boolean {
    return (this.peds.get(id)?.health ?? 0) > 0;
  }

  /** Returns true when it killed them. */
  damage(id: number, amount: number, tick: number): boolean {
    const p = this.peds.get(id);
    if (!p || p.health <= 0) return false;
    p.health = Math.max(0, p.health - amount);
    if (p.health === 0) {
      p.diedAt = tick;
      p.downUntil = 0;
      // A witness silenced before they got through: someone else may still call.
      if (p.calling) this.reported.delete(p.calling.shooter);
      p.calling = undefined;
      return true;
    }
    p.cowerUntil = 0;
    this.scare(p, p.x, p.z, tick, false);
    return false;
  }

  /**
   * Takes a living person off the street for good (bitten by one of the infected, who rises in their place with their
   * id): where they stood and the body they wore, or null if there's nobody living by that id. Walkers are topped up as usual.
   */
  take(id: number): { x: number; y: number; z: number; yaw: number; look: number } | null {
    const p = this.peds.get(id);
    if (!p || p.health <= 0) return null;
    this.peds.delete(id);
    if (p.posted) this.posts--;
    const i = this.alive.indexOf(p);
    if (i >= 0) this.alive.splice(i, 1);
    if (p.calling) this.reported.delete(p.calling.shooter);
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, look: p.look };
  }

  /** Knocks a living person to the ground for `ticks` (hit again, it restarts), sliding at (vx, vz) until friction stops them. They run when they get up. */
  knockDown(id: number, tick: number, vx = 0, vz = 0, ticks = KNOCKDOWN_TICKS): void {
    const p = this.peds.get(id);
    if (!p || p.health <= 0) return;
    p.downUntil = tick + ticks;
    p.speed = 0;
    p.cowerUntil = 0;
    p.calling = undefined;
    p.kvx = vx;
    p.kvz = vz;
  }

  /**
   * Someone on foot at (x, y, z) moving at (vx, vz) runs into people in their way. At a sprint (SHOVE_KNOCK_SPEED) a
   * person they meet is knocked flying the way they were going; at a run they're startled out of the way. Returns how
   * many were knocked down. People at a post (shopkeepers, the bar staff) and anyone already down are left alone.
   */
  shove(x: number, y: number, z: number, vx: number, vz: number, tick: number): number {
    const speed = Math.hypot(vx, vz);
    if (speed < SHOVE_SPOOK_SPEED) return 0;
    let knocked = 0;
    for (const p of this.alive) {
      if ((p.posted && !p.party) || p.downUntil || p.knockAt || Math.abs(p.y - y) > 1) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      // Out of reach on either axis is out of reach (the cheap test first: most people are nowhere near).
      if (dx > SHOVE_REACH || dx < -SHOVE_REACH || dz > SHOVE_REACH || dz < -SHOVE_REACH) continue;
      const d = Math.hypot(dx, dz);
      // In reach, and ahead of the runner rather than beside or behind them.
      if (d > SHOVE_REACH || dx * vx + dz * vz < 0) continue;
      if (speed >= SHOVE_KNOCK_SPEED) {
        this.knockDown(p.id, tick, vx * SHOVE_CARRY, vz * SHOVE_CARRY, SHOVE_DOWN_TICKS);
        knocked++;
      } else this.scare(p, x, z, tick, false);
    }
    return knocked;
  }

  /** Everyone within `radius` of (x, z) runs away from it. */
  alarm(x: number, z: number, radius: number, tick: number): void {
    for (const p of this.peds.values()) if (p.health > 0 && Math.hypot(p.x - x, p.z - z) < radius) this.scare(p, x, z, tick);
  }

  /**
   * A player fired from (x, z): the nearest person with a clear view of them, within WITNESS_RANGE, starts phoning
   * the police (onCall once CALL_TICKS pass, unless they are killed or knocked down first). One call per shooter at
   * a time, and none for CALL_COOLDOWN_TICKS after one.
   */
  witness(shooter: number, x: number, z: number, tick: number): void {
    const last = this.reported.get(shooter);
    if (last !== undefined && tick - last < CALL_COOLDOWN_TICKS) return;
    let best: Ped | null = null;
    let bd = WITNESS_RANGE;
    for (const p of this.alive) {
      if ((p.posted && !p.party) || p.fight || p.calling || p.downUntil || p.knockAt) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= bd || d < 1) continue;
      const dx = x - p.x;
      const dy = SHOOTER_CHEST - WITNESS_EYE;
      const dz = z - p.z;
      const len = Math.hypot(dx, dy, dz);
      if (this.sim.physics.raycast(p.x, WITNESS_EYE, p.z, dx / len, dy / len, dz / len, len - 0.5)) continue;
      best = p;
      bd = d;
    }
    if (!best) return;
    best.calling = { shooter, at: tick + CALL_TICKS };
    this.reported.set(shooter, tick);
  }

  /** Who is on the phone to the police (for tests and the client's debug view). */
  callers(): number[] {
    return [...this.peds.values()].filter((p) => p.calling && p.health > 0).map((p) => p.id);
  }

  private scare(p: Ped, x: number, z: number, tick: number, mayCower = true): void {
    if (p.posted && !p.party) return;
    if (p.cowerUntil && p.cowerUntil > tick) return;
    if (p.party) {
      // A partier stops what they're doing; BeachClub runs them off the deck (fright()). Some drop where they are first.
      p.act = 0;
      p.stance = 0;
      if (mayCower && p.fleeUntil <= tick && Math.hypot(p.x - x, p.z - z) < COWER_RANGE && freezes(p.id)) {
        p.cowerUntil = tick + COWER_MIN_TICKS + this.rng.int(0, COWER_SPREAD_TICKS);
        p.speed = 0;
      }
      p.fleeUntil = Math.max(p.fleeUntil, (p.cowerUntil ?? 0) + FLEE_TICKS, tick + FLEE_TICKS);
      p.fleeX = x;
      p.fleeZ = z;
      return;
    }
    p.pauseUntil = 0;
    const calm = p.fleeUntil <= tick;
    // Some people are the kind who freeze (a fixed share, by who they are), the rest run.
    if (mayCower && calm && Math.hypot(p.x - x, p.z - z) < COWER_RANGE && freezes(p.id)) {
      p.cowerUntil = tick + COWER_MIN_TICKS + this.rng.int(0, COWER_SPREAD_TICKS);
      p.fleeUntil = p.cowerUntil + FLEE_TICKS;
      p.fleeX = x;
      p.fleeZ = z;
      p.speed = 0;
      return;
    }
    p.fleeUntil = tick + FLEE_TICKS;
    p.fleeX = x;
    p.fleeZ = z;
    p.speed = PED_RUN_SPEED * (0.9 + this.rng.next() * 0.2);
    // Turn round at once if the danger is ahead.
    const b = this.nodes[p.to]!;
    if (calm && Math.hypot(b.x - x, b.z - z) < Math.hypot(p.x - x, p.z - z)) {
      const len = this.edgeLength(p.from, p.to);
      [p.from, p.to] = [p.to, p.from];
      p.s = Math.max(0, len - p.s);
      p.lane = -p.lane;
    }
  }

  /** Rubble lies across the sidewalk from `a` to `b`. */
  private blocked(a: number, b: number): boolean {
    return this.buried.size > 0 && this.buried.has(a * this.nodes.length + b);
  }

  /**
   * Re-reads where rubble lies across the sidewalks when the mounds change. Walkers heading into it on their edge turn
   * back; the rest simply never choose a buried edge (choose) while there's another way.
   */
  private rubbleChanged(): void {
    if (this.sim.physics.moundsVersion === this.moundsSeen) return;
    this.moundsSeen = this.sim.physics.moundsVersion;
    this.buried.clear();
    const boxes: { x: number; z: number; ex: number; ez: number }[] = [];
    for (const { mound: m } of this.sim.physics.moundList()) if (m.y < RUBBLE_LEVEL) boxes.push({ x: m.x, z: m.z, ex: m.hx + m.spread + PERSON_RADIUS, ez: m.hz + m.spread + PERSON_RADIUS });
    if (!boxes.length) return;
    const n = this.nodes.length;
    for (const a of this.nodes) {
      for (const e of a.edges) {
        const b = this.nodes[e.to]!;
        for (const box of boxes) {
          if (segmentInBox(a.x, a.z, b.x, b.z, box)) {
            this.buried.add(a.id * n + e.to);
            this.buried.add(e.to * n + a.id);
            break;
          }
        }
      }
    }
    // Walking into it: turn round where they stand (never anyone mid-fight, down or at a post: they aren't walking).
    for (const p of this.peds.values()) {
      if (p.health <= 0 || p.posted || p.party || p.fight || !this.blocked(p.from, p.to)) continue;
      const len = this.edgeLength(p.from, p.to);
      const from = p.from;
      p.from = p.to;
      p.to = from;
      p.s = Math.max(0, len - p.s);
      p.errand = p.route = p.dwellUntil = undefined;
    }
  }

  step(tick: number): void {
    this.rubbleChanged();
    if (this.vendor.id && (this.peds.get(this.vendor.id)?.health ?? 0) <= 0) {
      this.vendor.id = 0;
      this.vendor.returnAt = tick + VENDOR_RETURN_TICKS;
    } else if (!this.vendor.id && this.vendor.returnAt && tick >= this.vendor.returnAt) {
      this.vendor.returnAt = 0;
      this.vendor.id = this.post(VENDOR.x, VENDOR.z, VENDOR.yaw, VENDOR_LOOK);
    }
    const seconds = tick * TICK_DT;
    for (const p of this.peds.values()) {
      if (p.health <= 0) {
        if (tick - p.diedAt >= (p.bodyTicks ?? BODY_TICKS)) {
          this.peds.delete(p.id);
          if (p.posted) this.posts--;
        }
        continue;
      }
      if (p.knockAt && tick >= p.knockAt) {
        p.knockAt = 0;
        this.knockDown(p.id, tick, p.kvx, p.kvz, EJECT_DOWN_TICKS);
      }
      if (p.knockAt) continue;
      if (p.downUntil) {
        if (tick < p.downUntil) {
          if (p.kvx || p.kvz) {
            const ax = p.x;
            const az = p.z;
            slide(this.sim, p);
            p.ox += p.x - ax;
            p.oz += p.z - az;
          }
          // Thrown through a windscreen: hurt as they come down (and maybe killed there, where the body then lies).
          if (p.landHurt !== undefined && !p.fly) {
            const hurt = p.landHurt;
            p.landHurt = undefined;
            this.onLand?.(p.id, hurt, tick);
          }
          continue;
        }
        p.downUntil = 0;
        if (p.fight) {
          p.fightUntil = tick + FIGHT_TICKS;
          p.nextPunch = tick + PUNCH_TICKS;
          p.punchAt = 0;
        } else if (p.begs) {
          // On their knees with their hands up, then they run.
          p.begs = false;
          p.cowerUntil = tick + BEG_MIN_TICKS + this.rng.int(0, BEG_SPREAD_TICKS);
          p.fleeUntil = p.cowerUntil + FLEE_TICKS;
          p.fleeX = p.x;
          p.fleeZ = p.z;
          p.speed = 0;
        } else this.scare(p, p.x, p.z, tick, false);
      }
      if (this.burning?.(p.id)) {
        this.panic(p, tick);
        continue;
      }
      if (p.panic) this.calmDown(p);
      if (p.calling && tick >= p.calling.at) {
        const shooter = this.sim.players.get(p.calling.shooter);
        if (shooter && !isDead(shooter)) this.onCall?.(p.calling.shooter, shooter.x, shooter.z, tick);
        p.calling = undefined;
      }
      if (p.fight) {
        this.brawl(p, tick);
        continue;
      }
      if (p.cowerUntil) {
        if (tick < p.cowerUntil) continue;
        p.cowerUntil = 0;
        p.speed = PED_RUN_SPEED * (0.9 + this.rng.next() * 0.2);
      }
      if (p.party) {
        // A partier stays where a slide left them: BeachClub runs them off from there.
        p.ox = p.oz = 0;
        continue;
      }
      if (p.posted) {
        // Back to their post once up (a slide moved them by exactly the offset).
        p.x -= p.ox;
        p.z -= p.oz;
        p.ox = p.oz = 0;
        continue;
      }
      if (p.ox || p.oz) {
        p.ox *= 0.92;
        p.oz *= 0.92;
        if (Math.abs(p.ox) + Math.abs(p.oz) < 0.02) p.ox = p.oz = 0;
      }
      const fleeing = p.fleeUntil > tick;
      if (p.pauseUntil) {
        // Standing about; fear or the end of the wait gets them moving.
        if (!fleeing && tick < p.pauseUntil) continue;
        p.pauseUntil = 0;
      }
      if (fleeing && p.errand !== undefined) p.errand = p.route = p.dwellUntil = undefined;
      if (p.dwellUntil !== undefined) {
        if (tick < p.dwellUntil) continue;
        // Done here: on to the next errand, or off wandering from this edge.
        p.dwellUntil = p.errand = p.route = undefined;
        if (this.rng.next() < NEXT_ERRAND_CHANCE) this.plan(p);
      }
      if (!fleeing && p.speed > PED_WALK_SPEED * 1.2) p.speed = PED_WALK_SPEED * (0.85 + this.rng.next() * 0.3);
      const len = this.edgeLength(p.from, p.to);
      const edge = this.nodes[p.from]!.edges.find((e) => e.to === p.to);
      // Wait at the kerb for the walk signal (the crossed traffic on red); the frightened just run.
      if (edge?.cross !== undefined && p.s < 0.05 && !fleeing && signalAt(edge.junction, edge.cross, seconds) !== 'red') continue;
      // A bridge's gates down ahead (or a raised leaf's end): wait there until it's down and they lift.
      if (this.gated(p)) continue;
      p.s += p.speed * TICK_DT;
      const spot = p.errand === undefined ? undefined : this.spots[p.errand];
      if (spot && p.from === spot.from && p.to === spot.to && p.s >= spot.s) {
        // There: stop at the shopfront and face it for a while.
        p.s = spot.s;
        this.place(p);
        p.yaw = spot.yaw;
        p.dwellUntil = tick + DWELL_MIN_TICKS + this.rng.int(0, DWELL_SPREAD_TICKS);
        continue;
      }
      if (p.s >= len) {
        p.s -= len;
        const prev = p.from;
        p.from = p.to;
        p.to = this.choose(p, prev, fleeing);
        // Arriving at a crosswalk kerb: stop on it rather than carrying the overshoot across.
        const next = this.nodes[p.from]!.edges.find((e) => e.to === p.to);
        if (next?.cross !== undefined && !fleeing) p.s = 0;
        else if (!fleeing && p.errand === undefined && !this.nodes[prev]!.edges.find((e) => e.to === p.from)?.cross && this.rng.next() < LOITER_CHANCE) {
          p.pauseUntil = tick + LOITER_MIN_TICKS + this.rng.int(0, LOITER_SPREAD_TICKS);
        }
      }
      this.place(p);
    }
    this.keepOutOfCars();
    this.alive.length = 0;
    for (const p of this.peds.values()) {
      // On a bridge's deck, up its ramps (bridge.ts); the street everywhere else.
      // Someone posted and standing at their post is on the same ground every tick: ask once.
      p.y = p.fixedY ?? (p.posted && !p.party && !p.downUntil && !p.knockAt ? (p.restY ??= this.sim.physics.roadAt(p.x, p.z)) : this.sim.physics.roadAt(p.x, p.z));
      if (p.health > 0) this.alive.push(p);
    }
    if (tick % 20 === 0) {
      this.isleStep();
      if (this.peds.size - this.posts - this.isleLive < this.count) this.spawn(this.homes[this.rng.int(0, this.homes.length)]!, false);
    }
  }

  /**
   * The far islands' own walkers (ISLE_PEDS): those no player is within ISLE_FORGET of are cleared away, and while
   * there are fewer than isleMax, some appear on an island's sidewalks within ISLE_NEAR of a player. With no player
   * near any far island this is one pass over the players and one over the people, every 20 ticks.
   */
  private isleStep(): void {
    if (!this.isleMax) return;
    let live = 0;
    for (const p of this.peds.values()) {
      if (!p.isle) continue;
      if (this.nearestPlayer(p.x, p.z) > ISLE_FORGET) this.clear(p);
      else live++;
    }
    this.isleLive = live;
    this.findVisitors();
    if (live >= this.isleMax || !this.nearIsles()) return;
    // Picked among the sidewalks near a player, so one island's don't thin out another's (Cayo Pilar's, by the city,
    // against Isla Larga's town 4 km out).
    const near = this.isleNear;
    near.length = 0;
    for (const i of this.isles) {
      const n = this.nodes[i]!;
      if (this.nearestVisitor(n.x, n.z) <= ISLE_NEAR) near.push(i);
    }
    if (!near.length) return;
    for (let tries = 0, made = 0; tries < ISLE_SPAWNS_PER_CHECK * 3 && made < ISLE_SPAWNS_PER_CHECK && this.isleLive < this.isleMax; tries++) {
      const at = near[this.isleRng.int(0, near.length)]!;
      if (!this.spawn(at, false, true)) continue;
      this.isleLive++;
      made++;
    }
  }

  /** Players out of town (onTownLand): only they bring the far islands' own walkers (isleStep finds them each pass). */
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

  /** Whether any player out of town is within ISLE_NEAR of the far islands' sidewalks (their box). */
  private nearIsles(): boolean {
    const b = this.isleBox;
    for (let i = 0; i < this.visitorCount; i++) {
      const p = this.visitors[i]!;
      if (p.x > b.west - ISLE_NEAR && p.x < b.east + ISLE_NEAR && p.z > b.north - ISLE_NEAR && p.z < b.south + ISLE_NEAR) return true;
    }
    return false;
  }

  /** Whether (x, z) is near enough to the far islands to see their walkers (game-server leaves them out of snapshots elsewhere). */
  seesIsles(x: number, z: number): boolean {
    const b = this.isleBox;
    return x > b.west - ISLE_FORGET && x < b.east + ISLE_FORGET && z > b.north - ISLE_FORGET && z < b.south + ISLE_FORGET;
  }

  /** The far islands' walkers out now (living or not): for the snapshot filter and tests. */
  isleIds(out: number[]): number[] {
    out.length = 0;
    if (!this.isleLive) return out;
    for (const p of this.peds.values()) if (p.isle) out.push(p.id);
    return out;
  }

  private nearestPlayer(x: number, z: number): number {
    let best = Infinity;
    for (const p of this.sim.players.values()) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < best) best = d;
    }
    return best;
  }

  /** Takes a posted person (or their body) off for good: a crowd whose players have all gone (pilar-camp-people.ts). */
  dismiss(id: number): void {
    const p = this.peds.get(id);
    if (p) this.clear(p);
  }

  /** Takes someone off the street for good, alive or a body (a far island's walker nobody is near). */
  private clear(p: Ped): void {
    if (p.health > 0) {
      this.take(p.id);
      return;
    }
    this.peds.delete(p.id);
    if (p.posted) this.posts--;
  }

  /**
   * Nobody stands inside a car: collision ignores people, so a car stopped on the pavement, or one that knocked
   * someone down and stopped over them, would have them walk, cower or get up inside its body. Walkers on their feet
   * are eased out of any car's footprint (by the nearer side, or the end it's driving toward), at most CAR_NUDGE a
   * tick so a deep one walks out rather than jumping. The offset rides on their path offset, so they skirt the car.
   */
  private keepOutOfCars(): void {
    const cars = this.sim.vehicles;
    if (!cars.size) return;
    for (const p of this.peds.values()) {
      if (p.health <= 0 || p.posted || p.downUntil || p.knockAt) continue;
      for (const v of cars.values()) {
        const dx = p.x - v.x;
        const dz = p.z - v.z;
        if (dx > CAR_REACH || dx < -CAR_REACH || dz > CAR_REACH || dz < -CAR_REACH) continue;
        // A car fast enough to run them over does that instead (Combat.runOver), and one gone to wreck still has a body.
        if (isBoat(v) || isAircraft(v) || Math.abs(v.speed) >= RUNOVER_SPEED || Math.abs(p.y - v.y) > 1.5) continue;
        const out = carFootprintExit(v, p.x, p.z, PERSON_RADIUS, Math.abs(v.speed) < 0.5);
        if (!out) continue;
        const len = Math.hypot(out.x, out.z);
        const k = len > CAR_NUDGE ? CAR_NUDGE / len : 1;
        p.x += out.x * k;
        p.z += out.z * k;
        // A brawler is placed by the fight, not their path.
        if (!p.fight) {
          p.ox += out.x * k;
          p.oz += out.z * k;
        }
      }
    }
  }

  /** Next node: calm people wander (not straight back unless it's a dead end); frightened ones go away from the danger. */
  private choose(p: Ped, prev: number, fleeing: boolean): number {
    const edges = this.nodes[p.from]!.edges;
    if (fleeing) {
      let best = edges[0]!.to;
      let far = -Infinity;
      for (const e of edges) {
        if (this.blocked(p.from, e.to)) continue;
        const n = this.nodes[e.to]!;
        const d = Math.hypot(n.x - p.fleeX, n.z - p.fleeZ);
        if (d > far) {
          far = d;
          best = e.to;
        }
      }
      return best;
    }
    if (p.route?.length) {
      const next = p.route.shift()!;
      if (edges.some((e) => e.to === next) && !this.blocked(p.from, next)) return next;
      p.errand = p.route = undefined;
    } else if (p.errand !== undefined) {
      // Walked past the spot without stopping (spawned beyond it on its edge): give it up.
      p.errand = p.route = undefined;
    } else if (this.rng.next() < ERRAND_CHANCE && this.plan(p, p.from)) {
      return p.route!.shift()!;
    }
    const options = edges.filter((e) => e.to !== prev && !this.blocked(p.from, e.to));
    // Nowhere else to go but back, rubble or not: back the way they came if that's clear.
    const back = edges.filter((e) => !this.blocked(p.from, e.to));
    const pick = options.length ? options : back.length ? back : edges;
    return pick[this.rng.int(0, pick.length)]!.to;
  }

  /**
   * Sends `p` on an errand to a spot within ERRAND_RANGE: the shortest walk from `start` (by default the corner
   * they're heading for) to the spot's edge. Returns false, leaving them wandering, when there's none in reach.
   */
  private plan(p: Ped, start = p.to): boolean {
    if (!this.spots.length) return false;
    // Never the way through rubble lying across a sidewalk.
    const dist = shortestWalks(this.nodes, start, this.buried.size ? (a, b) => this.blocked(a, b) : undefined, this.walks);
    const near: number[] = [];
    this.spots.forEach((spot, i) => { if ((dist.d[spot.from] ?? Infinity) < ERRAND_RANGE && !(p.from === spot.from && p.to === spot.to)) near.push(i); });
    if (!near.length) return false;
    const pick = near[this.rng.int(0, near.length)]!;
    const spot = this.spots[pick]!;
    const route: number[] = [spot.to];
    for (let n = spot.from; n !== start; n = dist.prev[n]!) route.unshift(n);
    p.errand = pick;
    p.route = route;
    return true;
  }

  /**
   * The person holding a dog's leash, as the dog sees them (one answer object reused: read it at once), or null when
   * there's nobody by that id any more (cleared away, or taken by the infected). Dead bodies still answer, as dead.
   */
  walker(id: number, tick: number): DogOwner | null {
    const p = this.peds.get(id);
    if (!p) return null;
    const w = this.walkerScratch;
    w.x = p.x;
    w.y = p.y;
    w.z = p.z;
    w.yaw = p.yaw;
    w.alive = p.health > 0;
    w.down = p.health > 0 && (p.downUntil > 0 || p.knockAt > 0);
    w.cowering = (p.cowerUntil ?? 0) > tick;
    w.fleeing = p.health > 0 && p.fleeUntil > tick && !w.cowering;
    w.fleeX = p.fleeX;
    w.fleeZ = p.fleeZ;
    // Standing still: waiting at a kerb or a bridge, loitering, or lingering at a shopfront.
    w.speed = w.down || w.cowering || (p.pauseUntil ?? 0) > tick || (p.dwellUntil ?? 0) > tick || p.posted ? 0 : p.speed;
    return w;
  }
  private readonly walkerScratch: DogOwner = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, alive: true, down: false, fleeing: false, cowering: false, fleeX: 0, fleeZ: 0 };

  /** People who could be out walking a dog: calm walkers on the sidewalks (not staff at a post, officers, fighters or partiers). */
  dogWalkers(tick: number, out: number[]): void {
    out.length = 0;
    for (const p of this.alive) {
      if (p.posted || p.party || p.fight || p.downUntil || p.knockAt || p.fleeUntil > tick || p.look >= PED_LOOKS) continue;
      out.push(p.id);
    }
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    for (const p of this.peds.values()) {
      const s: PedSnapshot = { id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, health: p.health, running: p.health > 0 && !p.downUntil && !p.knockAt && p.speed > PED_WALK_SPEED * 1.5, look: p.look, down: p.health > 0 && p.downUntil > 0, cower: p.health > 0 && !p.downUntil && (p.cowerUntil ?? 0) > 0 };
      if (p.act && p.health > 0 && !p.downUntil && !p.knockAt && !p.cowerUntil) s.act = p.act;
      out.push(s);
    }
    return out;
  }
}

/** Another sidewalk graph for a Pedestrians instance, and the person ids it gives out ([base, end)). */
export interface PedNet {
  nodes?: WalkNode[];
  ids?: readonly [number, number];
}

/** The sidewalk spots in front of every errand building: where a sidewalk edge runs along its face, at the middle of the face. */
export function errandSpots(layout: BlockLayout, nodes: readonly WalkNode[]): ErrandSpot[] {
  const spots: ErrandSpot[] = [];
  // Every edge (node then edge order) by cell: only edges within ERRAND_REACH of a building's footprint can be its spot.
  const edgeFrom: number[] = [];
  const edgeAt: number[] = [];
  nodes.forEach((n, a) => n.edges.forEach((_, i) => { edgeFrom.push(a); edgeAt.push(i); }));
  const grid = new SegmentGrid(edgeFrom.length, (k, o) => {
    const a = nodes[edgeFrom[k]!]!;
    const b = nodes[a.edges[edgeAt[k]!]!.to]!;
    o[0] = a.x; o[1] = a.z; o[2] = b.x; o[3] = b.z;
  });
  const near: number[] = [];
  for (const b of layout.buildings) {
    if (!ERRAND_KINDS.has(b.kind)) continue;
    let best: ErrandSpot | null = null;
    let bestGap = ERRAND_REACH;
    grid.within(b.x - b.w / 2 - ERRAND_REACH, b.z - b.d / 2 - ERRAND_REACH, b.x + b.w / 2 + ERRAND_REACH, b.z + b.d / 2 + ERRAND_REACH, near);
    for (const k of near) {
      const a = nodes[edgeFrom[k]!]!;
      const e = a.edges[edgeAt[k]!]!;
      if (e.cross !== undefined) continue;
      const n = nodes[e.to]!;
      const len = Math.hypot(n.x - a.x, n.z - a.z);
      if (len < 4) continue;
      const dx = (n.x - a.x) / len;
      const dz = (n.z - a.z) / len;
      // The point on the edge level with the building's centre, kept off the corners.
      const s = Math.max(2, Math.min(len - 2, (b.x - a.x) * dx + (b.z - a.z) * dz));
      const x = a.x + dx * s;
      const z = a.z + dz * s;
      // Distance from that point to the building's face (0 inside it).
      const gap = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(z - b.z) - b.d / 2));
      if (gap < bestGap) {
        bestGap = gap;
        // Face the shopfront: towards the nearest point of the footprint.
        const fx = Math.max(b.x - b.w / 2, Math.min(b.x + b.w / 2, x));
        const fz = Math.max(b.z - b.d / 2, Math.min(b.z + b.d / 2, z));
        best = { from: a.id, to: e.to, s, yaw: Math.atan2(-(fx - x), -(fz - z)), building: b.id };
      }
    }
    if (best) spots.push(best);
  }
  return spots;
}

/** Rubble with its base lower than this (m) lies on the street; higher up it is on a tower's floor. */
const RUBBLE_LEVEL = 1.5;

/** Whether the segment from (ax, az) to (bx, bz) passes through the box (slab test). */
function segmentInBox(ax: number, az: number, bx: number, bz: number, box: { x: number; z: number; ex: number; ez: number }): boolean {
  let t0 = 0;
  let t1 = 1;
  const d = [bx - ax, bz - az];
  const o = [ax - box.x, az - box.z];
  const e = [box.ex, box.ez];
  for (let i = 0; i < 2; i++) {
    if (Math.abs(d[i]!) < 1e-9) {
      if (Math.abs(o[i]!) > e[i]!) return false;
      continue;
    }
    let ta = (-e[i]! - o[i]!) / d[i]!;
    let tb = (e[i]! - o[i]!) / d[i]!;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** Arrays shortestWalks can reuse between calls: `d` all Infinity and `prev` all -1 outside the entries in `touched`. */
export interface WalkScratch {
  d: Float64Array;
  prev: Int32Array;
  touched: number[];
  heap: SearchHeap;
}

/**
 * Shortest walking distances from `start` over the sidewalk graph, out to ERRAND_RANGE, with each node's predecessor
 * on the way. Ties settle the lowest node first, as the index-order scan this replaced did, so the walks are the same.
 * With `ws` its arrays are reset and reused: read the answer before the next call.
 */
export function shortestWalks(nodes: readonly WalkNode[], start: number, blocked?: (a: number, b: number) => boolean, ws?: WalkScratch): { d: Float64Array; prev: Int32Array } {
  let d: Float64Array;
  let prev: Int32Array;
  let heap: SearchHeap;
  let touched: number[] | null = null;
  if (ws) {
    ({ d, prev, heap, touched } = ws);
    for (const i of touched) {
      d[i] = Infinity;
      prev[i] = -1;
    }
    touched.length = 0;
    heap.clear();
  } else {
    d = new Float64Array(nodes.length).fill(Infinity);
    prev = new Int32Array(nodes.length).fill(-1);
    heap = new SearchHeap();
  }
  d[start] = 0;
  touched?.push(start);
  heap.push(start, 0, start);
  while (heap.length) {
    const u = heap.pop();
    // A stale entry, for a distance since bettered (each node pops once at its final distance: improvements are strict).
    if (heap.key !== d[u]) continue;
    if (heap.key > ERRAND_RANGE) break;
    const du = heap.key;
    const a = nodes[u]!;
    for (const e of a.edges) {
      if (blocked?.(u, e.to)) continue;
      const n = nodes[e.to]!;
      const w = du + Math.hypot(n.x - a.x, n.z - a.z);
      if (w < d[e.to]!) {
        if (d[e.to] === Infinity) touched?.push(e.to);
        d[e.to] = w;
        prev[e.to] = u;
        heap.push(e.to, w, e.to);
      }
    }
  }
  return { d, prev };
}

/** How far (x, z) is from the sidewalk edge a -> b, and how far along it the nearest point is. */
function edgeGap(na: WalkNode, nb: WalkNode, x: number, z: number): { d: number; s: number } {
  const ex = nb.x - na.x;
  const ez = nb.z - na.z;
  const len2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((x - na.x) * ex + (z - na.z) * ez) / len2));
  return { d: Math.hypot(na.x + ex * t - x, na.z + ez * t - z), s: t * Math.sqrt(len2) };
}
