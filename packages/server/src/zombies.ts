import {
  aimedZone,
  HitZone,
  severs,
  zonePoint,
  isDead,
  MessageType,
  POLICE_LOOK,
  ZOMBIE_ALLIES,
  ZOMBIE_ALLY_ACCURACY,
  ZOMBIE_ALLY_DAMAGE,
  ZOMBIE_ALLY_HEALTH,
  ZOMBIE_ALLY_ID_BASE,
  ZOMBIE_ALLY_ID_END,
  ZOMBIE_ALLY_RANGE,
  ZOMBIE_ALLY_RESPAWN_TICKS,
  ZOMBIE_ALLY_SHOT_TICKS,
  ZOMBIE_CRAWL_BELOW,
  ZOMBIE_CRAWL_SPEED,
  ZOMBIE_HIT_TICKS,
  ZOMBIE_ID_BASE,
  ZOMBIE_ID_END,
  ZOMBIE_LUNGE_TICKS,
  zombieLook,
  bodyFromLook,
  ZOMBIE_REACH,
  ZOMBIE_RUN_SPEED,
  ZOMBIE_RUNNER_HEALTH,
  ZOMBIE_SPAWN_FAR,
  ZOMBIE_SPAWN_NEAR,
  ZOMBIE_WALKER_HEALTH,
  ZOMBIE_ARMOR_MAX,
  ZOMBIE_HIT_POINTS,
  ZOMBIE_KILL_POINTS,
  ZOMBIE_WAVE_POINTS,
  ZOMBIE_SHOP,
  ZombieNotice,
  CRATE_ROLL_TICKS,
  catchUpPoints,
  crateRoll,
  reserveFull,
  shopOffer,
  SHOP_REACH,
  type KillHow,
  type ZombieReserve,
  ZOMBIE_CAP,
  zombieTurnBudget,
  ZOMBIE_DESPAWN_FAR,
  ZOMBIE_PLAYER_RISE_TICKS,
  ZOMBIE_PREY_SENSE,
  ZOMBIE_SCARE_RANGE,
  ZOMBIE_TURN_TICKS,
  runnerShare,
  zombieBite,
  zombieHealthScale,
  zombieWalkSpeed,
  ZOMBIE_AMMO_DROP,
  ZOMBIE_HEAR_RANGE,
  ZOMBIE_LURE_TICKS,
  TICK_DT,
  TICK_HZ,
  ZombieWaves,
  type PedSnapshot,
  type Rng,
  type ShotEvent,
  type Simulation,
  type Target,
  type WalkNode,
  type ZombieStateMessage,
} from '@game/shared';
import { PED_LOOKS } from './pedestrians';

/** What the zombies need from the rest of the room. */
export interface ZombieHost {
  /** Damage to a player (credited to nobody); the room's combat applies it. */
  hurt(id: number, amount: number, tick: number): void;
  /** What a player carries, the weapon in hand, and their spare rounds (null where reloads are free). */
  kit?(id: number): { owned: number; weapon: number; reserve: readonly number[] | null } | null;
  /** Gives a player a gun (and draws it); false if they can't take it. */
  arm?(id: number, weapon: number, tick: number): boolean;
  /** Fills a carried gun's magazine and spare rounds; false if it was full. */
  refill?(id: number, weapon: number): boolean;
  /** An outbreak officer's shot, for everyone to see (the zombies apply its damage themselves). */
  shot(shot: ShotEvent): void;
  /** Pedestrians and police officers on foot, as prey (the room's; none in tests that don't wire them). */
  people?(out: Prey[]): void;
  /**
   * Takes a bitten pedestrian or officer off the street for good, returning where they stood and the look they wore,
   * or null if they're gone. One of the infected rises in their place, with their id.
   */
  take?(id: number): Turned | null;
  /** Damage to a pedestrian or officer (a bite at the cap mauls instead of turning). */
  maul?(id: number, amount: number, tick: number): void;
  /** Pedestrians within `radius` of (x, z) run from it. */
  scare?(x: number, z: number, radius: number, tick: number): void;
  /** A kill dropped ammo: some rounds for the killer's gun in hand (or another carried gun short of spare rounds). */
  scavenge?(id: number): void;
}

