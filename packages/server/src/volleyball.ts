import {
  atVolleyCourt,
  canServe,
  clearNet,
  createRng,
  gameOver,
  hitsNet,
  HIT_WINDOW,
  HUMAN_SERVE_DELAY,
  GAME_PAUSE,
  landsIn,
  LONG_RALLY,
  MAX_REWIND_TICKS,
  netTick,
  NPC_SERVE_DELAY,
  POINT_PAUSE,
  rallyContact,
  restSpot,
  sampleFlight,
  serviceSpot,
  SHOTS,
  sideSign,
  slotSide,
  SPIKE_RECOVERY,
  SPIKE_WINDUP,
  strikeKind,
  teamSlots,
  TICK_DT,
  ATHLETE_LOOKS,
  VOLLEY_BALL_RADIUS,
  VOLLEY_COURT,
  VOLLEY_PRIZE,
  VOLLEY_PRIZE_EFFORT,
  VOLLEY_STATE_TYPE,
  VolleyPhase,
  type Callout,
  type PointReason,
  type Rng,
  type ShotKind,
  type Simulation,
  type VolleyBall,
  type VolleyShot,
  type VolleyStateMessage,
  type Wallet,
  PropKind,
} from '@game/shared';

/** What the court needs from the room: the athletes are pedestrians it posts and steers, and the prize is cash. */
export interface VolleyHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  steer(id: number, x: number, z: number, yaw: number): void;
  isAlive(id: number): boolean;
  wallet: Pick<Wallet, 'give'>;
}

const SECOND = Math.round(1 / TICK_DT);
/** An athlete who was hurt is replaced this long later. */
const ATHLETE_RETURN_TICKS = 45 * SECOND;
/** Ticks between a player's presses that count. */
const STRIKE_COOLDOWN = 10;
/** Players further than this from the court's lines are out of the game. */
const LEAVE_MARGIN = 3.1;
const JOIN_MARGIN = 1.65;
/** The radius (m) around the court within which players get its state. */
export const VOLLEY_VIEW_RADIUS = 80;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const C = VOLLEY_COURT;

/** Where an athlete waits while a player has their slot: off the sideline, by their own half. */
export function benchSpot(slot: number): { x: number; z: number } {
  return { x: C.x + (slot % 2 ? 5.7 : -5.7), z: C.z + sideSign(slotSide(slot)) * 3.4 };
}

interface Athlete {
  id: number;
  x: number;
  z: number;
  yaw: number;
  /** Tick a replacement walks on after this one was hurt, 0 while they're fine. */
  back: number;
}

/** A press of Fire waiting for the ball: a hit (or serve) for HIT_WINDOW ticks, or a spike wound up for SPIKE_WINDUP. */
interface Pending {
  shot: VolleyShot | null;
  until: number;
  kind: Exclude<ShotKind, 'serve'> | undefined;
  spike: boolean;
  /** How many ticks behind the server the player was drawing the ball when they pressed. */
  lag: number;
}

interface Feet {
  x: number;
  y: number;
  z: number;
}

/**
 * Server side of Harbor Key beach volleyball (shared/leisure/volleyball), ported from the old game's
 * harbor-volleyball.js for its one court. Four beach athletes keep a two-a-side game going on their own. A player
 * joins with Use on the sand, takes a free slot (their own half and lane first) and that slot's athlete walks off to
 * the sideline. Fire serves from behind the baseline and plays the ball in the rally: what they play (return, dig or
 * spike) depends on how high the ball is when it reaches them.
 *
 * One change from the old game: a press is judged against the ball where the player's client was drawing it (the
 * input's view tick, rewound at most MAX_REWIND_TICKS), and the new flight starts from that moment. Every flight is a
 * pure function of the tick, so a ball hit "in the past" plays out identically on every client, and a player's timing
 * no longer has to lead their own ping.
 */
export class Volleyball {
  readonly players: [number, number, number, number] = [0, 0, 0, 0];
  readonly scores: [number, number] = [0, 0];
  phase: VolleyPhase = VolleyPhase.Serve;
  server = 0;
  until = 0;
  hits = 0;
  flight: VolleyShot | null = null;
  private lastKind: ShotKind = 'serve';
  private windup: VolleyStateMessage['windup'] = null;
  private point: VolleyStateMessage['point'] = null;
  private final: VolleyStateMessage['final'] = null;
  private winner = 0;
  private serial = 0;
  private netChecked = false;
  private readonly athletes: Athlete[];
  private readonly pending: (Pending | null)[] = [null, null, null, null];
  private readonly cooldown = new Map<number, number>();
  private readonly held = new Map<number, boolean>();
  /** Points each player has been on the court for (the prize needs VOLLEY_PRIZE_EFFORT). */
  private readonly played = new Map<number, number>();
  private readonly rng: Rng;
  private tick = 0;

