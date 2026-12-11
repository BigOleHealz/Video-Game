import {
  carFootprintExit,
  createRng,
  DOG_CARRY_FORWARD,
  DOG_CARRY_HEIGHT,
  DOG_HEALTH,
  DOG_K9_COAT,
  DOG_PET_COATS,
  DOG_KICK_DAMAGE,
  DOG_KICK_SPEED,
  DOG_KICK_TICKS,
  DOG_PICKUP_REACH,
  DOG_SWIM_DRAFT,
  DOG_THROW_LOFT,
  DOG_THROW_SPEED,
  DOG_ID_BASE,
  DOG_ID_END,
  DOG_RUN,
  DOG_TROT,
  DogAct,
  dogZone,
  inStompReach,
  isAircraft,
  isBoat,
  inWater,
  isDead,
  KNOCKDOWN_TICKS,
  onLand,
  PERSON_RADIUS,
  RUNOVER_SPEED,
  STOMP_DOG_DISTANCE,
  STOMP_REACH,
  TICK_DT,
  traceDog,
  WATER_LEVEL,
  type DogSnapshot,
  type HitZone,
  type Ray,
  type Rng,
  type Simulation,
  type Target,
} from '@game/shared';
import { dogCanWade, dogOutOnBeach, dogSwimField, type DogSwimField } from './dog-swim';
import { slide } from './knockback';
import type { DogOwner } from './pedestrians';

/** Dogs out at once: about one walker in four has one. */
export const dogsFor = (peds: number): number => Math.round(peds * 0.27);
/** The leash: the most a dog strays from the hand holding it (m). */
export const LEASH = 2;
/** A dog this far from its leashed walker (a car shoved one, a slide) is pulled back, not drawn on a ten-metre leash. */
const LEASH_SNAP = 6;
/** New dogs appear only with walkers this far from every player (as new people do). */
const SPAWN_CLEAR = 35;
/** A dead dog lies this long before it's cleared, like a person. */
const BODY_TICKS = 20 * 30;
/** Share of dogs that go for whoever started the trouble rather than bark or bolt (fixed per dog). */
export const BRAVE_SHARE = 0.4;
/** A brave dog goes for someone within this of it, if it saw them start trouble in the last ALARM_MEMORY ticks. */
export const ATTACK_RANGE = 25;
const ALARM_MEMORY = 5 * 30;
/** An attack ends after this long, past this distance, or once the target is in a moving car. */
const ATTACK_TICKS = 15 * 30;
const ATTACK_GIVE_UP = 35;
const ESCAPE_SPEED = 3;
/** Bites: reach (centre to centre), the lunge before the jaws close, damage and how often. */
export const BITE_REACH = 0.95;
export const BITE_WINDUP = 6;
export const BITE_DAMAGE = 9;
const BITE_TICKS = 26;
/** Barking at trouble lasts this long; a dog barks at someone running past within BARK_RANGE. */
const BARK_TICKS = 3 * 30;
const BARK_RANGE = 4.5;
const BARK_SPRINT = 4.5;
/** A hurt dog whimpers this long. */
const WHIMPER_TICKS = 45;
/** A lost dog (its walker gone) waits this long at least, then leaves once nobody is near enough to see it go. */
const LOST_TICKS = 40 * 30;
/** Wall probe while running: above kerbs, with a little skin. */
const PROBE_Y = 0.35;
const SKIN = 0.3;
/** How far a standing dog is eased out of a car in a tick (m). */
const CAR_NUDGE = 0.15;
const CAR_REACH = 4;
/** Below this many m/s the dog is standing still. */
const STILL = 0.15;

/** Thrown: gravity (m/s²), and the impact speeds (m/s) a landing or a wall starts to hurt at, and how much per m/s over. */
const GRAVITY = 9.81;
const LAND_HURTS = 7.5;
const LAND_DAMAGE = 9;
const WALL_HURTS = 6;
const WALL_DAMAGE = 6;
/** The body's middle above its feet, and its radius, for a thrown dog meeting walls, roofs and the ground. */
const FLY_BODY = 0.3;
const FLY_RADIUS = 0.22;
/** A throw that never comes down (out over the map's edge) ends after this long. */
const FLY_TICKS = 8 * 30;
/** Landing knocks it flat this long (it ragdolls on the clients), longer from higher. */
const LAND_DOWN = 40;
/** A swimming dog paddles this fast (m/s); with no beach to reach, it looks this far for a seawall and scrambles over once this close. */
const SWIM_SPEED = 1.1;
/** Wading up out of the shallows (m/s). */
const WADE_SPEED = 1.6;
const SHORE_LOOK = 120;
const SHORE_REACH = 0.6;
/** A swimmer with a frenzy about it thrashes where it is (share of its paddling left), the sharks within which it's in it, and what takes it. */
const PANIC_SPEED = 0.12;
const FRENZY_NEAR = 16;
const MAUL_RANGE = 3.2;
const MAUL_AFTER = 2 * 30;
const MAUL_LATE_RANGE = 8;
const MAUL_LATE_AFTER = 6 * 30;
/** How far behind its walker a dog that got loose still runs back to them, rather than getting lost. */
const RETURN_RANGE = 70;
/**
 * Police K9s: the most out in a room at once, how close (with a clear view) a handler's dog has to be to its suspect to
 * be let off the leash, how long it keeps after them and how far it chases before it comes back to heel. Every
 * K9_TAKEDOWN-th bite drags them to the ground.
 */
export const K9_MAX = 2;
export const K9_RELEASE = 22;
const K9_ATTACK_TICKS = 30 * 30;
const K9_GIVE_UP = 60;
export const K9_TAKEDOWN = 3;
/** How long (ticks) a dog put down or landing whimpers before it goes back to what it was doing. */
const SHAKEN_TICKS = 60;
/** How fast a dog is dragged onto its mark when it's pinned for a stomp (m/s). */
const PIN_SPEED = 6;

type Mode = 'leash' | 'attack' | 'lost' | 'carried' | 'thrown' | 'swim' | 'pinned';

interface Dog {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  health: number;
  coat: number;
  owner: number;
  mode: Mode;
  act: DogAct;
  /** The tick the current bark, whimper or sit ends (0 for none). */
  actUntil: number;
  brave: boolean;
  /** Where on the leash it is drawn to: an angle about the walker's facing and a distance from them. */
  angle: number;
  reach: number;
  nextWander: number;
  /** Tick it last sat still, to sit down after a while. */
  stillSince: number;
  /** The player who started trouble near it, and when. */
  culprit: number;
  alarmAt: number;
  target: number;
  attackUntil: number;
  nextBite: number;
  biteAt: number;
  downUntil: number;
  kvx: number;
  kvz: number;
  diedAt: number;
  /** Where a lost dog waits (by its walker's body, or where they were taken), and from when. */
  homeX: number;
  homeZ: number;
  lostAt: number;
  /** Tied up at a post (outside a shop, or an e2e test's): waits at home for good, never wandering off. */
  tied: boolean;
  /** A police K9: its owner is an officer, and it's let off the leash at `suspect` (a player) when they're in reach. */
  k9: boolean;
  suspect: number;
  /** Bites landed this attack (every K9_TAKEDOWN-th from a K9 takes them down). */
  bites: number;
  /** The player carrying it ('carried'), or who threw it ('thrown', 'swim': they get the blame for what it lands on). */
  carrier: number;
  /** Flight velocity while thrown (m/s), and the tick it left the arms. */
  vx: number;
  vy: number;
  vz: number;
  thrownAt: number;
  /** Where a swimming dog is making for: the nearest shore it found when it went in. */
  shoreX: number;
  shoreZ: number;
  /** Positions over the last REWIND ticks, by tick % REWIND, for shots traced as the shooter saw it. */
  hx: Float32Array;
  hz: Float32Array;
  hyaw: Float32Array;
}