/** Someone the infected bit, as they stood when they fell. */
export interface Turned {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The snapshot look they wore (a street body, or an officer's), shown while they lie there turning. */
  look: number;
}

type Send = (id: number, message: ZombieStateMessage) => void;

/** A player's own side of the game: points, kills, armor, a crate roll, and the reply to their last buy. */
interface Purse {
  points: number;
  kills: number;
  armor: number;
  roll: { weapon: number; at: number };
  notice: number;
  noticeSeq: number;
}

interface Zombie {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  runner: boolean;
  /** The sidewalk node it is heading for. */
  to: number;
  nextBite: number;
  /** The tick a lunge in progress lands, 0 when not lunging. */
  biteAt: number;
  /** A legless one: it has been hurt below ZOMBIE_CRAWL_BELOW of its health and crawls from now on. */
  crawling: boolean;
  /** Prone (stance.ts) once crawling: it's hit as a body lying along its facing. */
  stance?: number;
  maxHealth: number;
  /** Tick it gets up from a knock, 0 when on its feet. */
  downUntil: number;
  diedAt: number;
  /** The look of the person it was, shown while it lies turning (rising as one of the infected); -1 once risen. */
  wore: number;
  /** The player whose gunfire it heard (horde sense), and the tick it stops caring; 0 for none. */
  lure: number;
  lureUntil: number;
  /** The body it wears (zombieLook): the bitten person's own, so every client draws the same one. */
  body: number;
}

/** A police officer on outbreak duty: shoots the infected, and the infected go for them like a player. */
interface Ally {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  speed: number;
  /** The zombie they are shooting at, 0 for none. */
  aim: number;
  /** The sidewalk node they are heading for on patrol, or on the way to one of the infected. */
  to: number;
  nextSense: number;
  nextShot: number;
  downUntil: number;
  diedAt: number;
}

/** Someone the infected can go for: a player, an officer on outbreak duty, or a pedestrian or police officer. */
export interface Prey {
  id: number;
  x: number;
  y: number;
  z: number;
  vehicle: boolean;
  kind: 'player' | 'ally' | 'npc';
}

/** The shortest hop counts to one player's nearest sidewalk node, refreshed as they move. */
interface Route {
  goal: number;
  /** Next node on the way to the goal, per node (-1 where there is none). */
  next: Int32Array;
  at: number;
}

const ROUTE_REFRESH_TICKS = 15;
/** Within this many metres of a player a zombie walks straight at them instead of by the sidewalks. */
const STRAIGHT_RANGE = 9;
const NODE_ARRIVE = 0.8;
const CORPSE_TICKS = 6 * TICK_HZ;
const KNOCK_TICKS = Math.round(0.6 * TICK_HZ);
const SPAWN_TRIES = 40;
const TURN_RATE = 6;
const ALLY_SENSE_TICKS = 6;
const ALLY_WALK_SPEED = 1.5;
const ALLY_RUN_SPEED = 4.5;
/** Officers on outbreak duty go after the infected within this many metres of them, and patrol within ALLY_PATROL of a player otherwise. */
const ALLY_HUNT = 45;
const ALLY_PATROL = 35;
/** Prey this many metres above or below a zombie (a venue's floor, a deck) is out of its reach. */
const PREY_LEVEL = 1.5;
/** Pedestrians near the infected are startled this often (not every tick: running from them takes a while anyway). */
const SCARE_EVERY = 15;
/** Closer than this to their target, they back off while they shoot. */
const ALLY_BACK_OFF = 3;
/** New officers come in from a sidewalk corner this far from the nearest player. */
const ALLY_ARRIVE_MIN = 16;
const ALLY_ARRIVE_MAX = 32;
const ALLY_SEPARATE = 2;
/** Eye and chest heights for an officer's sight line and aim. */
const EYE = 1.4;
const CHEST = 1.0;

/**
 * Zombie Survival on the server: one game per room (rules in shared/zombies), in rooms whose mode is Zombie Survival.
 * Everyone in such a room plays: a game starts as soon as someone is there, a player who goes down sits out the rest
 * of its scoring, and the next game takes everyone in again. The rest of the city goes on around it.
 *
 * The infected go for the nearest player (by the sidewalk graph: a breadth-first table per player, refreshed twice a
 * second, and straight at them once close), unless a pedestrian or officer is nearer and within ZOMBIE_PREY_SENSE. A
 * pedestrian or officer they bite falls and rises as one of them (same id, so clients turn the body they already
 * draw); a player they kill rises as one where they fell. ZOMBIE_CAP bounds the lot, and those far from every player
 * are let go. A few officers on outbreak duty patrol near the players and shoot the infected. Zombies take hits through
 * the room's combat like pedestrians do and ride the pedestrian snapshot, so the wire has no per-zombie format.
 */
export class Zombies {
  readonly waves = new ZombieWaves();
  readonly zombies = new Map<number, Zombie>();
  private readonly joined = new Set<number>();
  /** Went down in this game: they sit it out (respawned) and play the next one. */
  private readonly fallen = new Set<number>();
  private readonly routes = new Map<number, Route>();
  private readonly dirty = new Set<number>();
  private living: Zombie[] = [];
  /** Pedestrians and officers turned in the current wave (see zombieTurnBudget), and the wave that count is for. */
  private turned = { wave: 0, count: 0 };
  private nextId = ZOMBIE_ID_BASE;
  readonly allies = new Map<number, Ally>();
  /** Ticks at which a replacement officer is due. */
  private allyDue: number[] = [];
  private nextAllyId = ZOMBIE_ALLY_ID_BASE;
  /** Living zombies and allied officers, as hit targets. */
  private hittable: (Zombie | Ally)[] = [];
  /** Players the infected killed: one rises where each fell, once the body goes. */
  private rising: { x: number; y: number; z: number; yaw: number; at: number }[] = [];
  private prey: Prey[] = [];
  private sent = -1;
  private lastPhase = this.waves.phase;
  /** Each player's points, kills and armor this game (never saved: points are not cash). */
  private readonly purses = new Map<number, Purse>();
  /** What each player was last sent of their own side, so it goes again only when it changes. */
  private readonly ownSent = new Map<number, string>();

  constructor(
    private readonly sim: Simulation,
    private readonly nodes: readonly WalkNode[],
    private readonly rng: Rng,
    private readonly host: ZombieHost,
    /** Whether this room plays at all (a Zombie Survival room). Elsewhere nobody is ever enrolled. */
    private readonly on = true,
    /** Points everyone starts a game with (0 in play; local testing sets more with ZOMBIE_START_POINTS). */
    private readonly startPoints = 0,
  ) {}

  /** A newcomer gets the room's state once. */
  join(id: number): void {
    this.dirty.add(id);
  }

  remove(id: number): void {
    this.purses.delete(id);
    this.ownSent.delete(id);
    this.joined.delete(id);
    this.fallen.delete(id);
    this.routes.delete(id);
    this.dirty.delete(id);
  }

  isPlaying(id: number): boolean {
    return this.joined.has(id);
  }

  /** Everyone lying on the ground (dead, or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const z of this.zombies.values()) if (z.health <= 0 || z.downUntil) out.push(z);
  }

  /** Living zombies and allied officers as hit targets (live objects: read them, don't keep them). */
  targets(): readonly Target[] {
    return this.hittable;
  }