  constructor(
    private sim: Simulation,
    private hooks: VolleyHooks,
    seed = 0x5eaba11,
  ) {
    this.rng = createRng(seed);
    this.athletes = [0, 1, 2, 3].map((slot) => {
      const { x, z } = restSpot(slot);
      const yaw = slotSide(slot) ? 0 : Math.PI;
      return { id: hooks.post(x, z, yaw, ATHLETE_LOOKS[slot]!), x, z, yaw, back: 0 };
    });
    this.prepare(0);
  }

  slotOf(id: number): number {
    return id ? this.players.indexOf(id as never) : -1;
  }

  isPlaying(id: number): boolean {
    return this.slotOf(id) >= 0;
  }

  /** Use on the sand: join a free slot, or leave if already playing. */
  use(id: number, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot >= 0) return this.leave(slot);
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !atVolleyCourt(p.x, p.y, p.z, JOIN_MARGIN)) return;
    const preferred = (p.z < C.z ? 0 : 2) + (p.x >= C.x ? 1 : 0);
    const free = [preferred, preferred ^ 1, preferred ^ 2, preferred ^ 3].find((s) => this.players[s] === 0);
    if (free === undefined) return;
    // The athletes' own game doesn't carry over: the first player starts a new one, serving.
    const first = this.players.every((v) => v === 0);
    this.players[free] = id;
    this.pending[free] = null;
    if (first) {
      this.scores.fill(0);
      this.played.clear();
      this.final = null;
      this.point = null;
      this.prepare(slotSide(free));
    } else if (this.phase === VolleyPhase.Serve && slotSide(this.server) === slotSide(free)) this.prepare(slotSide(free));
  }

  /** A player who left the game (or the server). */
  remove(id: number): void {
    const slot = this.slotOf(id);
    if (slot >= 0) this.leave(slot);
    this.played.delete(id);
  }

  private leave(slot: number): void {
    const id = this.players[slot]!;
    this.players[slot] = 0;
    this.pending[slot] = null;
    this.cooldown.delete(id);
    this.held.delete(id);
    if (this.windup?.slot === slot) this.windup = null;
    if (this.phase === VolleyPhase.Serve && this.server === slot) this.until = this.tick + NPC_SERVE_DELAY;
  }

  /**
   * Each input a playing player sends. A fresh press of Fire serves (on their serve) or reaches for the ball (in a
   * rally). `view` is the tick their client was drawing the ball at.
   */
  fire(id: number, down: boolean, view: number, tick: number): void {
    this.tick = tick;
    const was = this.held.get(id) ?? false;
    this.held.set(id, down);
    if (down && !was) this.strike(id, view ? clamp(tick - view, 0, MAX_REWIND_TICKS) : 0);
  }

  private strike(id: number, lag: number): void {
    const slot = this.slotOf(id);
    const p = this.sim.players.get(id);
    if (slot < 0 || !p || this.tick < (this.cooldown.get(id) ?? 0)) return;
    const side = slotSide(slot);
    let kind: Exclude<ShotKind, 'serve'> | undefined;
    if (this.phase === VolleyPhase.Rally && this.flight && slotSide(this.flight.slot) !== side) {
      const cue = rallyContact(side, p.x, p.y, p.z, this.flight, this.tick - lag);
      kind = cue?.kind;
      if (kind === 'spike') {
        this.queueSpike(slot, lag);
        this.cooldown.set(id, this.tick + SPIKE_WINDUP + SPIKE_RECOVERY);
        return;
      }
    } else if (this.phase !== VolleyPhase.Serve || this.server !== slot) return;
    this.cooldown.set(id, this.tick + STRIKE_COOLDOWN);
    this.pending[slot] = { shot: this.flight, until: this.tick + HIT_WINDOW, kind, spike: false, lag };
  }

  private queueSpike(slot: number, lag: number): void {
    this.windup = { slot, tick: this.tick };
    this.pending[slot] = { shot: this.flight, until: this.tick + SPIKE_WINDUP, kind: 'spike', spike: true, lag };
  }

  private performSpike(slot: number, feet: Feet, npc: boolean): boolean {
    const q = this.pending[slot];
    if (!q?.spike || q.until !== this.tick) return false;
    this.pending[slot] = null;
    this.windup = null;
    if (!this.flight || q.shot !== this.flight) return false;
    const at = this.tick - q.lag;
    const ball = sampleFlight(this.flight, at);
    if (strikeKind(slotSide(slot), feet.x, feet.y, feet.z, ball) !== 'spike') return false;
    this.launch(slot, feet, at, 'spike', npc, ball);
    return true;
  }

  /** Gets a side ready to serve: one of its players if it has any (taking turns), else one of its athletes. */
  private prepare(side: number): void {
    // A car knocked the net over mid-game: it's back up for the next serve.
    this.sim.restoreKind(PropKind.VolleyNet);
    const team = teamSlots(side);
    const humans = team.filter((s) => this.players[s] !== 0);
    const choices = humans.length ? humans : team;
    this.server = choices[(this.scores[0] + this.scores[1]) % choices.length]!;
    this.phase = VolleyPhase.Serve;
    this.flight = null;
    this.hits = 0;
    this.windup = null;
    this.pending.fill(null);
    this.until = this.tick + (this.players[this.server] ? HUMAN_SERVE_DELAY : NPC_SERVE_DELAY);
  }

  /** Names the moment: an untouched serve, a spike that lands, or a long rally. */
  private callout(winner: number, reason: PointReason): Callout {
    const last = this.flight;
    if (!last) return '';
    if (reason === 'Ball down' && slotSide(last.slot) === winner) {
      if (this.hits === 1) return 'Ace';
      if (this.lastKind === 'spike') return 'Kill';
    }
    return this.hits >= LONG_RALLY ? 'Long rally' : '';
  }

  private award(winner: number, reason: PointReason, ball: { x: number; y: number; z: number }): void {
    const callout = this.callout(winner, reason);
    for (const id of this.players) if (id) this.played.set(id, (this.played.get(id) ?? 0) + 1);
    this.scores[winner] = this.scores[winner]! + 1;
    this.winner = winner;
    const f = Math.fround;
    this.point = { serial: ((this.point?.serial ?? 0) + 1) & 0xffff, winner, reason, callout, touches: this.hits, x: f(ball.x), y: f(ball.y), z: f(ball.z) };
    this.flight = null;
    this.windup = null;
    this.pending.fill(null);
    if (gameOver(this.scores)) {
      this.phase = VolleyPhase.Game;
      this.until = this.tick + GAME_PAUSE;
      let paid = 0;
      const [a, b] = [this.scores[winner], this.scores[1 - winner]];
      for (const slot of teamSlots(winner)) {
        const id = this.players[slot]!;
        if (id && (this.played.get(id) ?? 0) >= VOLLEY_PRIZE_EFFORT) {
          this.hooks.wallet.give(id, VOLLEY_PRIZE, `won ${a}-${b} at beach volleyball`);
          paid = VOLLEY_PRIZE;
        }
      }
      this.final = { serial: ((this.final?.serial ?? 0) + 1) & 0xffff, winner, scores: [this.scores[0], this.scores[1]], prize: paid };
    } else {
      this.phase = VolleyPhase.Point;
      this.until = this.tick + POINT_PAUSE;
    }
  }

  /** Puts the ball in the air from `slot`, starting at tick `at` (in the past for a lag-compensated hit). */
  private launch(slot: number, feet: Feet, at: number, kind: ShotKind, npc: boolean, contact?: VolleyBall): void {
    const side = slotSide(slot);
    const sign = sideSign(side);
    const r = this.rng;
    const rotation = 2 * r.next() - 1;
    // Aim at a player's lane more often than not, so they get to play the ball.
    const humanLane = teamSlots(1 - side).find((s) => this.players[s] !== 0);
    const xLane = humanLane !== undefined && r.next() < 0.82 ? (humanLane % 2 ? 1 : -1) : r.next() < 0.5 ? -1 : 1;
    const toX = C.x + xLane * (1.25 + r.next() * 2.25);
    let toZ = C.z - sign * (2.2 + r.next() * 5.02);
    const duration = SHOTS[kind][0];
    let lift = SHOTS[kind][1];
    // Athletes misplay now and then once a rally runs long: long, or into the net.
    if (npc && kind !== 'spike' && this.hits >= 5 && r.next() < (this.players.every((id) => id === 0) ? 0.59 : 0.38)) {
      if (rotation > -0.4) toZ = C.z - sign * (C.halfLength + 0.4 + r.next() * 1.4);
      else lift = 0.25;
    }
    if (kind === 'spike') toZ = C.z - sign * (5.15 + r.next() * 2.1);
    const from: [number, number, number] = contact ? [contact.x, contact.y, contact.z] : [feet.x, feet.y + 1.91, feet.z - sign * 0.24];
    const to: [number, number, number] = [toX, C.y + VOLLEY_BALL_RADIUS, toZ];
    if (kind === 'dig' || kind === 'spike') lift = clearNet(from, to, lift);
    // Clients sample the flight from these floats, so the server judges exactly the same numbers.
    const f = Math.fround;
    this.flight = { serial: ++this.serial & 0xffff, tick: at, duration, from: [f(from[0]), f(from[1]), f(from[2])], to: [f(to[0]), f(to[1]), f(to[2])], lift: f(lift), slot, kind };
    this.phase = VolleyPhase.Rally;
    this.hits++;
    this.lastKind = kind;
    this.netChecked = false;
    this.windup = null;
    this.pending.fill(null);
  }

  /** The receiving slot whose lane the ball is coming down in. */
  private receiveSlot(f: VolleyShot): number {
    return 2 * (1 - slotSide(f.slot)) + (f.to[0] >= C.x ? 1 : 0);
  }

  private moveAthlete(slot: number): void {
    const a = this.athletes[slot]!;
    if (!a.id) return;
    let target = restSpot(slot);
    let watch: { x: number; z: number } = { x: C.x, z: C.z };
    if (this.players[slot]) target = benchSpot(slot);
    else if (this.phase === VolleyPhase.Serve && this.server === slot) target = serviceSpot(slot);
    else if (this.phase === VolleyPhase.Rally && this.flight) {
      watch = sampleFlight(this.flight, this.tick);
      if (slot === this.receiveSlot(this.flight)) target = { x: clamp(this.flight.to[0], C.x - 4.12, C.x + 4.12), z: clamp(this.flight.to[2], C.z - 8.25, C.z + 8.25) };
    }
    const dx = target.x - a.x;
    const dz = target.z - a.z;
    const dist = Math.hypot(dx, dz);
    const travel = Math.min(dist, TICK_DT * (dist > 1.6 ? 5.9 : this.players[slot] ? 1.8 : 3.6));
    if (dist > 0.004) {
      a.x += (dx / dist) * travel;
      a.z += (dz / dist) * travel;
    }
    a.yaw = dist > 0.045 ? Math.atan2(-dx, -dz) : Math.atan2(-(watch.x - a.x), -(watch.z - a.z));
    this.hooks.steer(a.id, a.x, a.z, a.yaw);
  }

  private feetOf(slot: number): Feet | null {
    const id = this.players[slot]!;
    if (id) {
      const p = this.sim.players.get(id);
      return p ? { x: p.x, y: p.y, z: p.z } : null;
    }
    const a = this.athletes[slot]!;
    return a.id ? { x: a.x, y: C.y, z: a.z } : null;
  }

  step(tick: number): void {
    this.tick = tick;
    // Players who died, got in a car or walked off the sand are out of the game.
    for (let slot = 0; slot < 4; slot++) {
      const id = this.players[slot]!;
      if (!id) continue;
      const p = this.sim.players.get(id);
      if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !atVolleyCourt(p.x, p.y, p.z, LEAVE_MARGIN)) this.leave(slot);
    }
    // An athlete who was hurt leaves the court; another walks on from the sideline later.
    for (const [slot, a] of this.athletes.entries()) {
      if (a.id && !this.hooks.isAlive(a.id)) {
        a.id = 0;
        a.back = tick + ATHLETE_RETURN_TICKS;
      } else if (!a.id && tick >= a.back) {
        const b = benchSpot(slot);
        a.x = b.x;
        a.z = b.z;
        a.id = this.hooks.post(a.x, a.z, 0, ATHLETE_LOOKS[slot]!);
        a.back = 0;
      }
    }
    for (let slot = 0; slot < 4; slot++) this.moveAthlete(slot);

    if (this.phase === VolleyPhase.Point || this.phase === VolleyPhase.Game) {
      if (tick < this.until) return;
      if (this.phase === VolleyPhase.Game) {
        this.scores.fill(0);
        this.played.clear();
      }
      return this.prepare(this.winner);
    }
    // A slot nobody can play stops the game until someone is back.
    const short = [0, 1, 2, 3].some((s) => !this.players[s] && !this.athletes[s]!.id);
    if (short) {
      if (this.phase !== VolleyPhase.Interrupted) {
        this.phase = VolleyPhase.Interrupted;
        this.flight = null;
        this.windup = null;
        this.pending.fill(null);
      }
      return;
    }
    if (this.phase === VolleyPhase.Interrupted) return this.prepare(slotSide(this.server));
    if (this.phase === VolleyPhase.Serve) return this.stepServe();
    this.stepRally();
  }

  private stepServe(): void {
    const slot = this.server;
    const id = this.players[slot]!;
    const side = slotSide(slot);
    if (!id) {
      const a = this.athletes[slot]!;
      const spot = serviceSpot(slot);
      if (this.tick >= this.until && Math.hypot(a.x - spot.x, a.z - spot.z) < 0.18) this.launch(slot, { x: a.x, y: C.y, z: a.z }, this.tick, 'serve', true);
      return;
    }
    const p = this.sim.players.get(id)!;
    const q = this.pending[slot];
    if (q && q.shot === null && q.until >= this.tick && canServe(slot, p.x, p.y, p.z)) {
      this.pending[slot] = null;
      this.launch(slot, p, this.tick, 'serve', false);
    } else if (this.tick >= this.until) {
      const s = serviceSpot(slot);
      this.award(1 - side, 'Time violation', { x: s.x, y: C.y + VOLLEY_BALL_RADIUS, z: s.z });
    }
  }

  private stepRally(): void {
    const shot = this.flight!;
    const last = slotSide(shot.slot);
    const tick = this.tick;
    if (!this.netChecked) {
      const at = netTick(shot);
      if (at === null) this.netChecked = true;
      else if (tick >= at) {
        this.netChecked = true;
        const b = hitsNet(shot);
        if (b) return this.award(1 - last, 'Into the net', b);
      }
    }
    const receiver = 1 - last;
    // Players on the receiving side who pressed in time.
    for (const slot of teamSlots(receiver)) {
      const q = this.pending[slot];
      if (!this.players[slot] || !q || q.shot !== shot || q.until < tick) continue;
      const feet = this.feetOf(slot);
      if (!feet) continue;
      if (q.spike) {
        if (this.performSpike(slot, feet, false)) return;
        continue;
      }
      const at = tick - q.lag;
      const ball = sampleFlight(shot, at);
      const kind = strikeKind(receiver, feet.x, feet.y, feet.z, ball);
      if (kind && kind !== 'spike' && (q.kind !== 'dig' || kind === 'dig')) {
        this.launch(slot, feet, at, kind, false, ball);
        return;
      }
    }
    // The athlete in the ball's lane plays it if it's coming down in.
    const slot = this.receiveSlot(shot);
    const inside = landsIn(shot);
    const feet = this.feetOf(slot);
    if (!this.players[slot] && inside && feet) {
      if (this.performSpike(slot, feet, true)) return;
      const q = this.pending[slot];
      if (q && q.shot === shot && q.until > tick) return;
      const cue = rallyContact(receiver, feet.x, feet.y, feet.z, shot, tick);
      if (cue?.kind === 'spike') return this.queueSpike(slot, 0);
      const ball = sampleFlight(shot, tick);
      const kind = strikeKind(receiver, feet.x, feet.y, feet.z, ball);
      const waitForDig = (shot.tick + slot) % 4 === 0;
      if (kind === 'dig' || (kind === 'return' && !waitForDig && ball.y - feet.y < 1.92)) return this.launch(slot, feet, tick, kind, true, ball);
    }
    if (tick >= shot.tick + shot.duration) {
      const ball = sampleFlight(shot, tick);
      this.award(inside ? last : receiver, inside ? 'Ball down' : 'Out', ball);
    }
  }

  state(): VolleyStateMessage {
    return {
      type: VOLLEY_STATE_TYPE,
      tick: this.tick,
      phase: this.phase,
      scores: [this.scores[0], this.scores[1]],
      players: [...this.players],
      athletes: this.athletes.map((a, s) => (this.players[s] ? 0 : a.id)) as VolleyStateMessage['athletes'],
      server: this.server,
      until: this.until,
      hits: this.hits,
      flight: this.flight,
      windup: this.windup,
      point: this.point,
      final: this.final,
    };
  }

  /** Ids of the athletes posted at the court (on it or on the sideline), for tests. */
  athleteIds(): number[] {
    return this.athletes.map((a) => a.id);
  }

  /** Players near enough to the court to be sent its state. */
  near(ids: Iterable<number>): number[] {
    const out: number[] = [];
    for (const id of ids) {
      const p = this.sim.players.get(id);
      if (p && Math.hypot(p.x - C.x, p.z - C.z) <= VOLLEY_VIEW_RADIUS) out.push(id);
    }
    return out;
  }
}