const REWIND = 16;

/** What dogs need from the rest of the room. */
export interface DogHooks {
  /** The person walking a dog, as the dog sees them, or null once they're gone. */
  walker(id: number, tick: number): DogOwner | null;
  /** Living calm walkers who could be out with a dog. */
  walkers(tick: number, out: number[]): void;
  /** A bite lands on a player (the room hurts them; `takedown`: a K9's, which drags them down too). */
  bite(dog: number, player: number, tick: number, takedown?: boolean): void;
  /** Whether a dog is on fire (combat's burning state): it slips its leash and bolts until it goes out or drops. */
  burning?(dog: number): boolean;
  /** A player picked up someone's dog (its walker, `owner`, sees it go: the room scares them). */
  stolen?(dog: number, owner: number, player: number, tick: number): void;
  /** A thrown dog hit the ground or a wall hard enough to hurt (the room applies it, so a kill counts like any other). */
  hurt?(dog: number, amount: number, thrower: number, tick: number): void;
  /** A dog in the bay (it just landed there, or sharks have just killed it): blood for the sharks (the room chums the water). */
  bleeding?(dog: number, x: number, z: number, tick: number, killed: boolean): void;
  /** Distance to the nearest shark in a feeding frenzy (Infinity if none). */
  sharkDistance?(x: number, z: number): number;
}

/**
 * Dogs walked on leashes by pedestrians. Kinematic like the people (no physics bodies): each tick a leashed dog trots to
 * a spot about its walker (sniffing ahead, lagging, at heel), held within LEASH; a walker who stops has their dog sit or
 * sniff about. Trouble nearby (gunfire, a blast, its walker hurt) makes a brave dog slip the leash and go for whoever
 * started it, biting until they get away; the rest bark, or bolt alongside their fleeing walker. A dog whose walker is
 * killed stays by the body, whimpering. Dogs can be shot (with the people's hit zones, so gore takes legs and heads),
 * blown up, run over and beaten, and lie as ragdolls on the clients.
 *
 * Players can kick a dog (fists swung at one: it's sent sprawling, whimpering), pick one up with the use key and carry
 * it in their arms, put it down again, or throw it with the trigger: it flies on a ballistic arc, lands hard (hurt or
 * killed by a long drop, off a bridge onto the street), splashes into the bay and swims for the shore, or comes down
 * in a fire and burns. Once it's down it runs back to its walker if they're still about.
 */