  isZombie(id: number): boolean {
    return this.zombies.has(id);
  }

  isAlly(id: number): boolean {
    return this.allies.has(id);
  }

  /** Whether one of the infected is alive within `radius` of (x, z). */
  near(x: number, z: number, radius: number): boolean {
    for (const z0 of this.living) if (z0.health > 0 && Math.hypot(z0.x - x, z0.z - z) < radius) return true;
    return false;
  }

  /** The nearest of the infected within `range` of an eye at (x, y, z) with a clear line to it, or null (for the police). */
  threat(x: number, y: number, z: number, range: number): (Target & { health: number }) | null {
    let best: Zombie | null = null;
    let bd = range;
    for (const zb of this.living) {
      if (zb.health <= 0) continue;
      const d = Math.hypot(zb.x - x, zb.z - z);
      if (d < bd && this.clear(x, y + EYE, z, zb.x, zb.y + CHEST, zb.z)) {
        best = zb;
        bd = d;
      }
    }
    return best;
  }

  /** Anyone the zombie game puts on the street: the infected and the officers fighting them. */
  /** Full health of one of the infected (or an officer on outbreak duty), for how hard fire takes them. */
  fullHealth(id: number): number {
    return this.zombies.get(id)?.maxHealth ?? ZOMBIE_ALLY_HEALTH;
  }

  owns(id: number): boolean {
    return this.zombies.has(id) || this.allies.has(id);
  }

  isAlive(id: number): boolean {
    return ((this.zombies.get(id) ?? this.allies.get(id))?.health ?? 0) > 0;
  }

  /**
   * Returns true when it killed it (a zombie or an allied officer). A player in the game who hurts one of the infected
   * earns points for the hit, and a bonus by `how` for the kill.
   */
  damage(id: number, amount: number, tick: number, attacker = 0, how: KillHow = 'other'): boolean {
    const a = this.allies.get(id);
    if (a) return this.hurtAlly(a, amount, tick);
    const z = this.zombies.get(id);
    if (!z || z.health <= 0) return false;
    // Headshots grow with the wave's toughness, so a head drops one as fast in wave 8 as in wave 1.
    if (how === 'head') amount *= z.maxHealth / (z.runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH);
    z.health = Math.max(0, z.health - amount);
    const purse = attacker && this.joined.has(attacker) ? this.purse(attacker) : null;
    if (purse) {
      purse.points += ZOMBIE_HIT_POINTS + (z.health > 0 ? 0 : ZOMBIE_KILL_POINTS[how]);
      if (z.health <= 0) {
        purse.kills++;
        // Ammo is scarce in a zombie game: kills are where it comes from.
        if (this.rng.next() < ZOMBIE_AMMO_DROP) this.host.scavenge?.(attacker);
      }
    }
    if (z.health > 0) {
      if (!z.crawling && z.health < z.maxHealth * ZOMBIE_CRAWL_BELOW) {
        z.crawling = true;
        z.stance = 2;
      }
      return false;
    }
    z.diedAt = tick;
    z.downUntil = 0;
    z.wore = -1;
    this.waves.kill();
    return true;
  }

  /** A player in the game fired a gun at (x, z): the infected within ZOMBIE_HEAR_RANGE come for them (horde sense). */
  hear(shooter: number, x: number, z: number, tick: number): void {
    if (!this.joined.has(shooter)) return;
    for (const zb of this.living) {
      if (zb.health <= 0 || Math.hypot(zb.x - x, zb.z - z) > ZOMBIE_HEAR_RANGE) continue;
      zb.lure = shooter;
      zb.lureUntil = tick + ZOMBIE_LURE_TICKS;
    }
  }

  /** A shove or a bump staggers it (or knocks an officer off their feet for a moment). */
  knockDown(id: number, tick: number): void {
    const z = this.zombies.get(id) ?? this.allies.get(id);
    if (z && z.health > 0) z.downUntil = tick + KNOCK_TICKS;
  }

  /** Once per server tick, after movement and combat. */
  step(tick: number): void {
    if (this.lastPhase === 'over' && this.waves.phase === 'idle') {
      // The result screen is over: the street is cleared and the game forgets who played. This comes before enrolling,
      // so the room starts the next game on a clean street.
      for (const id of this.zombies.keys()) this.routes.delete(id);
      this.zombies.clear();
      this.living = [];
      this.turned = { wave: 0, count: 0 };
      this.rising = [];
      this.allies.clear();
      this.allyDue = [];
      this.joined.clear();
      this.fallen.clear();
      this.routes.clear();
      this.purses.clear();
      for (const id of this.sim.players.keys()) this.dirty.add(id);
    }
    this.lastPhase = this.waves.phase;
    this.enrol(tick);
    this.living = this.living.filter((z) => z.health > 0);
    const up = this.upPlayers();
    const out = this.waves.step(tick, this.living.length, up.length, this.joined.size);
    for (let i = 0; i < out.spawn && this.living.length < ZOMBIE_CAP; i++) this.spawn(up);
    // A small team bonus in points (not cash: account cash can't be banked from a mode where it buys nothing).
    if (out.cleared) for (const p of up) this.purse(p.id).points += ZOMBIE_WAVE_POINTS * out.cleared;
    this.settleRolls(tick);
    this.riseFallen(tick);
    this.callAllies(up, tick);
    // Only the infected hunt: with none on the street (any free-roam room), nobody needs gathering.
    const prey = this.zombies.size ? this.gather() : this.prey;
    const scare = tick % SCARE_EVERY === 0;
    for (const z of this.zombies.values()) {
      if (z.health <= 0) {
        if (tick - z.diedAt > CORPSE_TICKS) this.forget(z.id);
        continue;
      }
      if (!z.downUntil && this.farFromPlayers(z)) {
        this.forget(z.id);
        continue;
      }
      this.move(z, prey, tick);
      z.y = this.sim.physics.roadAt(z.x, z.z);
      if (scare && !z.downUntil) this.host.scare?.(z.x, z.z, ZOMBIE_SCARE_RANGE, tick);
    }
    for (const a of this.allies.values()) {
      if (a.health <= 0) {
        if (tick - a.diedAt > CORPSE_TICKS) this.allies.delete(a.id);
        continue;
      }
      this.actAlly(a, up, tick);
      a.y = this.sim.physics.roadAt(a.x, a.z);
    }
    this.living.length = 0;
    for (const z of this.zombies.values()) if (z.health > 0) this.living.push(z);
    this.hittable.length = 0;
    for (const z of this.living) this.hittable.push(z);
    for (const a of this.allies.values()) if (a.health > 0) this.hittable.push(a);
  }

