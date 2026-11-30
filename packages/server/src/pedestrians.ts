import {
  PUNCH_WINDUP,
  buildSidewalks,
  CHEETAH,
  isDead,
  createRng,
  OFFICER_ID_BASE,
  PED_HEALTH,
  PED_ID_BASE,
  PED_RUN_SPEED,
  PED_WALK_SPEED,
  signalLight,
  KNOCKDOWN_TICKS,
  TICK_DT,
  type PedSnapshot,
  type Rng,
  type Simulation,
  type Target,
  type WalkNode,
} from '@game/shared';

import { slide } from './knockback';

/** A car's half width, for reaching its door. */
const CAR_HALF_WIDTH = CHEETAH.halfWidth;

/**
 * People on the sidewalks at once. They start anywhere on the network, so this grows with it: 16 for the mainland
 * and Harbor Key (130 sidewalk nodes), 22 once Lantern Point added 58 more, which keeps the crowd round the spawn as
 * thick as it was.
 */
export const PED_COUNT = 22;
/** How many bodies the client's cast has; `look` indexes it. */
export const PED_LOOKS = 15;
/** Seconds a frightened pedestrian keeps running. */
const FLEE_TICKS = 8 * 30;
/** A body lies this long before it's cleared (ragdolls come later). */
const BODY_TICKS = 20 * 30;
/** New people appear only this far from every player. */
const SPAWN_CLEAR = 35;
/** A driver pulled from their car lies this long before getting up (1.5 s). */
export const EJECT_DOWN_TICKS = 45;
/** Share of drivers pulled from their car who get up and go for the thief rather than run. */
export const FIGHT_CHANCE = 0.35;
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
  /** Where a slide left them off their path; place() adds it and it fades once they're up. */
  ox: number;
  oz: number;
  /** A shopkeeper or the like: stands at their post, never walks or flees. */
  posted?: boolean;
  /** Tick a pending shove lands (a driver pulled out falls a moment after appearing at the door), 0 for none. */
  knockAt: number;
  /** The player this person is fighting (off the sidewalk graph while they are), 0 for nobody. */
  fight: number;
  fightUntil: number;
  nextPunch: number;
  /** The tick a punch in the air lands, or 0. */
  punchAt: number;
  /** Tick cowering (crouched, hands over head) ends, 0 when not. They run once it does. */
  cowerUntil?: number;
  /** Tick a stop on the sidewalk ends, unset or 0 when walking. The client shows the idle clip since they don't move. */
  pauseUntil?: number;
  /** A shooter this person saw and is phoning the police about, and the tick the call gets through. */
  calling?: { shooter: number; at: number } | undefined;
}

/**
 * Server-side pedestrians: people walking the sidewalk graph, waiting at crosswalks for the traffic
 * they cross to get a red light, and running from gunfire and explosions. They can be shot and run
 * over. Positions are kinematic along the graph (no physics), so the cost is a few multiplies per
 * person per tick.
 */
export class Pedestrians {
  readonly nodes: WalkNode[];
  readonly peds = new Map<number, Ped>();
  private rng: Rng;
  private nextId = PED_ID_BASE;
  /** The living, rebuilt once per step: traffic and combat read it every tick, so it isn't allocated per caller. */
  private alive: Ped[] = [];
  /** People at fixed posts, who don't count towards `count`. */
  private posts = 0;
  /** Shooter id to the tick someone last phoned (or started phoning) about them. */
  private reported = new Map<number, number>();
  /** A witness got through to the police about `shooter`, who was last seen at (x, z). */
  onCall?: (shooter: number, x: number, z: number, tick: number) => void;

  constructor(
    private sim: Simulation,
    seed = 7,
    readonly count = PED_COUNT,
  ) {
    this.nodes = buildSidewalks(sim.layout);
    this.rng = createRng(seed);
  }

  populate(): void {
    for (let tries = 0; this.peds.size - this.posts < this.count && tries < this.count * 20; tries++) this.spawn(this.rng.int(0, this.nodes.length), false);
  }