export class Dogs {
  readonly dogs = new Map<number, Dog>();
  private nextId = DOG_ID_BASE;
  private readonly rng: Rng;
  private readonly alive: Dog[] = [];
  private readonly free: number[] = [];
  private readonly paddling: Dog[] = [];
  /** The way out of the bay by water (built with the room, not in the tick). */
  private readonly swimField: DogSwimField;

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: DogHooks,
    seed: number,
    readonly count: number,
  ) {
    this.rng = createRng(seed);
    this.swimField = dogSwimField(sim.layout.lands);
  }

  /** Gives the first walkers their dogs, wherever the players are (the room's start). */
  populate(tick: number): void {
    this.hooks.walkers(tick, this.free);
    for (let tries = 0; this.pets() < this.count && tries < this.count * 4 && this.free.length; tries++) {
      const pick = this.free.splice(this.rng.int(0, this.free.length), 1)[0]!;
      if (!this.walkedBy(pick)) this.spawn(pick, tick);
    }
  }

  /** Dogs that are walked, not police K9s nor tied up at a post (the room's `count` is of these). */
  private pets(): number {
    let n = 0;
    for (const d of this.dogs.values()) if (!d.k9 && !d.tied) n++;
    return n;
  }

  /**
   * A police K9 for officer `handler` (a walker the hooks know), after player `suspect`: at the officer's side on a
   * leash, let off it to go for the suspect once they're in reach. Returns its id, or 0 when the handler is gone.
   */
  k9(handler: number, suspect: number, tick: number): number {
    const id = this.spawn(handler, tick);
    const d = this.dogs.get(id);
    if (!d) return 0;
    d.k9 = true;
    d.brave = true;
    d.suspect = suspect;
    d.coat = DOG_K9_COAT;
    return id;
  }

  /** Whether a dog is a police K9 (killing one is killing a police officer, as far as the law goes). */
  isK9(id: number): boolean {
    return !!this.dogs.get(id)?.k9;
  }

  /** Living K9s: all of them, or those after one suspect. */
  k9s(suspect?: number): number {
    let n = 0;
    for (const d of this.dogs.values()) if (d.k9 && d.health > 0 && (suspect === undefined || d.suspect === suspect)) n++;
    return n;
  }

  private walkedBy(owner: number): boolean {
    for (const d of this.dogs.values()) if (d.owner === owner) return true;
    return false;
  }

  /** A dog for walker `owner`, at their heel. Returns its id, or 0 when they're gone. */
  spawn(owner: number, tick: number): number {
    const w = this.hooks.walker(owner, tick);
    if (!w?.alive) return 0;
    let id = this.nextId;
    for (let i = 0; this.dogs.has(id) && i < DOG_ID_END - DOG_ID_BASE; i++) id = id + 1 >= DOG_ID_END ? DOG_ID_BASE : id + 1;
    if (this.dogs.has(id)) return 0;
    this.nextId = id + 1 >= DOG_ID_END ? DOG_ID_BASE : id + 1;
    const side = this.rng.next() < 0.5 ? -1 : 1;
    const dog: Dog = {
      id, x: w.x, y: w.y, z: w.z, yaw: w.yaw, speed: 0, health: DOG_HEALTH, coat: this.rng.int(0, DOG_PET_COATS), owner, mode: 'leash', act: DogAct.Move,
      actUntil: 0, brave: this.rng.next() < BRAVE_SHARE, angle: side * 0.6, reach: 1.1, nextWander: tick, stillSince: tick, culprit: 0, alarmAt: -1e9,
      target: 0, attackUntil: 0, nextBite: 0, biteAt: 0, downUntil: 0, kvx: 0, kvz: 0, diedAt: 0, homeX: 0, homeZ: 0, lostAt: 0, tied: false,
      carrier: 0, vx: 0, vy: 0, vz: 0, thrownAt: 0, shoreX: 0, shoreZ: 0, k9: false, suspect: 0, bites: 0,
      hx: new Float32Array(REWIND), hz: new Float32Array(REWIND), hyaw: new Float32Array(REWIND),
    };
    // At the walker's side from the first tick, not inside them.
    const fx = -Math.sin(w.yaw);
    const fz = -Math.cos(w.yaw);
    dog.x = w.x + (fx * Math.cos(dog.angle) - fz * Math.sin(dog.angle)) * 0.8;
    dog.z = w.z + (fz * Math.cos(dog.angle) + fx * Math.sin(dog.angle)) * 0.8;
    this.record(dog, tick, true);
    this.dogs.set(id, dog);
    this.alive.push(dog);
    return id;
  }

  /**
   * A dog tied up at (x, z), facing `yaw`, with no walker: it stays there (barking, biting if brave and provoked, and
   * back to its post after). For end-to-end tests that need a dog that stays put, like PED_AT. Returns its id.
   */
  tie(x: number, z: number, yaw: number, tick: number, coat = 0): number {
    const id = this.spawnLoose(x, z, yaw, tick, coat);
    const d = this.dogs.get(id)!;
    d.tied = true;
    return id;
  }

  private spawnLoose(x: number, z: number, yaw: number, tick: number, coat: number): number {
    let id = this.nextId;
    for (let i = 0; this.dogs.has(id) && i < DOG_ID_END - DOG_ID_BASE; i++) id = id + 1 >= DOG_ID_END ? DOG_ID_BASE : id + 1;
    this.nextId = id + 1 >= DOG_ID_END ? DOG_ID_BASE : id + 1;
    const dog: Dog = {
      id, x, y: this.sim.physics.roadAt(x, z), z, yaw, speed: 0, health: DOG_HEALTH, coat: coat % DOG_PET_COATS, owner: 0, mode: 'lost', act: DogAct.Move,
      actUntil: 0, brave: false, angle: 0, reach: 1, nextWander: tick, stillSince: tick, culprit: 0, alarmAt: -1e9,
      target: 0, attackUntil: 0, nextBite: 0, biteAt: 0, downUntil: 0, kvx: 0, kvz: 0, diedAt: 0, homeX: x, homeZ: z, lostAt: tick, tied: false,
      carrier: 0, vx: 0, vy: 0, vz: 0, thrownAt: 0, shoreX: x, shoreZ: z, k9: false, suspect: 0, bites: 0,
      hx: new Float32Array(REWIND), hz: new Float32Array(REWIND), hyaw: new Float32Array(REWIND),
    };
    this.record(dog, tick, true);
    this.dogs.set(id, dog);
    this.alive.push(dog);
    return id;
  }

  /** Makes a dog brave (goes for trouble) or not: tests pin it. */
  setBrave(id: number, brave: boolean): void {
    const d = this.dogs.get(id);
    if (d) d.brave = brave;
  }

  owns(id: number): boolean {
    return this.dogs.has(id);
  }

  /** Takes a dog away for good (a camp's tied dogs once no player is near: pilar-camp-people.ts). */
  dismiss(id: number): void {
    this.dogs.delete(id);
  }

  isAlive(id: number): boolean {
    return (this.dogs.get(id)?.health ?? 0) > 0;
  }

  /** The living dogs as melee and blast targets (live objects: read them, don't keep them). */
  targets(): readonly Target[] {
    return this.alive;
  }

  /** Dogs lying in the road (dead or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const d of this.dogs.values()) if ((d.health <= 0 || d.downUntil) && d.mode !== 'thrown' && d.mode !== 'carried') out.push(d);
  }

  /**
   * The first living dog a round along `ray` meets within `max`, traced where the shooter saw it (`view`, a past tick),
   * with the zone it went into. `dropped` keeps one a pellet of the same shell just killed in the way of the rest.
   */
  trace(ray: Ray, max: number, view: number, tick: number, dropped?: ReadonlySet<number>): { id: number; t: number; head: boolean; zone: HitZone } | null {
    let best: { id: number; t: number; head: boolean; zone: HitZone } | null = null;
    const back = Math.max(0, Math.min(REWIND - 1, tick - view));
    const pose = this.pose;
    for (const d of this.dogs.values()) {
      if (d.health <= 0 && !dropped?.has(d.id)) continue;
      if (d.downUntil || d.mode === 'carried' || d.mode === 'thrown') continue;
      const slot = ((view % REWIND) + REWIND) % REWIND;
      const fresh = back === 0;
      pose.x = fresh ? d.x : d.hx[slot]!;
      pose.z = fresh ? d.z : d.hz[slot]!;
      pose.yaw = fresh ? d.yaw : d.hyaw[slot]!;
      pose.y = d.y;
      // The cheap test first: most dogs are nowhere near the ray.
      const ox = pose.x - ray.ox;
      const oz = pose.z - ray.oz;
      const along = ox * ray.dx + oz * ray.dz;
      if (along < -1 || along > max + 1) continue;
      const hit = traceDog(ray, pose);
      if (!hit || hit.t > max || (best && hit.t >= best.t)) continue;
      const at = { x: ray.ox + ray.dx * hit.t, y: ray.oy + ray.dy * hit.t, z: ray.oz + ray.dz * hit.t };
      best = { id: d.id, t: hit.t, head: hit.head, zone: dogZone(pose, at.x, at.y, at.z, hit.head) };
    }
    return best;
  }
  private readonly pose = { x: 0, y: 0, z: 0, yaw: 0 };

  /** Damage to a dog. Returns true when it killed it. A living one yelps and, if brave, turns on `attacker`. */
  damage(id: number, amount: number, tick: number, attacker = 0): boolean {
    const d = this.dogs.get(id);
    if (!d || d.health <= 0) return false;
    d.health = Math.max(0, d.health - amount);
    if (d.health === 0) {
      d.diedAt = tick;
      d.downUntil = 0;
      d.speed = 0;
      return true;
    }
    if (attacker && this.sim.players.has(attacker)) {
      d.culprit = attacker;
      d.alarmAt = tick;
      if (d.brave && d.mode !== 'attack' && d.mode !== 'swim' && d.mode !== 'pinned') this.attack(d, attacker, tick);
    }
    if (d.mode !== 'attack') {
      d.act = DogAct.Whimper;
      d.actUntil = tick + WHIMPER_TICKS;
    }
    return false;
  }

  /** Living dogs swimming in the bay, not yet wading out (what a shark frenzy goes after). */
  swimmers(): { x: number; z: number }[] {
    this.paddling.length = 0;
    for (const d of this.dogs.values()) if (d.mode === 'swim' && d.health > 0 && d.act === DogAct.Swim) this.paddling.push(d);
    return this.paddling;
  }

  /** Knocks a living dog off its feet for `ticks`, sliding at (vx, vz) (a car, a blast). */
  knockDown(id: number, tick: number, vx = 0, vz = 0, ticks = KNOCKDOWN_TICKS): void {
    const d = this.dogs.get(id);
    if (!d || d.health <= 0 || d.mode === 'carried' || d.mode === 'thrown' || d.mode === 'pinned') return;
    d.downUntil = tick + ticks;
    d.kvx = vx;
    d.kvz = vz;
    d.speed = 0;
    d.biteAt = 0;
  }

  /**
   * Trouble at (x, z) (gunfire, a blast, a fight) started by player `culprit` (0 for nobody known): dogs within `radius`
   * hear it. Brave ones close enough go for the culprit; the rest bark (or run, with their walker).
   */
  alarm(x: number, z: number, radius: number, tick: number, culprit = 0): void {
    for (const d of this.alive) {
      if (d.downUntil || d.mode === 'swim' || d.mode === 'pinned') continue;
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist >= radius) continue;
      if (culprit && this.sim.players.has(culprit)) {
        d.culprit = culprit;
        d.alarmAt = tick;
      }
      if (d.mode === 'attack') continue;
      const c = culprit ? this.sim.players.get(culprit) : undefined;
      if (d.brave && c && !isDead(c) && !c.vehicle && Math.hypot(c.x - d.x, c.z - d.z) < ATTACK_RANGE) this.attack(d, culprit, tick);
      else if (d.act !== DogAct.Whimper || d.actUntil <= tick) {
        d.act = DogAct.Bark;
        d.actUntil = tick + BARK_TICKS;
      }
    }
  }

  private attack(d: Dog, player: number, tick: number): void {
    d.mode = 'attack';
    d.target = player;
    d.attackUntil = tick + (d.k9 ? K9_ATTACK_TICKS : ATTACK_TICKS);
    d.bites = 0;
    d.nextBite = tick;
    d.biteAt = 0;
    d.act = DogAct.Attack;
    d.actUntil = 0;
  }

  /** Who is going for whom (dog id to player), for tests. */
  attackers(): Map<number, number> {
    const out = new Map<number, number>();
    for (const d of this.dogs.values()) if (d.mode === 'attack' && d.health > 0) out.set(d.id, d.target);
    return out;
  }

  step(tick: number): void {
    for (const d of this.dogs.values()) {
      if (d.health <= 0) {
        if (tick - d.diedAt >= BODY_TICKS) this.dogs.delete(d.id);
        continue;
      }
      if (d.downUntil) {
        if (tick < d.downUntil) {
          slide(this.sim, d);
          this.record(d, tick);
          continue;
        }
        d.downUntil = 0;
        // Up again: a brave dog goes back for whoever did it, the rest whimper.
        const c = this.sim.players.get(d.culprit);
        if (d.brave && c && !isDead(c) && tick - d.alarmAt < ALARM_MEMORY && d.mode !== 'attack') this.attack(d, d.culprit, tick);
        else if (d.mode !== 'attack') {
          d.act = DogAct.Whimper;
          d.actUntil = tick + WHIMPER_TICKS;
        }
      }
      const px = d.x;
      const pz = d.z;
      if (d.mode === 'carried' || d.mode === 'thrown') {
        if (d.mode === 'carried') this.carry(d, tick);
        else this.fly(d, tick);
        d.speed = 0;
        this.record(d, tick);
        continue;
      }
      if (d.mode === 'pinned') {
        this.hold(d, tick);
        d.speed = 0;
        this.record(d, tick);
        continue;
      }
      if (d.mode === 'swim') this.swim(d, tick);
      else if (this.hooks.burning?.(d.id)) this.bolt(d, tick);
      else if (d.mode === 'attack') this.chase(d, tick);
      else if (d.mode === 'leash') this.heel(d, tick);
      else if (d.mode === 'lost') this.wait(d, tick);
      if (!this.dogs.has(d.id)) continue;
      if (d.act !== DogAct.Attack && d.act !== DogAct.Bite && d.actUntil && tick >= d.actUntil) {
        d.act = DogAct.Move;
        d.actUntil = 0;
      }
      d.speed = Math.hypot(d.x - px, d.z - pz) / TICK_DT;
      if (d.speed < STILL) d.speed = 0;
      this.record(d, tick);
    }
    this.keepOutOfCars();
    this.alive.length = 0;
    for (const d of this.dogs.values()) {
      if (d.mode === 'carried' || d.mode === 'thrown') continue;
      if (d.mode !== 'swim') d.y = this.sim.physics.roadAt(d.x, d.z);
      if (d.health > 0) this.alive.push(d);
    }
    if (tick % 30 === 15 && this.pets() < this.count) this.top(tick);
  }

  /** A new dog for a walker nobody can see from where they stand (as new people appear out of sight). */
  private top(tick: number): void {
    this.hooks.walkers(tick, this.free);
    for (let tries = 0; tries < 4 && this.free.length; tries++) {
      const owner = this.free[this.rng.int(0, this.free.length)]!;
      const w = this.hooks.walker(owner, tick);
      if (!w || this.walkedBy(owner)) continue;
      let seen = false;
      for (const p of this.sim.players.values()) if (Math.hypot(p.x - w.x, p.z - w.z) < SPAWN_CLEAR) seen = true;
      if (seen) continue;
      this.spawn(owner, tick);
      return;
    }
  }

  /** On the leash: to a spot about the walker, sniffing about, sitting when they wait; running with them when they run. */
  private heel(d: Dog, tick: number): void {
    const w = this.hooks.walker(d.owner, tick);
    if (!w || !w.alive) {
      this.lose(d, w, tick);
      return;
    }
    // Their walker hurt or knocked down near trouble: a brave dog that knows who did it goes for them.
    if (w.down && d.brave && tick - d.alarmAt < ALARM_MEMORY) {
      const c = this.sim.players.get(d.culprit);
      if (c && !isDead(c) && !c.vehicle && Math.hypot(c.x - d.x, c.z - d.z) < ATTACK_RANGE) {
        this.attack(d, d.culprit, tick);
        return;
      }
    }
    if (d.k9 && this.unleash(d, tick)) return;
    const fx = -Math.sin(w.yaw);
    const fz = -Math.cos(w.yaw);
    const moving = w.speed > 0.2;
    if (w.fleeing) {
      // Running for it: at their side.
      d.angle = d.angle >= 0 ? 0.9 : -0.9;
      d.reach = 0.9;
    } else if (tick >= d.nextWander) {
      // A new spot on the leash: out ahead sniffing, at heel, or lagging behind at something interesting.
      const r = this.rng.next();
      const side = d.angle >= 0 ? 1 : -1;
      if (r < 0.35) {
        d.angle = side * (0.25 + this.rng.next() * 0.5);
        d.reach = 1.4 + this.rng.next() * 0.5;
      } else if (r < 0.75) {
        d.angle = side * (1.2 + this.rng.next() * 0.4);
        d.reach = 0.75 + this.rng.next() * 0.3;
      } else if (r < 0.9) {
        d.angle = side * (2.2 + this.rng.next() * 0.6);
        d.reach = 1.2 + this.rng.next() * 0.6;
      } else {
        // Over to the other side.
        d.angle = -side * (1 + this.rng.next() * 0.5);
        d.reach = 0.9;
      }
      d.nextWander = tick + 75 + this.rng.int(0, 120);
      if (!moving && this.rng.next() < 0.4 && d.act === DogAct.Move) {
        d.act = DogAct.Sniff;
        d.actUntil = tick + 45 + this.rng.int(0, 60);
      }
    }
    // The spot about the walker, kept out of walls between them and it.
    const ca = Math.cos(d.angle);
    const sa = Math.sin(d.angle);
    let gx = (fx * ca - fz * sa) * d.reach;
    let gz = (fz * ca + fx * sa) * d.reach;
    const glen = Math.hypot(gx, gz) || 1;
    const hit = this.sim.physics.raycast(w.x, PROBE_Y, w.z, gx / glen, 0, gz / glen, glen + SKIN);
    if (hit) {
      const k = Math.max(0, hit.t - SKIN) / glen;
      gx *= k;
      gz *= k;
    }
    // Ahead of a walker on the move (they'll be there by the time it is).
    const lead = Math.min(w.speed, 6) * 0.25;
    const tx = w.x + gx + fx * lead;
    const tz = w.z + gz + fz * lead;
    const dx = tx - d.x;
    const dz = tz - d.z;
    const dist = Math.hypot(dx, dz);
    // Keeps pace and catches up: never much slower than the walker.
    const max = Math.max(w.speed * 1.5, w.fleeing ? DOG_RUN : DOG_TROT) * TICK_DT;
    if (dist > 0.05) {
      const step = Math.min(dist, max, Math.max(dist * 0.25, 0.01));
      d.x += (dx / dist) * step;
      d.z += (dz / dist) * step;
      if (dist > 0.12) d.yaw = turn(d.yaw, Math.atan2(-dx, -dz), 0.35);
    } else if (!moving) d.yaw = turn(d.yaw, w.yaw, 0.05);
    // The leash holds it: never further from the hand than LEASH (and one shoved far off is pulled in).
    const ox = d.x - w.x;
    const oz = d.z - w.z;
    const off = Math.hypot(ox, oz);
    if (off > LEASH && off < LEASH_SNAP) {
      d.x = w.x + (ox / off) * LEASH;
      d.z = w.z + (oz / off) * LEASH;
    } else if (off >= LEASH_SNAP) {
      d.x += (-ox / off) * DOG_RUN * TICK_DT;
      d.z += (-oz / off) * DOG_RUN * TICK_DT;
    }
    if (w.cowering && tick - d.alarmAt < ALARM_MEMORY) {
      // Its walker cowering: it stands by them, barking at the trouble.
      d.act = DogAct.Bark;
      d.actUntil = tick + 15;
      const c = this.sim.players.get(d.culprit);
      if (c) d.yaw = turn(d.yaw, Math.atan2(-(c.x - d.x), -(c.z - d.z)), 0.3);
      return;
    }
    // Waiting with them a while: it sits.
    if (moving || w.fleeing) d.stillSince = tick;
    else if (tick - d.stillSince > 75 && d.act === DogAct.Move) {
      d.act = DogAct.Sit;
      d.actUntil = tick + 30 * 30;
    }
    if (moving && d.act === DogAct.Sit) {
      d.act = DogAct.Move;
      d.actUntil = 0;
    }
    if (d.act === DogAct.Move && tick % 15 === d.id % 15) this.barkAtRunners(d, tick);
  }

  /**
   * A K9 at heel: let off the leash at its suspect once they're on foot within K9_RELEASE with nothing in the way; until
   * then it barks at them whenever its handler has them in sight. True when it's gone for them.
   */
  private unleash(d: Dog, tick: number): boolean {
    const p = this.sim.players.get(d.suspect);
    if (!p || isDead(p) || p.vehicle || inWater(p)) return false;
    const dx = p.x - d.x;
    const dz = p.z - d.z;
    const dist = Math.hypot(dx, dz);
    if (dist > K9_RELEASE || tick % 5 !== d.id % 5) return false;
    if (dist > 0.5 && this.sim.physics.raycast(d.x, PROBE_Y + 0.4, d.z, dx / dist, 0, dz / dist, dist - 0.4)) return false;
    this.attack(d, d.suspect, tick);
    return true;
  }

  /** Someone sprinting close past a dog gets barked at. */
  private barkAtRunners(d: Dog, tick: number): void {
    for (const p of this.sim.players.values()) {
      if (p.vehicle || isDead(p) || Math.hypot(p.vx, p.vz) < BARK_SPRINT) continue;
      if (Math.hypot(p.x - d.x, p.z - d.z) > BARK_RANGE) continue;
      d.act = DogAct.Bark;
      d.actUntil = tick + 40;
      return;
    }
  }

  /** Off the leash and after someone: run at them, biting in reach, until they get away or it gives up. */
  private chase(d: Dog, tick: number): void {
    const t = this.sim.players.get(d.target);
    const car = t?.vehicle ? this.sim.vehicles.get(t.vehicle) : undefined;
    const tx = car ? car.x : t?.x ?? 0;
    const tz = car ? car.z : t?.z ?? 0;
    const dx = tx - d.x;
    const dz = tz - d.z;
    const dist = Math.hypot(dx, dz);
    if (!t || isDead(t) || dist > (d.k9 ? K9_GIVE_UP : ATTACK_GIVE_UP) || tick >= d.attackUntil || (car && Math.abs(car.speed) > ESCAPE_SPEED) || car && (isBoat(car) || isAircraft(car))) {
      // Back to its walker (or its post, or where it lost them).
      d.mode = d.owner ? 'leash' : 'lost';
      d.target = 0;
      d.biteAt = 0;
      d.act = DogAct.Move;
      d.alarmAt = -1e9;
      return;
    }
    d.yaw = turn(d.yaw, Math.atan2(-dx, -dz), 0.5);
    const reach = car ? 1.6 : BITE_REACH;
    if (d.biteAt && tick >= d.biteAt) {
      d.biteAt = 0;
      // A K9 holds back from someone already down (it stands over them, snarling) and drags them down every few bites.
      if (!car && dist <= reach * 1.3 && !(d.k9 && t.down)) {
        d.bites++;
        this.hooks.bite(d.id, d.target, tick, d.k9 && d.bites % K9_TAKEDOWN === 1);
      }
    }
    if (d.biteAt) {
      d.act = DogAct.Bite;
      return;
    }
    d.act = DogAct.Attack;
    if (dist > reach * 0.85) {
      const step = Math.min(dist - reach * 0.8, DOG_RUN * TICK_DT);
      const hit = this.sim.physics.raycast(d.x, PROBE_Y, d.z, dx / dist, 0, dz / dist, step + SKIN);
      const allowed = hit ? Math.max(0, hit.t - SKIN) : step;
      d.x += (dx / dist) * allowed;
      d.z += (dz / dist) * allowed;
      return;
    }
    if (!car && tick >= d.nextBite) {
      d.nextBite = tick + BITE_TICKS;
      d.biteAt = tick + BITE_WINDUP;
      d.act = DogAct.Bite;
    }
  }

  /**
   * On fire: off the leash (or out of an attack) and running flat out, veering, turning away from whatever it meets.
   * Where the fire goes out it is lost there, and waits. (Its walker lets go: the snapshot shows no owner once lost.)
   */
  private bolt(d: Dog, tick: number): void {
    if (d.mode !== 'lost') {
      d.mode = 'lost';
      d.lostAt = tick;
    }
    d.act = DogAct.Whimper;
    d.actUntil = tick + 30;
    d.biteAt = 0;
    // A tied dog can only writhe where it is.
    if (d.tied) return;
    d.yaw += (this.rng.next() - 0.5) * 0.25;
    const fx = -Math.sin(d.yaw);
    const fz = -Math.cos(d.yaw);
    const step = DOG_RUN * TICK_DT;
    const hit = this.sim.physics.raycast(d.x, PROBE_Y, d.z, fx, 0, fz, step + SKIN + 0.4);
    if (hit) {
      d.yaw += (this.rng.next() < 0.5 ? -1 : 1) * (1.2 + this.rng.next());
      return;
    }
    d.x += fx * step;
    d.z += fz * step;
    d.homeX = d.x;
    d.homeZ = d.z;
  }

  /** Its walker is gone: it waits where they fell, whimpering, and goes once nobody's near enough to see it leave. */
  private lose(d: Dog, w: DogOwner | null, tick: number): void {
    // A K9 whose handler went back to the car goes with them; one whose handler was killed goes for the suspect.
    if (d.k9 && !w) {
      this.dogs.delete(d.id);
      return;
    }
    if (d.k9) {
      d.culprit = d.suspect;
      d.alarmAt = tick;
    }
    d.mode = 'lost';
    d.homeX = w ? w.x : d.x;
    d.homeZ = w ? w.z : d.z;
    d.lostAt = tick;
    d.act = DogAct.Whimper;
    d.actUntil = tick + 4 * 30;
    // A brave dog that saw who did it goes for them.
    const c = this.sim.players.get(d.culprit);
    if (d.brave && c && !isDead(c) && !c.vehicle && tick - d.alarmAt < ALARM_MEMORY && Math.hypot(c.x - d.x, c.z - d.z) < ATTACK_RANGE) {
      this.attack(d, d.culprit, tick);
    }
  }

  private wait(d: Dog, tick: number): void {
    const dx = d.homeX - d.x;
    const dz = d.homeZ - d.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.9) {
      const step = Math.min(dist - 0.8, DOG_TROT * TICK_DT);
      d.x += (dx / dist) * step;
      d.z += (dz / dist) * step;
      d.yaw = turn(d.yaw, Math.atan2(-dx, -dz), 0.3);
    } else if (d.act === DogAct.Move && this.rng.next() < 0.01) {
      d.act = this.rng.next() < 0.6 ? DogAct.Whimper : DogAct.Sit;
      d.actUntil = tick + 60 + this.rng.int(0, 90);
    }
    if (d.tied) return;
    if (tick - d.lostAt < LOST_TICKS) return;
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - d.x, p.z - d.z) < SPAWN_CLEAR) return;
    this.dogs.delete(d.id);
  }

  /**
   * The trigger, each input: with a dog in their arms it throws it, and the trigger stays the dog's until it's let go
   * (so a held trigger doesn't fire the gun the moment the dog leaves). True while the dogs have the trigger.
   */
  fireInput(player: number, fire: boolean, yaw: number, pitch: number, tick: number): boolean {
    if (this.latched.has(player)) {
      if (!fire) this.latched.delete(player);
      return true;
    }
    if (!this.carrying(player)) return false;
    if (fire && this.throwDog(player, yaw, pitch, tick)) this.latched.add(player);
    return true;
  }
  private readonly latched = new Set<number>();

  /** A player gone from the room: the dog in their arms goes free, and their trigger is forgotten. */
  leave(player: number, tick: number): void {
    this.latched.delete(player);
    this.putDown(player, tick);
    this.unpin(player, tick);
  }

  /** The dog `player` has in their arms, or 0. */
  carrying(player: number): number {
    for (const d of this.dogs.values()) if (d.mode === 'carried' && d.carrier === player && d.health > 0) return d.id;
    return 0;
  }

  /**
   * The use key on foot: picks up the nearest standing dog in front of `player` within DOG_PICKUP_REACH (a walker's, a
   * lost one, even one going for them). True when they took one.
   */
  pickUp(player: number, tick: number): boolean {
    const p = this.sim.players.get(player);
    if (!p || isDead(p) || p.vehicle || p.down || inWater(p) || this.carrying(player)) return false;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    let best: Dog | null = null;
    let bestDist = DOG_PICKUP_REACH;
    for (const d of this.alive) {
      // A police K9 won't be picked up.
      if (d.downUntil || d.k9 || d.mode === 'swim' || Math.abs(d.y - p.y) > 1) continue;
      const dx = d.x - p.x;
      const dz = d.z - p.z;
      const dist = Math.hypot(dx, dz);
      // In front of them, or right at their feet.
      if (dist >= bestDist || (dist > 0.5 && (dx * fx + dz * fz) / dist < -0.1)) continue;
      best = d;
      bestDist = dist;
    }
    if (!best) return false;
    const owner = best.mode === 'leash' ? best.owner : 0;
    best.mode = 'carried';
    // Untied from its post (a shop's, or a test's) as it's lifted.
    best.tied = false;
    best.carrier = player;
    best.target = 0;
    best.biteAt = 0;
    best.act = DogAct.Carried;
    best.actUntil = 0;
    this.carry(best, tick);
    this.record(best, tick, true);
    if (owner) this.hooks.stolen?.(best.id, owner, player, tick);
    return true;
  }

  /**
   * The head-stomp finisher's grab: the nearest living dog within STOMP_REACH in front of `player` (one that's down, or
   * going for them, too) is pinned ahead of them. Returns its id, or 0 when there's none (or they can't: in a car, in the
   * water, hurt down, with a dog already in their arms).
   */
  pin(player: number, tick: number): number {
    const p = this.sim.players.get(player);
    if (!p || isDead(p) || p.vehicle || p.down || p.mode || p.ride || p.jack || inWater(p) || this.carrying(player) || this.pinned(player)) return 0;
    let best: Dog | null = null;
    let bestDist = STOMP_REACH;
    for (const d of this.alive) {
      if (d.mode === 'swim' || d.mode === 'pinned' || d.mode === 'carried' || d.mode === 'thrown' || Math.abs(d.y - p.y) > 1) continue;
      const dx = d.x - p.x;
      const dz = d.z - p.z;
      if (!inStompReach(dx, dz, p.yaw)) continue;
      const dist = Math.hypot(dx, dz);
      if (dist >= bestDist) continue;
      best = d;
      bestDist = dist;
    }
    if (!best) return 0;
    const owner = best.mode === 'leash' ? best.owner : 0;
    best.mode = 'pinned';
    best.tied = false;
    best.carrier = player;
    best.culprit = player;
    best.alarmAt = tick;
    best.target = 0;
    best.biteAt = 0;
    best.downUntil = 0;
    best.speed = 0;
    best.act = DogAct.Pinned;
    best.actUntil = 0;
    if (owner) this.hooks.stolen?.(best.id, owner, player, tick);
    // The stomper turns to face the dog they've got hold of.
    p.yaw = Math.atan2(-(best.x - p.x), -(best.z - p.z));
    return best.id;
  }

  /** The dog `player` has pinned under their boot, or 0. */
  pinned(player: number): number {
    for (const d of this.dogs.values()) if (d.mode === 'pinned' && d.carrier === player && d.health > 0) return d.id;
    return 0;
  }

  /** Lets go of the dog `player` has pinned (the stomp was called off): back on its feet, shaken. True when they had one. */
  unpin(player: number, tick: number): boolean {
    const d = this.dogs.get(this.pinned(player));
    if (!d) return false;
    d.carrier = 0;
    this.loose(d, tick);
    this.record(d, tick, true);
    return true;
  }

  /** Held where the stomper put it: eased onto its mark ahead of them, facing them. Let go if they can't hold it. */
  private hold(d: Dog, tick: number): void {
    const p = this.sim.players.get(d.carrier);
    if (!p || isDead(p) || p.down || inWater(p) || p.vehicle) {
      d.carrier = 0;
      this.loose(d, tick);
      return;
    }
    const tx = p.x - Math.sin(p.yaw) * STOMP_DOG_DISTANCE;
    const tz = p.z - Math.cos(p.yaw) * STOMP_DOG_DISTANCE;
    const dx = tx - d.x;
    const dz = tz - d.z;
    const dist = Math.hypot(dx, dz);
    const step = PIN_SPEED * TICK_DT;
    if (dist <= step) {
      d.x = tx;
      d.z = tz;
    } else {
      d.x += (dx / dist) * step;
      d.z += (dz / dist) * step;
    }
    d.yaw = turn(d.yaw, p.yaw + Math.PI, 0.5);
    d.act = DogAct.Pinned;
  }

  /** Puts down the dog `player` is carrying, at their feet in front of them. True when they had one. */
  putDown(player: number, tick: number): boolean {
    const d = this.dogs.get(this.carrying(player));
    if (!d) return false;
    this.release(d, tick);
    return true;
  }

  /**
   * Throws the dog `player` is carrying along their aim (`yaw`, `pitch`), lofted, with their own running speed added.
   * True when they had one to throw.
   */
  throwDog(player: number, yaw: number, pitch: number, tick: number): boolean {
    const d = this.dogs.get(this.carrying(player));
    const p = this.sim.players.get(player);
    if (!d || !p) return false;
    const a = Math.max(-0.5, Math.min(0.9, pitch)) + DOG_THROW_LOFT;
    const flat = Math.cos(a) * DOG_THROW_SPEED;
    d.mode = 'thrown';
    d.vx = -Math.sin(yaw) * flat + p.vx;
    d.vz = -Math.cos(yaw) * flat + p.vz;
    d.vy = Math.sin(a) * DOG_THROW_SPEED;
    d.yaw = yaw;
    d.thrownAt = tick;
    d.act = DogAct.Thrown;
    return true;
  }

  /**
   * A kick from `player` (facing `yaw`): it's sent sprawling the way the kick went, yelping, and gets up whimpering (a
   * brave one comes back for them). Returns true when the kick killed it.
   */
  kick(id: number, player: number, yaw: number, tick: number, hurt: (id: number, amount: number) => boolean = (i, a) => this.damage(i, a, tick, player)): boolean {
    const d = this.dogs.get(id);
    if (!d || d.health <= 0 || d.mode === 'carried' || d.mode === 'thrown') return false;
    if (hurt(id, DOG_KICK_DAMAGE)) return true;
    this.knockDown(id, tick, -Math.sin(yaw) * DOG_KICK_SPEED, -Math.cos(yaw) * DOG_KICK_SPEED, DOG_KICK_TICKS);
    return false;
  }

  /** In someone's arms: held across their chest. Let go if they die, go down, get in a car or go in the water. */
  private carry(d: Dog, tick: number): void {
    const p = this.sim.players.get(d.carrier);
    if (!p || isDead(p) || p.down || inWater(p) || p.vehicle) {
      this.release(d, tick);
      return;
    }
    d.yaw = p.yaw;
    d.x = p.x - Math.sin(p.yaw) * DOG_CARRY_FORWARD;
    d.z = p.z - Math.cos(p.yaw) * DOG_CARRY_FORWARD;
    d.y = p.y + DOG_CARRY_HEIGHT;
    d.act = DogAct.Carried;
  }

  /** Let go of (put down, or dropped by a carrier who can't hold it): on its feet in front of where they stand. */
  private release(d: Dog, tick: number): void {
    const p = this.sim.players.get(d.carrier);
    if (p) {
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      const hit = this.sim.physics.raycast(p.x, p.y + PROBE_Y, p.z, fx, 0, fz, 0.6 + SKIN);
      const out = hit ? Math.max(0, hit.t - SKIN) : 0.6;
      d.x = p.x + fx * out;
      d.z = p.z + fz * out;
    }
    d.y = this.sim.physics.roadAt(d.x, d.z);
    // Dropped where it can't stand (the carrier went into the water): it swims.
    if (d.y < WATER_LEVEL) {
      this.intoWater(d, tick);
      return;
    }
    this.loose(d, tick);
    this.record(d, tick, true);
  }

  /** Back on its feet after being carried or thrown: back to its walker if they're about, else lost where it is. */
  private loose(d: Dog, tick: number): void {
    const w = d.owner ? this.hooks.walker(d.owner, tick) : null;
    if (w?.alive && !d.tied && Math.hypot(w.x - d.x, w.z - d.z) < RETURN_RANGE && this.overLand(d.x, d.z, w.x, w.z)) d.mode = 'leash';
    else {
      d.mode = 'lost';
      if (!d.tied) {
        d.homeX = d.x;
        d.homeZ = d.z;
      }
      d.lostAt = tick;
    }
    d.carrier = 0;
    d.act = DogAct.Whimper;
    d.actUntil = tick + SHAKEN_TICKS;
  }

  /** Whether a dog can walk from one point to the other without crossing the bay (it doesn't walk on water). */
  private overLand(x0: number, z0: number, x1: number, z1: number): boolean {
    const layout = this.sim.layout;
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / Math.max(1, n);
      const z = z0 + ((z1 - z0) * i) / Math.max(1, n);
      if (!onLand(layout, x, z) && !dogCanWade(layout.lands, x, z)) return false;
    }
    return true;
  }

  /** Thrown: a ballistic arc, stopped by walls, coming down on the street, a roof or a deck, or into the bay. */
  private fly(d: Dog, tick: number): void {
    const physics = this.sim.physics;
    d.vy -= GRAVITY * TICK_DT;
    // A wall (or a car) in the way: it hits it, drops, and is hurt by how fast it was going.
    const hs = Math.hypot(d.vx, d.vz);
    const step = hs * TICK_DT;
    if (step > 1e-4) {
      const ux = d.vx / hs;
      const uz = d.vz / hs;
      // The bay's invisible walls (that keep cars and boats in) don't stop a dog in the air.
      const hit = physics.raycast(d.x, d.y + FLY_BODY, d.z, ux, 0, uz, step + FLY_RADIUS, undefined, true);
      if (hit) {
        const go = Math.max(0, hit.t - FLY_RADIUS);
        d.x += ux * go;
        d.z += uz * go;
        if (hs > WALL_HURTS) this.hooks.hurt?.(d.id, (hs - WALL_HURTS) * WALL_DAMAGE, d.carrier, tick);
        // A little bounce back off it.
        d.vx = -ux * Math.min(1.5, hs * 0.15);
        d.vz = -uz * Math.min(1.5, hs * 0.15);
        if (!this.dogs.has(d.id) || d.health <= 0) return this.fell(d, tick);
      } else {
        d.x += d.vx * TICK_DT;
        d.z += d.vz * TICK_DT;
      }
    }
    // What's under it: a roof, a car, a deck (by a ray down), else the street, a beach, or the seabed under the bay.
    const drop = Math.max(0, -d.vy * TICK_DT);
    const down = physics.raycast(d.x, d.y + FLY_BODY, d.z, 0, -1, 0, FLY_BODY + drop + 0.05, undefined, true);
    const road = physics.roadAt(d.x, d.z);
    const floor = down ? Math.max(road, d.y + FLY_BODY - down.t) : road;
    const next = d.y + d.vy * TICK_DT;
    if (floor < WATER_LEVEL && next <= WATER_LEVEL - DOG_SWIM_DRAFT * 0.5) {
      d.y = WATER_LEVEL - DOG_SWIM_DRAFT;
      // Only a very long drop hurts in the water.
      if (-d.vy > 20) this.hooks.hurt?.(d.id, (-d.vy - 20) * LAND_DAMAGE, d.carrier, tick);
      if (this.dogs.has(d.id) && d.health > 0) this.intoWater(d, tick);
      else this.fell(d, tick);
      return;
    }
    if (next <= floor && d.vy <= 0) {
      d.y = floor;
      const impact = -d.vy;
      if (impact > LAND_HURTS) this.hooks.hurt?.(d.id, (impact - LAND_HURTS) * LAND_DAMAGE, d.carrier, tick);
      if (!this.dogs.has(d.id) || d.health <= 0) return this.fell(d, tick);
      const slideX = d.vx * 0.35;
      const slideZ = d.vz * 0.35;
      this.loose(d, tick);
      this.record(d, tick, true);
      this.knockDown(d.id, tick, slideX, slideZ, LAND_DOWN + Math.min(60, Math.round(impact * 3)));
      return;
    }
    d.y = next;
    if (tick - d.thrownAt > FLY_TICKS) {
      d.y = Math.max(road, WATER_LEVEL);
      this.loose(d, tick);
    }
  }

  /** Killed by the landing (or a wall): it lies where it came down. */
  private fell(d: Dog, tick: number): void {
    const road = this.sim.physics.roadAt(d.x, d.z);
    d.y = road < WATER_LEVEL ? WATER_LEVEL - DOG_SWIM_DRAFT : Math.max(road, Math.min(d.y, road + 30));
    d.mode = 'lost';
    d.carrier = 0;
    d.vx = d.vy = d.vz = 0;
    if (!d.diedAt) d.diedAt = tick;
    this.record(d, tick, true);
  }

  /** Into the bay: it paddles round to the nearest beach it can reach by water (it can't climb a seawall or a bridge). */
  private intoWater(d: Dog, tick: number): void {
    d.mode = 'swim';
    d.y = WATER_LEVEL - DOG_SWIM_DRAFT;
    d.act = DogAct.Swim;
    d.actUntil = 0;
    d.downUntil = 0;
    d.lostAt = tick;
    const way = this.swimField.next(d.x, d.z);
    d.shoreX = way?.x ?? d.x;
    d.shoreZ = way?.z ?? d.z;
    // A world with no beach it can reach (a test map): it makes for the nearest seawall and scrambles over (never a bridge).
    if (!way) {
      const lands = this.sim.layout.lands.filter((l) => l.kind !== 'bridge');
      for (let r = 2, found = false; r <= SHORE_LOOK && !found; r += 2) {
        for (let i = 0; i < 16 && !found; i++) {
          const a = (i / 16) * Math.PI * 2;
          const x = d.x + Math.cos(a) * r;
          const z = d.z + Math.sin(a) * r;
          if (!onLand({ lands }, x, z)) continue;
          found = true;
          d.shoreX = x;
          d.shoreZ = z;
        }
      }
    }
    this.hooks.bleeding?.(d.id, d.x, d.z, tick, false);
    this.record(d, tick, true);
  }

  /** Paddling for a beach: in the shallows it walks out, shakes itself off and goes back to its walker (or waits). */
  private swim(d: Dog, tick: number): void {
    const lands = this.sim.layout.lands;
    const way = this.swimField.next(d.x, d.z);
    if (way) {
      d.shoreX = way.x;
      d.shoreZ = way.z;
    }
    const dx = d.shoreX - d.x;
    const dz = d.shoreZ - d.z;
    const dist = Math.hypot(dx, dz);
    d.act = DogAct.Swim;
    // Sharks come for a dog in open water: it thrashes about where it is, and they tear it apart.
    const shark = this.hooks.sharkDistance?.(d.x, d.z) ?? Infinity;
    const age = tick - d.lostAt;
    if ((shark < MAUL_RANGE && age >= MAUL_AFTER) || (shark < MAUL_LATE_RANGE && age >= MAUL_LATE_AFTER)) {
      this.hooks.hurt?.(d.id, d.health + 1, d.carrier, tick);
      if (d.health > 0) this.damage(d.id, d.health, tick, 0);
      d.speed = 0;
      this.hooks.bleeding?.(d.id, d.x, d.z, tick, true);
      this.record(d, tick, true);
      return;
    }
    // Its feet on the bottom (a beach's shallows, then the sand): it walks the rest of the way out.
    const wading = !!way && dogCanWade(lands, d.x, d.z);
    if (dist > 0.05) {
      const speed = wading ? WADE_SPEED : SWIM_SPEED * (shark < FRENZY_NEAR ? PANIC_SPEED : 1);
      const step = Math.min(dist, speed * TICK_DT);
      d.x += (dx / dist) * step;
      d.z += (dz / dist) * step;
      d.yaw = turn(d.yaw, Math.atan2(-dx, -dz), wading ? 0.25 : 0.1);
    }
    if (way ? dogOutOnBeach(lands, d.x, d.z) : dist <= SHORE_REACH) {
      // Up out of the water: it shakes itself off and goes back to its walker (or waits).
      if (!way) {
        d.x = d.shoreX;
        d.z = d.shoreZ;
      }
      d.y = this.sim.physics.roadAt(d.x, d.z);
      this.loose(d, tick);
      this.record(d, tick, true);
      return;
    }
    if (wading) {
      d.act = DogAct.Move;
      d.y = Math.max(this.sim.physics.roadAt(d.x, d.z), WATER_LEVEL - DOG_SWIM_DRAFT);
      return;
    }
    d.y = WATER_LEVEL - DOG_SWIM_DRAFT;
  }

  /** Dogs on their feet are eased out of car bodies (collision ignores them, as it does people). */
  private keepOutOfCars(): void {
    const cars = this.sim.vehicles;
    if (!cars.size) return;
    for (const d of this.dogs.values()) {
      if (d.health <= 0 || d.downUntil || d.mode === 'carried' || d.mode === 'thrown' || d.mode === 'swim') continue;
      for (const v of cars.values()) {
        const dx = d.x - v.x;
        const dz = d.z - v.z;
        if (dx > CAR_REACH || dx < -CAR_REACH || dz > CAR_REACH || dz < -CAR_REACH) continue;
        if (isBoat(v) || isAircraft(v) || Math.abs(v.speed) >= RUNOVER_SPEED || Math.abs(d.y - v.y) > 1.5) continue;
        const out = carFootprintExit(v, d.x, d.z, PERSON_RADIUS, Math.abs(v.speed) < 0.5);
        if (!out) continue;
        const len = Math.hypot(out.x, out.z);
        const k = len > CAR_NUDGE ? CAR_NUDGE / len : 1;
        d.x += out.x * k;
        d.z += out.z * k;
      }
    }
  }

  private record(d: Dog, tick: number, all = false): void {
    if (all) {
      d.hx.fill(d.x);
      d.hz.fill(d.z);
      d.hyaw.fill(d.yaw);
      return;
    }
    const slot = tick % REWIND;
    d.hx[slot] = d.x;
    d.hz[slot] = d.z;
    d.hyaw[slot] = d.yaw;
  }

  snapshot(): DogSnapshot[] {
    const out: DogSnapshot[] = [];
    for (const d of this.dogs.values()) {
      const alive = d.health > 0;
      const owner = !alive ? 0 : d.mode === 'leash' ? d.owner : d.mode === 'carried' || d.mode === 'pinned' ? d.carrier : 0;
      out.push({ id: d.id, x: d.x, y: d.y, z: d.z, yaw: d.yaw, speed: alive && !d.downUntil ? d.speed : 0, act: alive && !d.downUntil ? d.act : DogAct.Move, health: d.health, down: alive && d.downUntil > 0, coat: d.coat, owner });
    }
    return out;
  }
}

/** Turns `from` toward `to` by `k` of the way (the short way round). */
function turn(from: number, to: number, k: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * k;
}

