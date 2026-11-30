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
  ZOMBIE_DAMAGE,
  ZOMBIE_HIT_TICKS,
  ZOMBIE_ID_BASE,
  ZOMBIE_ID_END,
  ZOMBIE_LUNGE_TICKS,
  zombieLook,
  ZOMBIE_REACH,
  ZOMBIE_RUN_SPEED,
  ZOMBIE_RUNNER_HEALTH,
  ZOMBIE_SPAWN_FAR,
  ZOMBIE_SPAWN_NEAR,
  ZOMBIE_WALK_SPEED,
  ZOMBIE_WALKER_HEALTH,
  ZOMBIE_WAVE_BONUS,
  runnerShare,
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

/** What the zombies need from the rest of the room. */
export interface ZombieHost {
  /** Damage to a player (credited to nobody); the room's combat applies it. */
  hurt(id: number, amount: number, tick: number): void;
  /** Cash for a player. */
  give(id: number, amount: number, reason: string): void;
  /** An allied officer's shot, for everyone to see (the zombies apply its damage themselves). */
  shot(shot: ShotEvent): void;
}

type Send = (id: number, message: ZombieStateMessage) => void;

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
}

/** A police officer on the players' side: shoots the infected, and the infected go for them like a player. */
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
  /** The sidewalk node they are heading for when following a player from afar. */
  to: number;
  nextSense: number;
  nextShot: number;
  downUntil: number;
  diedAt: number;
}

/** Someone the infected can go for: a player on their feet or an allied officer. */
interface Prey {
  id: number;
  x: number;
  z: number;
  vehicle: boolean;
  ally: boolean;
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
/** Officers keep about this far from the player they follow when there is nothing to shoot. */
const ALLY_FOLLOW = 4.5;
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
 * of it, and the next game takes everyone in again. The infected follow the sidewalk graph towards their nearest player (a breadth-first table per
 * player, refreshed twice a second) and go straight at them once close, so a tick costs a few multiplies per
 * zombie (at most 20). They take hits through the room's combat like pedestrians do and ride the pedestrian
 * snapshot, so the wire has no per-zombie format.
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
  private nextId = ZOMBIE_ID_BASE;
  readonly allies = new Map<number, Ally>();
  /** Ticks at which a replacement officer is due. */
  private allyDue: number[] = [];
  private nextAllyId = ZOMBIE_ALLY_ID_BASE;
  /** Living zombies and allied officers, as hit targets. */
  private hittable: (Zombie | Ally)[] = [];
  private sent = -1;
  private lastPhase = this.waves.phase;

  constructor(
    private readonly sim: Simulation,
    private readonly nodes: readonly WalkNode[],
    private readonly rng: Rng,
    private readonly host: ZombieHost,
    /** Whether this room plays at all (a Zombie Survival room). Elsewhere nobody is ever enrolled. */
    private readonly on = true,
  ) {}

  /** A newcomer gets the room's state once. */
  join(id: number): void {
    this.dirty.add(id);
  }