  /** Puts a person on node `at`, heading to a random neighbour. Returns the id, or 0 when a player is too close (unless `force`). */
  spawn(at: number, force: boolean): number {
    const node = this.nodes[at];
    if (!node || !node.edges.length) return 0;
    if (!force) for (const p of this.sim.players.values()) if (Math.hypot(p.x - node.x, p.z - node.z) < SPAWN_CLEAR) return 0;
    const id = this.nextId++;
    if (this.nextId >= OFFICER_ID_BASE) this.nextId = PED_ID_BASE;
    const to = node.edges[this.rng.int(0, node.edges.length)]!.to;
    const ped: Ped = {
      id, x: node.x, y: 0, z: node.z, yaw: 0, from: at, to, s: force ? 0 : this.rng.next() * this.edgeLength(at, to) * 0.8,
      speed: PED_WALK_SPEED * (0.85 + this.rng.next() * 0.3), health: PED_HEALTH, look: this.rng.int(0, PED_LOOKS),
      lane: (this.rng.next() - 0.5) * 1.4, fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0,
      knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0,
    };
    this.peds.set(id, ped);
    this.place(ped);
    this.alive.push(ped);
    return id;
  }

  /**
   * Puts someone at a fixed post (a shopkeeper): they stand there facing `yaw`, can be shot and run over like
   * anyone, and don't count towards the walkers. Returns their id.
   */
  post(x: number, z: number, yaw: number, look: number, y = 0): number {
    const id = this.nextId++;
    if (this.nextId >= OFFICER_ID_BASE) this.nextId = PED_ID_BASE;
    const ped: Ped = { id, x, y, z, yaw, from: 0, to: 0, s: 0, speed: 0, health: PED_HEALTH, look, lane: 0, fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0, knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0, posted: true };
    this.peds.set(id, ped);
    this.alive.push(ped);
    this.posts++;
    return id;
  }

