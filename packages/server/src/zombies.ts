import {
  isDead,
  MessageType,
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
  maxHealth: number;
  /** Tick it gets up from a knock, 0 when on its feet. */
  downUntil: number;
  diedAt: number;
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

  /** Living zombies as hit targets (live objects: read them, don't keep them). */
  targets(): readonly Target[] {
    return this.living;
  }

  isZombie(id: number): boolean {
    return this.zombies.has(id);
  }

  isAlive(id: number): boolean {
    return (this.zombies.get(id)?.health ?? 0) > 0;
  }

  /** Returns true when it killed it. */
  damage(id: number, amount: number, tick: number): boolean {
    const z = this.zombies.get(id);
    if (!z || z.health <= 0) return false;
    z.health = Math.max(0, z.health - amount);
    if (z.health > 0) {
      if (!z.crawling && z.health < z.maxHealth * ZOMBIE_CRAWL_BELOW) z.crawling = true;
      return false;
    }
    z.diedAt = tick;
    this.waves.kill();
    return true;
  }

  /** A shove or a bump staggers it. */
  knockDown(id: number, tick: number): void {
    const z = this.zombies.get(id);
    if (z && z.health > 0) z.downUntil = tick + KNOCK_TICKS;
  }

  /** Once per server tick, after movement and combat. */
  step(tick: number): void {
    if (this.lastPhase === 'over' && this.waves.phase === 'idle') {
      // The result screen is over: the street is cleared and the game forgets who played. This comes before enrolling,
      // so the room starts the next game on a clean street.
      this.zombies.clear();
      this.living = [];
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
    for (const z of this.zombies.values()) {
      if (z.health <= 0) {
        if (tick - z.diedAt > CORPSE_TICKS) this.zombies.delete(z.id);
        continue;
      }
      this.move(z, up, tick);
      z.y = this.sim.physics.roadAt(z.x, z.z);
    }
  }

  /** Sends a player the room's state when it changed or they are new. */
  flush(ids: Iterable<number>, send: Send): void {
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

  private move(z: Zombie, up: { id: number; x: number; z: number; vehicle: boolean }[], tick: number): void {
    if (z.downUntil) {
      if (tick < z.downUntil) return;
      z.downUntil = 0;
    }
    let target: { id: number; x: number; z: number; vehicle: boolean } | undefined;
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
        if (best <= ZOMBIE_REACH * 1.5 && !target.vehicle) this.host.hurt(target.id, ZOMBIE_DAMAGE, tick);
      }
    } else if (best <= ZOMBIE_REACH && !target.vehicle && tick >= z.nextBite) {
      z.biteAt = tick + ZOMBIE_LUNGE_TICKS;
    }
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