  private forget(id: number): void {
    this.zombies.delete(id);
    this.routes.delete(id);
  }

  /** Further than ZOMBIE_DESPAWN_FAR from every player (true with nobody in the room: nobody to see it). */
  private farFromPlayers(z: Zombie): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - z.x, p.z - z.z) < ZOMBIE_DESPAWN_FAR) return false;
    return true;
  }

  /** Everyone the infected can go for this tick: players (any, in the room's game or not), officers on duty, and the room's people. */
  private gather(): Prey[] {
    const prey = this.prey;
    prey.length = 0;
    for (const [id, p] of this.sim.players) if (!isDead(p)) prey.push({ id, x: p.x, y: p.y, z: p.z, vehicle: p.vehicle !== 0, kind: 'player' });
    for (const a of this.allies.values()) if (a.health > 0) prey.push({ id: a.id, x: a.x, y: a.y, z: a.z, vehicle: false, kind: 'ally' });
    this.host.people?.(prey);
    return prey;
  }

  /** Players the infected killed get up as one of them where they fell, once their body is gone. */
  private riseFallen(tick: number): void {
    for (let i = 0; i < this.rising.length; i++) {
      const r = this.rising[i]!;
      if (tick < r.at) continue;
      this.rising.splice(i--, 1);
      if (this.living.length >= ZOMBIE_CAP || this.waves.phase === 'idle') continue;
      const id = this.nextId++;
      if (this.nextId >= ZOMBIE_ID_END) this.nextId = ZOMBIE_ID_BASE;
      this.rise(id, { x: r.x, y: r.y, z: r.z, yaw: r.yaw, look: -1 }, tick);
    }
  }

  /** One of the infected getting up where `from` fell, with `id`: it lies ZOMBIE_TURN_TICKS first. */
  private rise(id: number, from: Turned, tick: number): void {
    const runner = this.rng.next() < runnerShare(this.waves.wave);
    const health = Math.round((runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH) * zombieHealthScale(this.waves.wave));
    const z: Zombie = { lure: 0, lureUntil: 0, id, x: from.x, y: from.y, z: from.z, yaw: from.yaw, health, runner, maxHealth: health, crawling: false, to: this.nearestNode(from.x, from.z), nextBite: 0, biteAt: 0, downUntil: tick + ZOMBIE_TURN_TICKS, diedAt: 0, wore: from.look, body: from.look >= 0 ? bodyFromLook(from.look) : id % PED_LOOKS };
    this.zombies.set(id, z);
    this.living.push(z);
  }

  /**
   * A bite landed on a pedestrian, a police officer or an officer on duty: under the cap they fall and rise as one of
   * the infected; at it, the bite just hurts (it may kill).
   */
  private bite(target: Prey, tick: number): void {
    const bite = zombieBite(this.waves.wave);
    if (target.kind === 'player') {
      // Armor takes the bite first; what it can't hold goes through to health.
      const purse = this.purses.get(target.id);
      const soaked = purse ? Math.min(purse.armor, bite) : 0;
      if (purse) purse.armor -= soaked;
      if (soaked < bite) this.host.hurt(target.id, bite - soaked, tick);
      const p = this.sim.players.get(target.id);
      if (p && isDead(p)) this.rising.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, at: tick + ZOMBIE_PLAYER_RISE_TICKS });
      return;
    }
    const full = this.living.length >= ZOMBIE_CAP;
    if (target.kind === 'ally') {
      const a = this.allies.get(target.id);
      if (!a || a.health <= 0) return;
      if (full) {
        this.hurtAlly(a, bite, tick);
        return;
      }
      this.allies.delete(a.id);
      this.allyDue.push(tick + ZOMBIE_ALLY_RESPAWN_TICKS);
      this.rise(a.id, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, look: POLICE_LOOK + (a.id & 1) }, tick);
      return;
    }
    // Each wave turns only so many bystanders; the rest of the bitten are mauled, so the party can't snowball the horde.
    if (this.turned.wave !== this.waves.wave) this.turned = { wave: this.waves.wave, count: 0 };
    const spent = this.turned.count >= zombieTurnBudget(this.waves.wave);
    const turned = full || spent || this.zombies.has(target.id) ? null : this.host.take?.(target.id) ?? null;
    if (turned) {
      this.turned.count++;
      this.rise(target.id, turned, tick);
    } else this.host.maul?.(target.id, bite, tick);
  }

  /** Sends a player the room's state when it changed or they are new. */
  flush(ids: Iterable<number>, send: Send): void {
    // A Free Roam room never plays, so it has nothing to say: its idle state would show players a game that never starts.
    if (!this.on) {
      this.dirty.clear();
      return;
    }
    const changed = this.waves.revision !== this.sent;
    this.sent = this.waves.revision;
    for (const id of ids) {
      const own = this.ownSig(id);
      if (!changed && !this.dirty.has(id) && this.ownSent.get(id) === own) continue;
      this.ownSent.set(id, own);
      send(id, this.stateFor(id));
    }
    this.dirty.clear();
  }

  /** A player's own side of the state as a short key: it changes when anything they're shown of it does. */
  private ownSig(id: number): string {
    const p = this.purses.get(id);
    const kit = this.host.kit?.(id);
    let reserve = '';
    if (kit?.reserve) for (let w = 0; w < kit.reserve.length; w++) if (kit.owned & (1 << w) && reserveFull(w)) reserve += `${w}:${kit.reserve[w]},`;
    return p ? `${p.points}|${p.kills}|${p.armor}|${p.roll.weapon}|${p.noticeSeq}|${reserve}` : `|${reserve}`;
  }

  private reserves(id: number): ZombieReserve[] {
    const kit = this.host.kit?.(id);
    const out: ZombieReserve[] = [];
    if (kit?.reserve) for (let w = 0; w < kit.reserve.length; w++) if (kit.owned & (1 << w) && reserveFull(w)) out.push({ weapon: w, rounds: kit.reserve[w]! });
    return out;
  }

  private purse(id: number): Purse {
    let p = this.purses.get(id);
    if (!p) {
      p = { points: this.startPoints, kills: 0, armor: 0, roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0 };
      this.purses.set(id, p);
    }
    return p;
  }

  /** A player's points this game (0 when they have none). */
  points(id: number): number {
    return this.purses.get(id)?.points ?? 0;
  }

  /** A player's armor (zombie damage only). */
  armor(id: number): number {
    return this.purses.get(id)?.armor ?? 0;
  }

  /**
   * A player uses a buy point (ZOMBIE_SHOP): on foot, within reach, in the game and up, with the points for what it
   * offers them. The reply goes back as a notice. Returns true when something was bought.
   */
  buy(id: number, spot: number, tick: number): boolean {
    const s = ZOMBIE_SHOP[spot];
    const p = this.sim.players.get(id);
    if (!this.on || !s || !p || isDead(p) || p.vehicle || !this.joined.has(id)) return false;
    if (Math.hypot(p.x - s.x, p.z - s.z) > SHOP_REACH + 0.5) return false;
    const kit = this.host.kit?.(id);
    if (!kit) return false;
    const offer = shopOffer(spot, kit.owned, kit.weapon);
    if (!offer) return false;
    const purse = this.purse(id);
    const reply = (notice: number): boolean => {
      purse.notice = notice;
      purse.noticeSeq = (purse.noticeSeq + 1) & 0xff;
      return notice === ZombieNotice.Bought || notice === ZombieNotice.Armored || notice === ZombieNotice.Refilled || notice === ZombieNotice.Rolling;
    };
    if (offer.what === 'crate' && purse.roll.weapon >= 0) return reply(ZombieNotice.Rolling) && false;
    if (purse.points < offer.price) return reply(ZombieNotice.Poor);
    if (offer.what === 'armor') {
      if (purse.armor >= ZOMBIE_ARMOR_MAX) return reply(ZombieNotice.ArmorFull);
      purse.armor = ZOMBIE_ARMOR_MAX;
    } else if (offer.what === 'ammo') {
      if (!this.host.refill?.(id, offer.weapon)) return reply(ZombieNotice.AmmoFull);
    } else if (offer.what === 'gun') {
      if (!this.host.arm?.(id, offer.weapon, tick)) return false;
    } else {
      const weapon = crateRoll(this.rng, kit.owned);
      if (weapon < 0) return reply(ZombieNotice.CrateEmpty);
      purse.roll = { weapon, at: tick + CRATE_ROLL_TICKS };
    }
    purse.points -= offer.price;
    return reply(offer.what === 'armor' ? ZombieNotice.Armored : offer.what === 'ammo' ? ZombieNotice.Refilled : offer.what === 'crate' ? ZombieNotice.Rolling : ZombieNotice.Bought);
  }

  /** Crate rolls that have settled hand over their gun (to a player still up; one who went down meanwhile loses it). */
  private settleRolls(tick: number): void {
    for (const [id, purse] of this.purses) {
      if (purse.roll.weapon < 0 || tick < purse.roll.at) continue;
      const weapon = purse.roll.weapon;
      purse.roll = { weapon: -1, at: 0 };
      if (this.joined.has(id)) this.host.arm?.(id, weapon, tick);
    }
  }

  stateFor(id: number): ZombieStateMessage {
    const w = this.waves;
    return {
      type: MessageType.ZombieState,
      phase: w.phase,
      wave: w.wave,
      left: this.living.length + w.toSpawn,
      nextAt: w.phase === 'wave' || w.phase === 'idle' ? 0 : w.nextAt,
      kills: w.kills,
      joined: this.joined.has(id),
      board: w.results.slice(),
      points: this.purses.get(id)?.points ?? 0,
      myKills: this.purses.get(id)?.kills ?? 0,
      armor: this.purses.get(id)?.armor ?? 0,
      reserve: this.reserves(id),
      roll: { ...(this.purses.get(id)?.roll ?? { weapon: -1, at: 0 }) },
      notice: this.purses.get(id)?.notice ?? 0,
      noticeSeq: this.purses.get(id)?.noticeSeq ?? 0,
    };
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    for (const a of this.allies.values()) {
      out.push({ id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, health: a.health, running: a.health > 0 && !a.downUntil && a.speed > ALLY_WALK_SPEED * 1.5, look: POLICE_LOOK + (a.id & 1), down: a.health > 0 && a.downUntil > 0 });
    }
    for (const z of this.zombies.values()) {
      out.push({ id: z.id, x: z.x, y: z.y, z: z.z, yaw: z.yaw, health: z.health, running: z.health > 0 && !z.downUntil && z.runner, look: z.wore >= 0 ? z.wore : zombieLook(z.body), down: z.health > 0 && z.downUntil > 0, crawl: z.crawling, bite: z.biteAt > 0 });
    }
    return out;
  }

  /** Everyone in the room who is up and hasn't gone down this game joins it; the first one starts it. */
  private enrol(tick: number): void {
    const phase = this.waves.phase;
    if (!this.on || phase === 'over') return;
    for (const [id, p] of this.sim.players) {
      if (this.joined.has(id) || this.fallen.has(id) || isDead(p)) continue;
      // Joining a game already under way: a start on points, so wave 6 isn't hopeless.
      const purse = this.purse(id);
      if (phase === 'wave' || phase === 'breather') purse.points = Math.max(purse.points, catchUpPoints([...this.joined].map((o) => this.points(o))));
      this.joined.add(id);
      this.dirty.add(id);
      this.waves.revision++;
      this.waves.start(tick, this.joined.size);
    }
  }

  /** Joined players still on their feet (in a car counts: the zombies just can't reach them). */
  private upPlayers(): { id: number; x: number; z: number; vehicle: boolean }[] {
    const out: { id: number; x: number; z: number; vehicle: boolean }[] = [];
    for (const id of this.joined) {
      const p = this.sim.players.get(id);
      // Down for good: no respawning back into the fight; they play the next game.
      if (!p || isDead(p)) {
        this.joined.delete(id);
        if (p) this.fallen.add(id);
        this.dirty.add(id);
        continue;
      }
      out.push({ id, x: p.x, z: p.z, vehicle: p.vehicle !== 0 });
    }
    return out;
  }

  private spawn(up: { x: number; z: number }[]): void {
    if (!up.length) return;
    for (let tries = 0; tries < SPAWN_TRIES; tries++) {
      const node = this.nodes[this.rng.int(0, this.nodes.length)]!;
      let nearest = Infinity;
      for (const p of up) nearest = Math.min(nearest, Math.hypot(p.x - node.x, p.z - node.z));
      if (nearest < ZOMBIE_SPAWN_NEAR || nearest > ZOMBIE_SPAWN_FAR || !node.edges.length) continue;
      const id = this.nextId++;
      if (this.nextId >= ZOMBIE_ID_END) this.nextId = ZOMBIE_ID_BASE;
      const runner = this.rng.next() < runnerShare(this.waves.wave);
      const health = Math.round((runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH) * zombieHealthScale(this.waves.wave));
      const z: Zombie = { lure: 0, lureUntil: 0, id, x: node.x, y: 0, z: node.z, yaw: this.rng.next() * Math.PI * 2, health, runner, maxHealth: health, crawling: false, to: node.id, nextBite: 0, biteAt: 0, downUntil: 0, diedAt: 0, wore: -1, body: id % PED_LOOKS };
      this.zombies.set(id, z);
      this.living.push(z);
      return;
    }
  }

  private move(z: Zombie, prey: readonly Prey[], tick: number): void {
    if (z.downUntil) {
      if (tick < z.downUntil) return;
      z.downUntil = 0;
      // Up on its feet: whoever it was, it is one of them now.
      z.wore = -1;
    }
    // The nearest player wherever they are; a pedestrian or officer only when nearer still and close.
    let target: Prey | undefined;
    let best = Infinity;
    for (const p of prey) {
      if (p.id === z.id) continue;
      const d = Math.hypot(p.x - z.x, p.z - z.z);
      if (d >= best) continue;
      if (p.kind !== 'player' && (d > ZOMBIE_PREY_SENSE || Math.abs(p.y - z.y) > PREY_LEVEL)) continue;
      best = d;
      target = p;
    }
    // Horde sense: one that heard a player's gunfire goes for them, unless someone is already within reach of its straight run.
    if (z.lure && tick < z.lureUntil && best > STRAIGHT_RANGE) {
      const lured = prey.find((p) => p.id === z.lure && p.kind === 'player');
      if (lured) {
        target = lured;
        best = Math.hypot(lured.x - z.x, lured.z - z.z);
      }
    } else if (z.lure && tick >= z.lureUntil) z.lure = 0;
    if (!target) return;
    const speed = z.crawling ? ZOMBIE_CRAWL_SPEED : z.runner ? ZOMBIE_RUN_SPEED : zombieWalkSpeed(this.waves.wave);
    let tx = target.x;
    let tz = target.z;
    if (best > STRAIGHT_RANGE && target.kind === 'player') {
      const route = this.routeTo(target.id, target.x, target.z, tick);
      let node = this.nodes[z.to]!;
      if (Math.hypot(node.x - z.x, node.z - z.z) < NODE_ARRIVE) {
        const next = route.next[z.to]!;
        if (next >= 0) z.to = next;
        node = this.nodes[z.to]!;
      }
      tx = node.x;
      tz = node.z;
    }
    const dx = tx - z.x;
    const dz = tz - z.z;
    const len = Math.hypot(dx, dz);
    if (best > ZOMBIE_REACH * 0.8 && len > 1e-6) {
      const step = Math.min(len, speed * TICK_DT);
      z.x += (dx / len) * step;
      z.z += (dz / len) * step;
      const want = Math.atan2(-dx, -dz);
      let turn = want - z.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      z.yaw += Math.max(-TURN_RATE * TICK_DT, Math.min(TURN_RATE * TICK_DT, turn));
    }
    if (z.biteAt) {
      // The lunge lands if its victim is still about; it is no use stepping back only after the bite.
      if (tick >= z.biteAt) {
        z.biteAt = 0;
        z.nextBite = tick + ZOMBIE_HIT_TICKS;
        if (best <= ZOMBIE_REACH * 1.5 && !target.vehicle) this.bite(target, tick);
      }
    } else if (best <= ZOMBIE_REACH && !target.vehicle && tick >= z.nextBite) {
      z.biteAt = tick + ZOMBIE_LUNGE_TICKS;
    }
  }

  private hurtAlly(a: Ally, amount: number, tick: number): boolean {
    if (a.health <= 0) return false;
    a.health = Math.max(0, a.health - amount);
    if (a.health > 0) return false;
    a.diedAt = tick;
    a.downUntil = 0;
    a.speed = 0;
    // Another car is sent: a replacement runs in from up the street a while later.
    this.allyDue.push(tick + ZOMBIE_ALLY_RESPAWN_TICKS);
    return true;
  }

  /** Keeps ZOMBIE_ALLIES officers on the street while a game is on: all of them at the start, replacements as they fall. */
  private callAllies(up: readonly { x: number; z: number }[], tick: number): void {
    const phase = this.waves.phase;
    if (phase === 'idle' || phase === 'over' || !up.length) return;
    let standing = 0;
    for (const a of this.allies.values()) if (a.health > 0) standing++;
    if (standing + this.allyDue.length < ZOMBIE_ALLIES) for (let i = standing + this.allyDue.length; i < ZOMBIE_ALLIES; i++) this.allyDue.push(tick);
    for (let i = 0; i < this.allyDue.length; i++) {
      if (this.allyDue[i]! > tick) continue;
      if (!this.spawnAlly(up)) break;
      this.allyDue.splice(i--, 1);
    }
  }

  private spawnAlly(up: readonly { x: number; z: number }[]): boolean {
    let node: WalkNode | undefined;
    for (let tries = 0; tries < SPAWN_TRIES && !node; tries++) {
      const n = this.nodes[this.rng.int(0, this.nodes.length)]!;
      let nearest = Infinity;
      for (const p of up) nearest = Math.min(nearest, Math.hypot(p.x - n.x, p.z - n.z));
      if (nearest >= ALLY_ARRIVE_MIN && nearest <= ALLY_ARRIVE_MAX && n.edges.length) node = n;
    }
    // No corner at the right distance (a small map): come in from the one nearest the first player.
    node ??= this.nodes[this.nearestNode(up[0]!.x, up[0]!.z)];
    if (!node) return false;
    const id = this.nextAllyId++;
    if (this.nextAllyId >= ZOMBIE_ALLY_ID_END) this.nextAllyId = ZOMBIE_ALLY_ID_BASE;
    this.allies.set(id, { id, x: node.x, y: this.sim.physics.roadAt(node.x, node.z), z: node.z, yaw: 0, health: ZOMBIE_ALLY_HEALTH, speed: 0, aim: 0, to: node.id, nextSense: 0, nextShot: 0, downUntil: 0, diedAt: 0 });
    return true;
  }

  /**
   * An allied officer's turn: a few times a second they pick the nearest of the infected in range that they can see
   * (sight checks only for the nearest three), then stand and shoot it, backing off when it gets close. With nothing
   * to shoot they keep near the nearest player.
   */
  private actAlly(a: Ally, up: readonly { id: number; x: number; z: number }[], tick: number): void {
    if (a.downUntil) {
      if (tick < a.downUntil) return;
      a.downUntil = 0;
    }
    if (tick >= a.nextSense) {
      a.nextSense = tick + ALLY_SENSE_TICKS;
      a.aim = this.sight(a);
    }
    let target = a.aim ? this.zombies.get(a.aim) : undefined;
    if (target && target.health <= 0) {
      a.aim = this.sight(a);
      target = a.aim ? this.zombies.get(a.aim) : undefined;
    }
    if (target) {
      const dx = target.x - a.x;
      const dz = target.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > ZOMBIE_ALLY_RANGE * 0.7) this.stepAlly(a, target.x, target.z, d - ZOMBIE_ALLY_RANGE * 0.6, ALLY_RUN_SPEED);
      else if (d < ALLY_BACK_OFF) this.stepAlly(a, a.x - dx, a.z - dz, ALLY_BACK_OFF - d, ALLY_WALK_SPEED * 1.5);
      else this.stepAlly(a, a.x, a.z, 0, 0);
      a.yaw = Math.atan2(-dx, -dz);
      if (tick >= a.nextShot && d <= ZOMBIE_ALLY_RANGE) {
        a.nextShot = tick + ZOMBIE_ALLY_SHOT_TICKS;
        const hit = this.rng.next() < ZOMBIE_ALLY_ACCURACY;
        const miss = hit ? 0 : 0.6 + this.rng.next() * 0.6;
        const side = this.rng.next() < 0.5 ? -1 : 1;
        const from: [number, number, number] = [a.x, a.y + EYE, a.z];
        if (hit) {
          // A hit lands somewhere on the body; a killing one to a limb or the head takes it off.
          const zone = aimedZone(a.id, target.id, tick);
          const shot: ShotEvent = { shooter: a.id, from, to: zonePoint(target, zone), target: target.id, head: zone === HitZone.Head, zone };
          if (this.damage(target.id, ZOMBIE_ALLY_DAMAGE, tick) && severs(zone)) shot.sever = true;
          this.host.shot(shot);
        } else {
          // A miss goes past the shoulder, across the line of fire.
          const to: [number, number, number] = [target.x + (dz / (d || 1)) * miss * side, target.y + CHEST, target.z - (dx / (d || 1)) * miss * side];
          this.host.shot({ shooter: a.id, from, to, target: 0, head: false });
        }
      }
      return;
    }
    // Nothing in sight: go after the nearest of the infected about (by the sidewalks), or walk a patrol near the players.
    let prey: Zombie | undefined;
    let best = ALLY_HUNT;
    for (const z of this.living) {
      if (z.health <= 0) continue;
      const d = Math.hypot(z.x - a.x, z.z - a.z);
      if (d < best) {
        best = d;
        prey = z;
      }
    }
    let node = this.nodes[a.to]!;
    const arrived = Math.hypot(node.x - a.x, node.z - a.z) < NODE_ARRIVE;
    if (prey) {
      if (best <= STRAIGHT_RANGE) {
        this.stepAlly(a, prey.x, prey.z, best - ZOMBIE_ALLY_RANGE * 0.3, ALLY_RUN_SPEED);
        a.yaw = Math.atan2(-(prey.x - a.x), -(prey.z - a.z));
        a.to = this.nearestNode(a.x, a.z);
        return;
      }
      if (arrived) {
        const next = this.routeTo(prey.id, prey.x, prey.z, tick).next[a.to]!;
        if (next >= 0) a.to = next;
        node = this.nodes[a.to]!;
      }
      this.stepAlly(a, node.x, node.z, Math.hypot(node.x - a.x, node.z - a.z), ALLY_RUN_SPEED);
      a.yaw = Math.atan2(-(node.x - a.x), -(node.z - a.z));
      return;
    }
    if (arrived) a.to = this.patrolStep(a.to, up, tick);
    node = this.nodes[a.to]!;
    this.stepAlly(a, node.x, node.z, Math.hypot(node.x - a.x, node.z - a.z), ALLY_WALK_SPEED);
    if (a.speed > 0.05) a.yaw = Math.atan2(-(node.x - a.x), -(node.z - a.z));
  }

  /**
   * The next corner of an officer's patrol from `at`: a random neighbour, but not one that takes them further than
   * ALLY_PATROL from every player (then the one that heads back towards the nearest player).
   */
  private patrolStep(at: number, up: readonly { id: number; x: number; z: number }[], tick: number): number {
    const edges = this.nodes[at]!.edges;
    if (!edges.length) return at;
    const pick = edges[this.rng.int(0, edges.length)]!.to;
    const n = this.nodes[pick]!;
    let near: { id: number; x: number; z: number } | undefined;
    let best = Infinity;
    for (const p of up) {
      const d = Math.hypot(p.x - n.x, p.z - n.z);
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (!near || best <= ALLY_PATROL) return pick;
    const back = this.routeTo(near.id, near.x, near.z, tick).next[at]!;
    return back >= 0 ? back : pick;
  }

  /** Moves an officer up to `gap` metres towards (tx, tz), easing to `want` m/s and leaning away from colleagues. */
  private stepAlly(a: Ally, tx: number, tz: number, gap: number, want: number): void {
    let dx = 0;
    let dz = 0;
    if (gap <= 0.05) a.speed = 0;
    else {
      a.speed += Math.max(-8 * TICK_DT, Math.min(8 * TICK_DT, want - a.speed));
      const len = Math.hypot(tx - a.x, tz - a.z) || 1;
      const step = Math.min(gap, a.speed * TICK_DT);
      dx = ((tx - a.x) / len) * step;
      dz = ((tz - a.z) / len) * step;
    }
    // Standing or moving, they don't stack on a colleague.
    for (const m of this.allies.values()) {
      if (m === a || m.health <= 0) continue;
      const d = Math.hypot(a.x - m.x, a.z - m.z);
      if (d < ALLY_SEPARATE && d > 0.01) {
        dx += ((a.x - m.x) / d) * (ALLY_SEPARATE - d) * 0.1;
        dz += ((a.z - m.z) / d) * (ALLY_SEPARATE - d) * 0.1;
      }
    }
    a.x += dx;
    a.z += dz;
  }

  /** The nearest living zombie in range with a clear line from the officer's eye to its chest, or 0. */
  private sight(a: Ally): number {
    const near: { z: Zombie; d: number }[] = [];
    for (const z of this.living) {
      if (z.health <= 0) continue;
      const d = Math.hypot(z.x - a.x, z.z - a.z);
      if (d <= ZOMBIE_ALLY_RANGE) near.push({ z, d });
    }
    near.sort((p, q) => p.d - q.d || p.z.id - q.z.id);
    for (let i = 0; i < Math.min(3, near.length); i++) {
      const z = near[i]!.z;
      if (this.clear(a.x, a.y + EYE, a.z, z.x, z.y + CHEST, z.z)) return z.id;
    }
    return 0;
  }

  /** Nothing solid (walls, cars) between two points. */
  private clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return true;
    return !this.sim.physics.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3);
  }

  /** The hop table towards a player's nearest sidewalk node, rebuilt when they have moved on or it has aged. */
  private routeTo(id: number, x: number, z: number, tick: number): Route {
    const old = this.routes.get(id);
    if (old && tick - old.at < ROUTE_REFRESH_TICKS) return old;
    const goal = this.nearestNode(x, z);
    if (old && old.goal === goal) {
      old.at = tick;
      return old;
    }
    const route: Route = { goal, next: this.hopsTo(goal), at: tick };
    this.routes.set(id, route);
    return route;
  }

  private nearestNode(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i]!;
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** For every node, the neighbour one hop closer to `goal` (breadth first over the whole graph). */
  private hopsTo(goal: number): Int32Array {
    const next = new Int32Array(this.nodes.length).fill(-1);
    const seen = new Uint8Array(this.nodes.length);
    const queue = [goal];
    seen[goal] = 1;
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head]!;
      for (const e of this.nodes[at]!.edges) {
        if (seen[e.to]) continue;
        seen[e.to] = 1;
        next[e.to] = at;
        queue.push(e.to);
      }
    }
    return next;
  }
}
