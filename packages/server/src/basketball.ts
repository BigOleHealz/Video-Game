import {
  ballInHand,
  CHARGE_RATE,
  COURT,
  COURT_STATE_TYPE,
  CourtPhase,
  FINAL_SECONDS,
  flightOver,
  GAME_TO,
  HOLD_SECONDS,
  HOOP,
  hoopHeading,
  HOT_STREAK,
  JOIN_PAD,
  launch,
  LEAVE_PAD,
  onCourt,
  PRIZE,
  PRIZE_EFFORT,
  REGULAR_OFFSETS,
  REGULAR_SPOTS,
  ResultFlag,
  shotWindow,
  SIDES,
  startFlight,
  stepFlight,
  TICK_DT,
  type CourtShot,
  type CourtStateMessage,
  type Flight,
  type Simulation,
  type Wallet,
} from '@game/shared';

/** What the court needs from the room: the regulars are pedestrians it posts and steers, and the prize is cash. */
export interface CourtHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  steer(id: number, x: number, z: number, yaw: number): void;
  isAlive(id: number): boolean;
  wallet: Pick<Wallet, 'give'>;
}

const SECOND = Math.round(1 / TICK_DT);
/** A regular who was hurt off the court is back this long later. */
const REGULAR_RETURN_TICKS = 45 * SECOND;
/** Where a regular waits while a player has their side: just off each sideline. */
const BENCH = [
  { x: COURT.x - COURT.width / 2 - 1.2, z: COURT.z + 3.2 },
  { x: COURT.x + COURT.width / 2 + 1.2, z: COURT.z + 3.2 },
] as const;
/**
 * Seconds a holder has before the guard first reaches in. The old game gave 1.15 s, which with a network round trip
 * left too little time to charge a long shot standing still (the window's centre needs up to 1.2 s of charge).
 */
const FIRST_REACH = 2.2;
/** The radius (m) around the court within which players get its state. */
export const COURT_VIEW_RADIUS = 80;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const turnTo = (from: number, to: number, max: number): number => from + clamp(Math.atan2(Math.sin(to - from), Math.cos(to - from)), -max, max);

interface Regular {
  id: number;
  x: number;
  z: number;
  yaw: number;
  /** Tick a replacement walks on after this one was hurt, 0 while they're fine. */
  back: number;
}

/**
 * Server side of Harbor Key basketball (shared/leisure/basketball): the turn-based pickup game from the old game's
 * basketball-game.js. Players join with Use on the court and leave with Use again (or by walking off). Each side
 * without a player is played by its court regular, so the two regulars keep a game going on their own when nobody
 * plays, and one player always has someone to play against.
 */
export class Basketball {
  readonly players: [number, number] = [0, 0];
  readonly scores: [number, number] = [0, 0];
  readonly streaks: [number, number] = [0, 0];
  /** Points each side's current player scored themselves (the prize needs PRIZE_EFFORT). */
  private readonly earned: [number, number] = [0, 0];
  private readonly regulars: [Regular, Regular];
  turn = 0;
  phase: CourtPhase = CourtPhase.Held;
  charge = 0;
  private holding = false;
  /** Tick the current phase began. */
  private since = 0;
  private attempt = 0;
  private shot: CourtShot | null = null;
  private flight: Flight | null = null;
  private resolved = false;
  private result: CourtStateMessage['result'] = null;
  private steal: CourtStateMessage['steal'] = null;
  private final: CourtStateMessage['final'] = null;
  private reach: { side: number; age: number } | null = null;
  /** Seconds into the possession before the guard may reach again. */
  private reachReady = FIRST_REACH;
  private tick = 0;

  constructor(
    private sim: Simulation,
    private hooks: CourtHooks,
  ) {
    this.regulars = [0, 1].map((side) => {
      const x = COURT.x + (side ? 2.7 : -2.7);
      const z = COURT.z + (side ? 3.8 : 0.7);
      return { id: hooks.post(x, z, 0, SIDES[side]!.look), x, z, yaw: 0, back: 0 };
    }) as [Regular, Regular];
    this.possession(0);
  }

  sideOf(id: number): number {
    return this.players.indexOf(id);
  }

  isPlaying(id: number): boolean {
    return id !== 0 && this.players.includes(id);
  }