  remove(id: number): void {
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

  /** Anyone the zombie game puts on the street: the infected and the officers fighting them. */
  owns(id: number): boolean {
    return this.zombies.has(id) || this.allies.has(id);
  }

  isAlive(id: number): boolean {
    return ((this.zombies.get(id) ?? this.allies.get(id))?.health ?? 0) > 0;
  }

  /** Returns true when it killed it (a zombie or an allied officer). */
  damage(id: number, amount: number, tick: number): boolean {
    const a = this.allies.get(id);
    if (a) return this.hurtAlly(a, amount, tick);
    const z = this.zombies.get(id);
    if (!z || z.health <= 0) return false;
    z.health = Math.max(0, z.health - amount);
    if (z.health > 0) {
      if (!z.crawling && z.health < z.maxHealth * ZOMBIE_CRAWL_BELOW) {
        z.crawling = true;
        z.stance = 2;
      }
      return false;
    }
    z.diedAt = tick;
    this.waves.kill();
    return true;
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
      this.zombies.clear();
      this.living = [];
      this.allies.clear();
      this.allyDue = [];
      this.joined.clear();
      this.fallen.clear();
      this.routes.clear();
      for (const id of this.sim.players.keys()) this.dirty.add(id);
    }
    this.lastPhase = this.waves.phase;
    this.enrol(tick);
    this.living = this.living.filter((z) => z.health > 0);
    const up = this.upPlayers();
    const out = this.waves.step(tick, this.living.length, up.length, this.joined.size);
    for (let i = 0; i < out.spawn; i++) this.spawn(up);
    if (out.cleared) for (const p of up) this.host.give(p.id, ZOMBIE_WAVE_BONUS * out.cleared, 'zombie wave');
    this.callAllies(up, tick);
    const prey: Prey[] = up.map((p) => ({ ...p, ally: false }));
    for (const a of this.allies.values()) if (a.health > 0) prey.push({ id: a.id, x: a.x, z: a.z, vehicle: false, ally: true });
    for (const z of this.zombies.values()) {
      if (z.health <= 0) {
        if (tick - z.diedAt > CORPSE_TICKS) this.zombies.delete(z.id);
        continue;
      }
      this.move(z, prey, tick);
      z.y = this.sim.physics.roadAt(z.x, z.z);
    }
    for (const a of this.allies.values()) {
      if (a.health <= 0) {
        if (tick - a.diedAt > CORPSE_TICKS) this.allies.delete(a.id);
        continue;
      }
      this.actAlly(a, up, tick);
      a.y = this.sim.physics.roadAt(a.x, a.z);
    }
    this.living = this.living.filter((z) => z.health > 0);
    this.hittable.length = 0;
    for (const z of this.living) this.hittable.push(z);
    for (const a of this.allies.values()) if (a.health > 0) this.hittable.push(a);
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
      if (!changed && !this.dirty.has(id)) continue;
      send(id, this.stateFor(id));
    }
    this.dirty.clear();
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
    };
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    for (const a of this.allies.values()) {
      out.push({ id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, health: a.health, running: a.health > 0 && !a.downUntil && a.speed > ALLY_WALK_SPEED * 1.5, look: POLICE_LOOK + (a.id & 1), down: a.health > 0 && a.downUntil > 0 });
    }
    for (const z of this.zombies.values()) {
      out.push({ id: z.id, x: z.x, y: z.y, z: z.z, yaw: z.yaw, health: z.health, running: z.health > 0 && !z.downUntil && z.runner, look: zombieLook(z.id, z.crawling, z.biteAt > 0), down: z.health > 0 && z.downUntil > 0 });
    }
    return out;
  }

  /** Everyone in the room who is up and hasn't gone down this game joins it; the first one starts it. */
  private enrol(tick: number): void {
    const phase = this.waves.phase;
    if (!this.on || phase === 'over') return;
    for (const [id, p] of this.sim.players) {
      if (this.joined.has(id) || this.fallen.has(id) || isDead(p)) continue;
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
      const z: Zombie = { id, x: node.x, y: 0, z: node.z, yaw: this.rng.next() * Math.PI * 2, health: runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH, runner, maxHealth: runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH, crawling: false, to: node.id, nextBite: 0, biteAt: 0, downUntil: 0, diedAt: 0 };
      this.zombies.set(id, z);
      this.living.push(z);
      return;
    }
  }

  private move(z: Zombie, up: readonly Prey[], tick: number): void {
    if (z.downUntil) {
      if (tick < z.downUntil) return;
      z.downUntil = 0;
    }
    let target: Prey | undefined;
    let best = Infinity;
    for (const p of up) {
      const d = Math.hypot(p.x - z.x, p.z - z.z);
      if (d < best) {
        best = d;
        target = p;
      }
    }
    if (!target) return;
    const speed = z.crawling ? ZOMBIE_CRAWL_SPEED : z.runner ? ZOMBIE_RUN_SPEED : ZOMBIE_WALK_SPEED;
    let tx = target.x;
    let tz = target.z;
    if (best > STRAIGHT_RANGE) {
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
        if (best <= ZOMBIE_REACH * 1.5 && !target.vehicle) {
          const ally = target.ally ? this.allies.get(target.id) : undefined;
          if (ally) this.hurtAlly(ally, ZOMBIE_DAMAGE, tick);
          else if (!target.ally) this.host.hurt(target.id, ZOMBIE_DAMAGE, tick);
        }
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
    let near: { id: number; x: number; z: number } | undefined;
    let best = Infinity;
    for (const p of up) {
      const d = Math.hypot(p.x - a.x, p.z - a.z);
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (!near || best <= ALLY_FOLLOW) {
      this.stepAlly(a, a.x, a.z, 0, 0);
      return;
    }
    let tx = near.x;
    let tz = near.z;
    if (best > STRAIGHT_RANGE) {
      const route = this.routeTo(near.id, near.x, near.z, tick);
      let node = this.nodes[a.to]!;
      if (Math.hypot(node.x - a.x, node.z - a.z) < NODE_ARRIVE) {
        const next = route.next[a.to]!;
        if (next >= 0) a.to = next;
        node = this.nodes[a.to]!;
      }
      tx = node.x;
      tz = node.z;
    } else a.to = this.nearestNode(a.x, a.z);
    this.stepAlly(a, tx, tz, best > STRAIGHT_RANGE ? Math.hypot(tx - a.x, tz - a.z) : best - ALLY_FOLLOW, best > 8 ? ALLY_RUN_SPEED : ALLY_WALK_SPEED);
    a.yaw = Math.atan2(-(tx - a.x), -(tz - a.z));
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