  /** Share of thrown-out drivers who fight (FIGHT_CHANCE; tests pin it to 0 or 1). */
  fightChance = FIGHT_CHANCE;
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
    if (this.nextId >= OFFICER_ID_BASE) this.nextId = PED_ID_BASE;
    const ped: Ped = {
      id, x, y: 0, z, yaw, from: 0, to: 0, s: 0, speed: 0, health: PED_HEALTH, look: look % PED_LOOKS, lane: 0,
      fleeUntil: 0, fleeX: 0, fleeZ: 0, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, ox: 0, oz: 0,
      knockAt: 0, fight: 0, fightUntil: 0, nextPunch: 0, punchAt: 0,
    };
    this.attach(ped);
    this.peds.set(id, ped);
    this.alive.push(ped);
    if (shove) {
      ped.knockAt = tick + 1;
      ped.kvx = shove.x;
      ped.kvz = shove.z;
      if (attacker && this.rng.next() < this.fightChance) ped.fight = attacker;
    } else {
      this.scare(ped, x, z, tick, false);
    }
    return id;
  }

  /** The person fighting, or 0. For tests and the snapshot. */
  fighting(id: number): number {
    return this.peds.get(id)?.fight ?? 0;
  }

  /**
   * Puts someone standing off the graph back on it: on the nearest sidewalk edge, with the gap kept
   * as the path offset (ox, oz), which fades as they walk on, so they cross back to the kerb.
   */
  private attach(p: Ped): void {
    let best = Infinity;
    for (let a = 0; a < this.nodes.length; a++) {
      const na = this.nodes[a]!;
      for (const e of na.edges) {
        const nb = this.nodes[e.to]!;
        const ex = nb.x - na.x;
        const ez = nb.z - na.z;
        const len2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((p.x - na.x) * ex + (p.z - na.z) * ez) / len2));
        const d = Math.hypot(na.x + ex * t - p.x, na.z + ez * t - p.z);
        if (d < best) {
          best = d;
          p.from = a;
          p.to = e.to;
          p.s = t * Math.sqrt(len2);
        }
      }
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

  /** Living people as hit targets (live objects, not copies: read them, don't keep them). Someone killed this tick stays listed until the next step; damage ignores the dead. */
  targets(): readonly Target[] {
    return this.alive;
  }

  isPed(id: number): boolean {
    return this.peds.has(id);
  }

  /** Moves a posted person who plays a part (a court regular): where they stand and which way they face. */
  steer(id: number, x: number, z: number, yaw: number): void {
    const p = this.peds.get(id);
    if (!p?.posted || p.health <= 0 || p.downUntil || p.knockAt || p.fight) return;
    p.x = x;
    p.z = z;
    p.yaw = yaw;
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
      if (p.posted || p.fight || p.calling || p.downUntil || p.knockAt) continue;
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
    if (p.posted) return;
    if (p.cowerUntil && p.cowerUntil > tick) return;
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

  step(tick: number): void {
    const seconds = tick * TICK_DT;
    for (const p of this.peds.values()) {
      if (p.health <= 0) {
        if (tick - p.diedAt >= BODY_TICKS) {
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
          continue;
        }
        p.downUntil = 0;
        if (p.fight) {
          p.fightUntil = tick + FIGHT_TICKS;
          p.nextPunch = tick + PUNCH_TICKS;
          p.punchAt = 0;
        } else this.scare(p, p.x, p.z, tick, false);
      }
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
      if (!fleeing && p.speed > PED_WALK_SPEED * 1.2) p.speed = PED_WALK_SPEED * (0.85 + this.rng.next() * 0.3);
      const len = this.edgeLength(p.from, p.to);
      const edge = this.nodes[p.from]!.edges.find((e) => e.to === p.to);
      // Wait at the kerb for the walk signal (the crossed traffic on red); the frightened just run.
      if (edge?.cross !== undefined && p.s < 0.05 && !fleeing && signalLight(edge.cross, seconds) !== 'red') continue;
      p.s += p.speed * TICK_DT;
      if (p.s >= len) {
        p.s -= len;
        const prev = p.from;
        p.from = p.to;
        p.to = this.choose(p, prev, fleeing);
        // Arriving at a crosswalk kerb: stop on it rather than carrying the overshoot across.
        const next = this.nodes[p.from]!.edges.find((e) => e.to === p.to);
        if (next?.cross !== undefined && !fleeing) p.s = 0;
        else if (!fleeing && !this.nodes[prev]!.edges.find((e) => e.to === p.from)?.cross && this.rng.next() < LOITER_CHANCE) {
          p.pauseUntil = tick + LOITER_MIN_TICKS + this.rng.int(0, LOITER_SPREAD_TICKS);
        }
      }
      this.place(p);
    }
    this.alive.length = 0;
    for (const p of this.peds.values()) if (p.health > 0) this.alive.push(p);
    if (this.peds.size - this.posts < this.count && tick % 20 === 0) this.spawn(this.rng.int(0, this.nodes.length), false);
  }

  /** Next node: calm people wander (not straight back unless it's a dead end); frightened ones go away from the danger. */
  private choose(p: Ped, prev: number, fleeing: boolean): number {
    const edges = this.nodes[p.from]!.edges;
    if (fleeing) {
      let best = edges[0]!.to;
      let far = -Infinity;
      for (const e of edges) {
        const n = this.nodes[e.to]!;
        const d = Math.hypot(n.x - p.fleeX, n.z - p.fleeZ);
        if (d > far) {
          far = d;
          best = e.to;
        }
      }
      return best;
    }
    const options = edges.filter((e) => e.to !== prev);
    const pick = options.length ? options : edges;
    return pick[this.rng.int(0, pick.length)]!.to;
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    for (const p of this.peds.values()) out.push({ id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, health: p.health, running: p.health > 0 && !p.downUntil && !p.knockAt && p.speed > PED_WALK_SPEED * 1.5, look: p.look, down: p.health > 0 && p.downUntil > 0, cower: p.health > 0 && !p.downUntil && (p.cowerUntil ?? 0) > 0 });
    return out;
  }
}
