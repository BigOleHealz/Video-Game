import {
  carFootprintExit,
  createRng,
  DOG_COATS,
  DOG_HEALTH,
  DOG_ID_BASE,
  DOG_ID_END,
  DOG_RUN,
  DOG_TROT,
  DogAct,
  dogZone,
  isAircraft,
  isBoat,
  isDead,
  KNOCKDOWN_TICKS,
  PERSON_RADIUS,
  RUNOVER_SPEED,
  TICK_DT,
  traceDog,
  type DogSnapshot,
  type HitZone,
  type Ray,
  type Rng,
  type Simulation,
  type Target,
} from '@game/shared';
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

type Mode = 'leash' | 'attack' | 'lost';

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
  /** A bite lands on a player (the room hurts them). */
  bite(dog: number, player: number, tick: number): void;
  /** Whether a dog is on fire (combat's burning state): it slips its leash and bolts until it goes out or drops. */
  burning?(dog: number): boolean;
}

/**
 * Dogs walked on leashes by pedestrians. Kinematic like the people (no physics bodies): each tick a leashed dog trots to
 * a spot about its walker (sniffing ahead, lagging, at heel), held within LEASH; a walker who stops has their dog sit or
 * sniff about. Trouble nearby (gunfire, a blast, its walker hurt) makes a brave dog slip the leash and go for whoever
 * started it, biting until they get away; the rest bark, or bolt alongside their fleeing walker. A dog whose walker is
 * killed stays by the body, whimpering. Dogs can be shot (with the people's hit zones, so gore takes legs and heads),
 * blown up, run over and beaten, and lie as ragdolls on the clients.
 *
 * Planned on top (not built): a player kicking a dog (`kick`: a knockdown and a whimper), picking one up and carrying it
 * (a `carrier` and DogAct.Carried), throwing it, and police K9s (an officer as `owner`, `attack` on a suspect).
 */
export class Dogs {
  readonly dogs = new Map<number, Dog>();
  private nextId = DOG_ID_BASE;
  private readonly rng: Rng;
  private readonly alive: Dog[] = [];
  private readonly free: number[] = [];

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: DogHooks,
    seed: number,
    readonly count: number,
  ) {
    this.rng = createRng(seed);
  }

  /** Gives the first walkers their dogs, wherever the players are (the room's start). */
  populate(tick: number): void {
    this.hooks.walkers(tick, this.free);
    for (let tries = 0; this.dogs.size < this.count && tries < this.count * 4 && this.free.length; tries++) {
      const pick = this.free.splice(this.rng.int(0, this.free.length), 1)[0]!;
      if (!this.walkedBy(pick)) this.spawn(pick, tick);
    }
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
      id, x: w.x, y: w.y, z: w.z, yaw: w.yaw, speed: 0, health: DOG_HEALTH, coat: this.rng.int(0, DOG_COATS), owner, mode: 'leash', act: DogAct.Move,
      actUntil: 0, brave: this.rng.next() < BRAVE_SHARE, angle: side * 0.6, reach: 1.1, nextWander: tick, stillSince: tick, culprit: 0, alarmAt: -1e9,
      target: 0, attackUntil: 0, nextBite: 0, biteAt: 0, downUntil: 0, kvx: 0, kvz: 0, diedAt: 0, homeX: 0, homeZ: 0, lostAt: 0, tied: false,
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
      id, x, y: this.sim.physics.roadAt(x, z), z, yaw, speed: 0, health: DOG_HEALTH, coat: coat % DOG_COATS, owner: 0, mode: 'lost', act: DogAct.Move,
      actUntil: 0, brave: false, angle: 0, reach: 1, nextWander: tick, stillSince: tick, culprit: 0, alarmAt: -1e9,
      target: 0, attackUntil: 0, nextBite: 0, biteAt: 0, downUntil: 0, kvx: 0, kvz: 0, diedAt: 0, homeX: x, homeZ: z, lostAt: tick, tied: false,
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

  isAlive(id: number): boolean {
    return (this.dogs.get(id)?.health ?? 0) > 0;
  }

  /** The living dogs as melee and blast targets (live objects: read them, don't keep them). */
  targets(): readonly Target[] {
    return this.alive;
  }

  /** Dogs lying in the road (dead or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const d of this.dogs.values()) if (d.health <= 0 || d.downUntil) out.push(d);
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
      if (d.downUntil) continue;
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
      if (d.brave && d.mode !== 'attack') this.attack(d, attacker, tick);
    }
    if (d.mode !== 'attack') {
      d.act = DogAct.Whimper;
      d.actUntil = tick + WHIMPER_TICKS;
    }
    return false;
  }

  /** Knocks a living dog off its feet for `ticks`, sliding at (vx, vz) (a car, a blast). */
  knockDown(id: number, tick: number, vx = 0, vz = 0, ticks = KNOCKDOWN_TICKS): void {
    const d = this.dogs.get(id);
    if (!d || d.health <= 0) return;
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
      if (d.downUntil) continue;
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
    d.attackUntil = tick + ATTACK_TICKS;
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
      if (this.hooks.burning?.(d.id)) this.bolt(d, tick);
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
      d.y = this.sim.physics.roadAt(d.x, d.z);
      if (d.health > 0) this.alive.push(d);
    }
    if (this.dogs.size < this.count && tick % 30 === 15) this.top(tick);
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
    if (!t || isDead(t) || dist > ATTACK_GIVE_UP || tick >= d.attackUntil || (car && Math.abs(car.speed) > ESCAPE_SPEED) || car && (isBoat(car) || isAircraft(car))) {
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
      if (!car && dist <= reach * 1.3) this.hooks.bite(d.id, d.target, tick);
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

  /** Dogs on their feet are eased out of car bodies (collision ignores them, as it does people). */
  private keepOutOfCars(): void {
    const cars = this.sim.vehicles;
    if (!cars.size) return;
    for (const d of this.dogs.values()) {
      if (d.health <= 0 || d.downUntil) continue;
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
      out.push({ id: d.id, x: d.x, y: d.y, z: d.z, yaw: d.yaw, speed: alive && !d.downUntil ? d.speed : 0, act: alive && !d.downUntil ? d.act : DogAct.Move, health: d.health, down: alive && d.downUntil > 0, coat: d.coat, owner: d.mode === 'leash' && alive ? d.owner : 0 });
    }
    return out;
  }
}

/** Turns `from` toward `to` by `k` of the way (the short way round). */
function turn(from: number, to: number, k: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * k;
}