  /** Use on the court: join a free side, or leave if already playing. */
  use(id: number, tick: number): void {
    this.tick = tick;
    const side = this.sideOf(id);
    if (side >= 0) return this.leave(side);
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || Math.abs(p.y - COURT.y) > 0.52 || !onCourt(p.x, p.z, JOIN_PAD)) return;
    const slot = this.players.indexOf(0);
    if (slot < 0) return;
    // The regulars' own game doesn't carry over: the first player starts a new one.
    const first = this.players.every((v) => v === 0);
    this.players[slot] = id;
    this.earned[slot] = 0;
    if (first) {
      this.scores.fill(0);
      this.streaks.fill(0);
      this.final = null;
    }
    // The first player starts with the ball. A second one waits for a shot in the air to finish.
    if (first) this.possession(slot);
    else if (this.phase === CourtPhase.Held && this.turn === slot) this.possession(slot);
  }

  /** A player who left the game (or the server). */
  remove(id: number): void {
    const side = this.sideOf(id);
    if (side >= 0) this.leave(side);
  }

  private leave(side: number): void {
    this.players[side] = 0;
    this.earned[side] = 0;
    // Their regular takes the ball back if it was theirs.
    if (this.phase === CourtPhase.Held && this.turn === side) this.possession(side);
  }

  /** Each input a playing player sends: holding Fire charges their shot, letting go shoots. */
  fire(id: number, down: boolean, tick: number): void {
    this.tick = tick;
    if (this.phase !== CourtPhase.Held || this.players[this.turn] !== id) return;
    if (down) {
      this.holding = true;
      this.charge = Math.min(1, this.charge + CHARGE_RATE * TICK_DT);
    } else if (this.holding) {
      const p = this.sim.players.get(id);
      if (p) this.release(p.x, p.y, p.z, p.yaw, this.charge, false);
    }
  }

  private elapsed(): number {
    return (this.tick - this.since) * TICK_DT;
  }

  /** Where a side's shooter stands: their player, or their regular (null while the regular is sidelined). */
  private actor(side: number): { x: number; y: number; z: number; yaw: number } | null {
    const id = this.players[side]!;
    if (id) {
      const p = this.sim.players.get(id);
      return p ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw } : null;
    }
    const r = this.regulars[side]!;
    return r.id ? { x: r.x, y: 0, z: r.z, yaw: r.yaw } : null;
  }

  private possession(side: number): void {
    if (!this.final && this.scores.some((s) => s >= GAME_TO)) return this.finish();
    this.turn = side;
    this.phase = CourtPhase.Held;
    this.shot = null;
    this.flight = null;
    this.charge = 0;
    this.holding = false;
    this.since = this.tick;
    this.reach = null;
    this.reachReady = FIRST_REACH;
  }

  private finish(): void {
    const winner = this.scores[0] >= GAME_TO ? 0 : 1;
    const loser = 1 - winner;
    const id = this.players[winner]!;
    const rival = this.players[loser] !== 0;
    const prize = id && this.earned[winner]! >= PRIZE_EFFORT ? PRIZE[rival ? 'human' : 'npc'] : 0;
    this.phase = CourtPhase.Final;
    this.since = this.tick;
    this.charge = 0;
    this.shot = null;
    this.flight = null;
    this.reach = null;
    this.final = { serial: ((this.final?.serial ?? 0) + 1) & 0xffff, winner, scores: [this.scores[0], this.scores[1]], prize };
    if (prize) this.hooks.wallet.give(id, prize, `won ${this.scores[winner]}-${this.scores[loser]} at Harbor Key basketball`);
  }

  private rematch(): void {
    const loser = 1 - (this.final?.winner ?? 1);
    this.scores.fill(0);
    this.streaks.fill(0);
    this.earned.fill(0);
    this.final = null;
    this.result = null;
    this.possession(loser);
  }

  private release(x: number, y: number, z: number, yaw: number, power: number, assist: boolean): void {
    const l = launch(x, y, z, yaw, power, assist);
    // Clients replay the flight from these floats, so the server flies exactly the same numbers.
    const f = Math.fround;
    this.shot = { serial: ++this.attempt & 0xffff, side: this.turn, tick: this.tick, x: f(l.x), y: f(l.y), z: f(l.z), vx: f(l.vx), vy: f(l.vy), vz: f(l.vz), points: l.points, timing: l.timing };
    this.flight = startFlight(this.shot);
    this.resolved = false;
    this.phase = CourtPhase.Flight;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.reach = null;
  }

  private resolve(made: boolean): void {
    this.resolved = true;
    const side = this.turn;
    const hot = this.streaks[side]! >= HOT_STREAK;
    const points = made ? this.shot!.points + (hot ? 1 : 0) : 0;
    this.streaks[side] = made ? this.streaks[side]! + 1 : 0;
    this.scores[side] = this.scores[side]! + points;
    this.earned[side] = this.earned[side]! + points;
    let flags = made ? ResultFlag.Made : 0;
    if (made && hot) flags |= ResultFlag.Bonus;
    if (made && this.streaks[side] === HOT_STREAK) flags |= ResultFlag.Heated;
    if (!made && hot) flags |= ResultFlag.Cooled;
    this.result = { serial: this.shot!.serial, points, flags };
  }

  /** Where the ball is now (in hands, in the air, or resting at centre court). */
  private ballAt(): { x: number; y: number; z: number } {
    if (this.flight) return this.flight.ball;
    const a = this.phase === CourtPhase.Held ? this.actor(this.turn) : null;
    return a ? ballInHand(a.x, a.y, a.z, a.yaw) : { x: COURT.x, y: COURT.y, z: COURT.z };
  }

  /** Walks a regular towards where they should be; true once they're there. */
  private moveRegular(side: number): boolean {
    const r = this.regulars[side]!;
    if (!r.id) return false;
    const dt = TICK_DT;
    let tx: number;
    let tz: number;
    let speed: number;
    let guarding = false;
    const owns = side === this.turn && this.phase !== CourtPhase.Final;
    if (this.players[side]) {
      // A player has this side: wait by the bench.
      tx = BENCH[side]!.x;
      tz = BENCH[side]!.z;
      speed = 1.6;
    } else {
      const [sx, sz] = REGULAR_SPOTS[(this.attempt + (side ? 2 : 0)) % REGULAR_SPOTS.length]!;
      const holderId = this.players[this.turn]!;
      const holder = holderId && this.phase === CourtPhase.Held ? this.sim.players.get(holderId) : undefined;
      guarding = !owns && !!holder;
      if (guarding && holder) {
        // Close on the ball side, leaving a moving player room to drive past.
        tx = clamp(holder.x - 0.95 * Math.sin(holder.yaw), COURT.x - 6.9, COURT.x + 6.9);
        tz = clamp(holder.z - 0.95 * Math.cos(holder.yaw), HOOP.boardZ + 0.27, COURT.z + 6.85);
      } else {
        tx = COURT.x + (owns ? sx : side ? 4.65 : -4.65);
        tz = COURT.z + (owns ? sz : 1.8);
      }
      // Plant for the reach, so a well-timed drive can break contact.
      speed = this.reach?.side === side ? 0 : owns ? 2.9 : guarding ? 3.65 : 1.95;
    }
    const dx = tx - r.x;
    const dz = tz - r.z;
    const dist = Math.hypot(dx, dz);
    const travel = Math.min(dist, speed * dt);
    if (dist > 0.01) {
      r.x += (dx / dist) * travel;
      r.z += (dz / dist) * travel;
    }
    const moving = travel > 0.02;
    let goal: number;
    if (moving && (!guarding || dist > 0.48)) goal = Math.atan2(-dx, -dz);
    else if (owns && !this.players[side]) goal = hoopHeading(r.x, r.z);
    else {
      const b = this.ballAt();
      goal = Math.atan2(-(b.x - r.x), -(b.z - r.z));
    }
    r.yaw = turnTo(r.yaw, goal, dt * 8);
    this.hooks.steer(r.id, r.x, r.z, r.yaw);
    return dist < 0.14;
  }

  /** A regular guarding a player can reach in and take the ball when they're close and facing it. */
  private checkSteal(holderId: number): void {
    const side = 1 - this.turn;
    const guard = this.regulars[side]!;
    const p = this.sim.players.get(holderId);
    if (this.players[side] || !guard.id || !p) {
      this.reach = null;
      return;
    }
    const ball = ballInHand(p.x, p.y, p.z, p.yaw);
    const gap = Math.hypot(ball.x - guard.x, ball.z - guard.z);
    const elapsed = this.elapsed();
    if (!this.reach) {
      if (elapsed < this.reachReady || gap > 0.7 || Math.abs(p.y - COURT.y) > 0.45) return;
      this.reach = { side, age: 0 };
      this.reachReady = elapsed + 2.25;
    }
    this.reach.age += TICK_DT;
    if (this.reach.age < 0.43) return;
    const toBall = Math.atan2(-(ball.x - guard.x), -(ball.z - guard.z));
    if (gap <= 0.75 && Math.cos(toBall - guard.yaw) > 0.6 && Math.abs(p.y - COURT.y) <= 0.45) {
      this.steal = { serial: ((this.steal?.serial ?? 0) + 1) & 0xffff, side };
      this.possession(side);
    } else if (this.reach.age > 0.6) this.reach = null;
  }

  step(tick: number): void {
    this.tick = tick;
    // Players who died, got in a car or walked off the court are out of the game.
    for (const side of [0, 1]) {
      const id = this.players[side]!;
      if (!id) continue;
      const p = this.sim.players.get(id);
      if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !onCourt(p.x, p.z, LEAVE_PAD) || Math.abs(p.y - COURT.y) > 1.7) this.leave(side);
    }
    // A regular who was hurt leaves the court; another walks on later.
    for (const [side, r] of this.regulars.entries()) {
      if (r.id && !this.hooks.isAlive(r.id)) {
        r.id = 0;
        r.back = tick + REGULAR_RETURN_TICKS;
      } else if (!r.id && tick >= r.back) {
        r.x = BENCH[side]!.x;
        r.z = BENCH[side]!.z;
        r.id = this.hooks.post(r.x, r.z, 0, SIDES[side]!.look);
        r.back = 0;
      }
    }
    if (this.phase === CourtPhase.Final) {
      this.moveRegular(0);
      this.moveRegular(1);
      if (this.elapsed() >= FINAL_SECONDS) this.rematch();
      return;
    }
    const placed = [this.moveRegular(0), this.moveRegular(1)];
    if (this.phase === CourtPhase.Flight && this.flight) {
      stepFlight(this.flight, TICK_DT);
      if (!this.resolved && this.flight.made !== null) this.resolve(this.flight.made);
      if (flightOver(this.flight)) {
        if (!this.resolved) this.resolve(false);
        this.possession(1 - this.turn);
      }
      return;
    }
    const id = this.players[this.turn]!;
    const a = this.actor(this.turn);
    if (!a) {
      // The side with the ball has nobody to shoot: the other side takes it if it can.
      if (this.actor(1 - this.turn)) this.possession(1 - this.turn);
      return;
    }
    const elapsed = this.elapsed();
    if (!id) {
      this.reach = null;
      const { center } = shotWindow(a.x, a.z);
      if (placed[this.turn] && elapsed > 0.65) this.charge = Math.min(center, this.charge + TICK_DT * CHARGE_RATE);
      if (this.charge >= center && elapsed > 0.9) this.release(a.x, a.y, a.z, hoopHeading(a.x, a.z), center + REGULAR_OFFSETS[this.attempt % REGULAR_OFFSETS.length]!, true);
      return;
    }
    if (!this.holding && elapsed > HOLD_SECONDS) return this.possession(1 - this.turn);
    this.checkSteal(id);
  }

  state(): CourtStateMessage {
    const holder = this.phase === CourtPhase.Held ? this.players[this.turn] || this.regulars[this.turn]!.id : 0;
    return {
      type: COURT_STATE_TYPE,
      tick: this.tick,
      phase: this.phase,
      turn: this.turn,
      scores: [this.scores[0], this.scores[1]],
      streaks: [this.streaks[0], this.streaks[1]],
      players: [this.players[0], this.players[1]],
      regulars: [this.players[0] ? 0 : this.regulars[0].id, this.players[1] ? 0 : this.regulars[1].id],
      holder,
      charge: this.charge,
      shot: this.shot,
      result: this.result,
      steal: this.steal,
      final: this.final,
    };
  }

  /** Ids of the regulars on the court, for tests. */
  regularIds(): [number, number] {
    return [this.regulars[0].id, this.regulars[1].id];
  }

  /** Players near enough to the court to be sent its state. */
  near(ids: Iterable<number>): number[] {
    const out: number[] = [];
    for (const id of ids) {
      const p = this.sim.players.get(id);
      if (p && Math.hypot(p.x - COURT.x, p.z - COURT.z) <= COURT_VIEW_RADIUS) out.push(id);
    }
    return out;
  }
}
